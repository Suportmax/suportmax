import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('cache v123', () => assert.ok(sw.includes('suportmax-crm-v139')));

test('fluxo de status completo mantendo os antigos', () => {
  for (const id of ['pendente','aprovada','comprando','comprada','recebida','cancelada'])
    assert.ok(app.includes(`{id:'${id}'`), id);
  assert.ok(app.includes('function mudarStatusReqCompra'));
  assert.ok(app.includes('data-req-status'));
});

test('resumo clicável, chips, busca sem acento e arquivadas', () => {
  assert.ok(app.includes('data-req-filtro'));
  assert.ok(app.includes('data-req-rapido'));
  assert.ok(app.includes("semAcento(filtroReqCompra.busca)"));
  assert.ok(app.includes('btnArquivarRecebidasReq'));
  assert.ok(app.includes('function arquivarRecebidasReqCompra'));
  assert.ok(app.includes('reqCompraArquivada(r)!==!!filtroReqCompra.arquivadas'));
});

test('itens com qtd/valor/total, fornecedor, OS, prioridade e prazo', () => {
  assert.ok(app.includes('function totalReqCompra'));
  assert.ok(app.includes('valorEstimado'));
  assert.ok(app.includes('name="fornecedorId"'));
  assert.ok(app.includes('name="osId"'));
  assert.ok(app.includes('name="prioridade"'));
  assert.ok(app.includes('name="prazo"'));
  assert.ok(app.includes('btnAddItemReq'));
  assert.ok(css.includes('.req-item-row'));
});

test('duplicar e aviso de duplicada em aberto', () => {
  assert.ok(app.includes('function duplicarReqCompra'));
  assert.ok(app.includes('function reqCompraDuplicada'));
  assert.ok(app.includes('em aberto'));
});

test('documento, impressão isolada e PDF WhatsApp pro fornecedor', () => {
  assert.ok(app.includes('function reqCompraDocHTML'));
  assert.ok(app.includes('REQUISIÇÃO DE COMPRA'));
  assert.ok(app.includes('espelharDoc(reqCompraDocHTML(r))'));
  assert.ok(app.includes('imprimirDoc(reqCompraDocHTML(r))'));
  assert.ok(app.includes('function gerarPdfReqCompra'));
  assert.ok(app.includes('function enviarPdfReqCompraZap'));
  assert.ok(app.includes('wa.me/'));
});

test('valores e estoque só admin; comum não vê custo', () => {
  assert.ok(app.includes('function reqCompraAdmin()'));
  assert.ok(app.includes("admin?'<th>Total estimado</th>':''"));
  assert.ok(app.includes('Entrada no estoque é só para administrador'));
});

test('entrada no estoque com confirmação, sem duplicar lançamento', () => {
  assert.ok(app.includes('function formEntradaEstoqueReqCompra'));
  assert.ok(app.includes("ajustarEstoqueProduto(p.id,'entrada'"));
  assert.ok(app.includes('estoqueLancadoEm'));
  assert.ok(app.includes('nada é automático'));
  assert.ok(app.includes('Confirmar entrada no estoque'));
});

test('sync compatível: normalizar sanitiza e seqREQ sem coluna nova', () => {
  assert.ok(app.includes('d.requisicoesCompra = soObjetos(d.requisicoesCompra)'));
  assert.ok(app.includes('seqREQ'));
  assert.ok(app.includes('function novoNumeroReqCompra'));
});

test('sem botão flutuante reintroduzido', () => {
  assert.ok(!app.includes('criarFabMobile'));
});
