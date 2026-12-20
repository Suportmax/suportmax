import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

function trecho(inicio, fim) {
  const a = app.indexOf(inicio), b = app.indexOf(fim);
  assert.ok(a >= 0 && b > a, `trecho ${inicio}`);
  return app.slice(a, b);
}

function montarContexto(contratos = [], boletos = [], hoje = '2026-12-15') {
  const ctx = {
    console,
    db: { contratos, boletos, clientes: [{ id: 'cli1', nome: 'Cliente Um' }], auditoria: [], usuarioEmail: 'admin@suportmax', emissor: {} },
    __auditoria: []
  };
  const codigo = [
    `function hojeISO(){ return '${hoje}'; }`,
    'function agoraDT(){ return "2026-12-15T18:00"; }',
    'let __seq=0; function uid(){ return "u"+(++__seq); }',
    'function brl(v){ return "R$ "+(Number(v)||0).toFixed(2); }',
    'function auditar(tipo,msg){ __auditoria.push(msg); }',
    trecho('function dataDeISO(iso){', 'function fmtData(iso){'),
    trecho('function fmtData(iso){', 'function rotuloPrazo(iso){'),
    'function isoDeData(d){ return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }',
    trecho('/* CONTRATOS-CORE-INICIO', '/* CONTRATOS-CORE-FIM */'),
    trecho('function statusBoleto(b){', 'function seloBoleto(b){'),
    `globalThis.__api = { normalizarContrato, planoRenovacaoContrato, aplicarRenovacaoContrato,
      renovarContrato, centralRenovacoes, contratosUrgentes, contratosVencendoEm,
      criarBoletoContratoMes, checklistCobrancaContrato, registrarReciboContrato,
      resumoContratosMes, vencimentosContratosNoMes, dataComDiaVenc, somarMesesContrato,
      valorCobrancaContrato, mrr };`
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx;
}

const base = (extra = {}) => ({
  id: 'c1', clienteId: 'cli1', clienteNome: 'Cliente Um', descricao: 'Manutenção mensal',
  valor: 500, inicio: '2026-01-10', proximoVenc: '2026-12-10', status: 'ativo', ...extra
});

test('migração de contrato antigo preserva tudo e deriva dia/ciclo/fim de vigência', () => {
  const ctx = montarContexto();
  const c = ctx.__api.normalizarContrato(base({ obs: 'não apagar' }));
  assert.equal(c.diaVenc, 10);
  assert.equal(c.cicloMeses, 1);
  assert.equal(c.fimVigencia, '2026-12-10');
  assert.equal(c.proximoVenc, '2026-12-10');
  assert.equal(c.reajustePct, 0);
  assert.equal(c.renovacaoAutomatica, false);
  assert.equal(c.historicoRenovacoes.length, 0);
  assert.equal(c.obs, 'não apagar');
  const fim = ctx.__api.normalizarContrato(base({ proximoVenc: '2026-12-31' }));
  assert.equal(fim.diaVenc, 'ultimo');
  const cancelado = ctx.__api.normalizarContrato(base({ status: 'cancelado' }));
  assert.equal(cancelado.status, 'cancelado');
});

test('dia de vencimento fixo: último dia e fevereiro sem quebrar; ciclo trimestral', () => {
  const ctx = montarContexto();
  assert.equal(ctx.__api.dataComDiaVenc(2027, 1, 'ultimo'), '2027-02-28');
  assert.equal(ctx.__api.dataComDiaVenc(2027, 1, 28), '2027-02-28');
  assert.equal(ctx.__api.somarMesesContrato('2026-12-31', 1, 'ultimo'), '2027-01-31');
  assert.equal(ctx.__api.somarMesesContrato('2027-01-31', 1, 'ultimo'), '2027-02-28');
  const tri = base({ cicloMeses: 3, diaVenc: 10, proximoVenc: '2026-12-10', fimVigencia: '2026-12-10' });
  const plano = ctx.__api.planoRenovacaoContrato(tri);
  assert.equal(plano.para, '2027-03-10');
  assert.equal(ctx.__api.valorCobrancaContrato(tri), 1500);
});

test('renovação com reajuste anual devido grava histórico e avança o próximo reajuste', () => {
  const c = base({ reajustePct: 10, proximoReajuste: '2026-12-01' });
  const ctx = montarContexto([c]);
  const plano = ctx.__api.planoRenovacaoContrato(c);
  assert.equal(plano.reajusteDevido, true);
  assert.equal(plano.valorNovo, 550);
  const r = ctx.__api.aplicarRenovacaoContrato(c, {});
  assert.equal(c.valor, 550);
  assert.equal(c.proximoVenc, '2027-01-10');
  assert.equal(c.fimVigencia, '2027-01-10');
  assert.equal(c.proximoReajuste, '2027-12-01');
  assert.equal(c.historicoRenovacoes.length, 1);
  assert.equal(c.historicoRenovacoes[0].valorAnterior, 500);
  assert.equal(c.historicoRenovacoes[0].valorNovo, 550);
  assert.equal(c.historicoRenovacoes[0].reajustePct, 10);
  assert.equal(r.para, '2027-01-10');
  assert.equal(ctx.__auditoria.length, 1);
  /* valor manual vence o sugerido e não marca reajuste */
  const c2 = base({ id: 'c2', reajustePct: 10, proximoReajuste: '2026-12-01' });
  ctx.__api.aplicarRenovacaoContrato(c2, { aplicarReajuste: false, valorNovo: 520 });
  assert.equal(c2.valor, 520);
  assert.equal(c2.historicoRenovacoes[0].reajustePct, 0);
  assert.equal(c2.proximoReajuste, '2026-12-01');
});

test('vencido há vários ciclos: base original mantém a data, base hoje recomeça', () => {
  const c = base({ proximoVenc: '2026-09-10', fimVigencia: '2026-09-10' });
  const ctx = montarContexto([c]);
  const original = ctx.__api.planoRenovacaoContrato(c, { base: 'original' });
  assert.equal(original.vencido, true);
  assert.equal(original.ciclosAtrasados, 4);
  assert.equal(original.para, '2026-10-10');
  const hoje = ctx.__api.planoRenovacaoContrato(c, { base: 'hoje' });
  assert.equal(hoje.para, '2027-01-10');
});

test('boleto do mês em lote não duplica e usa dia/valor do ciclo', () => {
  const a = base({ id: 'a' });
  const b = base({ id: 'b', clienteNome: 'Cliente Dois', cicloMeses: 3, diaVenc: 'ultimo', valor: 200 });
  const ctx = montarContexto([a, b], []);
  const r1 = ctx.__api.criarBoletoContratoMes(a);
  const r2 = ctx.__api.criarBoletoContratoMes(a);
  const r3 = ctx.__api.criarBoletoContratoMes(b);
  assert.equal(r1.criado, true);
  assert.equal(r1.boleto.vencimento, '2026-12-10');
  assert.equal(r1.boleto.valor, 500);
  assert.equal(r2.criado, false);
  assert.equal(r2.duplicado, true);
  assert.equal(r3.boleto.vencimento, '2026-12-31');
  assert.equal(r3.boleto.valor, 600);
  assert.equal(ctx.db.boletos.length, 2);
});

test('checklist do mês: boleto, recibo, pago e vencido', () => {
  const c = base();
  const boletos = [{ id: 'b1', contratoId: 'c1', valor: 500, vencimento: '2026-12-10', status: 'aberto' }];
  const ctx = montarContexto([c], boletos);
  let chk = ctx.__api.checklistCobrancaContrato(c, '2026-12');
  assert.equal(chk.boletoGerado, true);
  assert.equal(chk.vencido, true);
  assert.equal(chk.recibo, false);
  ctx.__api.registrarReciboContrato(c, '2026-12', 500);
  ctx.__api.registrarReciboContrato(c, '2026-12', 500);
  chk = ctx.__api.checklistCobrancaContrato(c, '2026-12');
  assert.equal(chk.recibo, true);
  assert.equal(c.recibosMes.length, 1);
  boletos[0].status = 'pago'; boletos[0].dataPagamento = '2026-12-14';
  chk = ctx.__api.checklistCobrancaContrato(c, '2026-12');
  assert.equal(chk.pago, true);
  assert.equal(chk.vencido, false);
});

test('resumo do mês: MRR, a receber, cobrado, recebido e inadimplente', () => {
  const a = base({ id: 'a', valor: 500 });
  const b = base({ id: 'b', valor: 300, proximoVenc: '2026-12-20', fimVigencia: '2026-12-20', diaVenc: 20 });
  const tri = base({ id: 't', valor: 200, cicloMeses: 3, proximoVenc: '2027-02-10', fimVigencia: '2027-02-10' });
  const pausado = base({ id: 'p', valor: 999, status: 'pausado' });
  const boletos = [
    { id: 'b1', contratoId: 'a', valor: 500, vencimento: '2026-12-10', status: 'pago', dataPagamento: '2026-12-12' },
    { id: 'b2', contratoId: 'b', valor: 300, vencimento: '2026-11-20', status: 'aberto' },
    { id: 'b3', contratoId: 'p', valor: 999, vencimento: '2026-12-01', status: 'aberto' }
  ];
  const ctx = montarContexto([a, b, tri, pausado], boletos);
  const r = ctx.__api.resumoContratosMes('2026-12', true);
  assert.equal(r.ativos, 3);
  assert.equal(r.mrr, 1000);
  assert.equal(r.anual, 12000);
  assert.equal(r.aReceberMes, 800, 'trimestral fora do mês não entra');
  assert.equal(r.cobradoMes, 500);
  assert.equal(r.recebidoMes, 500);
  assert.equal(r.inadimplente, 300);
  assert.equal(r.vencidos, 1);
  assert.equal(r.em30, 1);
  const semFinanceiro = ctx.__api.resumoContratosMes('2026-12', false);
  assert.equal(semFinanceiro.cobradoMes, null, 'usuário comum não vê valores de Faturamentos');
  assert.equal(semFinanceiro.inadimplente, null);
});

test('central de renovações única, sem duplicar vencidos; urgentes até 7 dias', () => {
  const vencido = base({ id: 'v', proximoVenc: '2026-12-01', fimVigencia: '2026-12-01' });
  const hojeC = base({ id: 'h', proximoVenc: '2026-12-15', fimVigencia: '2026-12-15' });
  const em20 = base({ id: 'd', proximoVenc: '2027-01-04', fimVigencia: '2027-01-04' });
  const longe = base({ id: 'l', proximoVenc: '2027-03-01', fimVigencia: '2027-03-01' });
  const ctx = montarContexto([vencido, hojeC, em20, longe]);
  const central = ctx.__api.centralRenovacoes(30);
  assert.equal(central.map(c => c.id).join(','), 'v,h,d');
  assert.equal(new Set(central.map(c => c.id)).size, central.length);
  assert.equal(ctx.__api.contratosUrgentes().map(c => c.id).join(','), 'v,h');
  assert.equal(ctx.__api.contratosVencendoEm(30).map(c => c.id).join(','), 'h,d', 'vencendo exclui vencidos');
});

test('interface: central, checklist, formulário completo e renovação com conferência', () => {
  assert.ok(app.includes('Central de renovações'));
  assert.ok(app.includes('Checklist de cobrança do mês'));
  assert.ok(app.includes('data-renov-check') && app.includes('data-cob-check'));
  assert.ok(app.includes('btnRenovSelecionados') && app.includes('btnCobBoletos'));
  assert.ok(app.includes('formRenovarContratos([id])'), 'renovar abre conferência, não renova cego');
  assert.ok(app.includes('Renovar a partir de') && app.includes('Data original'));
  assert.ok(app.includes('historicoContratoModal'));
  for (const campo of ['name="cicloMeses"', 'name="diaVenc"', 'name="fimVigencia"', 'name="reajustePct"',
    'name="proximoReajuste"', 'name="formaPagamento"', 'name="renovacaoAutomatica"'])
    assert.ok(app.includes(campo), `formulário tem ${campo}`);
  assert.ok(app.includes("admin?stat('Já cobrado (boletos)'"), 'financeiro do mês só admin');
  assert.ok(app.includes('contratosUrgentes().length'), 'pill do menu usa urgentes');
  assert.ok(css.includes('.cont-check'));
  assert.ok(sw.includes('suportmax-crm-v136'));
});
