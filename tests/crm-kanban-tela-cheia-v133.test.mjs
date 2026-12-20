import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const tela = app.slice(app.indexOf('function htmlTarefas()'), app.indexOf('function ligarTarefas()'));

test('cache v133', () => assert.ok(sw.includes('suportmax-crm-v136')));
test('botão Tela cheia na barra do quadro, para admin e compartilhado', () => {
  assert.ok(tela.includes('data-act="tarefa-tela-cheia"'));
  assert.ok(tela.includes('⛶ Tela cheia'));
  // fora do bloco só-admin (importar): botão aparece antes dele, sem condição
  assert.ok(tela.indexOf('tarefa-tela-cheia') < tela.indexOf('tarefa-importar'));
  assert.ok(app.includes("btn.dataset.act==='tarefa-tela-cheia'"));
});
test('entra com Fullscreen API + fallback webkit, sem depender dela (iOS)', () => {
  assert.ok(app.includes('function entrarTelaCheiaQuadro()'));
  assert.ok(app.includes("document.body.classList.add('quadro-tela-cheia')"));
  assert.ok(app.includes('el.requestFullscreen||el.webkitRequestFullscreen'));
  assert.ok(app.includes('document.exitFullscreen||document.webkitExitFullscreen'));
});
test('sai pelo botão, Esc e fullscreenchange; trocar de tela também sai', () => {
  assert.ok(app.includes('✕ Sair da tela cheia'));
  assert.ok(app.includes("addEventListener('fullscreenchange'"));
  assert.ok(app.includes("addEventListener('webkitfullscreenchange'"));
  assert.ok(app.includes("e.key==='Escape' && quadroTelaCheiaAtivo()"));
  assert.ok(app.includes("view!=='tarefas' && document.body.classList.contains('quadro-tela-cheia')"));
});
test('CSS expandido: esconde chrome/controles, quadro 100dvh, colunas com scroll interno, safe-area', () => {
  for (const sel of ['.topbar', '.sidebar', '.mobile-bottom-nav', '.tk-contadores', '.tarefa-topo', '.tk-toolbar'])
    assert.ok(css.includes(`body.quadro-tela-cheia ${sel}`), sel);
  assert.ok(css.includes('body.quadro-tela-cheia #quadroTarefas{position:fixed;inset:0'));
  assert.ok(css.includes('height:100dvh'));
  assert.ok(css.includes('env(safe-area-inset-top'));
  assert.ok(css.includes('env(safe-area-inset-bottom'));
  assert.ok(css.includes('body.quadro-tela-cheia .tc-lista{flex:1;min-height:0;overflow-y:auto'));
  assert.ok(css.includes('body.quadro-tela-cheia .btn-sair-tela-cheia{display:block;position:fixed'));
});
test('modal continua acima do quadro (editar/excluir funcionam em tela cheia)', () => {
  const zQuadro = Number(css.match(/body\.quadro-tela-cheia #quadroTarefas\{[^}]*z-index:(\d+)/)[1]);
  const zModal = Number(css.match(/\.overlay\{[^}]*z-index:(\d+)/)[1]);
  assert.ok(zModal > zQuadro, `${zModal} > ${zQuadro}`);
  assert.ok(tela.includes('data-mover-tarefa') || app.includes('data-mover-tarefa'));
});
