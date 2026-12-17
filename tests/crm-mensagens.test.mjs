import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');

function extrair(nome) {
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome} no CRM-basico.js`);
  return match[0];
}

function montarContexto(mensagensExistentes) {
  const toasts = [];
  const ctx = {
    console,
    MARCA_NOME: 'SUPORT MAX | Tecnologia da Informação',
    db: {
      mensagens: mensagensExistentes || [],
      emissor: { nome: 'Suport Max', telefone: '(71) 98158-9773', chavePix: '64103177000104' }
    },
    salvar: () => {},
    render: () => {},
    toast: (msg, tipo) => toasts.push({ msg, tipo })
  };
  ctx.__toasts = toasts;
  const codigo = [
    extrair('uidM'),
    extrair('modelosSugeridosMensagem'),
    extrair('mensagemPadrao'),
    extrair('nomeNormalizadoMensagem'),
    extrair('modelosSugeridosFaltantes'),
    extrair('adicionarModelosSugeridos'),
    extrair('aplicarVariaveis'),
    'globalThis.__api = { mensagemPadrao, modelosSugeridosMensagem, modelosSugeridosFaltantes, adicionarModelosSugeridos, aplicarVariaveis };'
  ].join('\n');
  runInNewContext(codigo, ctx);
  return ctx;
}

const ESPERADOS = [
  'Primeiro contato',
  'Orçamento aprovado — aguardando pagamento',
  'Cobrança Pix',
  'Boleto vencendo',
  'Boleto vencido',
  'Nota fiscal enviada',
  'Instalação agendada',
  'Técnico a caminho',
  'Serviço concluído + avaliação',
  'Avaliação no Google',
  'Manutenção preventiva',
  'Garantia vencendo',
  'Contrato mensal',
  'Cliente antigo / reativação',
  'Pedido de indicação',
  'Cobrança Pix do boleto',
  'Natal e Ano Novo'
];

test('mensagens: seed traz os 17 modelos sugeridos além dos antigos, sem nome repetido', () => {
  const { __api } = montarContexto();
  const seed = __api.mensagemPadrao();
  const nomes = seed.map((m) => m.nome);
  for (const nome of ESPERADOS) assert.ok(nomes.includes(nome), `faltou no seed: ${nome}`);
  assert.ok(nomes.includes('Orçamento enviado'), 'modelo antigo continua no seed');
  const normalizados = nomes.map((n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
  assert.equal(new Set(normalizados).size, normalizados.length, 'nomes de modelo não podem repetir');
  for (const m of __api.modelosSugeridosMensagem()) {
    assert.ok(m.texto.includes('{cliente}'), `${m.nome} deveria usar {cliente}`);
    assert.ok(['orcamento', 'cobranca', 'os', 'visita', 'posvenda', 'followup', 'geral'].includes(m.tag), `${m.nome} com tag fora das categorias: ${m.tag}`);
  }
});

test('mensagens: adicionar sugeridos em conta existente só insere os que faltam, sem duplicar nem alterar editados', () => {
  const editado = { id: 'meu1', nome: 'cobrança pix', tag: 'cobranca', texto: 'TEXTO EDITADO POR MIM {cliente}' };
  const antigo = { id: 'meu2', nome: 'Orçamento enviado', tag: 'orcamento', texto: 'meu texto antigo' };
  const ctx = montarContexto([editado, antigo]);
  const { __api } = ctx;

  assert.equal(__api.modelosSugeridosFaltantes().length, ESPERADOS.length - 1, 'o editado conta como existente');
  assert.equal(__api.adicionarModelosSugeridos(), ESPERADOS.length - 1);
  assert.equal(ctx.db.mensagens.length, 2 + ESPERADOS.length - 1);
  assert.equal(ctx.db.mensagens.find((m) => m.id === 'meu1').texto, 'TEXTO EDITADO POR MIM {cliente}', 'texto editado intacto');
  assert.equal(ctx.db.mensagens.filter((m) => m.nome.toLowerCase() === 'cobrança pix').length, 1, 'sem duplicar');

  /* segunda vez: nada entra de novo (idempotente) */
  assert.equal(__api.modelosSugeridosFaltantes().length, 0);
  assert.equal(__api.adicionarModelosSugeridos(), 0);
  assert.equal(ctx.db.mensagens.length, 2 + ESPERADOS.length - 1);
});

test('mensagens: variáveis novas substituem pix, telefone, data, vencimento, linha e link', () => {
  const { __api } = montarContexto();
  const txt = __api.aplicarVariaveis(
    'Olá {cliente}! {numero} {total} vence em {vencimento} ({data}).\nChave Pix: {pix}\nLinha digitável: {linha}\nLink: {link}\n{empresa} | {telefone} — {assunto}',
    { cliente: 'Maria', numero: 'ORC-9', total: 'R$ 100,00', vencimento: '20/12/2026', data: '15/12/2026', linha: '12345.67890', link: 'https://exemplo.test/orc', assunto: 'Orçamento ORC-9' }
  );
  assert.match(txt, /Olá Maria! ORC-9 R\$ 100,00 vence em 20\/12\/2026 \(15\/12\/2026\)\./);
  assert.match(txt, /Chave Pix: 64103177000104/, 'pix vem da chave do emissor');
  assert.match(txt, /Linha digitável: 12345\.67890/);
  assert.match(txt, /Link: https:\/\/exemplo\.test\/orc/);
  assert.match(txt, /Suport Max \| \(71\) 98158-9773 — Orçamento ORC-9/, 'telefone vem do emissor');
  assert.ok(!/\{[a-z]+\}/.test(txt), 'nenhuma variável pode sobrar: ' + txt);
});

test('mensagens: linha rotulada sem valor some em vez de ir vazia para o cliente', () => {
  const ctx = montarContexto();
  ctx.db.emissor.chavePix = '';
  const txt = ctx.__api.aplicarVariaveis(
    'Olá {cliente}!\n\nChave Pix: {pix}\nLinha digitável: {linha}\n\nObrigado! {empresa}',
    { cliente: 'João' }
  );
  assert.ok(!/Chave Pix:/.test(txt), txt);
  assert.ok(!/Linha digitável:/.test(txt), txt);
  assert.ok(!/\n{3,}/.test(txt), 'sem buracos de linhas em branco: ' + JSON.stringify(txt));
  assert.match(txt, /Obrigado! Suport Max/);
});

test('mensagens: botão de sugeridos, categorias os/visita e fluxo do boleto estão na UI', () => {
  assert.match(app, /btnMsgSugeridos/, 'botão Adicionar modelos sugeridos na aba Mensagens');
  assert.match(app, /Adicionar modelos sugeridos/, 'rótulo do botão');
  assert.match(app, /\['os','🛠️ Ordem de serviço'\]/, 'categoria OS no filtro');
  assert.match(app, /\['visita','📍 Visita'\]/, 'categoria Visita no filtro');
  assert.match(app, /data-act="bol-modelo"/, 'botão de modelos na linha do boleto');
  assert.match(app, /function modelosBoleto\(id\)/, 'contexto do boleto preenche valor/vencimento/linha');
});

test('mensagens: {avaliacao} usa o link de avaliação do Google dos Dados do emissor', () => {
  const ctx = montarContexto();
  ctx.db.emissor.linkAvaliacaoGoogle = 'https://g.page/r/exemplo/review';
  const modelo = ctx.__api.modelosSugeridosMensagem().find((m) => m.nome === 'Avaliação no Google');
  assert.ok(modelo, 'modelo sugerido Avaliação no Google existe');
  assert.match(modelo.texto, /\{cliente\}/);
  assert.match(modelo.texto, /\{empresa\}/);
  assert.match(modelo.texto, /Avalie aqui: \{avaliacao\}/);
  const txt = ctx.__api.aplicarVariaveis(modelo.texto, { cliente: 'Maria' });
  assert.match(txt, /Olá Maria! Obrigado pela confiança na Suport Max\./);
  assert.match(txt, /Avalie aqui: https:\/\/g\.page\/r\/exemplo\/review/);
  assert.ok(!/\{[a-z]+\}/.test(txt), 'nenhuma variável pode sobrar: ' + txt);
  /* contexto explícito tem prioridade sobre o emissor */
  const txt2 = ctx.__api.aplicarVariaveis('Avalie aqui: {avaliacao}', { avaliacao: 'https://exemplo.test/avaliar' });
  assert.equal(txt2, 'Avalie aqui: https://exemplo.test/avaliar');
});

test('mensagens: sem link de avaliação, a linha "Avalie aqui:" some da mensagem', () => {
  const ctx = montarContexto();
  ctx.db.emissor.linkAvaliacaoGoogle = '';
  for (const nome of ['Avaliação no Google', 'Serviço concluído + avaliação']) {
    const modelo = ctx.__api.modelosSugeridosMensagem().find((m) => m.nome === nome);
    assert.match(modelo.texto, /Avalie aqui: \{avaliacao\}/, nome + ' tem a linha no modelo sugerido');
    const txt = ctx.__api.aplicarVariaveis(modelo.texto, { cliente: 'João', numero: 'OS-7' });
    assert.ok(!/Avalie aqui:/.test(txt), nome + ' sem link não pode mandar a linha vazia: ' + txt);
    assert.ok(!/\{avaliacao\}/.test(txt), txt);
    assert.ok(!/\n{3,}/.test(txt), 'sem buracos de linhas em branco: ' + JSON.stringify(txt));
  }
});

test('mensagens: campo do link de avaliação nos Dados e variável listada na UI', () => {
  assert.match(app, /Link de avaliação do Google/, 'rótulo do campo nos Dados');
  assert.match(app, /name="linkAvaliacaoGoogle"/, 'input do link nos Dados da empresa');
  assert.match(app, /Perfil da Empresa → Pedir avaliações/, 'ajuda de onde pegar o link');
  assert.match(app, /linkAvaliacaoGoogle:String\(f\.get\('linkAvaliacaoGoogle'\)/, 'salva o campo no emissor');
  assert.match(app, /'linkAvaliacaoGoogle'\]\.forEach/, 'migração suave do campo no emissor');
  assert.match(app, /<code>\{avaliacao\}<\/code>/, 'variável listada no editor de modelos');
});
