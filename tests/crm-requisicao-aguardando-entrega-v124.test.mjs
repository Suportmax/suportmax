import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('cache v124', () => assert.ok(sw.includes('suportmax-crm-v138')));

test('aguardando entrega é o rótulo, id comprada preservado (sync/dados antigos)', () => {
  assert.ok(app.includes("{id:'comprada',  label:'Aguardando entrega'"));
  assert.ok(!app.includes("label:'Comprada'"));
  assert.ok(app.includes("['pendente','aprovada','comprando','comprada']"));
});

test('aparece no resumo clicável, chip rápido, filtro e troca de status', () => {
  assert.ok(app.includes("statReq('Aguardando entrega'"));
  assert.ok(app.includes("['comprada','🚚 Aguardando entrega']"));
  assert.ok(app.includes('STATUS_REQ_COMPRA.map')); // filtro, form e troca rápida usam a mesma lista
  assert.ok(app.includes('data-req-status'));
});

test('busca acha por aguardando entrega e pelo termo antigo comprada', () => {
  assert.ok(app.includes("'comprada comprado aguardando entrega'"));
});

test('alerta de entrega atrasada/hoje e estoque só ao receber', () => {
  assert.ok(app.includes('🚚 entrega atrasada'));
  assert.ok(app.includes('🚚 entrega prevista hoje'));
  assert.ok(app.includes("if(r.status!=='recebida') return toast('Marque a requisição como Recebida"));
});

test('documento usa o rótulo novo via statusReqCompra', () => {
  assert.ok(app.includes('Status: ${esc(statusReqCompra(r.status).label)}'));
  assert.ok(app.includes('`Status: ${statusReqCompra(r.status).label}'));
});

test('OS: aguardando entrega manual, chip, contador clicável e painel', () => {
  assert.ok(app.includes("{id:'aguardando_entrega', label:'Aguardando entrega', cor:'#0d9488'},\n  {id:'aguardando_pagamento'"));
  assert.ok(app.includes('function osAguardandoEntrega'));
  assert.ok(app.includes("data-osr=\"aguardando_entrega\""));
  assert.ok(app.includes('os-filtrar-aguardando-entrega'));
  assert.ok(app.includes("alertaPainel('os-aguardando-entrega'"));
  assert.ok(app.includes("acao==='os-aguardando-entrega'"));
  // não arquiva: arquivável continua só concluída
  assert.ok(app.includes("o.status==='concluida' && !osArquivada(o)"));
});

test('orçamento aprovado separado para entrega conta como aprovado', () => {
  assert.ok(app.includes("['aprovado','aguardando_pagamento','aguardando_entrega'].includes(o.status)"));
  assert.ok(app.includes('function orcAguardandoEntrega'));
  assert.ok(app.includes('orc-filtrar-entrega'));
  assert.ok(app.includes("alertaPainel('orc-aguardando-entrega'"));
});
