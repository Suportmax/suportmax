import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const html = readFileSync(join(root, 'CRM-basico.html'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
test('cache v120', () => assert.ok(sw.includes('suportmax-crm-v125')));
test('sem botões flutuantes + e agenda', () => {
  assert.ok(!app.includes('criarFabMobile'));
  assert.ok(!css.includes('.fab-novo') && !css.includes('.fab-hoje'));
  assert.ok(!html.includes('fab-novo') && !html.includes('fab-hoje'));
});
test('agenda e Meu dia continuam pelo menu', () => {
  assert.ok(html.includes('data-view="agenda"'));
  assert.ok(html.includes('btnHojeLateral'));
  assert.ok(app.includes('function abrirPlanoHoje()'));
});
test('rodapé do contrato em linhas próprias centradas', () => {
  assert.ok(app.includes('rodape-doc rodape-contrato'));
  assert.ok(app.includes('rodape-contrato-nome'));
  assert.ok(app.includes('rodape-contrato-emp'));
  assert.match(css, /\.rodape-contrato\{[^}]*text-align:center/);
});
