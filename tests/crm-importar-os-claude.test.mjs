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
  const linha = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\{[^\\n]*\\}$`, 'm'));
  if (linha) return linha[0];
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome} no CRM-basico.js`);
  return match[0];
}
function codigoDe(obj) {
  return 'SUPORTMAX-OS-v1:' + Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}
const DISTAK = {
  clienteNome: 'DISTAK ACESSÓRIOS',
  descricao: 'Infraestrutura de rede lógica e CFTV com reaproveitamento de 16 câmeras e computadores',
  valor: 2000,
  obs: 'Materiais comprados pela Distak, conforme a relação de materiais.',
  checklist: ['Reparo do cabeamento de rede', 'Instalar e configurar o DVR']
};

function montarContexto({ clientes = [], ordens = [], admin = true } = {}) {
  const eventos = { salvou: 0, auditoria: [] };
  let uidN = 0; let seq = 41;
  const ctx = {
    console, atob, TextDecoder,
    db: { clientes, ordens, seqOS: seq },
    uid: () => 'uid' + (++uidN),
    agoraDT: () => '2026-12-17T19:40',
    hojeISO: () => '2026-12-17',
    novoNumeroOS: () => 'OS-2026-' + String(++seq).padStart(4, '0'),
    salvar: () => { eventos.salvou++; },
    auditar: (acao, detalhe) => eventos.auditoria.push({ acao, detalhe }),
    souAdmin: () => admin
  };
  const nomes = ['dataDeISO', 'esc', 'brl', 'fmtData', 'buscarCli', 'listaOrdens',
    'itensOS', 'itemBruto', 'itemDescV', 'itemTotal', 'subtotalOS', 'valorServicoOS', 'totalOS',
    'nomeClienteOrdem', 'normalizarImportOS', 'textoImportOS', 'dinheiroImportOS',
    'dataImportOS', 'decodificarJSONImport', 'decodificarCodigoImportOS', 'totalImportOS',
    'clienteExistenteImportOS', 'duplicadaImportOS', 'previaImportOS',
    'htmlPreviaImportOS', 'salvarImportOS'];
  const constantes = app.match(/^const IMPORT_OS_(?:PREFIXO|LIMITE) = [^;]+;/gm);
  assert.equal(constantes.length, 2, 'constantes da importação presentes');
  const codigo = [...constantes, ...nomes.map(extrair),
    `globalThis.__api = { ${nomes.join(', ')} };`].join('\n');
  runInNewContext(codigo, ctx);
  return { api: ctx.__api, db: ctx.db, eventos };
}

test('importar OS: código válido decodifica, prévia e cria OS aberta com número novo', () => {
  const { api, db, eventos } = montarContexto();
  const dados = api.decodificarCodigoImportOS('  ' + codigoDe(DISTAK) + '\n');
  assert.equal(dados.clienteNome, 'DISTAK ACESSÓRIOS');
  assert.equal(dados.valor, 2000);
  const previa = api.previaImportOS(dados);
  assert.equal(previa.cliente, null);
  assert.equal(previa.duplicada, null);
  assert.equal(previa.total, 2000);
  const os = api.salvarImportOS(dados, false);
  assert.equal(os.numero, 'OS-2026-0042');
  assert.equal(os.status, 'aberta');
  assert.equal(os.data, '2026-12-17', 'sem data no código, abertura é hoje');
  assert.equal(os.prazo, '');
  assert.equal(os.valor, 2000);
  assert.equal(os.descricao, DISTAK.descricao);
  assert.equal(os.criadoEm, '2026-12-17T19:40');
  assert.deepEqual(JSON.parse(JSON.stringify(os.checklist.map((c) => [c.tarefa, c.feito]))),
    DISTAK.checklist.map((t) => [t, false]));
  assert.equal(db.ordens[0], os);
  assert.equal(eventos.salvou, 1, 'salva uma vez, pelo salvar() de sempre');
  assert.match(eventos.auditoria[0].detalhe, /importada do Muse/);
});

test('importar OS: cliente novo nasce mínimo, só com o nome', () => {
  const { api, db } = montarContexto();
  const os = api.salvarImportOS(api.decodificarCodigoImportOS(codigoDe(DISTAK)), false);
  assert.equal(db.clientes.length, 1);
  const c = db.clientes[0];
  assert.equal(os.clienteId, c.id);
  assert.equal(c.nome, 'DISTAK ACESSÓRIOS');
  assert.equal(c.telefone, '');
  assert.equal(c.cnpj, '');
  assert.equal(c.status, 'novo');
  assert.deepEqual(JSON.parse(JSON.stringify(c.contatos)), []);
});

test('importar OS: cliente existente casa sem acento/caixa e não duplica cadastro', () => {
  const existente = { id: 'c9', nome: 'Distak Acessorios', contatos: [] };
  const { api, db } = montarContexto({ clientes: [existente] });
  const dados = api.decodificarCodigoImportOS(codigoDe(DISTAK));
  assert.equal(api.previaImportOS(dados).cliente, existente);
  const os = api.salvarImportOS(dados, false);
  assert.equal(db.clientes.length, 1);
  assert.equal(os.clienteId, 'c9');
  assert.equal(os.clienteNome, 'Distak Acessorios');
});

test('importar OS: itens somam ao total e entram no formato da OS', () => {
  const { api } = montarContexto();
  const dados = api.decodificarCodigoImportOS(codigoDe({
    clienteNome: 'Loja X', descricao: 'Troca de câmeras', valor: 300,
    data: '2026-12-18', prazo: '2026-12-20', responsavel: 'Cláudio',
    itens: [{ desc: 'Câmera IP', qtd: 2, unit: 350.5 }, { desc: 'Conector', qtd: 10, unit: 2 }]
  }));
  assert.equal(api.totalImportOS(dados), 1021);
  const os = api.salvarImportOS(dados, false);
  assert.equal(os.data, '2026-12-18');
  assert.equal(os.prazo, '2026-12-20');
  assert.equal(os.responsavel, 'Cláudio');
  assert.equal(os.itens.length, 2);
  assert.deepEqual(
    JSON.parse(JSON.stringify(os.itens.map((i) => [i.desc, i.qtd, i.unit, i.produtoId, i.descItem, i.descTipo]))),
    [['Câmera IP', 2, 350.5, '', 0, '%'], ['Conector', 10, 2, '', 0, '%']]);
  assert.ok(os.itens.every((i) => i.id));
});

test('importar OS: duplicada trava a criação até confirmação explícita', () => {
  const cliente = { id: 'c1', nome: 'DISTAK ACESSÓRIOS', contatos: [] };
  const antiga = {
    id: 'os1', numero: 'OS-2026-0040', clienteId: 'c1', clienteNome: cliente.nome,
    descricao: DISTAK.descricao, valor: 2000, itens: [], data: '2026-12-10', status: 'aberta'
  };
  const { api, db, eventos } = montarContexto({ clientes: [cliente], ordens: [antiga] });
  const dados = api.decodificarCodigoImportOS(codigoDe(DISTAK));
  const previa = api.previaImportOS(dados);
  assert.equal(previa.duplicada.numero, 'OS-2026-0040');
  assert.throws(() => api.salvarImportOS(dados, false), /Já existe a OS OS-2026-0040/);
  assert.equal(db.ordens.length, 1, 'nada salvo sem a confirmação extra');
  assert.equal(eventos.salvou, 0);
  const os = api.salvarImportOS(dados, true);
  assert.equal(db.ordens.length, 2);
  assert.notEqual(os.id, antiga.id);
});

test('importar OS: OS cancelada igual não bloqueia, data diferente também não', () => {
  const cliente = { id: 'c1', nome: 'DISTAK ACESSÓRIOS', contatos: [] };
  const base = {
    clienteId: 'c1', clienteNome: cliente.nome, descricao: DISTAK.descricao,
    valor: 2000, itens: [], data: '2026-12-10'
  };
  const cancelada = montarContexto({
    clientes: [cliente], ordens: [{ ...base, id: 'a', numero: 'OS-1', status: 'cancelada' }]
  });
  assert.equal(cancelada.api.previaImportOS(
    cancelada.api.decodificarCodigoImportOS(codigoDe(DISTAK))).duplicada, null);
  const outraData = montarContexto({
    clientes: [cliente], ordens: [{ ...base, id: 'b', numero: 'OS-2', status: 'aberta' }]
  });
  const dados = outraData.api.decodificarCodigoImportOS(
    codigoDe({ ...DISTAK, data: '2026-12-19' }));
  assert.equal(outraData.api.previaImportOS(dados).duplicada, null);
});

test('importar OS: código inválido ou lixo é recusado e nada é salvo', () => {
  const { api, db, eventos } = montarContexto();
  const ruins = [
    '', '   ', 'oi, cria uma OS pra mim', 'SUPORTMAX-OS-v1:',
    'SUPORTMAX-OS-v1:!!!', 'SUPORTMAX-OS-v1:abc',
    'SUPORTMAX-OS-v2:' + Buffer.from('{}').toString('base64url'),
    codigoDe([1, 2]), codigoDe({ descricao: 'x', valor: 1 }),
    codigoDe({ clienteNome: 'X', valor: 1 }),
    codigoDe({ clienteNome: 'X', descricao: 'y' }),
    codigoDe({ clienteNome: 'X', descricao: 'y', valor: 1, surpresa: true }),
    'SUPORTMAX-OS-v1:' + 'A'.repeat(20001)
  ];
  for (const ruim of ruins) {
    assert.throws(() => api.decodificarCodigoImportOS(ruim), /Muse|Cole|grande demais|não é um código/, JSON.stringify(ruim).slice(0, 60));
  }
  assert.equal(db.ordens.length, 0);
  assert.equal(db.clientes.length, 0);
  assert.equal(eventos.salvou, 0);
});

test('importar OS: valor, datas, itens e checklist são validados com rigor', () => {
  const { api } = montarContexto();
  const ruins = [
    { ...DISTAK, valor: -1 }, { ...DISTAK, valor: '2000' },
    { ...DISTAK, valor: 1000001 }, { ...DISTAK, data: '17/12/2026' },
    { ...DISTAK, data: '2026-02-30' }, { ...DISTAK, prazo: 'ontem' },
    { ...DISTAK, data: '2026-12-20', prazo: '2026-12-19' },
    { ...DISTAK, itens: 'câmera' },
    { ...DISTAK, itens: [{ desc: 'Câmera', qtd: 0, unit: 10 }] },
    { ...DISTAK, itens: [{ desc: 'Câmera', qtd: 1, unit: -5 }] },
    { ...DISTAK, itens: [{ qtd: 1, unit: 10 }] },
    { ...DISTAK, itens: [{ desc: 'Câmera', produtoId: 'p1' }] },
    { ...DISTAK, checklist: ['ok', 42] },
    { ...DISTAK, checklist: Array(51).fill('tarefa') },
    { ...DISTAK, descricao: 'x'.repeat(801) }
  ];
  for (const ruim of ruins) {
    assert.throws(() => api.decodificarCodigoImportOS(codigoDe(ruim)), /Muse/);
  }
  const ok = api.decodificarCodigoImportOS(codigoDe({ ...DISTAK, valor: 1999.999 }));
  assert.equal(ok.valor, 2000, 'valor arredonda para centavos');
});

test('importar OS: prévia escapa HTML malicioso de cliente e descrição', () => {
  const { api } = montarContexto();
  const dados = api.decodificarCodigoImportOS(codigoDe({
    clienteNome: '<script>alert(1)</script>',
    descricao: '"><img src=x onerror=alert(2)>',
    valor: 10, obs: "<b>negrito</b> & 'aspas'",
    checklist: ['<svg onload=alert(3)>']
  }));
  const html = api.htmlPreviaImportOS(dados, api.previaImportOS(dados));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<svg'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&quot;&gt;&lt;img'));
  assert.ok(html.includes('R$'));
  assert.ok(html.includes('novo — será cadastrado só com o nome'));
});

test('importar OS: usuário comum não importa (valor e cliente novo são do admin)', () => {
  const { api, db, eventos } = montarContexto({ admin: false });
  const dados = api.decodificarCodigoImportOS(codigoDe(DISTAK));
  assert.throws(() => api.salvarImportOS(dados, false), /administrador/);
  assert.equal(db.ordens.length, 0);
  assert.equal(db.clientes.length, 0);
  assert.equal(eventos.salvou, 0);
});

test('importar OS: botão só para admin, modal isento das maiúsculas e sem eval', () => {
  assert.ok(app.includes("souAdmin())?'<button class=\"btn ghost\" id=\"btnImportarOSClaude\">📥 Importar OS do Muse</button>'"));
  assert.ok(app.includes("btnImpOS.addEventListener('click', abrirImportarOSClaude)"));
  assert.ok(app.includes('id="impOSCodigo" class="imp-os-codigo" rows="5" data-nao-maiusculas="1"'),
    'código base64 é sensível a caixa: campo fora do maiusculasEmTudo');
  assert.ok(app.includes('autocapitalize="off"'));
  const trecho = app.slice(app.indexOf('IMPORTAR OS DO CLAUDE'), app.indexOf('function formOrdem'));
  assert.ok(!trecho.includes('eval('));
  assert.ok(trecho.includes("view = 'ordens'"));
  assert.ok(trecho.includes('verOrdem(os.id)'));
  assert.ok(trecho.includes('btnCriar.disabled = !!previa.duplicada'));
});

test('importar OS: css mobile sem estouro horizontal e cache ainda v125 (não publicado)', () => {
  assert.ok(css.includes('.imp-os,.imp-os>*{min-width:0;max-width:100%}'));
  assert.ok(css.includes('.imp-os-codigo{width:100%;max-width:100%;min-width:0;word-break:break-all'));
  assert.ok(css.includes('.imp-os-linha>strong{flex:1 1 180px;min-width:0'));
  assert.ok(css.includes('overflow-wrap:anywhere'));
  assert.ok(sw.includes('suportmax-crm-v138'), 'protótipo não mexe no cache publicado');
});
