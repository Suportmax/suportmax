import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const html = readFileSync(join(root, 'CRM-basico.html'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('cache v131', () => assert.ok(sw.includes('suportmax-crm-v136')));

test('somente tarefas: guarda de rota e pouso nas tarefas', () => {
  assert.ok(app.includes('function somenteTarefas(){ return tarefasCompartilhadasAtivo(); }'));
  assert.ok(app.includes("if(somenteTarefas() && view!=='tarefas') view='tarefas';"));
  assert.ok(app.includes("if(db.role !== 'admin' && ownerId) view = 'tarefas';"));
  assert.ok(app.includes("document.body.classList.toggle('somente-tarefas', somenteTarefas())"));
});

test('somente tarefas: nav/topbar/bottom escondem o resto, mantêm tarefas', () => {
  for (const trecho of [
    'body.somente-tarefas .nav-item:not([data-view="tarefas"])',
    'body.somente-tarefas .nav-label',
    'body.somente-tarefas .busca-global',
    'body.somente-tarefas #btnBackupTopo',
    'body.somente-tarefas #btnExportRapido',
    'body.somente-tarefas .mobile-bottom-nav-item:not(#mobileNavTarefas):not(#mobileNavMenu)',
    'body.somente-tarefas #mobileNavTarefas{display:flex}',
    '#mobileNavTarefas{display:none}'
  ]) assert.ok(css.includes(trecho), trecho);
  assert.ok(html.includes('id="mobileNavTarefas"'));
  assert.ok(html.includes('data-view="tarefas" aria-label="Tarefas da semana"'));
  /* Sair, Meu dia e tema continuam no HTML e fora das regras de esconder */
  for (const id of ['btnSair', 'btnHojeLateral', 'btnTema', 'btnHoje']) {
    assert.ok(html.includes(`id="${id}"`), id);
    assert.ok(!css.includes(`body.somente-tarefas #${id}`), id);
  }
});

test('Meu dia do compartilhado: só tarefas, sem visita/agenda', () => {
  assert.ok(app.includes('if(somenteTarefas()){ p.visitas=[]; p.fups=[]; p.total=p.tarefas.length; }'));
  assert.ok(app.includes("opt.linkAgenda && !somenteTarefas()"));
});

test('excluir tarefa: modal no app, sem confirm() nativo, salva (RPC p/ compartilhado)', () => {
  assert.ok(app.includes("else if(btn.dataset.act==='tarefa-excluir'){ confirmarExcluirTarefa(id); }"));
  assert.ok(!app.includes('confirm(`Excluir a tarefa'));
  const fn = app.match(/function confirmarExcluirTarefa\(id\)\{[\s\S]*?\n\}/);
  assert.ok(fn, 'confirmarExcluirTarefa existe');
  for (const trecho of ['abrirModal(', 'btnConfirmarExcluirTarefa', 'btn danger',
    'db.tarefas=listaTarefas().filter(x=>x.id!==id)', 'salvar();', 'fecharModal(); render();',
    "toast('Tarefa excluída.')"]) assert.ok(fn[0].includes(trecho), trecho);
  assert.ok(!fn[0].includes('confirm('), 'sem confirm nativo');
});

test('título da tarefa: maiúsculas preservam espaços (sem remoção no código)', () => {
  assert.ok(app.includes('el.value = v.toUpperCase()'));
  assert.ok(!/titulo[^\n]*replace\(\/\\s/.test(app), 'título não perde espaços');
});
