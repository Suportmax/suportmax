import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('cache v134 (barra) + v135', () => assert.ok(sw.includes('suportmax-crm-v140')));
test('barra inferior compacta: 40px de toque + 3px em cima/baixo + safe-area', () => {
  assert.ok(css.includes('padding:3px max(8px,env(safe-area-inset-left,0px))'));
  assert.ok(css.includes('calc(3px + env(safe-area-inset-bottom,0px))'));
  assert.ok(css.includes('min-height:40px;padding:2px'));
  assert.ok(css.includes('.mobile-nav-ico{font-size:17px'));
  assert.ok(!css.includes('min-height:48px;padding:4px 2px'));
});
test('respiro das telas acompanha a barra menor (62px, sem sobra)', () => {
  assert.ok(css.includes('.view{padding-bottom:calc(62px + env(safe-area-inset-bottom,0px))}'));
  assert.ok(!css.includes('padding-bottom:calc(88px'));
  assert.ok(css.includes('.main{padding-bottom:62px}'));
});
test('compartilhado continua só Tarefas + Meu dia + Mais', () => {
  assert.ok(css.includes('body.somente-tarefas .mobile-bottom-nav-item:not(#mobileNavTarefas):not(#mobileNavHoje):not(#mobileNavMenu)'));
});
