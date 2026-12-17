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
  assert.ok(match, `Esperava a função ${nome} no CRM-basico.js`);
  return match[0];
}

function montarApi() {
  const ctx = { console, Intl, Date };
  const codigo = [
    extrair('dataBahiaISO'),
    extrair('mensagemFestasAtiva'),
    extrair('htmlMensagemFestas'),
    extrair('htmlMensagemFestasDoc'),
    'globalThis.__api = { dataBahiaISO, mensagemFestasAtiva, htmlMensagemFestas, htmlMensagemFestasDoc };'
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx.__api;
}

test('festas: janela de 16/12/2026 a 01/01/2027 no fuso America/Bahia', () => {
  const api = montarApi();
  // Antes da janela (15/12 23h na Bahia = 16/12 02h UTC): não aparece.
  assert.equal(api.mensagemFestasAtiva(new Date('2026-12-16T02:00:00Z')), false);
  assert.equal(api.mensagemFestasAtiva(new Date('2026-12-15T15:00:00Z')), false);
  // Início, Natal e Ano Novo: aparece.
  assert.equal(api.mensagemFestasAtiva(new Date('2026-12-16T15:00:00Z')), true);
  assert.equal(api.mensagemFestasAtiva(new Date('2026-12-25T15:00:00Z')), true);
  assert.equal(api.mensagemFestasAtiva(new Date('2026-12-31T15:00:00Z')), true);
  // 01/01/2027 inclusive, até o fim do dia na Bahia (02/01 01h UTC = 01/01 22h Bahia).
  assert.equal(api.mensagemFestasAtiva(new Date('2027-01-01T15:00:00Z')), true);
  assert.equal(api.mensagemFestasAtiva(new Date('2027-01-02T01:00:00Z')), true);
  // A partir de 02/01/2027 na Bahia: some sozinha, sem nova publicação.
  assert.equal(api.mensagemFestasAtiva(new Date('2027-01-02T04:00:00Z')), false);
  assert.equal(api.mensagemFestasAtiva(new Date('2027-01-10T15:00:00Z')), false);
  assert.equal(api.mensagemFestasAtiva(new Date('2027-12-25T15:00:00Z')), false, 'não volta no Natal seguinte');
});

test('festas: HTML do painel e do documento só dentro da janela', () => {
  const api = montarApi();
  const dentro = new Date('2026-12-25T15:00:00Z');
  const fora = new Date('2027-01-02T15:00:00Z');
  assert.match(api.htmlMensagemFestas(dentro), /banner-festas/);
  assert.match(api.htmlMensagemFestas(dentro), /Feliz Natal e um próspero Ano Novo/);
  assert.equal(api.htmlMensagemFestas(fora), '');
  assert.match(api.htmlMensagemFestasDoc(dentro), /doc-festas/);
  assert.match(api.htmlMensagemFestasDoc(dentro), /Feliz Natal e um próspero Ano Novo/);
  assert.equal(api.htmlMensagemFestasDoc(fora), '');
});

test('festas: painel, orçamento, OS, link público e PDFs chamam a mensagem', () => {
  assert.match(extrair('htmlPainel'), /htmlMensagemFestas\(\)/, 'banner no painel');
  assert.match(extrair('orcDocHTML'), /htmlMensagemFestasDoc\(\)/, 'documento do orçamento');
  assert.match(extrair('osDocHTML'), /htmlMensagemFestasDoc\(\)/, 'documento da OS');
  assert.match(extrair('htmlOrcPublico'), /htmlMensagemFestasDoc\(\)/, 'orçamento do link público');
  for (const gerador of ['gerarPdfOrc', 'gerarPdfOS']) {
    const fonte = extrair(gerador);
    assert.match(fonte, /mensagemFestasAtiva\(\)/, `${gerador} confere a janela`);
    assert.match(fonte, /Feliz Natal e um próspero Ano Novo/, `${gerador} desenha a faixa`);
    // Faixa dentro das margens: usa x0/larguraConteudo e garantir() antes de desenhar.
    assert.match(fonte, /retangulo\(x0,y,larguraConteudo,altFestas/, `${gerador} faixa dentro da margem`);
    assert.match(fonte, /garantir\(altFestas\+3\.5\)/, `${gerador} não invade o rodapé`);
  }
});

test('festas: CSS do banner e da faixa do documento, sem overflow', () => {
  assert.match(css, /\.banner-festas\{[^}]*overflow-wrap:anywhere/);
  assert.match(css, /\.orc-doc \.doc-festas\{[^}]*overflow-wrap:anywhere/);
  assert.match(css, /\.orc-doc \.doc-festas\{[^}]*break-inside:avoid/);
});

test('festas: modelo sugerido de Natal e Ano Novo e cache v104', () => {
  assert.match(extrair('modelosSugeridosMensagem'), /nome:'Natal e Ano Novo'/);
  assert.match(sw, /suportmax-crm-v112/);
});
