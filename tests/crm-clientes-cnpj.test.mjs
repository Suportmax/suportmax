import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

function trecho(inicio, fim) {
  const a = app.indexOf(inicio), b = app.indexOf(fim);
  assert.ok(a >= 0 && b > a, `trecho ${inicio}`);
  return app.slice(a, b);
}

function montar(dbExtra = {}) {
  const ctx = {
    console,
    db: { clientes: [], orcamentos: [], ordens: [], contratos: [], contratosServico: [],
      boletos: [], tarefas: [], lancamentos: [], auditoria: [], ...dbExtra },
    __auditoria: []
  };
  const codigo = [
    "const STAGES=[{id:'novo'},{id:'fechado'},{id:'perdido'}];",
    'function stageNormal(id){ return id; }',
    "function hojeISO(){ return '2026-12-15'; }",
    'function agoraDT(){ return "2026-12-15T18:30"; }',
    'function diasAte(iso){ if(!iso) return null; const d=new Date(String(iso).slice(0,10)+"T12:00:00"); const h=new Date("2026-12-15T12:00:00"); return Math.round((d-h)/86400000); }',
    'function ultimoContato(c){ return null; }',
    'function contratoAtivo(c){ return !!c && c.status==="ativo"; }',
    'function valorMensalContrato(c){ return Number(c.valor)||0; }',
    'function statusBoleto(b){ return b.status||"aberto"; }',
    'function totalOrc(o){ return Number(o.total)||0; }',
    'function orcAprovadoOuAguardandoPagamento(o){ return o.status==="aprovado"; }',
    'function pagoOrc(o){ return 0; }',
    'function abertoOrc(o){ return Number(o.total)||0; }',
    'function totalOS(o){ return Number(o.total)||0; }',
    'function auditar(t,m){ __auditoria.push(m); }',
    trecho('/* CLIENTES-CORE-INICIO', '/* CLIENTES-CORE-FIM */'),
    `globalThis.__api={cnpjValidoCli,faltasNfeCliente,clienteProntoNfe,dadosClienteDeCnpjApi,
      dadosClienteDeCnpjWsApi,escolherIeCliente,normalizarInscricoesEstaduais,
      planoAtualizacaoCnpjCliente,aplicarAtualizacaoCnpjCliente,selecionarClientesCnpj,
      consultarCnpjsClientes};`
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx;
}

const respostaApi = (extra = {}) => ({
  razao_social: 'PADARIA CENTRAL COMERCIO DE ALIMENTOS LTDA',
  nome_fantasia: 'Padaria Central',
  descricao_situacao_cadastral: 'ATIVA',
  cnae_fiscal: 4721102,
  cnae_fiscal_descricao: 'Padaria e confeitaria com predominância de revenda',
  descricao_tipo_logradouro: 'RUA',
  logradouro: 'DAS FLORES',
  numero: '123',
  complemento: 'LOJA 2',
  bairro: 'CENTRO',
  municipio: 'LAURO DE FREITAS',
  uf: 'BA',
  cep: '42738875',
  ddd_telefone_1: '7133334444',
  email: 'CONTATO@PADARIA.EXEMPLO.COM',
  ...extra
});

const respostaCnpjWs = (extra = {}) => ({
  razao_social: 'PADARIA CENTRAL COMERCIO DE ALIMENTOS LTDA',
  estabelecimento: {
    nome_fantasia: 'Padaria Central',
    situacao_cadastral: 'Ativa',
    tipo_logradouro: 'RUA', logradouro: 'DAS FLORES', numero: '123',
    complemento: 'LOJA 2', bairro: 'CENTRO', cep: '42738875',
    ddd1: '71', telefone1: '33334444', email: 'contato@padaria.exemplo.com',
    estado: { sigla: 'BA', nome: 'Bahia' },
    cidade: { nome: 'Lauro de Freitas', ibge_id: 2919207 },
    atividade_principal: { subclasse: '4721-1/02', descricao: 'Padaria e confeitaria' },
    inscricoes_estaduais: [
      { inscricao_estadual: '123456789', ativo: true, estado: { sigla: 'BA' } },
      { inscricao_estadual: '987654321', ativo: false, estado: { sigla: 'BA' } }
    ],
    ...extra
  }
});

const clienteBase = (extra = {}) => ({
  id: 'c1', nome: 'Padaria do Zé', empresa: '', telefone: '(71) 99999-0001',
  email: '', cnpj: '11.222.333/0001-81', ie: '', cep: '', endereco: '', numero: '',
  bairro: '', municipio: '', uf: '', codMun: '', contatos: [], ...extra
});

test('mapeamento BrasilAPI: razão social, endereço, situação, CNAE, sem IE inventada', () => {
  const { __api } = montar();
  const d = __api.dadosClienteDeCnpjApi(respostaApi());
  assert.equal(d.razaoSocial, 'PADARIA CENTRAL COMERCIO DE ALIMENTOS LTDA');
  assert.equal(d.empresa, 'Padaria Central');
  assert.equal(d.endereco, 'RUA DAS FLORES');
  assert.equal(d.numero, '123');
  assert.equal(d.complemento, 'LOJA 2');
  assert.equal(d.cep, '42738-875');
  assert.equal(d.situacaoCadastral, 'ATIVA');
  assert.ok(d.cnaePrincipal.startsWith('4721102'));
  assert.equal(d.telefone, '(71) 3333-4444');
  assert.equal(d.email, 'contato@padaria.exemplo.com');
  assert.equal(d.codMun, ''); // sem IBGE de 7 dígitos na resposta: não inventa
  assert.equal(d.ie, '');
  assert.equal(d.ieStatus, 'pendente'); // BrasilAPI não traz IE
  const comIbge = __api.dadosClienteDeCnpjApi(respostaApi({ codigo_municipio_ibge: 2919207 }));
  assert.equal(comIbge.codMun, '2919207');
  const tom = __api.dadosClienteDeCnpjApi(respostaApi({ codigo_municipio: 3849 }));
  assert.equal(tom.codMun, ''); // código TOM de 4 dígitos não é IBGE
});

test('prévia preencher: só vazios/inválidos, nome principal e telefone preservados', () => {
  const { __api } = montar();
  const c = clienteBase({ endereco: 'Rua Antiga', cep: '123', uf: 'XX' });
  const dados = __api.dadosClienteDeCnpjApi(respostaApi());
  const plano = __api.planoAtualizacaoCnpjCliente(c, dados, { modo: 'preencher' });
  const campos = plano.map(a => a.campo);
  assert.ok(campos.includes('razaoSocial'));
  assert.ok(campos.includes('empresa'));
  assert.ok(campos.includes('cep'));       // inválido é corrigido
  assert.ok(campos.includes('uf'));        // inválida é corrigida
  assert.ok(campos.includes('email'));
  assert.ok(!campos.includes('endereco')); // preenchido não é mexido
  assert.ok(!campos.includes('telefone')); // preenchido não é mexido
  assert.ok(!campos.includes('nome'));     // nome do dia a dia preservado
  const altCep = plano.find(a => a.campo === 'cep');
  assert.equal(altCep.antes, '123');
  assert.equal(altCep.depois, '42738-875');
});

test('prévia atualizar tudo + trocar nome só com opção marcada; retorno vazio nunca apaga', () => {
  const { __api } = montar();
  const c = clienteBase({ endereco: 'Rua Antiga', empresa: 'Nome Antigo' });
  const dados = __api.dadosClienteDeCnpjApi(respostaApi({ email: '', bairro: '' }));
  const plano = __api.planoAtualizacaoCnpjCliente(c, dados, { modo: 'tudo', trocarNome: true });
  const campos = plano.map(a => a.campo);
  assert.ok(campos.includes('endereco'));
  assert.ok(campos.includes('empresa'));
  assert.ok(campos.includes('nome'));
  assert.ok(!campos.includes('email'));  // API vazia não apaga
  assert.ok(!campos.includes('bairro')); // API vazia não apaga
  const semTroca = __api.planoAtualizacaoCnpjCliente(c, dados, { modo: 'tudo' });
  assert.ok(!semTroca.map(a => a.campo).includes('nome'));
});

test('aplicar: grava campos, data da atualização e nunca IE', () => {
  const { __api } = montar();
  const c = clienteBase();
  const dados = __api.dadosClienteDeCnpjApi(respostaApi({ codigo_municipio_ibge: '2919207' }));
  const plano = __api.planoAtualizacaoCnpjCliente(c, dados, { modo: 'preencher' });
  const n = __api.aplicarAtualizacaoCnpjCliente(c, [...plano,
    { campo: 'ie', rotulo: 'IE', antes: '', depois: '999999' }], '2026-12-15T18:30');
  // alteração de IE sem ieConfirmada é ignorada (proteção contra IE inventada)
  assert.ok(n >= 10);
  assert.equal(c.razaoSocial, 'PADARIA CENTRAL COMERCIO DE ALIMENTOS LTDA');
  assert.equal(c.codMun, '2919207');
  assert.equal(c.ie, ''); // IE sem confirmação não entra
  assert.equal(c.cnpjAtualizadoEm, '2026-12-15T18:30');
  // continua faltando só a IE para NF-e
  assert.deepEqual([...__api.faltasNfeCliente(c)], ['IE (ou ISENTO)']);
});

test('seleção: PF, sem CNPJ e inválido fora; atualizado recente pulado', () => {
  const { __api } = montar();
  const lista = [
    clienteBase({ id: 'pj' }),
    clienteBase({ id: 'pf', cnpj: '', cpf: '529.982.247-25' }),
    clienteBase({ id: 'sem', cnpj: '', cpf: '' }),
    clienteBase({ id: 'inv', cnpj: '11.222.333/0001-82' }),
    clienteBase({ id: 'recente', cnpj: '64.103.177/0001-04', cnpjAtualizadoEm: '2026-12-10T10:00' }),
    clienteBase({ id: 'antigo', cnpj: '00.000.000/0001-91', cnpjAtualizadoEm: '2026-10-01T10:00' })
  ];
  const sel = __api.selecionarClientesCnpj(lista, { pularDias: 30 });
  assert.deepEqual([...sel.consultar.map(c => c.id)], ['pj', 'antigo']);
  assert.deepEqual([...sel.pulados.map(x => x.cliente.id)], ['recente']);
  assert.equal(sel.fora.length, 3);
  assert.ok(sel.fora.some(x => x.motivo.startsWith('PF')));
  assert.ok(sel.fora.some(x => x.motivo === 'CNPJ inválido'));
  const semPular = __api.selecionarClientesCnpj(lista, { pularDias: 0 });
  assert.equal(semPular.consultar.length, 3);
  assert.equal(semPular.pulados.length, 0);
});

test('consulta em lote mockada: CNPJ.ws com IE, fallback BrasilAPI, limite sem travar', async () => {
  const { __api } = montar();
  const clientes = [
    clienteBase({ id: 'ok' }),
    clienteBase({ id: 'nf', cnpj: '64.103.177/0001-04' }),
    clienteBase({ id: 'limite', cnpj: '00.000.000/0001-91' })
  ];
  const chamadas = [];
  const fetchFn = async (url) => {
    chamadas.push(url);
    if (url.includes('publica.cnpj.ws') && url.includes('11222333000181'))
      return { ok: true, status: 200, json: async () => respostaCnpjWs() };
    if (url.includes('publica.cnpj.ws') && url.includes('64103177000104'))
      return { ok: false, status: 404, json: async () => ({}) };
    if (url.includes('publica.cnpj.ws') && url.includes('00000000000191'))
      return { ok: false, status: 429, json: async () => ({}) };
    if (url.includes('brasilapi') && url.includes('00000000000191'))
      return { ok: true, status: 200, json: async () => respostaApi() };
    if (url.includes('viacep'))
      return { ok: true, status: 200, json: async () => ({ ibge: '2919207' }) };
    throw new Error('url inesperada ' + url);
  };
  let progresso = 0;
  const { resultados, cancelado, limiteWs } = await __api.consultarCnpjsClientes(clientes, {
    fetchFn, pausaMs: 0, pausaWsMs: 0, sleepFn: async () => {}, onProgress: () => progresso++
  });
  assert.equal(cancelado, false);
  assert.equal(limiteWs, true);
  assert.equal(resultados.length, 3);
  assert.equal(resultados[0].erro, '');
  assert.equal(resultados[0].dados.ie, '123456789');
  assert.equal(resultados[0].dados.ieStatus, 'ativa');
  assert.equal(resultados[0].dados.codMun, '2919207');
  assert.ok(resultados[1].erro.includes('não encontrado'));
  // limite na CNPJ.ws: resto vem da BrasilAPI e a IE fica pendente, sem travar
  assert.equal(resultados[2].erro, '');
  assert.equal(resultados[2].dados.ieStatus, 'pendente');
  assert.ok(resultados[2].dados.iePendenteMotivo.includes('limite'));
  assert.equal(resultados[2].dados.codMun, '2919207'); // IBGE derivado do CEP
  assert.ok(progresso >= 3);
  assert.ok(chamadas.every(u => !u.includes('52998224725'))); // nenhum CPF
  assert.ok(chamadas.some(u => u === 'https://publica.cnpj.ws/cnpj/11222333000181'));
});

test('consulta cancelada no meio devolve o parcial', async () => {
  const { __api } = montar();
  const clientes = [clienteBase({ id: 'a' }),
    clienteBase({ id: 'b', cnpj: '64.103.177/0001-04' }),
    clienteBase({ id: 'c', cnpj: '00.000.000/0001-91' })];
  let feitas = 0;
  const fetchFn = async () => { feitas++;
    return { ok: true, status: 200, json: async () => respostaCnpjWs() }; };
  const { resultados, cancelado } = await __api.consultarCnpjsClientes(clientes, {
    fetchFn, pausaMs: 0, pausaWsMs: 0, sleepFn: async () => {}, cancelado: () => feitas >= 1
  });
  assert.equal(cancelado, true);
  assert.equal(resultados.length, 1);
});

test('API fora do ar: erro claro por cliente, nenhum dado alterado', async () => {
  const { __api } = montar();
  const c = clienteBase({ endereco: 'Rua Antiga' });
  const fetchFn = async () => { throw new Error('Failed to fetch'); };
  const { resultados } = await __api.consultarCnpjsClientes([c], {
    fetchFn, pausaMs: 0, pausaWsMs: 0, sleepFn: async () => {}
  });
  assert.equal(resultados[0].dados, null);
  assert.ok(resultados[0].erro.length > 0);
  assert.equal(c.endereco, 'Rua Antiga');
  assert.equal(c.cnpjAtualizadoEm, undefined);
});

test('IE: ativa na UF escolhida; múltiplas UFs, inativa e nenhuma sinalizadas', () => {
  const { __api } = montar();
  const d = __api.dadosClienteDeCnpjWsApi(respostaCnpjWs());
  assert.equal(d.ie, '123456789');
  assert.equal(d.ieStatus, 'ativa');
  assert.equal(d.codMun, '2919207');
  assert.equal(d.municipio, 'Lauro de Freitas');
  assert.equal(d.uf, 'BA');

  const multi = __api.dadosClienteDeCnpjWsApi(respostaCnpjWs({
    inscricoes_estaduais: [
      { inscricao_estadual: '111111111', ativo: true, estado: { sigla: 'SP' } },
      { inscricao_estadual: '222222222', ativo: true, estado: { sigla: 'RJ' } }
    ] }));
  assert.equal(multi.ieStatus, 'multiplas'); // nenhuma ativa na BA: ele escolhe
  assert.equal(multi.ie, '');
  assert.equal(multi.ieOpcoes.length, 2);

  const multiUf = __api.escolherIeCliente([
    { inscricao_estadual: '111', ativo: true, estado: { sigla: 'BA' } },
    { inscricao_estadual: '222', ativo: true, estado: { sigla: 'BA' } }], 'BA');
  assert.equal(multiUf.status, 'multiplas');
  assert.equal(multiUf.opcoes.length, 2);

  const inativa = __api.dadosClienteDeCnpjWsApi(respostaCnpjWs({
    inscricoes_estaduais: [
      { inscricao_estadual: '555555555', ativo: false, estado: { sigla: 'BA' } }] }));
  assert.equal(inativa.ieStatus, 'inativa');
  assert.equal(inativa.ie, ''); // inativa nunca aplicada como ativa

  const nenhuma = __api.dadosClienteDeCnpjWsApi(respostaCnpjWs({ inscricoes_estaduais: [] }));
  assert.equal(nenhuma.ieStatus, 'nenhuma');
  assert.equal(nenhuma.ie, '');
});

test('IE no plano: preenche vazia, troca ISENTO desatualizado, preserva IE diferente no modo preencher', () => {
  const { __api } = montar();
  const dados = __api.dadosClienteDeCnpjWsApi(respostaCnpjWs());
  const vazia = __api.planoAtualizacaoCnpjCliente(clienteBase(), dados, { modo: 'preencher' });
  const altIe = vazia.find(a => a.campo === 'ie');
  assert.ok(altIe && altIe.depois === '123456789' && altIe.ieConfirmada === true);

  const isento = __api.planoAtualizacaoCnpjCliente(clienteBase({ ie: 'ISENTO' }), dados, { modo: 'preencher' });
  assert.ok(isento.some(a => a.campo === 'ie' && a.depois === '123456789'));

  const diferente = __api.planoAtualizacaoCnpjCliente(clienteBase({ ie: '999888777' }), dados, { modo: 'preencher' });
  assert.ok(!diferente.some(a => a.campo === 'ie'));
  const tudo = __api.planoAtualizacaoCnpjCliente(clienteBase({ ie: '999888777' }), dados, { modo: 'tudo' });
  assert.ok(tudo.some(a => a.campo === 'ie' && a.depois === '123456789'));

  // aplicar com IE confirmada completa o cadastro p/ NF-e (contribuinte)
  const c = clienteBase();
  __api.aplicarAtualizacaoCnpjCliente(c, vazia, '2026-12-15T18:30');
  assert.equal(c.ie, '123456789');
  assert.equal(__api.clienteProntoNfe(c), true);
});

test('UI: botão admin, modal com opções/progresso/prévia/relatório, backup e cache v96', () => {
  for (const trechoUI of ['Atualizar cadastros pelo CNPJ', 'btnCnpjCli',
    'function atualizarCadastrosCnpjModal', 'function executarConsultaCnpjClientes',
    'function previaAtualizacaoCnpjClientes', 'function aplicarAtualizacaoCnpjClientes',
    'cnpjProgBarra', 'cnpjCancelar', 'cnpj-aplicar', 'Preencher só o que está vazio',
    'Atualizar tudo pelos dados da Receita', 'nome principal',
    "salvarBackupInterno('Antes de atualizar clientes pelo CNPJ')",
    'inscrição estadual (IE)', 'cnpjAtualizadoEm', 'name="razaoSocial"', 'name="complemento"',
    'publica.cnpj.ws/cnpj/', 'brasilapi.com.br/api/cnpj/v1/', 'viacep.com.br/ws/',
    '3 consultas por minuto', 'cnpj-ie-escolha', 'cnpj-ie-isento', 'Sem IE localizada',
    'IE inativa', 'IE pendente', 'IE preenchida', 'contribuinte'])
    assert.ok(app.includes(trechoUI), trechoUI);
  assert.ok(sw.includes('suportmax-crm-v116'));
});
