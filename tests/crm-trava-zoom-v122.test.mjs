import {test} from 'node:test'; import assert from 'node:assert';
import {readFileSync} from 'node:fs'; import {join,dirname} from 'node:path'; import {fileURLToPath} from 'node:url';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const html=readFileSync(join(root,'CRM-basico.html'),'utf8');
const css=readFileSync(join(root,'CRM-basico.css'),'utf8');
const app=readFileSync(join(root,'CRM-basico.js'),'utf8');
const sw=readFileSync(join(root,'sw.js'),'utf8');
test('cache v122',()=>assert.ok(sw.includes('suportmax-crm-v138')));
test('viewport trava zoom de pinça',()=>assert.ok(html.includes('maximum-scale=1, user-scalable=no')));
test('css anti double-tap e sem rolagem horizontal',()=>{
  assert.ok(css.includes('touch-action:manipulation'));
  assert.ok(css.includes('overflow-x:clip'));
  assert.ok(css.includes('overscroll-behavior-x:none'));
});
test('inputs 16px no mobile evitam zoom automático iOS',()=>assert.ok(/@media\(max-width:900px\)\{\s*input,select,textarea\{font-size:16px\}/.test(css)));
test('gestos Safari e pinça bloqueados sem travar rolagem de um dedo',()=>{
  assert.ok(app.includes("'gesturestart','gesturechange','gestureend'"));
  assert.ok(app.includes('e.touches.length>1'));
});
