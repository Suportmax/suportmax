import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('contratos: resumo clicável filtra por vencimento/status', () => {
  for (const trecho of ['data-contr-filtro="ativo:vencidos"', 'data-contr-filtro="ativo:0"',
    'data-contr-filtro="ativo:7"', 'data-contr-filtro="pausado:todos"',
    "querySelectorAll('[data-contr-filtro]')"]) {
    assert.ok(app.includes(trecho), `faltou ${trecho}`);
  }
  assert.match(css, /\.stat\.clicavel\{cursor:pointer\}/);
  assert.match(css, /#buscaContrato[^}]*font-size:16px;min-height:46px/);
});

test('contratos: comum não vê valores financeiros', () => {
  assert.ok(app.includes("admin?stat('Receita mensal (MRR)'"));
  assert.ok(app.includes("admin?stat('A receber no mês'"));
  assert.ok(app.includes("${souAdmin()?`<div class=\"cc-valor\">"));
  assert.ok(sw.includes('suportmax-crm-v122'));
});

test('contratos: busca sem acento e por dígitos do telefone', () => {
  assert.match(app, /const q = semAcento\(filtroContrato\.busca/);
  assert.match(app, /qDig\.length>=4/);
});
