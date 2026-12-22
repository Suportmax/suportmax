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
  const linha = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\{[^\\n]*\\}$`, 'm'));
  if (linha) return linha[0];
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome} no CRM-basico.js`);
  return match[0];
}
function codigoDe(obj) {
  return 'SUPORTMAX-TAREFA-v1:' + Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}
const ALICE = {
  titulo: 'Obra de Alice',
  local: 'Lauro de Freitas',
  data: '2026-12-18',
  status: 'pendente'
};

function montarContexto({ clientes = [], tarefas = [], admin = true } = {}) {
  const eventos = { salvou: 0, auditoria: [] };
  let uidN = 0;
  const ctx = {
    console, atob, TextDecoder,
    db: { clientes, tarefas },
    uid: () => 'uid' + (++uidN),
    agoraDT: () => '2026-12-17T21:12',
    hojeISO: () => '2026-12-17',
    salvar: () => { eventos.salvou++; },
    auditar: (acao, detalhe) => eventos.auditoria.push({ acao, detalhe }),
    souAdmin: () => admin,
    prefs: () => ({})
  };
  const nomes = ['dataDeISO', 'esc', 'fmtData',
    'normalizarImportOS', 'textoImportOS', 'dataImportOS', 'clienteExistenteImportOS',
    'nomeStatusTarefa', 'statusTarefa', 'definirStatusTarefa', 'listaTarefas',
    'decodificarJSONImport', 'decodificarCodigoImportTarefa', 'duplicadaImportTarefa', 'previaImportTarefa',
    'htmlPreviaImportTarefa', 'salvarImportTarefa'];
  const constantes = app.match(/^const (?:IMPORT_TAREFA_(?:PREFIXO|LIMITE)|STATUS_TAREFAS)\s*=\s*[^;]+;/gm);
  assert.equal(constantes.length, 3, 'constantes da importação de tarefa presentes');
  const codigo = [...constantes, ...nomes.map(extrair),
    `globalThis.__api = { ${nomes.join(', ')} };`].join('\n');
  runInNewContext(codigo, ctx);
  return { api: ctx.__api, db: ctx.db, eventos };
}

test('cache v129', () => assert.ok(sw.includes('suportmax-crm-v140')));

test('importar tarefa: código válido decodifica, prévia e cria cartão a fazer no dia', () => {
  const { api, db, eventos } = montarContexto();
  const dados = api.decodificarCodigoImportTarefa('  ' + codigoDe(ALICE) + '\n');
  assert.equal(dados.titulo, 'Obra de Alice');
  assert.equal(dados.local, 'Lauro de Freitas');
  assert.equal(dados.data, '2026-12-18');
  assert.equal(dados.prioridade, 'normal');
  const previa = api.previaImportTarefa(dados);
  assert.equal(previa.duplicada, null);
  const html = api.htmlPreviaImportTarefa(dados, previa);
  assert.match(html, /Obra de Alice/);
  assert.match(html, /A fazer/);
  const tarefa = api.salvarImportTarefa(dados, false);
  assert.equal(tarefa.titulo, 'Obra de Alice');
  assert.equal(tarefa.data, '2026-12-18');
  assert.equal(tarefa.status, 'pendente');
  assert.equal(tarefa.feito, false);
  assert.equal(tarefa.arquivada, false);
  assert.equal(db.tarefas[0], tarefa);
  assert.equal(eventos.salvou, 1);
  assert.match(eventos.auditoria[0].detalhe, /importada do Muse/);
});

test('importar tarefa: sem data entra hoje; cliente existente vincula, novo só anota', () => {
  const { api } = montarContexto({ clientes: [{ id: 'c1', nome: 'Alice Souza' }] });
  const vinculada = api.salvarImportTarefa(
    api.decodificarCodigoImportTarefa(codigoDe({ titulo: 'Visita', clienteNome: 'alice souza' })), false);
  assert.equal(vinculada.data, '2026-12-17');
  assert.equal(vinculada.clienteId, 'c1');
  const anotada = api.salvarImportTarefa(
    api.decodificarCodigoImportTarefa(codigoDe({ titulo: 'Obra', clienteNome: 'Alice', obs: 'Levar cabo' })), false);
  assert.equal(anotada.clienteId, '');
  assert.match(anotada.obs, /Cliente: Alice/);
  assert.match(anotada.obs, /Levar cabo/);
});

test('importar tarefa: duplicada no mesmo dia trava sem confirmação', () => {
  const existente = { id: 't1', titulo: 'Obra de Alice', data: '2026-12-18', status: 'pendente' };
  const { api, db } = montarContexto({ tarefas: [existente] });
  const dados = api.decodificarCodigoImportTarefa(codigoDe(ALICE));
  assert.equal(api.previaImportTarefa(dados).duplicada, existente);
  assert.throws(() => api.salvarImportTarefa(dados, false), /Já existe uma tarefa igual/);
  assert.equal(db.tarefas.length, 1, 'nada salvo sem confirmação');
  const nova = api.salvarImportTarefa(dados, true);
  assert.equal(db.tarefas.length, 2);
  assert.equal(nova.titulo, 'Obra de Alice');
  // outro dia não é duplicada
  const outroDia = api.decodificarCodigoImportTarefa(codigoDe({ ...ALICE, data: '2026-12-19' }));
  assert.equal(api.previaImportTarefa(outroDia).duplicada, null);
});

test('importar tarefa: códigos inválidos são recusados com erro claro', () => {
  const { api } = montarContexto();
  assert.throws(() => api.decodificarCodigoImportTarefa(''), /Cole o código/);
  assert.throws(() => api.decodificarCodigoImportTarefa('SUPORTMAX-OS-v1:abc'), /não é um código de tarefa/);
  assert.throws(() => api.decodificarCodigoImportTarefa(codigoDe({ local: 'Lauro' })), /título da tarefa/);
  assert.throws(() => api.decodificarCodigoImportTarefa(codigoDe({ titulo: 'X', hora: '25:99' })), /HH:MM/);
  assert.throws(() => api.decodificarCodigoImportTarefa(codigoDe({ titulo: 'X', prioridade: 'urgente' })), /prioridade/);
  assert.throws(() => api.decodificarCodigoImportTarefa(codigoDe({ titulo: 'X', status: 'voando' })), /etapa/);
  assert.throws(() => api.decodificarCodigoImportTarefa(codigoDe({ titulo: 'X', valor: 10 })), /não conhece/);
  assert.throws(() => api.decodificarCodigoImportTarefa(codigoDe({ titulo: 'X', data: '18/12/2026' })), /data válida/);
});

test('importar tarefa: usuário comum não salva; botão só pro admin no quadro', () => {
  const { api, db } = montarContexto({ admin: false });
  const dados = api.decodificarCodigoImportTarefa(codigoDe(ALICE));
  assert.throws(() => api.salvarImportTarefa(dados, false), /somente do administrador/);
  assert.equal(db.tarefas.length, 0);
  assert.match(app, /souAdmin\(\)\)\?'<button class="btn ghost sm" data-act="tarefa-importar">📥 Importar tarefa do Muse<\/button>'/);
  assert.match(app, /btn\.dataset\.act==='tarefa-importar'\)\{ abrirImportarTarefaClaude\(\); \}/);
});
