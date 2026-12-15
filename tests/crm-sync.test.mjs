import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');

const FUNCOES_SYNC = [
  'setNuvemStatus', 'nuvemTemPendenteLocal', 'nuvemUltimaVersaoLocal',
  'nuvemSalvarControle', 'nuvemClonar', 'nuvemPayload', 'nuvemGuardarBase',
  'nuvemCanonico', 'nuvemIgual', 'nuvemDataItem', 'mesclarTresVias',
  'nuvemAplicarMesclagem', 'nuvemCarregar', 'nuvemVersaoAtualRemota',
  'nuvemRegistrarConflito', 'nuvemAgendarRetry', 'nuvemLimparRetry',
  'nuvemEnviarUmaVez', 'nuvemSalvarAgora', 'nuvemSalvarAgendado',
  'nuvemUsuarioOcupado', 'nuvemAplicarRemotoAguardando', 'nuvemVerificarRemoto',
  'nuvemIniciarVigilancia', 'nuvemPararVigilancia', 'aplicarDadosRemotos',
  'iniciarNuvem'
];

function extrair(nome) {
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome} no CRM-basico.js`);
  return match[0];
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function dadosBase() {
  return {
    clientes: [
      { id: 'a', nome: 'Cliente A', atualizadoEm: '2026-12-15T10:00' },
      { id: 'b', nome: 'Cliente B', atualizadoEm: '2026-12-15T10:00' }
    ],
    orcamentos: [], produtos: [], fornecedores: [], ordens: [], lancamentos: [],
    boletos: [], contasPagar: [], mensagens: [], contratos: [], contratosServico: [],
    tarefas: [], backups: [], auditoria: [],
    emissor: { nome: 'SUPORT MAX', telefone: '111' },
    seqOrc: 1, seqOS: 0, seqCT: 0, ultimoBackup: '',
    prefs: { tema: 'claro' }
  };
}

/* Supabase falso: uma linha em crm_state, update só grava se a versão bater. */
class ServidorFalso {
  constructor() {
    this.row = null;
    this.updates = 0;
    this.inserts = 0;
    this.tentativasUpdate = 0;
    this.falhasUpdate = 0;
    this.atraso = 0;
    this.concorrentes = 0;
    this.maxConcorrentes = 0;
    this.payloads = [];
    this.auth = { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) };
  }
  from() {
    const servidor = this;
    const builder = {
      op: 'select', cols: '', filtros: {}, registro: null,
      select(cols) { this.cols = cols; return this; },
      eq(k, v) { this.filtros[k] = v; return this; },
      update(reg) { this.op = 'update'; this.registro = reg; return this; },
      insert(reg) { this.op = 'insert'; this.registro = reg; return this; },
      async maybeSingle() {
        if (this.op === 'select') {
          if (!servidor.row) return { data: null, error: null };
          if (String(this.cols).includes('dados')) {
            return { data: { dados: clone(servidor.row.dados), atualizado_em: servidor.row.atualizado_em }, error: null };
          }
          return { data: { atualizado_em: servidor.row.atualizado_em }, error: null };
        }
        servidor.concorrentes++;
        servidor.maxConcorrentes = Math.max(servidor.maxConcorrentes, servidor.concorrentes);
        try {
          if (servidor.atraso) await dormir(servidor.atraso);
          if (this.op === 'update') {
            servidor.tentativasUpdate++;
            if (servidor.falhasUpdate > 0) {
              servidor.falhasUpdate--;
              return { data: null, error: { message: 'falha transitória', code: '500' } };
            }
            if (!servidor.row || servidor.row.atualizado_em !== this.filtros.atualizado_em) {
              return { data: null, error: null };
            }
            servidor.updates++;
            servidor.payloads.push(clone(this.registro.dados));
            servidor.row = { dados: clone(this.registro.dados), atualizado_em: this.registro.atualizado_em };
            return { data: { atualizado_em: this.registro.atualizado_em }, error: null };
          }
          if (servidor.row) return { data: null, error: { message: 'duplicate', code: '23505' } };
          servidor.inserts++;
          servidor.payloads.push(clone(this.registro.dados));
          servidor.row = { dados: clone(this.registro.dados), atualizado_em: this.registro.atualizado_em };
          return { data: { atualizado_em: this.registro.atualizado_em }, error: null };
        } finally {
          servidor.concorrentes--;
        }
      }
    };
    return builder;
  }
}

function montarContexto({ dbInicial, servidor, controle = {} }) {
  const estado = { ocupado: false };
  const mapa = new Map(Object.entries(controle));
  const context = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    db: dbInicial,
    crmClient: servidor,
    localDataKey: 'crm',
    navigator: { onLine: true },
    localStorage: {
      getItem: (k) => (mapa.has(k) ? mapa.get(k) : null),
      setItem: (k, v) => mapa.set(k, String(v)),
      removeItem: (k) => mapa.delete(k)
    },
    document: {
      hidden: false,
      activeElement: null,
      querySelectorAll: () => [],
      querySelector: () => (estado.ocupado ? {} : null),
      addEventListener: () => {}
    },
    window: { addEventListener: () => {} },
    normalizar: (d) => {
      if (!d || !Array.isArray(d.clientes)) return null;
      ['orcamentos', 'produtos', 'backups', 'auditoria'].forEach((k) => {
        if (!Array.isArray(d[k])) d[k] = [];
      });
      return d;
    },
    prepararPrimeiroUso: (d) => d,
    baseVazia: () => dadosBase()
  };
  const preamble = `
    let nuvemLigada = false, nuvemPronta = false, nuvemTimer = null;
    let nuvemStatus = 'off', nuvemVersaoRemota = null, nuvemConflito = false;
    let nuvemRevisaoLocal = 0, nuvemEnviando = false;
    let nuvemFilaEnvio = Promise.resolve(), nuvemTentativas = 0;
    let nuvemRetryTimer = null, nuvemRetryEsperas = [5000, 15000, 30000, 60000];
    let nuvemPullTimer = null, nuvemPullIntervalo = 30000, nuvemPuxando = false;
    let nuvemRemotoAguardando = null, nuvemBaseSincronizada = null;
    let nuvemListenersLigados = false;
    function persistirDadosLocal(){ globalThis.__persistido = JSON.parse(JSON.stringify(db)); return true; }
    function auditar(acao, detalhe){ if(!Array.isArray(db.auditoria)) db.auditoria=[]; db.auditoria.unshift({id:'audit-'+db.auditoria.length, acao, detalhe}); }
    function render(){}
    function aplicarMarca(){}
    function aplicarPermissoes(){}
    function toast(){}
    globalThis.__estado = () => ({ status: nuvemStatus, conflito: nuvemConflito,
      versao: nuvemVersaoRemota, pendente: nuvemTemPendenteLocal(),
      aguardando: !!nuvemRemotoAguardando });
    globalThis.__retry = (v) => { nuvemRetryEsperas = v; };
    globalThis.__revisao = () => { nuvemRevisaoLocal++; };
    globalThis.__parar = () => nuvemPararVigilancia();
  `;
  runInNewContext(preamble + FUNCOES_SYNC.map(extrair).join('\n'), context);
  return { context, estado, mapa };
}

const V1 = '2026-12-15T10:00:00.000Z';
const V2 = '2026-12-15T11:00:00.000Z';

test('sync: saves paralelos são serializados, sem conflito falso', async () => {
  const servidor = new ServidorFalso();
  servidor.row = { dados: dadosBase(), atualizado_em: V1 };
  const { context, mapa } = montarContexto({
    dbInicial: dadosBase(), servidor, controle: { crm_sync_at: V1 }
  });
  await context.iniciarNuvem();
  servidor.atraso = 40;
  context.db.clientes[0].nome = 'Editado 1';
  mapa.set('crm_sync_pendente', '1');
  context.__revisao();
  const p1 = context.nuvemSalvarAgora();
  await dormir(5);
  context.db.clientes[0].nome = 'Editado 2';
  mapa.set('crm_sync_pendente', '1');
  context.__revisao();
  const p2 = context.nuvemSalvarAgora();
  await Promise.all([p1, p2]);
  assert.equal(servidor.maxConcorrentes, 1);
  assert.equal(servidor.row.dados.clientes[0].nome, 'Editado 2');
  assert.equal(context.__estado().conflito, false);
  assert.equal(context.__estado().pendente, false);
  context.__parar();
});

test('sync: erro transitório tenta de novo sozinho e sincroniza', async () => {
  const servidor = new ServidorFalso();
  servidor.row = { dados: dadosBase(), atualizado_em: V1 };
  const { context, mapa } = montarContexto({
    dbInicial: dadosBase(), servidor, controle: { crm_sync_at: V1 }
  });
  await context.iniciarNuvem();
  context.__retry([5, 5, 5, 5]);
  servidor.falhasUpdate = 1;
  context.db.clientes[0].nome = 'Depois do retry';
  mapa.set('crm_sync_pendente', '1');
  context.__revisao();
  assert.equal(await context.nuvemSalvarAgora(), false);
  assert.equal(context.__estado().status, 'pendente');
  await dormir(80);
  assert.ok(servidor.tentativasUpdate >= 2);
  assert.equal(servidor.row.dados.clientes[0].nome, 'Depois do retry');
  assert.equal(context.__estado().pendente, false);
  assert.equal(context.__estado().status, 'ok');
  context.__parar();
});

test('sync: abrir sem pendência não envia nada e preserva backups e papel', async () => {
  const servidor = new ServidorFalso();
  const remoto = dadosBase();
  remoto.clientes[0].nome = 'Veio da nuvem';
  remoto.backups = [{ id: 'bk-remoto', dados: { clientes: [] } }];
  servidor.row = { dados: remoto, atualizado_em: V1 };
  const local = dadosBase();
  local.backups = [{ id: 'bk-local', dados: { clientes: [] } }];
  local.role = 'admin';
  const { context } = montarContexto({
    dbInicial: local, servidor, controle: { crm_sync_at: V1 }
  });
  await context.iniciarNuvem();
  assert.equal(servidor.updates + servidor.inserts, 0);
  assert.equal(context.db.clientes[0].nome, 'Veio da nuvem');
  assert.deepEqual(context.db.backups.map((b) => b.id), ['bk-local']);
  assert.equal(context.db.role, 'admin');
  assert.equal(context.__estado().status, 'ok');
  context.__parar();
});

test('sync: abrir com pendência envia; sem linha remota, cria', async () => {
  const servidor = new ServidorFalso();
  servidor.row = { dados: dadosBase(), atualizado_em: V1 };
  const local = dadosBase();
  local.clientes[0].nome = 'Pendente da abertura';
  const a = montarContexto({
    dbInicial: local, servidor,
    controle: { crm_sync_at: V1, crm_sync_pendente: '1' }
  });
  await a.context.iniciarNuvem();
  assert.equal(servidor.updates, 1);
  assert.equal(servidor.row.dados.clientes[0].nome, 'Pendente da abertura');
  assert.equal(a.context.__estado().pendente, false);
  a.context.__parar();

  const servidorNovo = new ServidorFalso();
  const b = montarContexto({ dbInicial: dadosBase(), servidor: servidorNovo });
  await b.context.iniciarNuvem();
  assert.equal(servidorNovo.inserts, 1);
  assert.equal(servidorNovo.row.dados.clientes.length, 2);
  b.context.__parar();
});

test('sync: payload da nuvem não leva backups internos', async () => {
  const servidor = new ServidorFalso();
  servidor.row = { dados: dadosBase(), atualizado_em: V1 };
  const { context, mapa } = montarContexto({
    dbInicial: dadosBase(), servidor, controle: { crm_sync_at: V1 }
  });
  await context.iniciarNuvem();
  context.db.backups = [{ id: 'bk', dados: { clientes: [{ id: 'x', nome: 'SEGREDO-BACKUP' }] } }];
  context.db.clientes[0].nome = 'Editado';
  mapa.set('crm_sync_pendente', '1');
  context.__revisao();
  assert.equal(await context.nuvemSalvarAgora(), true);
  const payload = servidor.payloads.at(-1);
  assert.deepEqual(payload.backups, []);
  assert.ok(!JSON.stringify(payload).includes('SEGREDO-BACKUP'));
  assert.equal(context.db.backups.length, 1);
  context.__parar();
});

test('sync: pull aplica mudança do outro aparelho sem pendência local', async () => {
  const servidor = new ServidorFalso();
  servidor.row = { dados: dadosBase(), atualizado_em: V1 };
  const { context } = montarContexto({
    dbInicial: dadosBase(), servidor, controle: { crm_sync_at: V1 }
  });
  await context.iniciarNuvem();
  context.db.role = 'admin';
  context.db.backups = [{ id: 'bk-local', dados: { clientes: [] } }];
  const remoto = dadosBase();
  remoto.clientes[1].nome = 'Editado no computador';
  servidor.row = { dados: remoto, atualizado_em: V2 };
  assert.equal(await context.nuvemVerificarRemoto(), true);
  assert.equal(context.db.clientes[1].nome, 'Editado no computador');
  assert.equal(context.db.role, 'admin');
  assert.deepEqual(context.db.backups.map((b) => b.id), ['bk-local']);
  assert.equal(servidor.updates, 0);
  assert.equal(context.__estado().versao, V2);
  context.__parar();
});

test('sync: pull com modal aberto aguarda e aplica depois', async () => {
  const servidor = new ServidorFalso();
  servidor.row = { dados: dadosBase(), atualizado_em: V1 };
  const { context, estado } = montarContexto({
    dbInicial: dadosBase(), servidor, controle: { crm_sync_at: V1 }
  });
  await context.iniciarNuvem();
  const remoto = dadosBase();
  remoto.clientes[0].nome = 'Novo do outro aparelho';
  servidor.row = { dados: remoto, atualizado_em: V2 };
  estado.ocupado = true;
  await context.nuvemVerificarRemoto();
  assert.equal(context.db.clientes[0].nome, 'Cliente A');
  assert.equal(context.__estado().aguardando, true);
  assert.equal(context.__estado().status, 'atualizacao');
  estado.ocupado = false;
  assert.equal(await context.nuvemAplicarRemotoAguardando(), true);
  assert.equal(context.db.clientes[0].nome, 'Novo do outro aparelho');
  assert.equal(context.__estado().status, 'ok');
  context.__parar();
});

test('sync: celular e computador editando itens diferentes mantém os dois', async () => {
  const servidor = new ServidorFalso();
  servidor.row = { dados: dadosBase(), atualizado_em: V1 };
  const { context, mapa } = montarContexto({
    dbInicial: dadosBase(), servidor, controle: { crm_sync_at: V1 }
  });
  await context.iniciarNuvem();
  context.db.clientes[0].nome = 'A editado no celular';
  context.db.clientes[0].atualizadoEm = '2026-12-15T12:00';
  mapa.set('crm_sync_pendente', '1');
  context.__revisao();
  const remoto = dadosBase();
  remoto.clientes[1].nome = 'B editado no computador';
  remoto.clientes[1].atualizadoEm = '2026-12-15T12:01';
  servidor.row = { dados: remoto, atualizado_em: V2 };
  assert.equal(await context.nuvemSalvarAgora(), true);
  assert.equal(servidor.row.dados.clientes[0].nome, 'A editado no celular');
  assert.equal(servidor.row.dados.clientes[1].nome, 'B editado no computador');
  assert.equal(context.db.clientes[1].nome, 'B editado no computador');
  assert.equal(context.__estado().conflito, false);
  assert.equal(context.__estado().pendente, false);
  context.__parar();
});

test('sync: mesclagem resolve exclusão contra edição e contra item parado', async () => {
  const servidor = new ServidorFalso();
  const { context } = montarContexto({ dbInicial: dadosBase(), servidor });
  const base = dadosBase();
  base.clientes.push({ id: 'c', nome: 'Cliente C', atualizadoEm: '2026-12-15T10:00' });
  const local = clone(base);
  local.clientes = [
    { id: 'a', nome: 'A editado aqui', atualizadoEm: '2026-12-15T12:00' },
    { id: 'c', nome: 'Cliente C', atualizadoEm: '2026-12-15T10:00' },
    { id: 'e', nome: 'Novo daqui', atualizadoEm: '2026-12-15T12:00' }
  ];
  local.seqOrc = 5;
  local.emissor.telefone = '222';
  const remoto = clone(base);
  remoto.clientes = [
    { id: 'b', nome: 'B editado lá', atualizadoEm: '2026-12-15T12:00' },
    { id: 'd', nome: 'Novo de lá', atualizadoEm: '2026-12-15T12:00' }
  ];
  remoto.seqOrc = 3;
  remoto.emissor.nome = 'SUPORT MAX LTDA';
  const { dados } = context.mesclarTresVias(base, local, remoto);
  const porId = Object.fromEntries(dados.clientes.map((c) => [c.id, c.nome]));
  assert.equal(porId.a, 'A editado aqui');
  assert.equal(porId.b, 'B editado lá');
  assert.equal(porId.c, undefined);
  assert.equal(porId.d, 'Novo de lá');
  assert.equal(porId.e, 'Novo daqui');
  assert.equal(dados.seqOrc, 5);
  assert.equal(dados.emissor.telefone, '222');
  assert.equal(dados.emissor.nome, 'SUPORT MAX LTDA');
  context.__parar();
});

test('sync: mesmo item editado nos dois lados vence o mais recente', async () => {
  const servidor = new ServidorFalso();
  const { context } = montarContexto({ dbInicial: dadosBase(), servidor });
  const base = dadosBase();
  const local = clone(base);
  local.clientes[0] = { id: 'a', nome: 'Versão antiga', atualizadoEm: '2026-12-15T11:00' };
  const remoto = clone(base);
  remoto.clientes[0] = { id: 'a', nome: 'Versão nova', atualizadoEm: '2026-12-15T12:00' };
  const { dados } = context.mesclarTresVias(base, local, remoto);
  assert.equal(dados.clientes[0].nome, 'Versão nova');
  context.__parar();
});
