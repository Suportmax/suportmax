import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');

function extrair(nome) {
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome} no CRM-basico.js`);
  return match[0];
}

function montarContexto() {
  const original = {
    id: 'o1', numero: 'ORC-2026-0007', clienteId: 'c1', clienteNome: 'Cliente Teste',
    data: '2026-12-01', validade: '2026-12-16', status: 'aguardando_pagamento',
    desconto: 10, descGeralTipo: '%', frete: 50, obs: 'Pagamento 50/50.',
    formaPagamento: 'Pix', prazo: '15 dias',
    itens: [
      { id: 'i1', produtoId: 'p1', desc: 'Câmera IP', qtd: 4, unit: 350, descItem: 5, descTipo: '%' },
      { id: 'i2', produtoId: '', desc: 'Instalação', qtd: 1, unit: 600, descItem: 0, descTipo: 'R$' }
    ],
    pagamentos: [{ id: 'pg1', valor: 500, data: '2026-12-05', forma: 'Pix' }],
    nf: { precisa: true, status: 'emitida', numero: '123', chave: 'x'.repeat(44) },
    assinatura: { nome: 'Cliente Teste', data: '2026-12-03', imagem: 'data:image/png;base64,AAA' },
    acompanhamento: { proximoContato: '2026-12-20', historico: [{ em: '2026-12-04', texto: 'liguei' }] },
    aguardandoAprovacaoCliente: true, aguardandoAprovacaoEm: '2026-12-02T10:00:00',
    arquivado: true, arquivadoEm: '2026-12-10T10:00:00', arquivadoMotivo: 'Serviço concluído', arquivadoOS: 'OS-9',
    criadoEm: '2026-12-01T09:00:00'
  };
  const orcamentos = [original];
  const eventos = { toasts: [], auditoria: [], abertos: [], salvou: 0, renders: 0 };
  let seq = 7; let uidN = 0;
  const ctx = {
    console,
    db: { orcamentos, seqOrc: 7 },
    listaOrcamentos: () => orcamentos,
    buscarOrc: (id) => orcamentos.find((o) => o.id === id) || null,
    itensDe: (o) => (Array.isArray(o && o.itens) ? o.itens : []),
    uid: () => 'uid' + (++uidN),
    agoraDT: () => '2026-12-15T21:40:00',
    hojeISO: () => '2026-12-15',
    novoNumeroOrc: () => 'ORC-2026-' + String(++seq).padStart(4, '0'),
    auditar: (acao, detalhe) => eventos.auditoria.push({ acao, detalhe }),
    salvar: () => { eventos.salvou++; },
    render: () => { eventos.renders++; },
    toast: (msg) => eventos.toasts.push(msg),
    formOrcamento: (id) => eventos.abertos.push(id)
  };
  const codigo = [extrair('montarCloneOrc'), extrair('clonarOrc'),
    'globalThis.__api = { montarCloneOrc, clonarOrc };'].join('\n');
  runInNewContext(codigo, ctx);
  return { api: ctx.__api, original, orcamentos, eventos };
}

test('clonagem: clone nasce rascunho, com número novo, data de hoje e validade recalculada', () => {
  const { api, original } = montarContexto();
  const clone = api.montarCloneOrc(original);
  assert.notEqual(clone.id, original.id);
  assert.equal(clone.numero, 'ORC-2026-0008');
  assert.equal(clone.data, '2026-12-15');
  assert.equal(clone.validade, '2026-12-30', '15 dias de validade contados de hoje');
  assert.equal(clone.status, 'rascunho');
  assert.equal(clone.clonadoDe, 'ORC-2026-0007');
});

test('clonagem: copia cliente, itens, valores, desconto, frete e condições', () => {
  const { api, original } = montarContexto();
  const clone = api.montarCloneOrc(original);
  assert.equal(clone.clienteId, 'c1');
  assert.equal(clone.desconto, 10);
  assert.equal(clone.descGeralTipo, '%');
  assert.equal(clone.frete, 50);
  assert.equal(clone.obs, 'Pagamento 50/50.');
  assert.equal(clone.formaPagamento, 'Pix');
  assert.equal(clone.itens.length, 2);
  assert.deepEqual(
    clone.itens.map(({ desc, qtd, unit, descItem, descTipo, produtoId }) => ({ desc, qtd, unit, descItem, descTipo, produtoId })),
    original.itens.map(({ desc, qtd, unit, descItem, descTipo, produtoId }) => ({ desc, qtd, unit, descItem, descTipo, produtoId })));
  assert.notEqual(clone.itens[0].id, 'i1', 'itens ganham ids novos');
});

test('clonagem: NÃO copia pagamentos, NF, assinatura, acompanhamento nem arquivamento', () => {
  const { api, original } = montarContexto();
  const clone = api.montarCloneOrc(original);
  assert.equal(clone.pagamentos.length, 0);
  assert.equal(clone.nf, undefined);
  assert.equal(clone.assinatura, undefined);
  assert.equal(clone.acompanhamento, undefined);
  assert.equal(clone.arquivado, false);
  assert.equal(clone.arquivadoOS, undefined);
  assert.equal(clone.aguardandoAprovacaoCliente, false);
  assert.equal(clone.aguardandoAprovacaoEm, undefined);
});

test('clonagem: original intacto e clone independente (editar clone não mexe no original)', () => {
  const { api, original } = montarContexto();
  const antes = JSON.stringify(original);
  const clone = api.montarCloneOrc(original);
  clone.itens[0].unit = 999;
  clone.obs = 'mudou';
  assert.equal(JSON.stringify(original), antes);
});

test('clonagem: clonarOrc salva, audita, avisa e abre o clone na edição', () => {
  const { api, orcamentos, eventos } = montarContexto();
  api.clonarOrc('o1');
  assert.equal(orcamentos.length, 2);
  const clone = orcamentos[0];
  assert.equal(clone.numero, 'ORC-2026-0008');
  assert.equal(clone.status, 'rascunho');
  assert.equal(eventos.salvou, 1);
  assert.equal(eventos.auditoria.length, 1);
  assert.match(eventos.auditoria[0].detalhe, /clonado do orçamento ORC-2026-0007/);
  assert.match(eventos.toasts[0], /ORC-2026-0008 clonado/);
  assert.deepEqual(eventos.abertos, [clone.id], 'abre o clone direto na edição');
});

test('clonagem: botões Clonar na lista desktop, no card mobile e na visualização', () => {
  assert.match(app, /title="Clonar orçamento"[^>]*data-act="orc-duplicar"/);
  assert.match(app, /data-act="orc-duplicar" data-id="\$\{esc\(id\)\}">⧉ Clonar<\/button>/); /* v139: id escapado */
  assert.match(app, /id="btnClonarOrc">⧉ Clonar<\/button>/);
  assert.match(app, /btnClonarOrc'\)\.onclick = \(\)=>\{ fecharModal\(\); clonarOrc\(o\.id\); \}/);
});
