import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const bloco = css.slice(css.indexOf('v138: página que balança'));

test('cache v138', () => assert.ok(sw.includes('suportmax-crm-v140')));

test('Tarefas: filhos do topo encolhem e a fileira de ações rola contida', () => {
  assert.ok(bloco.includes('.tarefa-topo>*{min-width:0;max-width:100%}'));
  assert.ok(bloco.includes('.tk-acoes-topo{max-width:100%}'));
  assert.ok(bloco.includes('.tarefa-semana{flex-wrap:wrap;max-width:100%}'));
  // a rolagem contida da fileira continua existindo (botões acessíveis)
  assert.ok(css.includes('.tk-acoes-topo{display:flex;gap:7px;flex-wrap:nowrap;overflow-x:auto'));
});

test('linhas de lista (Contratos) cabem na largura do celular', () => {
  assert.ok(bloco.includes('.linha-lista .end{min-width:0;max-width:100%}'));
  assert.ok(bloco.includes('.linha-lista{flex-wrap:wrap}'));
  assert.ok(bloco.includes('.linha-lista .end{flex:1 1 100%;margin-left:0}'));
});

test('kanban não vaza a margem nem puxa a página de lado', () => {
  assert.ok(bloco.includes('.tarefas-quadro{margin-right:-11px;padding-right:11px}'));
  assert.ok(bloco.includes('scroll-snap-type:x proximity'));
  assert.ok(!bloco.includes('scroll-snap-type:x mandatory'));
});

test('altura estável no Safari: svh em vez de dvh no mobile', () => {
  assert.ok(bloco.includes('min-height:100svh'));
  assert.ok(bloco.includes('max-height:calc(100svh'));
  assert.ok(!bloco.includes(':100dvh') && !bloco.includes('calc(100dvh'));
});

test('sidebar fechada invisível e hover não desloca no toque', () => {
  assert.ok(bloco.includes('.sidebar{visibility:hidden'));
  assert.ok(bloco.includes('body.menu-aberto .sidebar{visibility:visible'));
  assert.ok(bloco.includes('@media(hover:none)'));
});

test('trava de zoom e sem botão flutuante novo', () => {
  assert.ok(css.includes('overflow-x:clip'));
  assert.ok(!bloco.includes('position:fixed'));
});
