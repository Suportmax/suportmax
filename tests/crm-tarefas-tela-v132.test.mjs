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
const tela = app.slice(app.indexOf('function htmlTarefas()'), app.indexOf('function ligarTarefas()'));

test('cache v132', () => assert.ok(sw.includes('suportmax-crm-v134')));
test('sem duplicar Nova tarefa nem chip solto de locais', () => {
  assert.ok(!tela.includes('＋ Nova tarefa'));
  assert.ok(!tela.includes('tarefa-locais'));
  assert.ok(app.includes("btnNovo.textContent = '＋ Nova tarefa'"));
});
test('contadores compactos e ações em linha rolável uniforme', () => {
  assert.ok(tela.includes('tk-contadores'));
  assert.ok(!tela.includes('grid-stats'));
  assert.ok(tela.includes('tk-acoes-topo'));
  assert.ok(css.includes('.tk-acoes-topo .btn{flex:0 0 auto;min-height:38px'));
  for (const a of ['tarefa-todas','tarefa-arquivadas','tarefa-imprimir','data-t-sem="hoje"','buscaTarefa','fEstadoTarefa']) assert.ok(tela.includes(a), a);
});
test('header sólido e menu alinhado', () => {
  assert.ok(css.includes('.topbar{background:var(--painel)!important'));
  assert.ok(css.includes('.menu-mobile{align-self:center'));
});
test('kanban com snap e dica visual no mobile', () => {
  assert.ok(css.includes('scroll-snap-type:x mandatory'));
  assert.ok(css.includes('mask-image:linear-gradient'));
  assert.ok(css.includes('minmax(248px,84vw)'));
});
test('cartão: prioridade inline, alvos maiores, aria, excluir afastado', () => {
  const card = app.slice(app.indexOf('function itemTarefaHTML'), app.indexOf('function htmlTarefas()'));
  assert.ok(card.indexOf('tk-prioridade') > card.indexOf('tk-card-meta'));
  for (const l of ['Editar tarefa','Excluir tarefa','Arquivar cartão']) assert.ok(card.includes(`aria-label=`), l);
  assert.ok(css.includes('.tk-card-botoes .icon-btn{width:38px;height:38px'));
  assert.ok(css.includes('.tk-card-botoes .icon-btn.del{margin-left:10px}'));
  assert.ok(card.includes('data-mover-tarefa'));
});
test('badge sem arquivadas; bottom nav do compartilhado com Meu dia', () => {
  assert.ok(app.includes('!t.feito && !t.arquivada && t.data && diasAte(t.data)<=6'));
  assert.ok(html.includes('id="mobileNavHoje"'));
  assert.ok(app.includes("getElementById('mobileNavHoje')"));
  assert.ok(css.includes('body.somente-tarefas #mobileNavHoje{display:flex!important}'));
});
