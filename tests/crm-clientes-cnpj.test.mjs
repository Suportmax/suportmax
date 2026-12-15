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
  assert.ok(!('ie' in d));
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
  assert.ok(n >= 10);
  assert.equal(c.razaoSocial, 'PADARIA CENTRAL COMERCIO DE ALIMENTOS LTDA');
  assert.equal(c.codMun, '2919207');
  assert.equal(c.ie, ''); // IE não inventada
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

test('consulta em lote mockada: sequencial, IBGE via CEP, erro por cliente sem travar', async () => {
  const { __api } = montar();
  const clientes = [
    clienteBase({ id: 'ok' }),
    clienteBase({ id: 'nf', cnpj: '64.103.177/0001-04' }),
    clienteBase({ id: 'limite', cnpj: '00.000.000/0001-91' })
  ];
  const chamadas = [];
  const fetchFn = async (url) => {
    chamadas.push(url);
    if (url.includes('brasilapi') && url.includes('11222333000181'))
      return { ok: true, status: 200, json: async () => respostaApi() };
    if (url.includes('viacep'))
      return { ok: true, status: 200, json: async () => ({ ibge: '2919207', localidade: 'Lauro de Freitas', uf: 'BA' }) };
    if (url.includes('64103177000104'))
      return { ok: false, status: 404, json: async () => ({}) };
    if (url.includes('00000000000191'))
      return { ok: false, status: 429, json: async () => ({}) };
    throw new Error('url inesperada ' + url);
  };
  let progresso = 0;
  const { resultados, cancelado } = await __api.consultarCnpjsClientes(clientes, {
    fetchFn, pausaMs: 0, sleepFn: async () => {}, onProgress: () => progresso++
  });
  assert.equal(cancelado, false);
  assert.equal(resultados.length, 3);
  assert.equal(resultados[0].erro, '');
  assert.equal(resultados[0].dados.codMun, '2919207'); // derivado do CEP
  assert.ok(resultados[1].erro.includes('não encontrado'));
  assert.ok(resultados[2].erro.includes('limite'));
  assert.ok(progresso >= 3);
  // privacidade: só CNPJ e CEP nas URLs, nenhum CPF
  assert.ok(chamadas.every(u => !u.includes('52998224725')));
  assert.ok(chamadas.some(u => u === 'https://brasilapi.com.br/api/cnpj/v1/11222333000181'));
  assert.ok(chamadas.some(u => u === 'https://viacep.com.br/ws/42738875/json/'));
});

test('consulta cancelada no meio devolve o parcial', async () => {
  const { __api } = montar();
  const clientes = [clienteBase({ id: 'a' }),
    clienteBase({ id: 'b', cnpj: '64.103.177/0001-04' }),
    clienteBase({ id: 'c', cnpj: '00.000.000/0001-91' })];
  let feitas = 0;
  const fetchFn = async () => { feitas++;
    return { ok: true, status: 200, json: async () => respostaApi({ codigo_municipio_ibge: '2919207' }) }; };
  const { resultados, cancelado } = await __api.consultarCnpjsClientes(clientes, {
    fetchFn, pausaMs: 0, sleepFn: async () => {}, cancelado: () => feitas >= 1
  });
  assert.equal(cancelado, true);
  assert.equal(resultados.length, 1);
});

test('API fora do ar: erro claro por cliente, nenhum dado alterado', async () => {
  const { __api } = montar();
  const c = clienteBase({ endereco: 'Rua Antiga' });
  const fetchFn = async () => { throw new Error('Failed to fetch'); };
  const { resultados } = await __api.consultarCnpjsClientes([c], {
    fetchFn, pausaMs: 0, sleepFn: async () => {}
  });
  assert.equal(resultados[0].dados, null);
  assert.ok(resultados[0].erro.length > 0);
  assert.equal(c.endereco, 'Rua Antiga');
  assert.equal(c.cnpjAtualizadoEm, undefined);
});

test('UI: botão admin, modal com opções/progresso/prévia/relatório, backup e cache v95', () => {
  for (const trechoUI of ['Atualizar cadastros pelo CNPJ', 'btnCnpjCli',
    'function atualizarCadastrosCnpjModal', 'function executarConsultaCnpjClientes',
    'function previaAtualizacaoCnpjClientes', 'function aplicarAtualizacaoCnpjClientes',
    'cnpjProgBarra', 'cnpjCancelar', 'cnpj-aplicar', 'Preencher só o que está vazio',
    'Atualizar tudo pelos dados da Receita', 'nome principal',
    "salvarBackupInterno('Antes de atualizar clientes pelo CNPJ')",
    'inscrição estadual (IE)', 'cnpjAtualizadoEm', 'name="razaoSocial"', 'name="complemento"',
    'brasilapi.com.br/api/cnpj/v1/', 'viacep.com.br/ws/'])
    assert.ok(app.includes(trechoUI), trechoUI);
  assert.ok(sw.includes('suportmax-crm-v95'));
});
