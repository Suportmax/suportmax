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

function extrair(nome) {
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}

test('período rápido dos relatórios calcula datas certas', () => {
  const ctx = {};
  runInNewContext(extrair('relPeriodoRapido') + '\nthis.f = relPeriodoRapido;', ctx);
  const f = ctx.f;
  assert.deepEqual({ ...f('este-mes', '2026-12-17') }, { ini: '2026-12-01', fim: '2026-12-17' });
  assert.deepEqual({ ...f('mes-passado', '2026-12-17') }, { ini: '2026-11-01', fim: '2026-11-30' });
  assert.deepEqual({ ...f('mes-passado', '2027-01-10') }, { ini: '2026-12-01', fim: '2026-12-31' });
  assert.deepEqual({ ...f('30d', '2026-12-17') }, { ini: '2026-11-18', fim: '2026-12-17' });
  assert.deepEqual({ ...f('90d', '2026-12-17') }, { ini: '2026-09-19', fim: '2026-12-17' });
  assert.deepEqual({ ...f('ano', '2026-12-17') }, { ini: '2026-01-01', fim: '2026-12-17' });
  assert.deepEqual({ ...f('tudo', '2026-12-17') }, { ini: '', fim: '' });
});

test('relatórios mobile: chips, seções recolhíveis, KPI clicável, barra tocável', () => {
  for (const trecho of ['data-rel-periodo', 'rel-chips', 'relSecao(', 'data-rel-secao',
    'data-rel-ir', 'data-rel-bar', 'rel-os-cards', 'Limpar filtros', 'inputmode="decimal"']) {
    assert.ok(app.includes(trecho), `faltou ${trecho}`);
  }
  assert.ok(!app.includes('data-act="rel-aplicar"'), 'filtro aplica na hora, sem botão Aplicar');
  assert.match(app, /el\.onchange = aplicar/);
  assert.match(css, /@media\(max-width:700px\)\{[\s\S]*\.rel-chip\{[^}]*min-height:46px/);
  assert.match(css, /\.rel-filtros input,\.rel-filtros select\{font-size:16px;min-height:46px/);
  assert.match(css, /\.rel-secao:not\(\.aberta\) \.rel-secao-corpo\{display:none\}/);
  assert.match(css, /\.rel-os-tabela\{display:none\}/);
  assert.match(css, /\.rel-chart\{[^}]*overflow-x:visible/);
  assert.match(css, /@media print\{[\s\S]*\.rel-secao \.rel-secao-corpo\{display:block !important\}/);
});

test('relatórios: valores financeiros só para admin', () => {
  const html = extrair('htmlRelatorios');
  assert.match(html, /const admin = souAdmin\(\)/);
  assert.match(html, /admin\?statRel\('Faturamento aprovado'/);
  assert.match(html, /admin\?relSecao\('rel-sec-lucro'/);
  assert.match(html, /admin\?relSecao\('rel-sec-meta'/);
  assert.match(html, /admin\?`<div class="rel-acoes">/);
  assert.match(extrair('imprimirRelatorio'), /if\(!souAdmin\(\)\)/);
  assert.match(extrair('exportarRelatorioCSV'), /if\(!souAdmin\(\)\)/);
});

test('cache v110', () => {
  assert.ok(sw.includes('suportmax-crm-v133'));
});
