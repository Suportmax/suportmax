import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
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

function montarContexto(produtos, emissor = {}, nfe = {}) {
  const ctx = {
    console,
    db: { produtos, fornecedores: [], emissor, nfe },
    __backups: [], __auditoria: [], __salvou: 0,
    catalogoServicosPadrao: () => [{ nome: 'Instalação de câmeras' }],
    salvarBackupInterno: (rotulo) => ctx.__backups.push(rotulo),
    auditar: (tipo, msg) => ctx.__auditoria.push(msg),
    salvar: () => { ctx.__salvou++; },
    toast: () => {}, souAdmin: () => true
  };
  const codigo = [
    'function uid(){ return "u"+Math.random().toString(36).slice(2,8); }',
    'function agoraDT(){ return "2026-12-15T18:20"; }',
    "let filtroEstoque = {busca:'', filtro:'todos', fornecedor:'', ordem:'nome'};",
    extrair('estoqueDe'), extrair('estoqueMinimoDe'), extrair('estoqueBaixo'), extrair('zerado'),
    extrair('registrarHistoricoEstoque'),
    extrair('listaProdutos'), extrair('buscarProd'),
    extrair('listaFornecedores'), extrair('buscarForn'),
    extrair('semAcento'), extrair('soDig'), extrair('ncmValido'), extrair('ehServicoItem'),
    trecho('const REGRAS_NCM', 'function conferirFiscalEstoque'),
    trecho('function listaEstoqueFiltrada', 'function htmlEstoque'),
    trecho('function produtosEstoqueBaixo', 'function garantiasAlertas'),
    'globalThis.__api = { previaAjusteFinoEstoque, aplicarAjusteFinoEstoque, listaEstoqueFiltrada, produtosEstoqueBaixo, setFiltro:(f)=>{ filtroEstoque = {...filtroEstoque, ...f}; } };'
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx;
}

const PRODUTOS = () => ([
  { id: '1', nome: 'Câmera bullet', ncm: '85258914', cest: '2110700', cfop: '5102', csosn: '102', origem: '0', un: 'un', codigo: 'CAM1', custo: 100, preco: 200, estoque: 4, estoqueMinimo: 2 },
  { id: '2', nome: 'DVR 8 canais', custo: 300, preco: 550, estoque: 3, estoqueMinimo: 1 },
  { id: '3', nome: 'Instalação de câmeras', un: 'serviço', preco: 300, estoque: 9 },
  { id: '4', nome: 'Cabo de rede UTP', cfop: '6102', custo: 2, preco: 5, estoque: 100 },
  { id: '5', nome: 'Kit CFTV 4 câmeras', custo: 900, preco: 1500, estoque: 1 },
  { id: '6', nome: 'Produto avulso xyz', custo: 10, preco: 20 }
]);

test('prévia conta NCM/CEST/CFOP/zerar, lista CFOP diferente, duvidosos e sem sugestão', () => {
  const { __api } = montarContexto(PRODUTOS(), { regime: '', ie: '123', im: '456', cnae: '4751-2/01' }, { crt: '1', cfopPadrao: '5102' });
  const pv = __api.previaAjusteFinoEstoque();
  assert.equal(pv.total, 5, 'serviço fora');
  assert.equal(pv.servicos, 1);
  assert.equal(pv.ncmNovos, 3, 'DVR, cabo e kit; câmera já tem, avulso sem sugestão');
  assert.equal(pv.ncmDuvidosos, 1, 'kit CFTV');
  assert.deepEqual(pv.semSugestaoNCM.map(i => i.nome), ['Produto avulso xyz']);
  assert.equal(pv.cestNovos, 2, 'DVR e kit (câmera já tem)');
  assert.equal(pv.cestDuvidosos, 1, 'CEST do DVR é duvidoso');
  assert.ok(pv.semCEST >= 2, 'cabo e avulso sem CEST/não ST');
  assert.deepEqual(pv.cfopDiferentes.map(i => [i.nome, i.cfopAtual]), [['Cabo de rede UTP', '6102']]);
  assert.equal(pv.aZerar, 5, 'todos fora do zero, inclusive não definido');
  assert.equal(pv.somaZerar, 4 + 3 + 100 + 1);
  assert.ok(pv.duvidosos.some(i => i.nome.startsWith('Kit CFTV')));
  assert.equal(pv.regimeAtual, '');
});

test('aplicar padrão: NCM/CEST confiáveis, CFOP 5102, estoque zerado, MEI, backup e histórico', () => {
  const produtos = PRODUTOS();
  const emissor = { regime: 'Simples Nacional', ie: '123', im: '456', cnae: '4751-2/01' };
  const nfe = { crt: '2', cfopPadrao: '6102' };
  const ctx = montarContexto(produtos, emissor, nfe);
  const res = ctx.__api.aplicarAjusteFinoEstoque();
  assert.equal(res.backup, true);
  assert.equal(ctx.__backups.length, 1);
  assert.match(ctx.__backups[0], /ajuste fino/i);
  const [cam, dvr, serv, cabo, kit, avulso] = produtos;
  assert.equal(cam.estoque, 0);
  assert.equal(cam.estoqueMinimo, 2, 'mínimo preservado');
  assert.equal(cam.custo, 100); assert.equal(cam.preco, 200); assert.equal(cam.codigo, 'CAM1');
  assert.equal(dvr.ncm, '85219000');
  assert.equal(dvr.cest, undefined, 'CEST duvidoso do DVR não entra sem marcar incluir duvidosos');
  assert.equal(dvr.cfop, '5102'); assert.equal(dvr.csosn, '102'); assert.equal(dvr.origem, '0'); assert.equal(dvr.un, 'un');
  assert.equal(dvr.estoque, 0);
  assert.equal(serv.estoque, 9, 'serviço fora do ajuste');
  assert.equal(cabo.ncm, '85444900');
  assert.equal(cabo.cest, undefined, 'CEST não inventado para cabo (não ST)');
  assert.equal(cabo.cfop, '5102', 'CFOP diferente vira 5102 no padrão pedido');
  assert.equal(cabo.estoque, 0);
  assert.equal(kit.ncm, undefined, 'NCM duvidoso do kit não entra sem marcar');
  assert.equal(kit.estoque, 0, 'zerar vale mesmo para duvidoso');
  assert.equal(avulso.estoque, 0, 'não definido vira zero definido');
  assert.equal(avulso.cfop, '5102');
  assert.equal(res.somaZerada, 108);
  assert.equal(emissor.regime, 'MEI');
  assert.equal(emissor.ie, '123'); assert.equal(emissor.im, '456'); assert.equal(emissor.cnae, '4751-2/01');
  assert.equal(nfe.crt, '1'); assert.equal(nfe.cfopPadrao, '5102');
  assert.equal(res.regimeMEI, true);
  const hist = cam.historicoEstoque[0];
  assert.equal(hist.tipo, 'ajuste'); assert.equal(hist.de, 4); assert.equal(hist.para, 0);
  assert.match(hist.motivo, /Ajuste fino — estoque zerado para conferência/);
  assert.ok(ctx.__auditoria.some(m => /Ajuste fino do estoque/.test(m)));
  assert.ok(ctx.__salvou >= 1);
});

test('opções desmarcadas e exclusão individual são respeitadas; manter CFOP existente', () => {
  const produtos = PRODUTOS();
  const ctx = montarContexto(produtos, { regime: 'MEI' }, { crt: '1', cfopPadrao: '5102' });
  const res = ctx.__api.aplicarAjusteFinoEstoque({
    ncm: false, cest: false, cfop5102: true, manterCfopExistente: true,
    zerarEstoque: false, regimeMEI: false, excluidos: ['2']
  });
  const [, dvr, , cabo, kit] = produtos;
  assert.equal(dvr.cfop, undefined, 'excluído não muda');
  assert.equal(cabo.cfop, '6102', 'manter CFOP existente');
  assert.equal(kit.cfop, '5102', 'CFOP vazio é preenchido');
  assert.equal(cabo.estoque, 100, 'não zerou');
  assert.equal(cabo.ncm, undefined, 'NCM desmarcado');
  assert.ok(res.aplicados >= 1);
});

test('incluir duvidosos aplica NCM do kit e CEST do DVR', () => {
  const produtos = PRODUTOS();
  const ctx = montarContexto(produtos, {}, {});
  ctx.__api.aplicarAjusteFinoEstoque({ incluirDuvidosos: true });
  assert.equal(produtos[4].ncm, '85258914');
  assert.equal(produtos[1].cest, '2106100');
});

test('nada a alterar não cria backup nem salva', () => {
  const produtos = [{ id: '1', nome: 'Câmera bullet', ncm: '85258914', cest: '2110700', cfop: '5102', csosn: '102', origem: '0', un: 'un', estoque: 0 }];
  const ctx = montarContexto(produtos, { regime: 'MEI' }, { crt: '1', cfopPadrao: '5102' });
  const res = ctx.__api.aplicarAjusteFinoEstoque();
  assert.equal(res.aplicados, 0);
  assert.equal(res.backup, false);
  assert.equal(ctx.__backups.length, 0);
  assert.equal(ctx.__salvou, 0);
});

test('filtro estoque zerado mostra todos para ajustar quantidades; alerta baixo não vira spam', () => {
  const produtos = PRODUTOS();
  const ctx = montarContexto(produtos, {}, {});
  ctx.__api.aplicarAjusteFinoEstoque();
  ctx.__api.setFiltro({ filtro: 'zerado' });
  assert.equal(ctx.__api.listaEstoqueFiltrada().length, 5);
  assert.equal(ctx.__api.produtosEstoqueBaixo().length, 0, 'zerado não é alerta de estoque baixo');
});

test('UI: botão ajuste fino, modal com opções, MEI/CRT e cache v93', () => {
  assert.ok(app.includes('id="btnEstAjusteFino"'));
  assert.ok(app.includes('🎯 Ajuste fino do estoque'));
  assert.ok(app.includes('function abrirAjusteFinoEstoque()'));
  assert.ok(app.includes("if(!souAdmin()) return toast('Acesso somente do administrador.','erro');\n  const pv=previaAjusteFinoEstoque();"), 'modal admin-only');
  assert.ok(app.includes('id="afManterCfop"'), 'opção manter CFOP existente');
  assert.ok(app.includes('id="afDuvidosos"'), 'opção incluir duvidosos');
  assert.ok(app.includes('data-af-produto'), 'exclusão individual');
  assert.ok(app.includes("filtroEstoque.filtro='zerado'"), 'depois filtra zerado para ajustar quantidades');
  assert.ok(app.includes('CRT (1=Simples Nacional/MEI)'));
  assert.ok(app.includes("['','MEI','Simples Nacional'"), 'MEI é opção em Dados');
  assert.ok(sw.includes('suportmax-crm-v139'));
});
