import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');

function extrair(nome) {
  const umaLinha = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[^\\n]*\\}$`, 'm'));
  if (umaLinha) return umaLinha[0];
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome} no CRM-basico.js`);
  return match[0];
}

const EMISSOR = {
  nome: 'Suport Max Tecnologia LTDA', fantasia: 'Suport Max',
  cnpj: '11222333000181', ie: '123456789', endereco: 'Rua das Flores',
  numero: '15', bairro: 'Centro', cidade: 'Lauro de Freitas', uf: 'BA',
  codMun: '2919207', cep: '42700000', telefone: '71999998888'
};
const CLIENTE_PJ = {
  id: 'c1', nome: 'Cliente Teste', empresa: 'Empresa Cliente LTDA',
  cnpj: '11222333000181', ie: '987654321', endereco: 'Av. Principal',
  numero: '100', bairro: 'Pituba', municipio: 'Lauro de Freitas', uf: 'BA',
  codMun: '2919207', cep: '42700000', telefone: '71988887777', email: 'cli@exemplo.com'
};
const PRODUTO = {
  id: 'p1', codigo: 'CAM01', nome: 'Camera bullet', un: 'UN', preco: 250,
  ncm: '85258929', cfop: '5102', csosn: '102', origem: '0', gtin: '', cest: ''
};
const SERVICO = { id: 'p2', codigo: 'SRV01', nome: 'Instalacao de camera', un: 'servico', preco: 300, cTribNac: '140101' };

function orcamentoBase(extra = {}) {
  return Object.assign({
    id: 'o1', numero: 'ORC-2026-0001', clienteId: 'c1', status: 'aprovado',
    itens: [
      { id: 'i1', produtoId: 'p1', desc: 'Camera bullet', qtd: 2, unit: 250, descItem: 10, descTipo: '%' },
      { id: 'i2', produtoId: 'p2', desc: 'Instalacao de camera', qtd: 1, unit: 300, descItem: 0, descTipo: '%' }
    ],
    desconto: 20, descGeralTipo: 'R$', frete: 30, pagamentos: []
  }, extra);
}

function montarContexto({ orc = orcamentoBase(), cli = { ...CLIENTE_PJ }, emissor = { ...EMISSOR },
  nfe = { tpAmb: '1', serie: '1', nNF: '7', crt: '1', cfopPadrao: '5102', natOp: 'VENDA DE MERCADORIA', modFrete: '9' },
  boletos = [] } = {}) {
  const produtos = [PRODUTO, SERVICO];
  const ctx = {
    console,
    db: { clientes: [cli], orcamentos: [orc], produtos, emissor, nfe, boletos },
    buscarOrc: (id) => (id === orc.id ? orc : null),
    buscarCli: (id) => (id === cli.id ? cli : null),
    buscarProd: (id) => produtos.find((p) => p.id === id) || null,
    listaBoletos: () => boletos,
    catalogoServicosPadrao: () => [],
    souAdmin: () => true,
    toast: () => {},
    auditar: () => {},
    salvar: () => { ctx.__salvou = (ctx.__salvou || 0) + 1; },
    render: () => {},
    agoraDT: () => '2026-12-15T17:50'
  };
  const nomes = ['semAcento', 'soDig', 'itensDe', 'itemBruto', 'itemDescV', 'itemTotal',
    'subtotalOrc', 'freteOrc', 'descGeralV', 'pagamentosDe', 'ehServicoItem', 'nfDe',
    'cfgNfe', 'soDigitosXml', 'escXml', 'truncXml', 'ufParaCuf', 'calcDvChave',
    'dhEmiXml', 'montarChaveNFe', 'centavosXml', 'fmtCentXml', 'fmtQtdXml',
    'fmtUnitXml', 'docValidoXml', 'gtinValidoXml', 'tPagDeFormaXml',
    'prepararXmlNFeOrc', 'gerarXmlNFeOrc'];
  const codigo = nomes.map(extrair).join('\n')
    + '\nglobalThis.__api = { prepararXmlNFeOrc, gerarXmlNFeOrc, calcDvChave, docValidoXml };';
  runInNewContext(codigo, ctx);
  ctx.__orc = orc; ctx.__cli = cli;
  return ctx;
}
const AGORA = new Date(2026, 11, 15, 17, 50, 0);

test('xml: gera NF-e 4.00 só de produtos, totais e chave conferindo', () => {
  const ctx = montarContexto();
  const prep = ctx.__api.prepararXmlNFeOrc(ctx.__orc, ctx.__cli, EMISSOR,
    { tpAmb: '1', serie: '1', nNF: '7', crt: '1', cfopPadrao: '5102', natOp: 'VENDA DE MERCADORIA', modFrete: '9', tpEmis: '1', indFinal: '1', indPres: '1' },
    { agora: AGORA, cNF: '12345678' });
  assert.equal(prep.ok, true, JSON.stringify(prep.faltas));
  assert.equal(prep.qtdProdutos, 1);
  assert.deepEqual([...prep.servicosExcluidos], ['Instalacao de camera']);
  assert.match(prep.xml, /<infNFe versao="4\.00" Id="NFe\d{44}">/);
  assert.equal(prep.chave.length, 44);
  assert.equal(ctx.__api.calcDvChave(prep.chave.slice(0, 43)), Number(prep.chave[43]));
  assert.ok(prep.chave.startsWith('2926121122233300018155001000000007'));
  assert.match(prep.xml, /<NCM>85258929<\/NCM>/);
  assert.match(prep.xml, /<ICMSSN102><orig>0<\/orig><CSOSN>102<\/CSOSN><\/ICMSSN102>/);
  assert.doesNotMatch(prep.xml, /Instalacao de camera<\/xProd>/);
  /* bruto 500, desc item 50 (10%), frete 30, desc geral 20 rateado:
     base = (450+300)+30=780; share=(450+30)/780; descGeralNF=12.31
     vDesc=62.31; vNF=500+30-62.31=467.69 */
  assert.match(prep.xml, /<vProd>500\.00<\/vProd>/);
  assert.match(prep.xml, /<vDesc>62\.31<\/vDesc>/);
  assert.match(prep.xml, /<vFrete>30\.00<\/vFrete>/);
  assert.match(prep.xml, /<vNF>467\.69<\/vNF>/);
  assert.match(prep.xml, /<vPag>467\.69<\/vPag>/);
  assert.match(prep.xml, /<indIEDest>1<\/indIEDest><IE>987654321<\/IE>/);
  assert.doesNotMatch(prep.xml, /<Signature/);
  assert.doesNotMatch(prep.xml, /<(\w+)><\/\1>/, 'sem tags vazias');
});

test('xml: indIEDest PF=9, PJ isento=2, PJ sem IE=9 com aviso', () => {
  const cfg = { tpAmb: '1', serie: '1', nNF: '1', crt: '1', cfopPadrao: '5102', natOp: 'VENDA', modFrete: '9' };
  const orc = orcamentoBase({ itens: [orcamentoBase().itens[0]], desconto: 0, frete: 0 });
  let ctx = montarContexto({ orc, cli: { ...CLIENTE_PJ, cnpj: '', cpf: '52998224725', ie: '', empresa: '' } });
  let prep = ctx.__api.prepararXmlNFeOrc(orc, ctx.__cli, EMISSOR, cfg, { agora: AGORA, cNF: '87654321' });
  assert.equal(prep.ok, true, JSON.stringify(prep.faltas));
  assert.match(prep.xml, /<CPF>52998224725<\/CPF>/);
  assert.match(prep.xml, /<indIEDest>9<\/indIEDest>/);

  ctx = montarContexto({ orc, cli: { ...CLIENTE_PJ, ie: 'ISENTO' } });
  prep = ctx.__api.prepararXmlNFeOrc(orc, ctx.__cli, EMISSOR, cfg, { agora: AGORA, cNF: '87654321' });
  assert.match(prep.xml, /<indIEDest>2<\/indIEDest>/);

  ctx = montarContexto({ orc, cli: { ...CLIENTE_PJ, ie: '' } });
  prep = ctx.__api.prepararXmlNFeOrc(orc, ctx.__cli, EMISSOR, cfg, { agora: AGORA, cNF: '87654321' });
  assert.match(prep.xml, /<indIEDest>9<\/indIEDest>/);
  assert.ok(prep.avisos.some((a) => /sem IE/.test(a)));
});

test('xml: validações listam o que falta e não geram arquivo', () => {
  const cfg = { tpAmb: '1', serie: '1', nNF: '1', crt: '1', cfopPadrao: '5102', natOp: 'VENDA', modFrete: '9' };
  const orc = orcamentoBase();
  let ctx = montarContexto({ orc, emissor: { ...EMISSOR, ie: '' } });
  let prep = ctx.__api.prepararXmlNFeOrc(orc, ctx.__cli, { ...EMISSOR, ie: '' }, cfg, { agora: AGORA });
  assert.equal(prep.ok, false);
  assert.ok(prep.faltas.some((f) => /inscrição estadual \(IE\) da empresa/.test(f)));

  ctx = montarContexto({ orc, cli: { ...CLIENTE_PJ, cnpj: '123', municipio: 'Salvador', codMun: '' } });
  prep = ctx.__api.prepararXmlNFeOrc(orc, ctx.__cli, EMISSOR, cfg, { agora: AGORA });
  assert.equal(prep.ok, false);
  assert.ok(prep.faltas.some((f) => /CPF\/CNPJ válido do cliente/.test(f)));
  assert.ok(prep.faltas.some((f) => /código IBGE do município do cliente/.test(f)));

  const orcSemNcm = orcamentoBase({ itens: [{ id: 'i9', produtoId: '', desc: 'Produto avulso', qtd: 1, unit: 10 }] });
  ctx = montarContexto({ orc: orcSemNcm });
  prep = ctx.__api.prepararXmlNFeOrc(orcSemNcm, ctx.__cli, EMISSOR, cfg, { agora: AGORA });
  assert.equal(prep.ok, false);
  assert.ok(prep.faltas.some((f) => /NCM de 8 dígitos/.test(f)));
});

test('xml: orçamento só de serviço é bloqueado (NFS-e separada)', () => {
  const orc = orcamentoBase({ itens: [orcamentoBase().itens[1]] });
  const ctx = montarContexto({ orc });
  const prep = ctx.__api.prepararXmlNFeOrc(orc, ctx.__cli, EMISSOR,
    { tpAmb: '1', serie: '1', nNF: '1', crt: '1', cfopPadrao: '5102', natOp: 'VENDA', modFrete: '9' },
    { agora: AGORA });
  assert.equal(prep.ok, false);
  assert.ok(prep.faltas.some((f) => /só tem serviço/.test(f)));
});

test('xml: pagamento Pix vira tPag 17, boleto 15, sem forma 99 A combinar', () => {
  const cfg = { tpAmb: '1', serie: '1', nNF: '1', crt: '1', cfopPadrao: '5102', natOp: 'VENDA', modFrete: '9' };
  const soProduto = [orcamentoBase().itens[0]];
  let orc = orcamentoBase({ itens: soProduto, desconto: 0, frete: 0, pagamentos: [{ forma: 'Pix', valor: 450 }] });
  let ctx = montarContexto({ orc });
  let prep = ctx.__api.prepararXmlNFeOrc(orc, ctx.__cli, EMISSOR, cfg, { agora: AGORA, cNF: '11112222' });
  assert.match(prep.xml, /<tPag>17<\/tPag>/);

  orc = orcamentoBase({ itens: soProduto, desconto: 0, frete: 0, status: 'aguardando_pagamento' });
  ctx = montarContexto({ orc, boletos: [{ orcamentoId: 'o1', status: 'aberto', valor: 450 }] });
  prep = ctx.__api.prepararXmlNFeOrc(orc, ctx.__cli, EMISSOR, cfg, { agora: AGORA, cNF: '11112222' });
  assert.match(prep.xml, /<indPag>1<\/indPag><tPag>15<\/tPag>/);

  orc = orcamentoBase({ itens: soProduto, desconto: 0, frete: 0 });
  ctx = montarContexto({ orc });
  prep = ctx.__api.prepararXmlNFeOrc(orc, ctx.__cli, EMISSOR, cfg, { agora: AGORA, cNF: '11112222' });
  assert.match(prep.xml, /<tPag>99<\/tPag><xPag>A combinar<\/xPag>/);
});

test('fluxo: gera, incrementa número, registra no orçamento e avisa homologação', () => {
  const ctx = montarContexto({
    nfe: { tpAmb: '2', serie: '1', nNF: '7', crt: '1', cfopPadrao: '5102', natOp: 'VENDA DE MERCADORIA', modFrete: '9' }
  });
  const confirms = [], alerts = [], downloads = [];
  const ok = ctx.__api.gerarXmlNFeOrc('o1', {
    agora: AGORA, cNF: '12345678',
    confirmar: (m) => { confirms.push(m); return true; },
    avisar: (m) => alerts.push(m),
    baixar: (nome, conteudo) => { downloads.push({ nome, conteudo }); return true; }
  });
  assert.equal(ok, true);
  assert.match(confirms[0], /HOMOLOGAÇÃO/);
  assert.match(confirms[0], /nº 7/);
  assert.equal(downloads.length, 1);
  assert.match(downloads[0].nome, /NF-e-serie1-n7-orc-ORC-2026-0001\.xml/);
  assert.match(downloads[0].conteudo, /NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL/);
  assert.equal(ctx.db.nfe.nNF, '8', 'próximo número incrementado');
  assert.equal(ctx.__orc.nf.xmlNumero, '7');
  assert.equal(ctx.__orc.nf.numero, '7');
  assert.equal(ctx.__orc.nf.chave.length, 44);
  assert.equal(ctx.__orc.nf.status, 'pendente');
  assert.match(alerts[0], /Sistema > Importar Arquivos/);

  /* segunda geração: avisa que já gerou; cancelando, não queima número */
  const confirms2 = [];
  const ok2 = ctx.__api.gerarXmlNFeOrc('o1', {
    agora: AGORA, cNF: '22223333',
    confirmar: (m) => { confirms2.push(m); return false; },
    avisar: () => {},
    baixar: () => { throw new Error('não deveria baixar'); }
  });
  assert.equal(ok2, false);
  assert.match(confirms2[0], /Já foi gerado um XML/);
  assert.equal(ctx.db.nfe.nNF, '8', 'número não queimado ao cancelar');
});

test('ui: botão Sebrae PC admin-only e config explicando o fluxo', () => {
  assert.match(app, /Gerar XML pro Emissor Sebrae \(PC\)/);
  assert.match(app, /btnNfeXml/);
  assert.match(app, /Sistema &gt; Importar Arquivos/);
  assert.match(app, /Próximo nº NF-e \(será usado e incrementado\)/);
  assert.match(app, /name="codMun"/, 'cadastro do cliente tem código IBGE');
});
