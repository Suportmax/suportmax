import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const html = readFileSync(join(root, 'CRM-basico.html'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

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

function montarContexto(produtos, fornecedores = []) {
  const ctx = {
    console,
    db: { produtos, fornecedores },
    __backups: [], __auditoria: [], __salvou: 0,
    catalogoServicosPadrao: () => [{ nome: 'Instalação de câmeras' }],
    salvarBackupInterno: (rotulo) => ctx.__backups.push(rotulo),
    auditar: (tipo, msg) => ctx.__auditoria.push(msg),
    salvar: () => { ctx.__salvou++; },
    toast: () => {}, souAdmin: () => true
  };
  const codigo = [
    'function uid(){ return "u"+Math.random().toString(36).slice(2,8); }',
    'function agoraDT(){ return "2026-12-15T18:00"; }',
    "let filtroEstoque = {busca:'', filtro:'todos', fornecedor:'', ordem:'nome'};",
    extrair('estoqueDe'), extrair('estoqueMinimoDe'), extrair('estoqueBaixo'), extrair('zerado'),
    extrair('registrarHistoricoEstoque'),
    extrair('listaProdutos'), extrair('buscarProd'),
    extrair('listaFornecedores'), extrair('buscarForn'),
    extrair('semAcento'), extrair('soDig'), extrair('ncmValido'), extrair('ehServicoItem'),
    trecho('const REGRAS_NCM', 'function conferirFiscalEstoque'),
    trecho('function listaEstoqueFiltrada', 'function htmlEstoque'),
    'globalThis.__api = { analiseFiscalProduto, resumoConferenciaFiscal, aplicarConferenciaFiscal, listaEstoqueFiltrada, atualizarProdutoEstoque, ajustarEstoqueProduto, gtinValido, setFiltro:(f)=>{ filtroEstoque = {...filtroEstoque, ...f}; } };'
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx;
}

const PRODUTOS = () => ([
  { id: '1', nome: 'Câmera bullet', ncm: '85258914', cest: '2110700', cfop: '5102', csosn: '102', origem: '0', un: 'un', codigo: 'CAM1', gtin: '7891000315507', custo: 100, preco: 200, estoque: 4, estoqueMinimo: 2, fornecedorId: 'f1' },
  { id: '2', nome: 'DVR 8 canais', custo: 300, preco: 550 },
  { id: '3', nome: 'Instalação de câmeras', un: 'serviço', preco: 300 },
  { id: '4', nome: 'Fonte 12V', custo: 20, preco: 45, estoque: 0, estoqueMin: 3 },
  { id: '5', nome: 'Kit CFTV 4 câmeras', custo: 900, preco: 1500, estoque: 1 }
]);

test('menu GESTÃO tem "Estoque completo" admin-only e não voltou "Cadastrar produto"', () => {
  const gestao = html.slice(html.indexOf('>GESTÃO<'), html.indexOf('>RELACIONAMENTO<'));
  assert.ok(gestao.includes('data-view="estoque"'), 'item Estoque completo dentro do Gestão');
  assert.ok(gestao.includes('Estoque completo'));
  assert.ok(/data-view="estoque" data-needs-admin/.test(gestao), 'item marcado admin');
  assert.ok(!html.includes('Cadastrar produto'), 'Cadastrar produto não voltou ao menu');
  assert.ok(gestao.includes('data-act="produto-importar"'), 'Importar produtos continua');
});

test('view estoque é admin-only em menu, navegação, render e permissões', () => {
  assert.ok(app.includes("const VIEWS_ADMIN = ['dados','catalogo','faturamentos','estoque','bi'];"));
  assert.ok(app.includes('VIEWS_ADMIN.includes(b.dataset.view)'), 'clique no menu bloqueia comum');
  assert.ok(app.includes('if(!souAdmin() && VIEWS_ADMIN.includes(view))'), 'render redireciona comum');
  assert.ok(app.includes('[data-view="estoque"]'), 'aplicarPermissoes oculta o item para comum');
  assert.ok(app.includes("estoque:['Estoque completo'"), 'título/subtítulo da view');
  assert.ok(app.includes("else if(view==='estoque'){ el.innerHTML = htmlEstoque(); ligarEstoque(); }"));
  assert.ok(app.includes("btnNovo.textContent = '＋ Novo produto'"), 'cadastro de produto dentro da tela');
});

test('resumo da tela: completos/incompletos, valor em estoque e de venda, serviço fora', () => {
  const { __api } = montarContexto(PRODUTOS());
  const r = __api.resumoConferenciaFiscal();
  assert.equal(r.total, 4, 'serviço não conta como produto');
  assert.equal(r.servicos, 1);
  assert.equal(r.completos, 1);
  assert.equal(r.incompletos, 3);
  assert.equal(r.valorEstoque, 4 * 100 + 0 + 1 * 900);
  assert.equal(r.valorVenda, 4 * 200 + 1 * 1500);
  assert.equal(r.estoqueNaoDefinido, 1);
  assert.equal(r.zerados, 1);
});

test('filtros e busca da tela (incompletos, baixo/zerado, não definido, fornecedor)', () => {
  const { __api } = montarContexto(PRODUTOS(), [{ id: 'f1', nome: 'Distribuidora X' }]);
  const nomes = () => __api.listaEstoqueFiltrada().map(a => a.produto.nome);
  assert.equal(nomes().length, 4, 'serviço fora da lista');
  __api.setFiltro({ filtro: 'incompletos' });
  assert.deepEqual(nomes().sort(), ['DVR 8 canais', 'Fonte 12V', 'Kit CFTV 4 câmeras'].sort());
  __api.setFiltro({ filtro: 'baixo' });
  assert.deepEqual(nomes(), ['Fonte 12V']);
  __api.setFiltro({ filtro: 'nao-definido' });
  assert.deepEqual(nomes(), ['DVR 8 canais']);
  __api.setFiltro({ filtro: 'todos', fornecedor: 'f1' });
  assert.deepEqual(nomes(), ['Câmera bullet']);
  __api.setFiltro({ fornecedor: '', busca: 'cam1' });
  assert.deepEqual(nomes(), ['Câmera bullet'], 'busca por código');
  __api.setFiltro({ busca: '', ordem: 'valorDesc' });
  assert.equal(nomes()[0], 'Kit CFTV 4 câmeras', 'maior valor em estoque primeiro');
});

test('edição inline valida fiscal/GTIN/números e salva sem apagar outros campos', () => {
  const produtos = PRODUTOS();
  const ctx = montarContexto(produtos);
  const api = ctx.__api;
  assert.equal(api.atualizarProdutoEstoque('2', 'ncm', '85219000').ok, true);
  assert.equal(produtos[1].ncm, '85219000');
  assert.equal(api.atualizarProdutoEstoque('2', 'ncm', '123').ok, false, 'NCM curto recusado');
  assert.equal(produtos[1].ncm, '85219000', 'valor inválido não grava');
  assert.equal(api.atualizarProdutoEstoque('2', 'cest', '123456').ok, false);
  assert.equal(api.atualizarProdutoEstoque('2', 'cest', '').ok, true, 'CEST vazio é válido (não ST)');
  assert.equal(api.atualizarProdutoEstoque('2', 'csosn', '999').ok, false);
  assert.equal(api.atualizarProdutoEstoque('2', 'csosn', '102').ok, true);
  assert.equal(api.atualizarProdutoEstoque('2', 'origem', '9').ok, false);
  assert.equal(api.atualizarProdutoEstoque('2', 'gtin', '7891000315508').ok, false, 'GTIN com DV errado recusado');
  assert.equal(api.atualizarProdutoEstoque('2', 'gtin', '7891000315507').ok, true);
  assert.equal(api.atualizarProdutoEstoque('2', 'custo', '-5').ok, false);
  assert.equal(api.atualizarProdutoEstoque('2', 'preco', '1.234,56').ok, true);
  assert.equal(produtos[1].preco, 1234.56);
  assert.equal(produtos[1].custo, 300, 'outros campos preservados');
  assert.ok(ctx.__salvou > 0 && ctx.__auditoria.length > 0, 'salva e audita');
});

test('estoque em branco é "não definido" (null), nunca zero silencioso', () => {
  const produtos = PRODUTOS();
  const { __api } = montarContexto(produtos);
  assert.equal(__api.atualizarProdutoEstoque('1', 'estoque', '').ok, true);
  assert.equal(produtos[0].estoque, null);
  assert.equal(__api.atualizarProdutoEstoque('1', 'estoque', '10.5').ok, true);
  assert.equal(produtos[0].estoque, 10.5, 'ponto decimal não vira milhar');
  assert.equal(produtos[0].historicoEstoque[0].tipo, 'ajuste', 'edição de estoque registra histórico');
});

test('ajuste entrada/saída/ajuste com motivo, histórico e travas', () => {
  const produtos = PRODUTOS();
  const { __api } = montarContexto(produtos);
  let r = __api.ajustarEstoqueProduto('2', 'entrada', '6', 'compra fornecedor');
  assert.equal(r.ok, true); assert.equal(r.depois, 6, 'entrada define estoque que era não definido');
  r = __api.ajustarEstoqueProduto('2', 'saida', '2', 'uso em serviço');
  assert.equal(r.depois, 4);
  r = __api.ajustarEstoqueProduto('2', 'saida', '99', '');
  assert.equal(r.ok, false, 'saída maior que o estoque é recusada');
  assert.equal(produtos[1].estoque, 4);
  r = __api.ajustarEstoqueProduto('2', 'ajuste', '3', 'contagem');
  assert.equal(r.depois, 3);
  const hist = produtos[1].historicoEstoque;
  assert.equal(hist.length, 3);
  assert.equal(hist[0].motivo, 'contagem');
  assert.equal(hist[2].de, null);
});

test('massa reaproveita conferência: backup, CEST não inventado, duvidoso sinalizado', () => {
  const produtos = [
    { id: '1', nome: 'Cabo de rede UTP cat6', custo: 1, preco: 3 },
    { id: '2', nome: 'Kit CFTV 4 câmeras', custo: 900, preco: 1500 }
  ];
  const ctx = montarContexto(produtos);
  const a1 = ctx.__api.analiseFiscalProduto(produtos[0]);
  assert.equal(a1.sugestao.cest, '', 'cabo sem ST conhecida fica sem CEST');
  assert.equal(ctx.__api.analiseFiscalProduto(produtos[1]).duvidoso, true, 'kit CFTV confirmar com contador');
  assert.equal(ctx.__api.analiseFiscalProduto({ id: '9', nome: 'DVR 8 canais para CFTV' }).sugestao.ncm, '85219000', 'DVR não cai na regra de câmera');
  const res = ctx.__api.aplicarConferenciaFiscal([
    { id: '1', ncm: a1.sugestao.ncm, cest: a1.sugestao.cest, cfop: '5102', csosn: '102', origem: '0', un: 'm', codigo: 'CABO6' }
  ]);
  assert.equal(res.aplicados, 1);
  assert.equal(res.backup, true);
  assert.equal(ctx.__backups.length, 1);
  assert.equal(produtos[0].ncm, '85444900');
  assert.equal(produtos[1].ncm, undefined, 'não marcado não muda');
  assert.equal(ctx.__api.analiseFiscalProduto(produtos[0]).completoFiscal, true, 'produto completado é reconhecido completo (XML/ficha/CSV)');
});

test('tela tem cadastro, importação, CSV Sebrae, massa e tabela contida no mobile', () => {
  for (const trecho of ['id="btnEstNovo"', 'id="btnEstImportarXml"', 'id="btnEstImportarExcel"',
    'data-act="sebrae-produtos"', 'id="btnEstAplicar"', 'id="btnEstConfiaveis"',
    'data-est-campo', 'data-est-ajuste', 'data-est-hist', 'data-est-edit', 'estoque-wrap']) {
    assert.ok(app.includes(trecho), `tela contém ${trecho}`);
  }
  assert.ok(css.includes('.estoque-wrap{overflow-x:auto'), 'rolagem horizontal contida');
  assert.ok(css.includes('@media(max-width:640px)') && css.includes('.estoque-input{font-size:16px'), 'input mobile sem zoom do iOS');
  assert.ok(app.includes("view='estoque'; render();"), 'botão do Catálogo aponta para a nova tela');
  assert.ok(sw.includes("suportmax-crm-v140"), 'cache v93');
});
