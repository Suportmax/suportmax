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

function extrair(nome) {
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}
function contexto(extra = {}) {
  const hoje = new Date(); const iso = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const ctx = {
    esc: (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),
    brl: (v) => 'R$ ' + (Number(v)||0).toFixed(2).replace('.', ','),
    fmtData: (s) => s ? s.split('-').reverse().join('/') : '—',
    hojeISO: () => iso(hoje),
    diasAte: (s) => { if (!s) return null;
      const a = new Date(iso(hoje)+'T12:00:00'), b = new Date(s+'T12:00:00');
      return Math.round((b-a)/86400000); },
    semAcento: (s) => String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase(),
    soDig: (s) => String(s||'').replace(/\D/g,''),
    rotuloVinculoBoleto: () => '',
    db: { boletos: [], clientes: [] },
    ...extra,
  };
  ctx.globalThis = ctx;
  return ctx;
}
const desloca = (dias) => { const d = new Date(); d.setDate(d.getDate()+dias);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

test('faturamentos continua admin-only em todos os pontos', () => {
  assert.ok(app.includes("const VIEWS_ADMIN = ['dados','catalogo','faturamentos','estoque']"));
  for (const fn of ['htmlFaturamentos','ligarFaturamentos','formBoleto','formPagarBoleto','cancelarBoleto','excluirBoleto','copiarLinhaBoleto','cobrarBoletoZap','exportarBoletosCSV'])
    assert.ok(extrair(fn).includes('souAdmin()'), `${fn} confere admin`);
});

test('resumo, grupos e filtro usam a mesma fonte (resumoBoletos/grupoBoleto)', () => {
  const ctx = contexto();
  const bols = [
    {id:'1', cliente:'A', valor:100, vencimento:desloca(-3), status:'aberto'},
    {id:'2', cliente:'B', valor:200, vencimento:desloca(0), status:'aberto'},
    {id:'3', cliente:'C', valor:300, vencimento:desloca(5), status:'aberto'},
    {id:'4', cliente:'D', valor:400, vencimento:desloca(40), status:'aberto'},
    {id:'5', cliente:'E', valor:500, vencimento:desloca(-10), status:'pago', dataPagamento:desloca(0)},
    {id:'6', cliente:'F', valor:600, vencimento:desloca(-1), status:'cancelado'},
  ];
  ctx.db.boletos = bols;
  runInNewContext(['listaBoletos','statusBoleto','grupoBoleto','somaBoletos','resumoBoletos'].map(extrair).join('\n')
    + '\nglobalThis.__r = resumoBoletos(); globalThis.__g = ' + JSON.stringify(bols.map(b=>b.id)) + '.map(id=>grupoBoleto(db.boletos.find(b=>b.id===id)));', ctx);
  assert.deepEqual([...ctx.__g], ['vencido','hoje','proximos7','futuros','pago','cancelado']);
  assert.equal(ctx.__r.vencidos.valor, 100); assert.equal(ctx.__r.hoje.qtd, 1);
  assert.equal(ctx.__r.proximos7.valor, 300); assert.equal(ctx.__r.abertos.valor, 1000);
  assert.equal(ctx.__r.pagosMes.valor, 500);
  assert.ok(app.includes('data-bol-filtro'), 'resumo clicável filtra');
});

test('busca sem acento e por dígitos; filtros hoje/7 dias/cliente; ordenação', () => {
  const ctx = contexto();
  ctx.db.boletos = [
    {id:'1', cliente:'Condomínio Alphaville', descricao:'Monitoramento', valor:900, vencimento:desloca(-2), status:'aberto', nossoNumero:'12345678', linhaDigitavel:'00190.00009 01234.567008 91234.567008 1 10000000090000'},
    {id:'2', cliente:'Loja Central', descricao:'CFTV', valor:300, vencimento:desloca(3), status:'aberto', nossoNumero:'999'},
    {id:'3', cliente:'Loja Central', descricao:'Rede', valor:700, vencimento:desloca(0), status:'aberto'},
  ];
  const codigo = ['listaBoletos','statusBoleto','grupoBoleto','ordenarBoletos','listaBoletosFiltrada'].map(extrair).join('\n');
  const rodar = (filtro) => { const c = contexto(); c.db = ctx.db; c.filtroBol = filtro;
    runInNewContext(codigo + '\nglobalThis.__l = listaBoletosFiltrada().map(b=>b.id);', c); return [...c.__l]; };
  const base = {busca:'', status:'todos', mes:'', cliente:'', ordem:'urgencia'};
  assert.deepEqual(rodar({...base, busca:'condominio'}), ['1'], 'sem acento');
  assert.deepEqual(rodar({...base, busca:'12345678'}), ['1'], 'por nosso número');
  assert.deepEqual(rodar({...base, busca:'0019000009'}), ['1'], 'por linha digitável');
  assert.deepEqual(rodar({...base, status:'hoje'}), ['3']);
  assert.deepEqual(rodar({...base, status:'proximos7'}), ['2']);
  assert.deepEqual(rodar({...base, cliente:'loja central'}), ['3','2'], 'cliente + urgência');
  assert.deepEqual(rodar({...base, ordem:'valor-desc'}), ['1','3','2']);
  assert.deepEqual(rodar(base), ['1','3','2'], 'urgência: vencido, hoje, próximos');
});

test('cards mobile e tabela desktop com ações em texto e grupos', () => {
  assert.ok(app.includes('id="cardsBol"') && app.includes('class="tabela-wrap bol-wrap"'));
  const card = extrair('cardBoletoHTML'), acoes = extrair('acoesBoletoHTML');
  for (const t of ['💬 Cobrar','💵 Pago','✏️ Editar','📋 Copiar linha','📨 Régua','⚡ Pix','🗑️ Excluir','⋯ Mais ações'])
    assert.ok(acoes.includes(t), `ação com texto: ${t}`);
  for (const act of ['bol-zap','bol-pagar','bol-editar','bol-copiar','bol-regua','bol-modelo','bol-pix','bol-cancelar','bol-excluir'])
    assert.ok(acoes.includes(`data-act="${act}"`), `data-act preservado: ${act}`);
  assert.ok(card.includes('bol-card-valor') && card.includes('seloBoleto(b)'));
  assert.ok(/@media\(max-width:760px\)\{[\s\S]*?\.bol-wrap\{display:none\}[\s\S]*?\.bol-cards\{display:flex/.test(css),
    'mobile: tabela some, cards aparecem');
  assert.ok(css.includes('.bol-card-acoes .bol-acao{min-height:46px'), 'alvo de toque >=46px');
  assert.ok(css.includes('.bol-stat-ativo') && css.includes('body.tema-escuro .bol-grupo-linha'), 'claro/escuro');
});

test('linha digitável: valida DV, formata, extrai valor/vencimento e aceita código de barras', () => {
  const ctx = contexto();
  runInNewContext(['dvMod10Bol','formatarLinhaDigitavel','codigoBarrasParaLinha','analisarLinhaDigitavel'].map(extrair).join('\n')
    + '\nglobalThis.__a = analisarLinhaDigitavel; globalThis.__cb = codigoBarrasParaLinha;', ctx);
  /* Monta uma linha válida: banco 001, vencimento fator do ciclo novo, R$ 350,00 */
  const venc = desloca(10);
  const fator = Math.round((Date.parse(venc+'T00:00:00Z') - Date.UTC(1997,9,7))/86400000) - 9000;
  const campoLivre = '1234567890123456789012345';
  const c1 = '0019' + campoLivre.slice(0,5), c2 = campoLivre.slice(5,15), c3 = campoLivre.slice(15,25);
  const dv = (s) => { let soma=0,p=2; for(let i=s.length-1;i>=0;i--){let v=Number(s[i])*p; if(v>9)v=Math.floor(v/10)+v%10; soma+=v; p=p===2?1:2;} return String((10-soma%10)%10); };
  const linha = c1+dv(c1)+c2+dv(c2)+c3+dv(c3)+'1'+String(fator).padStart(4,'0')+'0000035000';
  const a = ctx.__a(linha);
  assert.equal(a.ok, true); assert.equal(a.valor, 350); assert.equal(a.vencimento, venc);
  assert.ok(a.formatada.includes('.') && a.formatada.includes(' '), 'formatada em grupos');
  const barras = '0019' + '1' + String(fator).padStart(4,'0') + '0000035000' + campoLivre;
  assert.equal(ctx.__a(barras).digitos, linha, 'código de barras 44 vira linha digitável');
  const errada = linha.slice(0,9) + (linha[9]==='0'?'1':'0') + linha.slice(10);
  assert.equal(ctx.__a(errada).ok, false, 'DV errado é detectado');
  assert.equal(ctx.__a('123').ok, false, 'curta demais é detectada');
  assert.equal(ctx.__a('').ok, true, 'vazia é opcional');
});

test('cadastro em blocos, duplicidade, repetir mensal e vínculo preservado', () => {
  const form = extrair('formBoleto');
  for (const t of ['👤 Cliente','💰 Valor e vencimento','🧾 Dados do boleto (Inter)','📝 Observações',
      'bolBuscaCliente','inputmode="decimal"','data-bol-venc','bolRepetir','bolSalvarOutro','bolErro','bolLinhaInfo'])
    assert.ok(form.includes(t), `form tem ${t}`);
  assert.ok(!form.includes("contratoId:d.contratoId||''"), 'editar não apaga vínculo (bug antigo)');
  assert.ok(form.includes('duplicidadeBoleto(dados'), 'avisa duplicidade');
  assert.ok(form.includes('somarMesesISO(dados.vencimento,i)'), 'repetir mensal sem duplicar');
  const ctx = contexto();
  ctx.db.boletos = [{id:'x', cliente:'Loja Central', valor:300, vencimento:'2026-12-20', status:'aberto', nossoNumero:'555'}];
  runInNewContext(extrair('listaBoletos') + '\n' + extrair('duplicidadeBoleto') + extrair('somarMesesISO') + extrair('somarDiasISO')
    + `\nglobalThis.__d1 = duplicidadeBoleto({cliente:'outro', valor:1, vencimento:'2027-01-01', nossoNumero:'555'},'');
       globalThis.__d2 = duplicidadeBoleto({cliente:'LOJA CENTRAL', valor:300, vencimento:'2026-12-20', nossoNumero:''},'');
       globalThis.__d3 = duplicidadeBoleto({cliente:'Loja Central', valor:300, vencimento:'2026-12-20', nossoNumero:'555'},'x');
       globalThis.__m = somarMesesISO('2026-01-31',1);`, ctx);
  assert.ok(ctx.__d1 && ctx.__d2, 'duplicado por nosso número e por cliente+valor+vencimento');
  assert.equal(ctx.__d3, null, 'o próprio boleto não é duplicidade dele mesmo');
  assert.equal(ctx.__m, '2026-02-28', '31/01 + 1 mês cai no último dia de fevereiro');
});

test('cache v104 e importação/conciliação intactas', () => {
  assert.ok(sw.includes('suportmax-crm-v104'));
  for (const fn of ['importarBoletosInter','conciliarExtrato','exportarBoletosCSV','reguaCobrancaZap','mostrarPixBoleto'])
    assert.ok(app.includes(`function ${fn}`), `${fn} continua existindo`);
});

test('arquivamento de pagos: sai da lista, fica em Arquivados, desarquiva, nada apaga', () => {
  const ctx = contexto();
  ctx.db.boletos = [
    {id:'1', cliente:'Pago Antigo', valor:100, vencimento:desloca(-20), status:'pago', dataPagamento:desloca(0), arquivadoEm:'2026-12-17T10:00:00'},
    {id:'2', cliente:'Pago Novo', valor:200, vencimento:desloca(-5), status:'pago', dataPagamento:desloca(0)},
    {id:'3', cliente:'Aberto', valor:300, vencimento:desloca(3), status:'aberto'},
    {id:'4', cliente:'Cancelado Arq', valor:50, vencimento:desloca(-9), status:'cancelado', arquivadoEm:'2026-12-17T10:00:00'},
  ];
  const codigo = ['listaBoletos','boletoArquivado','statusBoleto','grupoBoleto','somaBoletos','resumoBoletos','ordenarBoletos','listaBoletosFiltrada'].map(extrair).join('\n');
  const rodar = (filtro, expr) => { const c = contexto(); c.db = ctx.db; c.filtroBol = filtro;
    runInNewContext(codigo + '\nglobalThis.__l = ' + expr + ';', c); return c.__l; };
  const base = {busca:'', status:'todos', mes:'', cliente:'', ordem:'urgencia', incluirArquivados:false};
  assert.deepEqual([...rodar(base, 'listaBoletosFiltrada().map(b=>b.id)')], ['3','2'], 'arquivados fora da lista principal');
  assert.deepEqual([...rodar({...base, status:'arquivados'}, 'listaBoletosFiltrada().map(b=>b.id)')].sort(), ['1','4'], 'filtro Arquivados');
  assert.deepEqual([...rodar({...base, status:'arquivados', busca:'pago antigo'}, 'listaBoletosFiltrada().map(b=>b.id)')], ['1'], 'busca acha arquivado no filtro');
  assert.deepEqual([...rodar({...base, status:'pago'}, 'listaBoletosFiltrada().map(b=>b.id)')], ['2'], 'pagos sem arquivados');
  const r = rodar(base, 'resumoBoletos()');
  assert.equal(r.pagosMes.valor, 300, 'pagos no mês conta arquivado (dinheiro entrou)');
  assert.equal(r.arquivados.qtd, 2); assert.equal(r.pagosArquivaveis.qtd, 1);
  assert.equal(r.abertos.valor, 300);
  for (const fn of ['arquivarBoleto','desarquivarBoleto','arquivarPagosBoletos'])
    assert.ok(extrair(fn).includes('souAdmin()'), `${fn} admin-only`);
  assert.ok(extrair('arquivarPagosBoletos').includes('confirm('), 'lote pede confirmação com qtd/total');
  assert.ok(extrair('arquivarBoleto').includes("['pago','cancelado']"), 'só pago/cancelado arquiva');
  assert.ok(extrair('desarquivarBoleto').includes('delete b.arquivadoEm'), 'desarquivar volta pra lista');
  const acoes = extrair('acoesBoletoHTML');
  for (const act of ['bol-arquivar','bol-desarquivar']) assert.ok(acoes.includes(`data-act="${act}"`), act);
  assert.ok(app.includes('data-act="bol-arquivar-pagos"') && app.includes('data-act="bol-ver-arquivados"'), 'botões no topo');
  assert.ok(app.includes("'arquivado_em'"), 'CSV leva coluna arquivado_em');
  assert.ok(extrair('formBoleto').includes("if(novo.status==='aberto') delete novo.arquivadoEm"), 'editar p/ aberto desarquiva');
});

test('X dos modais sempre fecha (ligarFecharModal em abrirModal/abrirModal2)', () => {
  assert.ok(extrair('abrirModal').includes('ligarFecharModal(modal, fecharModal)'), 'modal principal liga data-fechar');
  assert.ok(extrair('abrirModal2').includes('ligarFecharModal(modal2'), 'modal2 liga data-fechar');
  /* menuMensagens era o bug relatado: X sem ligação própria, agora coberto pelo global */
  assert.ok(extrair('menuMensagens').includes('data-fechar'), 'mensagens tem X');
  /* comportamento: ligarFecharModal atribui onclick que chama fechar */
  const ctx = contexto();
  let fechou = 0;
  const botoes = [{}, {}];
  const raiz = { querySelectorAll: (sel) => sel === '[data-fechar]' ? botoes : [] };
  ctx.raiz = raiz; ctx.fechar = () => { fechou++; };
  runInNewContext(extrair('ligarFecharModal') + '\nligarFecharModal(raiz, fechar);', ctx);
  botoes.forEach(b => { assert.equal(typeof b.onclick, 'function'); b.onclick(); });
  assert.equal(fechou, 2, 'X e Cancelar fecham');
  /* Esc e tocar fora continuam padrão do app */
  assert.ok(app.includes("if(e.key==='Escape')"), 'Esc fecha');
  assert.ok(app.includes('if(e.target===overlay) fecharModal()'), 'tocar fora fecha');
});
