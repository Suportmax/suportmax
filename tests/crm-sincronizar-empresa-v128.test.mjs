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

function trecho(inicio, fim) {
  const a = app.indexOf(inicio), b = app.indexOf(fim);
  assert.ok(a >= 0 && b > a, `trecho ${inicio}`);
  return app.slice(a, b);
}
function montar() {
  const ctx = { console, db: { clientes: [] }, __auditoria: [] };
  const codigo = [
    "const STAGES=[{id:'novo'},{id:'fechado'},{id:'perdido'}];",
    'function stageNormal(id){ return id; }',
    "function hojeISO(){ return '2026-12-17'; }",
    'function agoraDT(){ return "2026-12-17T21:30"; }',
    'function diasAte(){ return null; }',
    'function ultimoContato(){ return null; }',
    'function contratoAtivo(){ return false; }',
    'function valorMensalContrato(){ return 0; }',
    'function statusBoleto(b){ return b.status||"aberto"; }',
    'function totalOrc(o){ return Number(o.total)||0; }',
    'function orcAprovadoOuAguardandoPagamento(){ return false; }',
    'function pagoOrc(){ return 0; }', 'function abertoOrc(){ return 0; }',
    'function totalOS(){ return 0; }',
    'function auditar(t,m){ __auditoria.push(m); }',
    trecho('/* CLIENTES-CORE-INICIO', '/* CLIENTES-CORE-FIM */'),
    `globalThis.__api={planoSincronizacaoEmpresaCliente,consultarCnpjsClientes,
      dadosClienteDeCnpjWsApi,aplicarAtualizacaoCnpjCliente,cnpjValidoCli};`
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx.__api;
}
const api = montar();
const CNPJ_OK = '11.222.333/0001-81';

test('prévia: vazio/IE pré-marcados, divergente manual desmarcado', () => {
  const atual = { nome: 'Padaria', empresa: 'Nome Manual', telefone: '(71) 99999-0000',
    email: '', cnpj: CNPJ_OK, razaoSocial: '', cep: '', endereco: 'Rua Manual', numero: '',
    complemento: '', bairro: '', ie: '', municipio: '', uf: '', codMun: '',
    situacaoCadastral: '', cnaePrincipal: '' };
  const dados = { razaoSocial: 'PADARIA CENTRAL LTDA', empresa: 'Padaria Central',
    endereco: 'Rua das Flores', numero: '123', complemento: '', bairro: 'Centro',
    municipio: 'Lauro de Freitas', uf: 'BA', cep: '42700-000', codMun: '2919207',
    situacaoCadastral: 'ATIVA', cnaePrincipal: '4721102 - Padaria',
    telefone: '(71) 3333-0000', email: 'contato@padaria.example',
    ie: '123456789', ieStatus: 'ativa' };
  const plano = api.planoSincronizacaoEmpresaCliente(atual, dados);
  const por = Object.fromEntries(plano.map(a => [a.campo, a]));
  assert.equal(por.ie.recomendado, true);
  assert.equal(por.ie.ieConfirmada, true);
  assert.equal(por.email.recomendado, true);
  assert.equal(por.razaoSocial.recomendado, true);
  assert.equal(por.empresa.recomendado, false);   // troca dado manual: ele decide
  assert.equal(por.endereco.recomendado, false);
  assert.equal(por.telefone.recomendado, false);
});

test('consulta mockada traz IE da CNPJ.ws sem rede real', async () => {
  const fetchFn = async (url) => {
    assert.match(url, /publica\.cnpj\.ws\/cnpj\/11222333000181/);
    return { ok: true, status: 200, json: async () => ({
      razao_social: 'PADARIA CENTRAL LTDA',
      estabelecimento: { nome_fantasia: 'Padaria Central', tipo_logradouro: 'RUA',
        logradouro: 'DAS FLORES', numero: '123', bairro: 'CENTRO', cep: '42700000',
        cidade: { nome: 'Lauro de Freitas', ibge_id: 2919207 },
        estado: { sigla: 'BA' }, situacao_cadastral: 'Ativa',
        atividade_principal: { subclasse: '4721102', descricao: 'Padaria' },
        ddd1: '71', telefone1: '33330000', email: 'CONTATO@PADARIA.EXAMPLE',
        inscricoes_estaduais: [{ inscricao_estadual: '123456789', ativo: true,
          estado: { sigla: 'BA' } }] }
    }) };
  };
  const { resultados } = await api.consultarCnpjsClientes(
    [{ nome: 'Padaria', cnpj: CNPJ_OK }], { fetchFn, pausaMs: 0, pausaWsMs: 0 });
  assert.equal(resultados[0].erro, '');
  assert.equal(resultados[0].dados.ie, '123456789');
  assert.equal(resultados[0].dados.ieStatus, 'ativa');
});

test('fonte fora do ar: erro claro, nada aplicado', async () => {
  const fetchFn = async () => { throw new Error('offline'); };
  const { resultados } = await api.consultarCnpjsClientes(
    [{ nome: 'Padaria', cnpj: CNPJ_OK }], { fetchFn, pausaMs: 0, pausaWsMs: 0 });
  assert.ok(resultados[0].erro);
  assert.equal(resultados[0].dados, null);
});

test('UI: botão no Editar cliente, prévia modal2, cache v128', () => {
  for (const trechoUI of ['cliSincronizarEmpresa', '🔄 Sincronizar dados da empresa',
    'function sincronizarEmpresaCliente', 'function previaSincronizacaoEmpresaCliente',
    'function clienteDoFormularioSync', 'cliSyncAplicar', 'sync-cli-campo',
    'Nada foi gravado ainda', 'troca dado atual — confira',
    'name="situacaoCadastral"', 'name="cnaePrincipal"',
    "salvarBackupInterno('Antes de sincronizar dados da empresa pelo CNPJ')",
    'CNPJ inválido — confira os dígitos antes de sincronizar'])
    assert.ok(app.includes(trechoUI), trechoUI);
  assert.ok(css.includes('.sync-empresa-btn'));
  assert.ok(sw.includes('suportmax-crm-v135'));
});
