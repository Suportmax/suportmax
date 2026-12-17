import {test} from 'node:test'; import assert from 'node:assert';
import {readFileSync} from 'node:fs'; import {join,dirname} from 'node:path'; import {fileURLToPath} from 'node:url';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const css=readFileSync(join(root,'CRM-basico.css'),'utf8');
const sw=readFileSync(join(root,'sw.js'),'utf8');
test('cache v125',()=>assert.ok(sw.includes('suportmax-crm-v127')));
test('auditoria mobile: containers nao estouram a largura',()=>{
  assert.ok(css.includes('.app,.main,.view{min-width:0;max-width:100%}'));
  assert.ok(css.includes('.view img,.modal img{max-width:100%}'));
});
test('filhos flex encolhem abaixo do conteudo (min-width:0)',()=>{
  for(const sel of ['.contr-card .cc-top>*','.linha-lista>*','.prod-item>*','.registro-card-topo>*','.rel-secao-h>*'])
    assert.ok(css.includes(sel),sel);
});
test('nome/e-mail longo quebra em vez de empurrar a tela',()=>{
  assert.ok(css.includes('.contr-card .nm,.contr-card .mt'));
  assert.ok(css.includes('overflow-wrap:anywhere'));
  assert.ok(css.includes('.prod-item>div:first-child{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}'));
});
test('valor/status do cartao nao vaza nem encolhe',()=>{
  assert.ok(css.includes('.registro-card-topo .vl-total{flex:0 0 auto;white-space:nowrap}'));
  assert.ok(css.includes('.registro-card-topo>div:last-child{flex:0 0 auto}'));
  assert.ok(css.includes('.registro-card-topo>div:first-child{flex:1 1 auto}'));
});
test('trava de zoom v122 mantida e sem botao flutuante',()=>{
  assert.ok(css.includes('overflow-x:clip'));
  assert.ok(!css.includes('.fab-novo{')&&!css.includes('.fab-hoje{'));
});
