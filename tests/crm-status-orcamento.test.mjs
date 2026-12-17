import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');

function extrair(nome) {
  const umaLinha = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[^\\n]*\\}$`, 'm'));
  if (umaLinha) return umaLinha[0];
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome} no CRM-basico.js`);
  return match[0];
}
function extrairStatusOrc() {
  const match = app.match(/^const STATUS_ORC = \[[\s\S]*?^\];/m);
  assert.ok(match, 'Esperava STATUS_ORC no CRM-basico.js');
  return match[0];
}

function montarContexto() {
  const orcamentos = [
    { id: 'o1', numero: 'ORC-1', clienteId: 'c1', status: 'aprovado', itens: [], pagamentos: [] },
    { id: 'o2', numero: 'ORC-2', clienteId: 'c1', status: 'aguardando_pagamento', itens: [], pagamentos: [] },
    { id: 'o3', numero: 'ORC-3', clienteId: 'c1', status: 'enviado', itens: [], pagamentos: [] }
  ];
  const toasts = [];
  const ctx = {
    console,
    db: { orcamentos, ordens: [] },
    listaOrcamentos: () => orcamentos,
    totalOrc: (o) => ({ o1: 100, o2: 250, o3: 999 }[o.id] || 0),
    buscarOrc: (id) => orcamentos.find((o) => o.id === id) || null,
    osDeOrcamento: () => ({ numero: 'OS-EXISTENTE' }),
    confirm: () => false,
    toast: (msg, tipo) => toasts.push({ msg, tipo }),
    diasAte: () => -1,
    validadeInfo: () => ({ tipo: 'vencido', label: 'Vencido', dias: -1 })
  };
  ctx.__toasts = toasts;
  ctx.__orcamentos = orcamentos;
  const codigo = [
    extrairStatusOrc(),
    extrair('orcAprovadoOuAguardandoPagamento'),
    extrair('orcVendaFechada'),
    extrair('statusOrc'),
    extrair('badgeOrc'),
    extrair('pagamentosDe'),
    extrair('pagoOrc'),
    extrair('orcQuitado'),
    extrair('statusFin'),
    extrair('resumoOrcCliente'),
    extrair('podeMarcarNF'),
    extrair('acompanhamentoOrcPendente'),
    extrair('seloValidade'),
    extrair('converterOrcEmOS'),
    'globalThis.__api = { STATUS_ORC, orcAprovadoOuAguardandoPagamento, orcVendaFechada, statusOrc, badgeOrc, statusFin, resumoOrcCliente, podeMarcarNF, acompanhamentoOrcPendente, seloValidade, converterOrcEmOS };'
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx;
}

test('status: "Aguardando pagamento" existe logo após Aprovado, com badge próprio', () => {
  const { __api } = montarContexto();
  const ids = __api.STATUS_ORC.map((s) => s.id);
  assert.equal(ids.join(','), 'rascunho,enviado,aguardando,aprovado,aguardando_entrega,aguardando_pagamento,recusado');
  const st = __api.statusOrc('aguardando_pagamento');
  assert.equal(st.label, 'Aguardando pagamento');
  assert.ok(st.cor && st.cor !== __api.statusOrc('aprovado').cor);
  assert.match(__api.badgeOrc('aguardando_pagamento'), /Aguardando pagamento/);
  /* aparelho antigo (v86) sem o status novo: fallback existente não quebra */
  assert.equal(__api.statusOrc('status-que-nao-existe').id, 'rascunho');
});

test('status: aparece em filtro, lista desktop/mobile, formulário e relatórios', () => {
  const usos = app.match(/STATUS_ORC\.map/g) || [];
  assert.ok(usos.length >= 5, `STATUS_ORC.map deveria alimentar filtro/listas/formulário/relatórios, achei ${usos.length}`);
  assert.match(app, /data-act="orc-status"/);
  assert.match(app, /mobile-record-status/);
  /* importação/normalização aceita o novo status por consultar STATUS_ORC */
  assert.match(app, /status: STATUS_ORC\.some\(s=>s\.id===o\.status\)\?o\.status:'rascunho'/);
});

test('status: aguardando pagamento conta como aprovado/venda fechada nos totais', () => {
  const { __api, __orcamentos } = montarContexto();
  const [, agPgto, enviado] = __orcamentos;
  assert.equal(__api.orcAprovadoOuAguardandoPagamento(agPgto), true);
  assert.equal(__api.orcVendaFechada(agPgto), true);
  assert.equal(__api.orcAprovadoOuAguardandoPagamento(enviado), false);
  /* soma de aprovados do cliente inclui aprovado (100) + aguardando pagamento (250), não o enviado */
  assert.equal(__api.resumoOrcCliente('c1').aprov, 350);
  /* financeiro: entra em contas a receber (aberto), não fica "na" */
  assert.equal(__api.statusFin(agPgto), 'aberto');
  assert.equal(__api.statusFin(enviado), 'na');
});

test('status: gerar OS e marcar NF liberados; follow-up de aprovação não persegue', () => {
  const ctx = montarContexto();
  const { __api, __orcamentos, __toasts } = ctx;
  const agPgto = __orcamentos[1];
  assert.equal(__api.podeMarcarNF(agPgto), true);
  /* converter: passa da trava de status (para no confirm da OS existente, sem toast de erro) */
  __api.converterOrcEmOS('o2');
  assert.equal(__toasts.filter((t) => t.tipo === 'erro').length, 0);
  /* orçamento enviado continua barrado */
  __api.converterOrcEmOS('o3');
  assert.equal(__toasts.filter((t) => t.tipo === 'erro').length, 1);
  /* acompanhamento de aprovação vencido não aparece para aguardando pagamento */
  const comAcomp = { ...agPgto, acompanhamento: { proximoContato: '2026-12-01' } };
  assert.equal(__api.acompanhamentoOrcPendente(comAcomp), false);
  /* selo de validade some como no aprovado */
  assert.equal(__api.seloValidade(agPgto), '');
  /* XML NF-e (Emissor Sebrae PC/UniNFe) aceita o novo status */
  assert.match(app, /const okStatus = \['aprovado','aguardando_pagamento'/);
});
