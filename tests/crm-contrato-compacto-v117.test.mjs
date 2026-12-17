import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('cache v117', () => {
  assert.ok(sw.includes('suportmax-crm-v126'));
});

test('contrato compacto: cláusulas em parágrafos, sem linha em branco inteira', () => {
  assert.match(app, /function clausulasContratoHTML\(corpo\)/);
  assert.match(app, /split\(\/\\n\\s\*\\n\+\/\)/);
  assert.match(app, /ct-clausulas-titulo/);
  // interno e link público usam o mesmo renderizador e a classe ct-doc
  assert.equal((app.match(/\$\{[^}]*clausulasContratoHTML\((corpo|tx)\)/g) || []).length, 2);
  assert.match(app, /return `<div class="ct-doc">/);
  assert.match(app, /class="orc-doc ct-doc"/);
  // orçamento público não vira ct-doc
  const orcPub = app.slice(app.indexOf('function htmlOrcPublico'), app.indexOf('function htmlOrcPublico') + 600);
  assert.ok(!orcPub.includes('ct-doc'));
});

test('impressão do contrato enxuta mas legível (corpo >= 11px)', () => {
  const bloco = css.slice(css.lastIndexOf('v117: contrato compacto'));
  assert.match(bloco, /\.ct-doc \.ct-clausulas\{font-size:11\.2px;line-height:1\.32\}/);
  assert.match(bloco, /\.ct-doc \.doc-logo\{width:30mm/);
  assert.match(bloco, /\.ct-doc \.assinaturas\{margin-top:20px\}/);
  assert.match(bloco, /\.ct-doc \.emissor \.selo\{display:none\}/);
  assert.match(bloco, /break-inside:avoid/);
});

test('subtotal duplicado some; prazo/pagamento/garantia do link público numa caixa', () => {
  assert.match(app, /\(ctFrete\(c\)>0\|\|ctDescGeral\(c\)>0\)\?`<div class="tot-line"><span>Subtotal<\/span>/);
  assert.match(app, /obs ct-condicoes/);
  assert.ok(!app.includes('<div>Itens: ${(c.itens||[]).length}</div>'));
});
