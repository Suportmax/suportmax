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

function extrair(nome) {
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}

function contexto(cliente) {
  const ctx = {
    db: { emissor: { nome: 'SUPORT MAX | Tecnologia da Informação', doc: '64.103.177/0001-04',
      endereco: 'Rua Rio das Graças, 15', telefone: '(71) 98158-9773', email: 'suportmaxba@gmail.com' } },
    MARCA_NOME: 'SUPORT MAX | Tecnologia da Informação',
    buscarCli: () => cliente,
    nomeClienteCT: (c) => (cliente && cliente.nome) || c.clienteNome || 'Cliente',
    docCliente: (c) => (c && c.cnpj ? { rotulo: 'CNPJ', valor: c.cnpj } : null),
    enderecoClienteTexto: (c) => [c.endereco, c.bairro, c.municipio].filter(Boolean).join(', '),
    fmtDoc: (v) => v,
    brl: (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ','),
    valorEmTexto: (v) => 'valor por extenso ' + v,
    totalCT: () => 1500,
    fmtData: (d) => String(d).split('-').reverse().join('/'),
    hojeISO: () => '2026-12-17',
    dataDeISO: (iso) => { const p = String(iso).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); },
    modeloContratoTexto: () => 'MODELO {{cliente}} {{total}} {{data}}',
    textoServicosContrato: () => '1. Instalação de câmeras — quantidade: 4',
  };
  runInNewContext(
    extrair('dataExtenso') + '\n' + extrair('chaveTagContrato') + '\n' +
    extrair('substituirTagsContrato') + '\n' + extrair('textoContratoFinal') +
    '\nthis.final = textoContratoFinal; this.sub = substituirTagsContrato; this.ext = dataExtenso;', ctx);
  return ctx;
}

const cliente = { nome: 'Loja Central', empresa: 'Loja Central LTDA', cnpj: '12.345.678/0001-90',
  endereco: 'Av. Santos Dumont, 100', bairro: 'Centro', municipio: 'Lauro de Freitas',
  telefone: '(71) 99999-0000', email: 'loja@exemplo.com' };

test('tags em maiúsculas, com espaços e acentos são substituídas (foto do CT-2026-0006)', () => {
  const ctx = contexto(cliente);
  const c = { numero: 'CT-2026-0006', clienteId: 'cli1', data: '2026-12-17',
    prazo: '10 dias', pagamento: 'Pix na entrega', garantia: '90 dias',
    clausulas: 'De um lado {{CLIENTE}} ({{EMPRESA_CLIENTE}}, CNPJ {{CNPJ_CLIENTE}}), ' +
      'endereço {{endereço_cliente}}. Contratada {{EMPRESA}}, CNPJ {{CNPJ}}. ' +
      'Total {{TOTAL}} ({{ total_extenso }}). Pagamento: {{PAGAMENTO}}. Prazo: {{PRAZO}}. ' +
      'Garantia: {{GARANTIA}}. Serviços: {{SERVIÇOS}}. Lauro de Freitas/BA, {{DATA}}.' };
  const t = ctx.final(c);
  assert.ok(!/\{\{/.test(t), 'não pode sobrar tag crua: ' + t);
  assert.match(t, /Loja Central/);
  assert.match(t, /Loja Central LTDA/);
  assert.match(t, /12\.345\.678\/0001-90/);
  assert.match(t, /64\.103\.177\/0001-04/);
  assert.match(t, /R\$ 1500,00/);
  assert.match(t, /Pix na entrega/);
  assert.match(t, /17 de dezembro de 2026/);
  assert.match(t, /Instalação de câmeras/);
});

test('contrato existente com modelo padrão e dados faltando: nenhuma tag crua', () => {
  const ctx = contexto(null);
  const c = { numero: 'CT-2026-0007', clienteNome: 'Cliente Avulso', data: '',
    clausulas: 'Cliente {{cliente}} total {{total}} prazo {{prazo}} pagamento {{pagamento}} ' +
      'garantia {{garantia}} data {{data}} desconhecida {{campo_inventado}} doc {{documento}}' };
  const t = ctx.final(c);
  assert.ok(!/\{\{/.test(t), t);
  assert.match(t, /Cliente Avulso/);
  assert.match(t, /a combinar/);
  assert.match(t, /17 de dezembro de 2026/);
  assert.match(t, /________________/);
});

test('link público resolve tags de links antigos e novos links já vão substituídos', () => {
  const pub = extrair('htmlContratoPublico');
  assert.match(pub, /substituirTagsContrato\(String\(d\.tx/);
  const link = extrair('ctParaLink');
  assert.match(link, /const tx = textoContratoFinal\(c\)/);
  assert.match(link, /ce:/);
  const ctx = contexto(cliente);
  const t = ctx.sub('Total {{TOTAL}} em {{DATA}} para {{CLIENTE}}',
    { total: 'R$ 10,00', data: ctx.ext('2026-12-17'), cliente: 'Loja Central' });
  assert.equal(t, 'Total R$ 10,00 em 17 de dezembro de 2026 para Loja Central');
});

test('impressão esconde toda a interface: FAB, agenda, barra, menu, banner, toasts', () => {
  const bloco = css.slice(css.lastIndexOf('v114: impressão limpa'));
  for (const sel of ['.fab-novo', '.fab-hoje', '.mobile-bottom-nav', '.sidebar', '.topbar',
    '.overlay', '#toast', '#pwaNovaVersao', '.menu-pop', '.offline-banner', '.pub-acoes', '#pubAssBox']) {
    assert.ok(bloco.includes(sel), 'print deve esconder ' + sel);
  }
  assert.match(bloco, /@media print/);
  assert.match(bloco, /display:none !important/);
  assert.ok(sw.includes('suportmax-crm-v118'));
});
