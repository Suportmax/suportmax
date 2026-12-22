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
  assert.ok(match, `Esperava a função ${nome} no CRM-basico.js`);
  return match[0];
}
const ctx = { console, atob, TextDecoder, dataDeISO: () => true };
const nomes = ['normalizarImportOS', 'textoImportOS', 'dinheiroImportOS', 'dataImportOS',
  'decodificarJSONImport', 'decodificarCodigoImportOS', 'decodificarCodigoImportTarefa'];
const constantes = app.match(/^const (?:IMPORT_OS_(?:PREFIXO|LIMITE)|IMPORT_TAREFA_(?:PREFIXO|LIMITE)|STATUS_TAREFAS)\s*=\s*[^;]+;/gm);
runInNewContext([...constantes, ...nomes.map(extrair),
  `globalThis.__api = { ${nomes.join(', ')} };`].join('\n'), ctx);
const api = ctx.__api;

const OS = { clienteNome: 'MONOBLOCO PITUBA', descricao: 'TESTE - Instalação de 2 câmeras', valor: 0,
  checklist: ['Instalar câmera 1', 'Instalar câmera 2'] };
const codigoOS = 'SUPORTMAX-OS-v1:' + Buffer.from(JSON.stringify(OS), 'utf8').toString('base64url');
const codigoOSPadrão = 'SUPORTMAX-OS-v1:' + Buffer.from(JSON.stringify(OS), 'utf8').toString('base64');
const TAREFA = { titulo: 'OBRA DIÁLISE LAURO', local: 'Lauro de Freitas' };
const codigoTarefa = 'SUPORTMAX-TAREFA-v1:' + Buffer.from(JSON.stringify(TAREFA), 'utf8').toString('base64url');

test('v137: OS colada com crases de markdown importa', () => {
  assert.equal(api.decodificarCodigoImportOS('```\n' + codigoOS + '\n```').clienteNome, 'MONOBLOCO PITUBA');
  assert.equal(api.decodificarCodigoImportOS('```' + codigoOS + '```').valor, 0);
});

test('v137: OS com texto antes e depois importa', () => {
  const colado = 'Pronto, Laranjinho! Copia o código abaixo:\n' + codigoOS + '\nDepois confere na prévia.';
  assert.equal(api.decodificarCodigoImportOS(colado).descricao, OS.descricao);
  assert.equal(api.decodificarCodigoImportOS(codigoOS + ' obrigado').clienteNome, 'MONOBLOCO PITUBA');
  assert.equal(api.decodificarCodigoImportOS(codigoOS + '\nobrigado').clienteNome, 'MONOBLOCO PITUBA');
});

test('v137: prefixo em outra caixa importa', () => {
  assert.equal(api.decodificarCodigoImportOS(codigoOS.replace('SUPORTMAX-OS-v1:', 'suportmax-os-V1:')).valor, 0);
  assert.equal(api.decodificarCodigoImportOS(codigoOS.replace('SUPORTMAX-OS-v1:', 'SuportMax-Os-v1 :')).valor, 0);
});

test('v137: quebras de linha no meio do código importam', () => {
  const payload = codigoOS.slice('SUPORTMAX-OS-v1:'.length);
  const quebrado = 'SUPORTMAX-OS-v1:' + payload.replace(/(.{40})/g, '$1\n');
  assert.equal(api.decodificarCodigoImportOS(quebrado).clienteNome, 'MONOBLOCO PITUBA');
});

test('v137: base64 padrão (com + / e =) também importa', () => {
  assert.equal(api.decodificarCodigoImportOS(codigoOSPadrão).clienteNome, 'MONOBLOCO PITUBA');
});

test('v137: tarefa com a mesma tolerância', () => {
  assert.equal(api.decodificarCodigoImportTarefa('```\n' + codigoTarefa + '\n```').titulo, 'OBRA DIÁLISE LAURO');
  assert.equal(api.decodificarCodigoImportTarefa('segue: ' + codigoTarefa.replace('SUPORTMAX-TAREFA-v1:', 'suportmax-tarefa-V1:')).titulo, 'OBRA DIÁLISE LAURO');
});

test('v137: lixo e código trocado continuam recusados', () => {
  assert.throws(() => api.decodificarCodigoImportOS('oi, cria uma OS'), /não é um código de OS/);
  assert.throws(() => api.decodificarCodigoImportOS(codigoTarefa), /não é um código de OS/);
  assert.throws(() => api.decodificarCodigoImportTarefa(codigoOS), /não é um código de tarefa/);
  assert.throws(() => api.decodificarCodigoImportOS('SUPORTMAX-OS-v1:abc'), /Muse/);
  assert.throws(() => api.decodificarCodigoImportOS('SUPORTMAX-OS-v1:' + 'A'.repeat(20001)), /grande demais/);
});

test('cache v137', () => assert.ok(sw.includes('suportmax-crm-v139')));
