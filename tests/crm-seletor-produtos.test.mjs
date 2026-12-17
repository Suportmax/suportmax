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

/* Extrai as funções puras de itens para testar sem navegador */
function extrair(nome) {
  const ini = app.indexOf(`function ${nome}(`);
  assert.ok(ini >= 0, `${nome} existe`);
  let i = app.indexOf('{', ini), prof = 0;
  for (; i < app.length; i++) {
    if (app[i] === '{') prof++;
    else if (app[i] === '}' && --prof === 0) return app.slice(ini, i + 1);
  }
  throw new Error(`fim de ${nome} não encontrado`);
}
const ctx = { uid: () => 'id-' + Math.random().toString(36).slice(2, 8) };
runInNewContext([
  extrair('novoItemOrc'),
  extrair('adicionarProdutoAosItens'),
  extrair('qtdProdutoNosItens'),
  'this.adicionar = adicionarProdutoAosItens; this.qtd = qtdProdutoNosItens; this.novo = novoItemOrc;'
].join('\n'), ctx);

const cam = { id: 'p1', nome: 'Câmera bullet 2MP', preco: 189.9 };
const dvr = { id: 'p2', nome: 'DVR 8 canais', preco: 549 };

test('adiciona vários produtos seguidos sem apagar os anteriores', () => {
  const itens = [ctx.novo()];
  ctx.adicionar(itens, cam);
  ctx.adicionar(itens, dvr);
  assert.equal(itens.length, 2);
  assert.equal(itens[0].desc, 'Câmera bullet 2MP');
  assert.equal(itens[1].desc, 'DVR 8 canais');
  assert.equal(itens[0].unit, 189.9);
});

test('produto repetido soma a quantidade, sem duplicar a linha', () => {
  const itens = [];
  ctx.adicionar(itens, cam);
  const r = ctx.adicionar(itens, cam);
  assert.equal(itens.length, 1);
  assert.equal(itens[0].qtd, 2);
  assert.equal(r.repetido, true);
  assert.equal(ctx.qtd(itens, 'p1'), 2);
  assert.equal(ctx.qtd(itens, 'p2'), 0);
});

test('aproveita a linha vazia e preserva valores digitados nas outras', () => {
  const editado = { id: 'a', produtoId: 'p9', desc: 'Serviço', qtd: 3, unit: 100, descItem: 10, descTipo: '%' };
  const itens = [editado, ctx.novo()];
  ctx.adicionar(itens, dvr);
  assert.equal(itens.length, 2);
  assert.equal(itens[0].qtd, 3);
  assert.equal(itens[0].unit, 100);
  assert.equal(itens[1].desc, 'DVR 8 canais');
});

test('seletor multi não fecha ao adicionar e mostra selo/resumo', () => {
  assert.match(app, /opts\.multi/);
  assert.match(app, /✓ no documento ×/);
  assert.match(app, /✓ Concluir/);
  assert.match(app, /continua aberto para adicionar o próximo/);
  assert.match(app, /id="btnAddItem"[^>]*>＋ Adicionar produtos/);
  assert.match(app, /id="btnAddItemOS"[^>]*>＋ Adicionar produtos/);
});

test('foco volta para o item/botão, não para o topo do formulário', () => {
  assert.match(app, /function fecharModal2\(focoRetorno\)/);
  assert.match(app, /focoRetorno:btn/);
  assert.match(app, /focoRetorno:btnP/);
  assert.match(app, /focoRetorno:document\.getElementById\('btnAddItem'\)/);
  assert.match(app, /focoRetorno:document\.getElementById\('btnAddItemOS'\)/);
});

test('novo produto sem linha alvo acrescenta, não sobrescreve o primeiro item', () => {
  assert.doesNotMatch(app, /linhaNovoProd \|\| tbody\.querySelector/);
  assert.doesNotMatch(app, /linhaNovoProdOS \|\| tbodyOS\.querySelector/);
  assert.match(app, /adicionarProdutoAosItens\(v\.itens, p\)/);
});

test('remover/adicionar lê os valores digitados antes de repintar', () => {
  assert.match(app, /tbody\.querySelectorAll\('tr\[data-item\]'\)\.forEach\(lerItem\);\n    const removido/);
  assert.match(app, /tbodyOS\.querySelectorAll\('tr\[data-item\]'\)\.forEach\(lerItemOS\); const removido/);
});

test('OS não foca mais campo inexistente ao adicionar item', () => {
  assert.doesNotMatch(app, /last\.querySelector\('\[data-campo="desc"\]'\)\.focus\(\)/);
});

test('celular: busca sem zoom do iOS, alvos grandes e cache novo', () => {
  assert.match(css, /\.picker-busca input\{font-size:16px\}/);
  assert.match(css, /\.pick-item\{min-height:56px\}/);
  assert.match(css, /\.picker-rodape \.btn\{min-height:46px\}/);
  assert.match(sw, /suportmax-crm-v111/);
});
