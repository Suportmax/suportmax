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

test('contrato a partir da OS: cliente, itens, serviço avulso, prazo e garantia preenchidos', () => {
  const ctx = {
    uid: () => 'novo-id',
    hojeISO: () => '2026-12-17',
    agoraDT: () => '2026-12-17T10:00',
    fmtData: (d) => d.split('-').reverse().join('/'),
    modeloContratoTexto: () => 'MODELO',
    nomeClienteOrc: () => 'Cliente Orc',
    nomeClienteOrdem: () => 'Loja Central',
    freteOrc: () => 0,
    itensOS: (os) => os.itens || [],
    valorServicoOS: (os) => Math.max(0, Number(os.valor) || 0),
  };
  runInNewContext(extrair('itensContratoDaOS') + '\n' + extrair('ctRascunho') +
    '\nthis.itens = itensContratoDaOS; this.rascunho = ctRascunho;', ctx);
  const os = { id: 'os1', numero: 'OS-2026-0001', clienteId: 'cli1', descricao: 'Instalação de câmeras',
    valor: 500, prazo: '2026-12-22', garantiaAte: '2027-03-22',
    itens: [{ id: 'i1', desc: 'Câmera IP', qtd: 4, unit: 300 }] };
  const r = ctx.rascunho(null, os);
  assert.equal(r.ordemId, 'os1');
  assert.equal(r.clienteId, 'cli1');
  assert.equal(r.clienteNome, 'Loja Central');
  assert.equal(r.itens.length, 2);
  assert.equal(r.itens[1].desc, 'Instalação de câmeras');
  assert.equal(r.itens[1].unit, 500);
  assert.equal(r.prazo, 'entrega até 22/12/2026');
  assert.equal(r.garantia, 'garantia até 22/03/2027');
  // OS só com descrição, sem itens nem valor: vira item para editar
  const so = ctx.itens({ descricao: 'Manutenção do portão', valor: 0, itens: [] });
  assert.equal(so.length, 1);
  assert.equal(so[0].desc, 'Manutenção do portão');
  // orçamento continua como antes, sem vínculo de OS
  const ro = ctx.rascunho({ id: 'o1', clienteId: 'c9', itens: [], desconto: 0 }, null);
  assert.equal(ro.orcamentoId, 'o1');
  assert.equal(ro.ordemId, '');
});

test('não duplica: contrato existente da OS é localizado e oferecido antes de criar outro', () => {
  const ctx = { listaCT: () => [{ id: 'ct1', numero: 'CT-2026-0001', ordemId: 'os1' }, { id: 'ct2', ordemId: 'os2' }] };
  runInNewContext(extrair('contratoDaOS') + '\nthis.f = contratoDaOS;', ctx);
  assert.equal(ctx.f('os1').numero, 'CT-2026-0001');
  assert.equal(ctx.f('os9'), null);
  const gerar = extrair('gerarContratoDaOS');
  assert.match(gerar, /já tem o contrato/);
  assert.match(gerar, /verContrato\(existente\.id\)/);
  assert.match(gerar, /formContratoServico\(null, null, osId\)/);
});

test('botão Contrato na lista desktop, card mobile e tela da OS (ações recolhíveis)', () => {
  assert.match(extrair('tabelaOSHTML'), /data-act="os-contrato"/);
  assert.match(extrair('cardsOSHTML'), /data-act="os-contrato"[^>]*>📝 Contrato/);
  const ver = extrair('verOrdem');
  assert.match(ver, /id="btnContratoOS"/);
  assert.match(ver, /modal-f modal-f-acoes/);
  assert.match(ver, /gerarContratoDaOS\(id\)/);
  assert.match(app, /btn\.dataset\.act==='os-contrato'\) gerarContratoDaOS\(id\)/);
});

test('vínculo visível: documento mostra a OS, formulário avisa a origem e salva ordemId', () => {
  assert.match(extrair('contratoDocHTML'), /Ordem de serviço/);
  const form = extrair('formContratoServico');
  assert.match(form, /Gerado a partir da ordem de serviço/);
  assert.match(form, /ordemId: v\.ordemId\|\|''/);
  assert.match(form, /ctCopiarOS/);
  // ficha do cliente já lista contratos de serviço
  assert.match(app, /Contratos de serviço', v\.contratosServico/);
  // contratos de serviço não são admin-only hoje; regra mantida (sem novo vazamento)
  assert.match(app, /const VIEWS_ADMIN = \['dados','catalogo','faturamentos','estoque','bi'\]/);
});

test('cache v111', () => {
  assert.ok(sw.includes('suportmax-crm-v140'));
});
