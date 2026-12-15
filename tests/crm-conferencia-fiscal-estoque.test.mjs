import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const html = readFileSync(join(root, 'CRM-basico.html'), 'utf8');

function extrair(nome) {
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}
function trecho(inicio, fim) {
  const a = app.indexOf(inicio), b = app.indexOf(fim);
  assert.ok(a >= 0 && b > a, `trecho ${inicio}`);
  return app.slice(a, b);
}

function montarContexto(produtos) {
  const ctx = {
    console,
    db: { produtos },
    __backups: [], __auditoria: [], __salvou: 0,
    catalogoServicosPadrao: () => [{ nome: 'Instalação de câmeras' }],
    salvarBackupInterno: (rotulo) => ctx.__backups.push(rotulo),
    auditar: (tipo, msg) => ctx.__auditoria.push(msg),
    salvar: () => { ctx.__salvou++; },
    toast: () => {}, souAdmin: () => true
  };
  const codigo = [
    extrair('estoqueDe'), extrair('estoqueMinimoDe'), extrair('estoqueBaixo'), extrair('zerado'),
    'function uid(){ return "u"+Math.random().toString(36).slice(2,8); }',
    'function agoraDT(){ return "2026-12-15T18:00"; }',
    extrair('registrarHistoricoEstoque'),
    extrair('listaProdutos'), extrair('buscarProd'),
    extrair('semAcento'), extrair('soDig'), extrair('ncmValido'), extrair('ehServicoItem'),
    trecho('const REGRAS_NCM', 'function conferirFiscalEstoque'),
    'globalThis.__api = { sugerirNCM, sugerirCEST, cestValido, analiseFiscalProduto, resumoConferenciaFiscal, aplicarConferenciaFiscal, estoqueDe, estoqueMinimoDe, estoqueBaixo };'
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx;
}

test('menu Gestão não tem mais "Cadastrar produto", mas mantém importar e cadastro pelo Catálogo', () => {
  assert.ok(!html.includes('data-act="produto-novo"'));
  assert.ok(!html.includes('Cadastrar produto'));
  assert.ok(html.includes('data-act="produto-importar"'), 'Importar produtos (XML) continua');
  assert.ok(html.includes('data-view="catalogo"'), 'Catálogo continua no menu');
  assert.ok(app.includes('id="btnNovoItem"') && app.includes("formProduto(null)"), 'cadastro segue pelo Catálogo');
});

test('conferência sugere NCM/CEST/CFOP/CSOSN e não inventa CEST para não-ST', () => {
  const { __api } = montarContexto([]);
  const cam = __api.analiseFiscalProduto({ id: '1', nome: 'Câmera bullet CFTV 2MP', preco: 200, custo: 100 });
  assert.equal(cam.sugestao.ncm, '85258914');
  assert.equal(cam.sugestao.cest, '2110700');
  assert.equal(cam.sugestao.cfop, '5102');
  assert.equal(cam.sugestao.csosn, '102');
  assert.equal(cam.sugestao.origem, '0');
  assert.ok(cam.faltas.includes('NCM') && cam.faltas.includes('CEST'));

  const cabo = __api.analiseFiscalProduto({ id: '2', nome: 'Cabo de rede UTP cat6', preco: 3, custo: 1 });
  assert.equal(cabo.sugestao.ncm, '85444900');
  assert.equal(cabo.sugestao.cest, '', 'cabo sem ST conhecida fica sem CEST');
  assert.match(cabo.sugestao.cestDesc, /não ST/);
  assert.ok(!cabo.faltas.includes('CEST'));

  const nb = __api.analiseFiscalProduto({ id: '3', nome: 'Notebook 15 polegadas', preco: 3000, custo: 2200 });
  assert.equal(nb.sugestao.cest, '2102800');
  assert.equal(__api.sugerirCEST('99999999'), null);
});

test('itens duvidosos (kit CFTV, computador montado) vêm sinalizados', () => {
  const { __api } = montarContexto([]);
  assert.equal(__api.analiseFiscalProduto({ id: '1', nome: 'Kit CFTV 4 câmeras' }).duvidoso, true);
  assert.equal(__api.analiseFiscalProduto({ id: '2', nome: 'Computador montado gamer' }).duvidoso, true);
  assert.equal(__api.analiseFiscalProduto({ id: '3', nome: 'Switch 8 portas' }).duvidoso, false);
});

test('resumo conta completos, faltas, serviços à parte e valor em estoque', () => {
  const produtos = [
    { id: '1', nome: 'Câmera bullet', ncm: '85258914', cest: '2110700', cfop: '5102', csosn: '102', origem: '0', un: 'un', codigo: 'CAM1', custo: 100, preco: 200, estoque: 4, estoqueMinimo: 2 },
    { id: '2', nome: 'DVR 8 canais', custo: 0, preco: 0 },
    { id: '3', nome: 'Instalação de câmeras', un: 'serviço', preco: 300 },
    { id: '4', nome: 'Fonte 12V', custo: 20, preco: 45, estoque: 0, estoqueMin: 3 }
  ];
  const { __api } = montarContexto(produtos);
  const r = __api.resumoConferenciaFiscal();
  assert.equal(r.total, 3);
  assert.equal(r.servicos, 1);
  assert.equal(r.completos, 1);
  assert.equal(r.semNCM, 2);
  assert.equal(r.valorEstoque, 400);
  assert.equal(r.estoqueNaoDefinido, 1);
  assert.equal(r.zerados, 1);
  // estoqueMin antigo é lido como mínimo (unificação sem perder dado)
  assert.equal(__api.estoqueMinimoDe(produtos[3]), 3);
  assert.equal(__api.estoqueDe(produtos[1]), null, 'sem estoque definido é null, não zero');
});

test('aplicar só marcados, com backup antes, sem apagar nem mudar preço/custo não informados', () => {
  const produtos = [
    { id: '1', nome: 'Câmera bullet', custo: 100, preco: 200 },
    { id: '2', nome: 'Switch 8 portas', custo: 80, preco: 150 }
  ];
  const ctx = montarContexto(produtos);
  const res = ctx.__api.aplicarConferenciaFiscal([
    { id: '1', ncm: '85258914', cest: '2110700', cfop: '5102', csosn: '102', origem: '0', un: 'un', codigo: 'CAM1', estoque: '5', estoqueMinimo: '2', custo: '', preco: '' }
  ]);
  assert.equal(res.aplicados, 1);
  assert.equal(res.backup, true);
  assert.equal(ctx.__backups.length, 1);
  assert.equal(produtos[0].ncm, '85258914');
  assert.equal(produtos[0].estoque, 5);
  assert.equal(produtos[0].estoqueMin, 2, 'espelha mínimo no campo legado');
  assert.equal(produtos[0].custo, 100, 'custo não informado não muda');
  assert.equal(produtos[0].preco, 200);
  assert.equal(produtos[1].ncm, undefined, 'não marcado não muda');
  assert.equal(produtos.length, 2, 'nada apagado/duplicado');
  assert.ok(ctx.__auditoria.length === 1 && ctx.__salvou === 1);
});

test('aplicar recusa NCM/CEST com tamanho errado sem gravar', () => {
  const produtos = [{ id: '1', nome: 'Câmera bullet', custo: 100, preco: 200 }];
  const ctx = montarContexto(produtos);
  const res = ctx.__api.aplicarConferenciaFiscal([{ id: '1', ncm: '123', cest: '999' }]);
  assert.equal(res.aplicados, 0);
  assert.equal(res.erros.length, 2);
  assert.equal(ctx.__backups.length, 0);
  assert.equal(produtos[0].ncm, undefined);
});

test('CSV Sebrae de produtos leva NCM/CEST do cadastro', () => {
  assert.ok(app.includes("soDig(p.ncm)") && app.includes("soDig(p.cest)"), 'exportação usa os códigos gravados');
  const trechoCsv = app.slice(app.indexOf('function exportarSebrae'), app.indexOf('function exportarSebrae') + 6000);
  assert.match(trechoCsv, /'NCM'/);
  assert.match(trechoCsv, /'CEST'/);
});
