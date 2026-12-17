import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('cache v119', () => {
  assert.ok(sw.includes('suportmax-crm-v119'));
});

test('impressão isolada na raiz: documento na área => só ele sai no papel', () => {
  assert.match(css, /body:has\(> #areaImpressao:not\(:empty\)\) > \*:not\(#areaImpressao\)\{display:none !important\}/);
  assert.match(css, /body:has\(> #areaImpressao:not\(:empty\)\) #areaImpressao\{display:block !important\}/);
});

test('imprimirDoc não limpa em blur/focus/visibility (iOS monta a folha depois)', () => {
  const fn = app.slice(app.indexOf('function imprimirDoc(html){'), app.indexOf('/* Espelha o documento'));
  assert.ok(!fn.includes("addEventListener('blur'"), 'sem limpeza em blur');
  assert.ok(!fn.includes("addEventListener('focus'"), 'sem limpeza em focus');
  assert.ok(!fn.includes("addEventListener('visibilitychange'"), 'sem limpeza em visibilitychange');
  assert.match(fn, /addEventListener\('afterprint', limpar\)/);
  assert.match(fn, /setTimeout\(limpar, 180000\)/);
});

test('cupom e relatório também não limpam cedo (sem setTimeout de 1500)', () => {
  assert.ok(!app.includes('setTimeout(limpar, 1500)'));
});

test('fechar modal limpa área de impressão velha (Ctrl+P não imprime documento antigo)', () => {
  assert.match(app, /limparEspelho\(\); if\(!document\.body\.classList\.contains\('modo-publico'\)\)/);
});
