import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const js = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('cache v135', () => assert.ok(sw.includes('suportmax-crm-v135')));
test('topo desliza para fora só no celular, sem mexer no layout', () => {
  assert.ok(css.includes('.topbar.topo-oculto{transform:translateY(-110%)}'));
  assert.ok(css.includes('.topbar{transition:transform .28s ease;will-change:transform}'));
  const bloco = css.slice(css.indexOf('v135: topo que se esconde'));
  assert.ok(bloco.includes('@media(max-width:980px)'));
});
test('JS: esconde descendo, volta subindo e no topo da página', () => {
  assert.ok(js.includes('topoQueSeEscondeAoRolar'));
  assert.ok(js.includes("if(delta>10 && y>160) topo.classList.add('topo-oculto')"));
  assert.ok(js.includes('else if(delta<-10) mostrar()'));
  assert.ok(js.includes('y<90'));
  assert.ok(js.includes("{passive:true}"));
  assert.ok(js.includes('requestAnimationFrame(aoRolar)'));
});
test('JS: não esconde com modal, menu, tela cheia ou foco no topo', () => {
  assert.ok(js.includes("classList.contains('menu-aberto')"));
  assert.ok(js.includes("classList.contains('quadro-tela-cheia')"));
  assert.ok(js.includes("querySelector('.overlay.open')"));
  assert.ok(js.includes('topo.contains(document.activeElement)'));
});
test('barra inferior compacta da v134 continua', () => {
  assert.ok(css.includes('min-height:40px;padding:2px'));
});
