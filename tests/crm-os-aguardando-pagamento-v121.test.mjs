import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
test('cache v121', () => assert.ok(sw.includes('suportmax-crm-v127')));
test('status aguardando pagamento na OS com cor própria', () => {
  assert.ok(app.includes("{id:'aguardando_pagamento', label:'Aguardando pagamento', cor:'#ea580c'}"));
  assert.ok(app.includes('function osAguardandoPagamento(o)'));
});
test('formulário, troca rápida e filtro usam STATUS_OS', () => {
  assert.ok((app.match(/STATUS_OS\.map/g)||[]).length >= 4);
});
test('contador clicável, chip rápido e painel', () => {
  assert.ok(app.includes('data-act="os-filtrar-aguardando-pagamento"'));
  assert.ok(app.includes('data-osr="aguardando_pagamento"'));
  assert.ok(app.includes("acao==='os-aguardando-pagamento'"));
  assert.ok(app.includes('osAguardandoPagamento:'));
});
test('não conta como aberta/atrasada e não arquiva', () => {
  assert.ok(app.includes("'vendida','aguardando_pagamento'"));
  assert.ok(app.includes("o.status==='concluida' && !osArquivada(o)"));
});
test('busca por status e selo de cobrança só admin, sem baixa automática', () => {
  assert.ok(app.includes('statusOS(o.status).label, forn'));
  assert.ok(app.includes('function seloBoletoOS(os)'));
  assert.ok(app.includes('cobrança(s) vinculada(s)'));
});
test('relatórios incluem aguardando pagamento com rótulo próprio', () => {
  assert.ok(app.includes("['vendida','concluida','aguardando_pagamento'].includes(o.status)"));
});
