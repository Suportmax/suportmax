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

const cliCompleto = (extra = {}) => ({
  id: 'c1', nome: 'Padaria Central', empresa: 'Padaria Central LTDA', telefone: '(71) 99999-0001',
  email: 'padaria@exemplo.com', cnpj: '11.222.333/0001-81', ie: '123456789', cep: '42738-875',
  endereco: 'Rua A', numero: '10', bairro: 'Centro', municipio: 'Lauro de Freitas', uf: 'BA',
  codMun: '2919207', status: 'fechado', origem: 'Indicação', tipoCliente: 'Loja', tags: ['CFTV'],
  criadoEm: '2026-12-02T10:00', contatos: [{ id: 'ct1', data: '2026-12-14T10:00', tipo: 'WhatsApp', resumo: 'ok' }],
  followup: null, ...extra
});

function montar(dbExtra = {}) {
  const ctx = {
    console,
    db: { clientes: [], orcamentos: [], ordens: [], contratos: [], contratosServico: [], boletos: [], tarefas: [], lancamentos: [], auditoria: [], ...dbExtra },
    __auditoria: []
  };
  const codigo = [
    "const STAGES=[{id:'novo'},{id:'visita'},{id:'orcamento'},{id:'negociando'},{id:'fechado'},{id:'perdido'}];",
    "const STAGE_APELIDOS={contato:'negociando',proposta:'orcamento'};",
    'function stageNormal(id){ return STAGE_APELIDOS[id]||id; }',
    "function hojeISO(){ return '2026-12-15'; }",
    'function agoraDT(){ return "2026-12-15T18:00"; }',
    'function diasAte(iso){ if(!iso) return null; const d=new Date(String(iso).slice(0,10)+"T12:00:00"); const h=new Date("2026-12-15T12:00:00"); return Math.round((d-h)/86400000); }',
    'function ultimoContato(c){ if(!c.contatos||!c.contatos.length) return null; return c.contatos.map(t=>t.data).sort().slice(-1)[0]; }',
    'function contratoAtivo(c){ return !!c && c.status==="ativo"; }',
    'function valorMensalContrato(c){ return Number(c.valor)||0; }',
    'function statusBoleto(b){ if(b.status==="pago") return "pago"; if(b.status==="cancelado") return "cancelado"; const d=diasAte(b.vencimento); if(d!=null&&d<0) return "vencido"; if(d===0) return "vence-hoje"; return "aberto"; }',
    'function totalOrc(o){ return Number(o.total)||0; }',
    'function orcAprovadoOuAguardandoPagamento(o){ return ["aprovado","aguardando_pagamento"].includes(o.status); }',
    'function pagoOrc(o){ return (o.pagamentos||[]).reduce((s,p)=>s+(Number(p.valor)||0),0); }',
    'function abertoOrc(o){ return Math.max(0,totalOrc(o)-pagoOrc(o)); }',
    'function totalOS(o){ return Number(o.total)||0; }',
    'function auditar(t,m){ __auditoria.push(m); }',
    trecho('/* CLIENTES-CORE-INICIO', '/* CLIENTES-CORE-FIM */'),
    `globalThis.__api={cpfValidoCli,cnpjValidoCli,tipoPessoaCliente,faltasNfeCliente,clienteProntoNfe,
      resumoClientes,clienteCombinaFiltro,duplicadosClientes,mesclarClientes,vinculosCliente,
      inadimplenciaCliente,semContato30Cliente,estadoFollowupCliente};`
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx;
}

test('validação CPF/CNPJ e tipo PF/PJ', () => {
  const { __api } = montar();
  assert.equal(__api.cpfValidoCli('529.982.247-25'), true);
  assert.equal(__api.cpfValidoCli('529.982.247-24'), false);
  assert.equal(__api.cnpjValidoCli('11.222.333/0001-81'), true);
  assert.equal(__api.cnpjValidoCli('11.222.333/0001-82'), false);
  assert.equal(__api.tipoPessoaCliente(cliCompleto()), 'PJ');
  assert.equal(__api.tipoPessoaCliente({ cpf: '529.982.247-25' }), 'PF');
  assert.equal(__api.tipoPessoaCliente({ empresa: 'Loja X' }), 'PJ');
  assert.equal(__api.tipoPessoaCliente({ nome: 'Sem doc' }), '');
});

test('selo NF-e: completo passa, incompleto lista o que falta', () => {
  const { __api } = montar();
  assert.equal(__api.clienteProntoNfe(cliCompleto()), true);
  assert.deepEqual([...__api.faltasNfeCliente(cliCompleto())], []);
  const faltas = __api.faltasNfeCliente({ nome: 'João', cpf: '123' });
  for (const f of ['CPF válido', 'endereço', 'número', 'bairro', 'município', 'UF', 'CEP', 'cód. IBGE do município'])
    assert.ok(faltas.includes(f), f);
  const pjSemIe = __api.faltasNfeCliente(cliCompleto({ ie: '' }));
  assert.ok(pjSemIe.includes('IE (ou ISENTO)'));
  assert.equal(__api.clienteProntoNfe(cliCompleto({ ie: 'ISENTO' })), true);
});

test('resumo: contagens, contrato, inadimplência só com financeiro, follow-up e sem contato', () => {
  const clientes = [
    cliCompleto(),
    cliCompleto({ id: 'c2', nome: 'Maria', cnpj: '', cpf: '529.982.247-25', empresa: '', status: 'novo',
      criadoEm: '2026-11-01T10:00', contatos: [], followup: { data: '2026-12-15' } }),
    cliCompleto({ id: 'c3', nome: 'Incompleto', cep: '', codMun: '', status: 'negociando',
      contatos: [{ id: 'x', data: '2026-10-01T10:00' }], followup: { data: '2026-12-10' } })
  ];
  const ctx = montar({ clientes,
    contratos: [{ id: 'k1', clienteId: 'c1', status: 'ativo', valor: 500 }],
    boletos: [{ id: 'b1', clienteId: 'c1', valor: 300, vencimento: '2026-12-01', status: 'aberto' }] });
  const r = ctx.__api.resumoClientes(true);
  assert.equal(r.total, 3);
  assert.equal(r.ativosFunil, 2);
  assert.equal(r.novosMes, 2);
  assert.equal(r.comContrato, 1);
  assert.equal(r.incompletosNfe, 1);
  assert.equal(r.inadimplentes, 1);
  assert.equal(r.valorInadimplente, 300);
  assert.equal(r.semContato30, 2);
  assert.equal(r.followupVencido, 1);
  assert.equal(r.followupHoje, 1);
  assert.equal(r.pf, 1); assert.equal(r.pj, 2);
  const semFin = ctx.__api.resumoClientes(false);
  assert.equal(semFin.inadimplentes, 0);
  assert.equal(semFin.valorInadimplente, 0);
  assert.equal(ctx.__api.inadimplenciaCliente(clientes[0], false).oculto, true);
});

test('filtros PF/PJ, cadastro, contrato, inadimplente, origem e busca por cidade/tag', () => {
  const clientes = [
    cliCompleto(),
    cliCompleto({ id: 'c2', nome: 'Maria Silva', cnpj: '', cpf: '529.982.247-25', empresa: '',
      municipio: 'Salvador', tags: ['residencial'], origem: 'Site' }),
    cliCompleto({ id: 'c3', nome: 'Sem CEP', cep: '', codMun: '' })
  ];
  const ctx = montar({ clientes,
    contratos: [{ id: 'k1', clienteId: 'c1', status: 'ativo', valor: 500 }],
    boletos: [{ id: 'b1', clienteId: 'c2', valor: 100, vencimento: '2026-12-01', status: 'aberto' }] });
  const f = (filtro, admin = true) => clientes.filter(c => ctx.__api.clienteCombinaFiltro(c, filtro, admin)).map(c => c.id);
  assert.deepEqual(f({ tipo: 'PF' }), ['c2']);
  assert.deepEqual(f({ cadastro: 'incompleto' }), ['c3']);
  assert.deepEqual(f({ contrato: 'com' }), ['c1']);
  assert.deepEqual(f({ situacao: 'inadimplente' }), ['c2']);
  assert.deepEqual(f({ situacao: 'inadimplente' }, false), []);
  assert.deepEqual(f({ origem: 'Site' }), ['c2']);
  assert.deepEqual(f({ busca: 'salvador' }), ['c2']);
  assert.deepEqual(f({ busca: 'cftv' }), ['c1', 'c3']);
  assert.deepEqual(f({ busca: '999990001' }), ['c1', 'c2', 'c3']);
});

test('vínculos da ficha: totais aprovado/recebido/aberto e boletos', () => {
  const ctx = montar({ clientes: [cliCompleto()],
    orcamentos: [
      { id: 'o1', clienteId: 'c1', status: 'aprovado', total: 1000, pagamentos: [{ valor: 400 }] },
      { id: 'o2', clienteId: 'c1', status: 'rascunho', total: 500, pagamentos: [] }],
    ordens: [{ id: 'os1', clienteId: 'c1', total: 200 }],
    contratos: [{ id: 'k1', clienteId: 'c1', status: 'ativo', valor: 500 }],
    boletos: [
      { id: 'b1', clienteId: 'c1', valor: 300, vencimento: '2026-12-01', status: 'aberto' },
      { id: 'b2', clienteId: 'c1', valor: 250, vencimento: '2026-12-20', status: 'pago' }] });
  const v = ctx.__api.vinculosCliente('c1');
  assert.equal(v.aprovado, 1000);
  assert.equal(v.recebido, 400);
  assert.equal(v.emAberto, 600);
  assert.equal(v.mensalContratos, 500);
  assert.equal(v.boletoVencido, 300);
  assert.equal(v.boletoPago, 250);
  assert.equal(v.ordens.length, 1);
});

test('duplicados por documento/telefone/nome e mescla reapontando vínculos', () => {
  const a = cliCompleto({ id: 'a', nome: 'Padaria Central', telefone: '(71) 99999-0001', notas: 'nota A' });
  const b = cliCompleto({ id: 'b', nome: 'Padaria Central LTDA', telefone: '71999990001', email: '',
    endereco: '', tags: ['VIP'], notas: 'nota B',
    contatos: [{ id: 'ct2', data: '2026-12-10T10:00', tipo: 'Ligação', resumo: 'oi' }] });
  const outro = cliCompleto({ id: 'z', nome: 'Mercado Bom Preço', cnpj: '', cpf: '529.982.247-25',
    telefone: '(71) 98888-7777', email: 'outro@exemplo.com' });
  const ctx = montar({ clientes: [a, b, outro],
    orcamentos: [{ id: 'o1', clienteId: 'b', status: 'aprovado', total: 100 }],
    ordens: [{ id: 'os1', clienteId: 'b', total: 50 }],
    contratos: [{ id: 'k1', clienteId: 'b', status: 'ativo', valor: 500 }],
    boletos: [{ id: 'bl1', clienteId: 'b', valor: 500, vencimento: '2026-12-20', status: 'aberto' }] });
  const pares = ctx.__api.duplicadosClientes();
  assert.equal(pares.length, 1);
  assert.ok(pares[0].motivos.includes('mesmo CPF/CNPJ'));
  assert.ok(pares[0].motivos.includes('mesmo telefone'));
  const r = ctx.__api.mesclarClientes('a', 'b');
  assert.equal(r.ok, true);
  assert.equal(r.reapontados, 4);
  assert.equal(ctx.db.clientes.length, 2);
  const mantido = ctx.db.clientes.find(c => c.id === 'a');
  assert.equal(mantido.contatos.length, 2);
  assert.ok(mantido.tags.includes('CFTV') && mantido.tags.includes('VIP'));
  assert.ok(mantido.notas.includes('nota A') && mantido.notas.includes('nota B'));
  assert.equal(ctx.db.orcamentos[0].clienteId, 'a');
  assert.equal(ctx.db.boletos[0].clienteId, 'a');
  assert.equal(ctx.__api.duplicadosClientes().length, 0);
  assert.equal(ctx.__api.mesclarClientes('a', 'a').ok, false);
});

test('UI: resumo, filtros, cards, ficha, conferência, duplicados, ações rápidas e cache v96', () => {
  for (const trechoUI of ['Conferência NF-e', 'Duplicados', 'fTipoCli', 'fCadastroCli', 'fContratoCli',
    'fSituacaoCli', 'fOrigemCli', 'cardsClientes', 'tabela-clientes', 'function fichaCliente',
    'function conferenciaClientesNfe', 'function duplicadosClientesModal', 'salvarBackupInterno(\'Antes de mesclar cliente duplicado\')',
    "data-act=\"cli-ficha\"", "data-act=\"cli-orc\"", "data-act=\"cli-os\"", "data-act=\"cli-contrato\"",
    'function formOrcamento(id, clientePreId)', 'function formOrdem(id, clientePreId)',
    'function formContrato(id, clientePreId)', 'name="tipoCliente"', 'name="tags"', 'name="aniversario"',
    'Cadastro incompleto para NF-e'])
    assert.ok(app.includes(trechoUI), trechoUI);
  assert.ok(css.includes('.cli-cards'));
  assert.ok(css.includes('.tabela-clientes{display:none}'));
  assert.ok(sw.includes('suportmax-crm-v119'));
});
