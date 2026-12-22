import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const schema = readFileSync(join(root, 'crm-schema.sql'), 'utf8');

function extrair(nome) {
  const linha = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\{[^\\n]*\\}$`, 'm'));
  if (linha) return linha[0];
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}

test('cache v131', () => assert.ok(sw.includes('suportmax-crm-v139')));

test('SQL: só tarefas via RPC, sem abrir estado inteiro nem anon', () => {
  for (const trecho of ['owner_id', 'crm_tarefas_compartilhadas_ler', 'crm_tarefas_compartilhadas_gravar',
    "security definer", "revoke all on function public.crm_tarefas_compartilhadas_ler() from public, anon",
    "jsonb_set(s.dados, '{tarefas}'", "errcode = '40001'", 'REVERSÃO']) {
    assert.ok(schema.includes(trecho), trecho);
    assert.ok(app.includes(trecho.replace('REVERSÃO', 'REVERSÃO')), trecho);
  }
  assert.ok(!/grant[^;]*crm_state[^;]*anon/i.test(schema), 'sem grant anon no estado');
  assert.ok(app.includes('suportmaxba+Muse@gmail.com'));
  assert.ok(app.includes('copiar-sql-tarefas'));
});

test('busca global: comum sem valor de orçamento/OS, admin com valor', () => {
  assert.ok(app.includes("sub: souAdmin() ? `${nomeClienteOrc(o)} · ${brl(totalOrc(o))}` : nomeClienteOrc(o)"));
  assert.ok(app.includes("sub: souAdmin() ? `${nomeClienteOrdem(o)} · ${brl(o.valor)}` : nomeClienteOrdem(o)"));
});

function montarContexto() {
  const ctx = { console };
  const nomes = ['nuvemClonar', 'nuvemCanonico', 'nuvemIgual', 'nuvemDataItem',
    'validarTarefasCompartilhadas', 'mesclarTarefasCompartilhadas'];
  const codigo = ['const TAREFAS_COMP_LIMITE = 2000;', ...nomes.map(extrair),
    `globalThis.__api = { ${nomes.join(', ')} };`].join('\n');
  runInNewContext(codigo, ctx);
  return ctx.__api;
}

test('validar tarefas compartilhadas: limpa campos e rejeita inválidas', () => {
  const api = montarContexto();
  const ok = api.validarTarefasCompartilhadas([
    { id: 'a1', titulo: 'Obra de Alice', local: 'Lauro', feito: false, aninhado: { x: 1 } }
  ]);
  assert.equal(ok[0].titulo, 'Obra de Alice');
  assert.equal(ok[0].aninhado, undefined, 'objeto aninhado não viaja');
  assert.throws(() => api.validarTarefasCompartilhadas([{ id: 'a', titulo: '' }]));
  assert.throws(() => api.validarTarefasCompartilhadas([{ titulo: 'x' }]));
  assert.throws(() => api.validarTarefasCompartilhadas([
    { id: 'a', titulo: 'x' }, { id: 'a', titulo: 'y' }]));
  assert.throws(() => api.validarTarefasCompartilhadas('não é lista'));
});

test('mesclar tarefas: edição de um lado vence, exclusão respeitada', () => {
  const api = montarContexto();
  const base = [{ id: '1', titulo: 'A' }, { id: '2', titulo: 'B' }];
  const local = [{ id: '1', titulo: 'A editada' }, { id: '3', titulo: 'Nova do Muse' }];
  const remoto = [{ id: '1', titulo: 'A' }, { id: '2', titulo: 'B' }];
  const saida = api.mesclarTarefasCompartilhadas(base, local, remoto);
  const porId = Object.fromEntries(saida.map(t => [t.id, t.titulo]));
  assert.equal(porId['1'], 'A editada');
  assert.equal(porId['2'], undefined, 'excluída localmente some');
  assert.equal(porId['3'], 'Nova do Muse');
});

test('front: comum compartilhado não sincroniza estado inteiro', () => {
  assert.ok(app.includes("select('role,owner_id')"), 'lê owner_id');
  assert.ok(app.includes('ativarTarefasCompartilhadas(ownerId)'));
  assert.ok(app.includes("rpc('crm_tarefas_compartilhadas_gravar'"));
  assert.ok(app.includes("rpc('crm_tarefas_compartilhadas_ler'"));
  const salvar = extrair('salvar');
  assert.ok(salvar.includes('tarefasCompartilhadasAtivo()'), 'salvar desvia para tarefas');
  assert.ok(salvar.indexOf('tarefasCompAgendar') < salvar.indexOf('nuvemSalvarAgendado'),
    'tarefas antes do envio do estado inteiro');
});
