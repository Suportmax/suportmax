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
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}

test('auditoria: funções inexistentes removidas (FAB financeiro, compras, funil legado)', () => {
  assert.ok(!app.includes('abrirLanc('), 'FAB do financeiro não chama função inexistente');
  assert.ok(app.includes("formLancamento(null, 'receita')"), 'FAB abre lançamento de receita');
  assert.ok(app.includes('function modalAtivo()'), 'modalAtivo definido (form de requisição de compra)');
  assert.ok(!app.includes('salvarPrefs()'), 'sem salvarPrefs inexistente');
  assert.ok(!app.includes('estado.view'), 'sem estado inexistente');
  assert.ok(app.includes("if(view==='funil') view='painel';"), 'view legada funil cai no painel');
});

test('busca global: sem acento, por dígitos, comum sem catálogo e cliente abre ficha', () => {
  const busca = app.slice(app.indexOf('function iniciarBuscaGlobal'), app.indexOf('ATALHOS DE TECLADO'));
  assert.ok(busca.includes('semAcento(q.trim())'), 'consulta normalizada');
  assert.ok(busca.includes('digitos.length>=4'), 'CPF/CNPJ/telefone por dígitos');
  assert.ok(busca.includes('if(souAdmin()){') && busca.includes("grupo:'Catálogo'"), 'catálogo só para admin');
  assert.ok(busca.includes("tipo==='cli') fichaCliente(id)"), 'cliente abre a ficha 360');
  assert.ok(busca.includes("tipo==='prod' && souAdmin())"), 'produto não abre para comum');
});

test('atalho P e FAB respeitam admin e a tela atual', () => {
  assert.ok(app.includes("if(!souAdmin()){ toast('Acesso somente do administrador.','erro'); return; } view='catalogo'"),
    'atalho P bloqueado para comum');
  assert.ok(app.includes("else if(view === 'compras') formRequisicaoCompra(null);"), 'FAB em Compras cria requisição');
  assert.ok(app.includes("else if(view === 'contratos') formContrato(null);"), 'FAB em Contratos cria contrato');
  assert.ok(css.includes('body[data-view="estoque"] .fab-novo{display:none!important}'),
    'FAB não cobre o Novo produto do estoque');
  assert.ok(app.includes('document.body.dataset.view=view;'), 'render marca a view no body');
});

test('estoque mobile: cards com os mesmos campos/ações da tabela, tabela continua no desktop', () => {
  assert.ok(app.includes('id="cardsEst"'), 'container de cards existe');
  assert.ok(app.includes('class="tabela-wrap estoque-wrap"'), 'tabela do desktop continua');
  const card = extrair('cardEstoqueHTML');
  for (const campo of ['estoque','estoqueMinimo','custo','preco','ncm','cest','cfop','csosn','origem','un','codigo','gtin','fornecedorId'])
    assert.ok(card.includes(`'${campo}'`) || card.includes(`"${campo}"`), `card edita ${campo}`);
  for (const acao of ['data-est-check','data-est-ajuste','data-est-hist','data-est-edit','data-est-campo','data-est-id'])
    assert.ok(card.includes(acao), `card tem ${acao}`);
  assert.ok(card.includes('completo p/ NF-e') && card.includes('falta:'), 'selo fiscal com o que falta');
  assert.ok(card.includes('confirmar com contador'), 'selo de duvidoso');
  assert.ok(app.includes("['tabelaEst','cardsEst'].forEach"), 'edição delegada nos dois containers');
  assert.ok(app.includes('new Set([...document.querySelectorAll'), 'aplicar em massa deduplica tabela+cards');
  assert.ok(css.includes('.estoque-cards{display:none'), 'cards escondidos no desktop');
  assert.ok(/@media\(max-width:760px\)\{[\s\S]*?\.estoque-wrap\{display:none\}[\s\S]*?\.estoque-cards\{display:flex\}/.test(css),
    'no celular a tabela some e os cards aparecem');
  assert.ok(css.includes('.estoque-card-campo .estoque-input{width:100%;min-height:46px;font-size:16px'),
    'inputs 16px (sem zoom iOS) e alvo de toque confortável');
});

test('cardEstoqueHTML renderiza nome longo, selos e sugestão sem quebrar', () => {
  const ctx = {
    esc: (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    brl: (v) => 'R$ ' + Number(v || 0).toFixed(2),
    listaFornecedores: () => [{ id: 'f1', nome: 'Distribuidora <b>Tech</b>' }],
  };
  runInNewContext(extrair('cardEstoqueHTML') + '\nglobalThis.__card = cardEstoqueHTML;', ctx);
  const html = ctx.__card({
    produto: { id: 'p1', nome: 'Câmera IP bullet 4MP com infravermelho e lente varifocal motorizada', codigo: 'CAM-4MP', un: 'un', preco: 459.9, custo: 280, fornecedorId: 'f1' },
    sugestao: { ncm: '85258914', cest: '2110700', cfop: '5102', csosn: '102' },
    completoFiscal: false, faltas: ['NCM', 'CEST'], duvidoso: false,
    estoque: 0, estoqueStatus: 'zerado', minimo: 2,
  });
  assert.ok(html.includes('falta: NCM, CEST'));
  assert.ok(html.includes('zerado'));
  assert.ok(html.includes('Sugestão: NCM 85258914'));
  assert.ok(html.includes('data-est-check="p1" checked'), 'incompleto confiável vem marcado');
  assert.ok(!html.includes('<b>Tech</b>'), 'nome do fornecedor escapado');
});

function contextoPainel() {
  const ctx = {
    console,
    db: { clientes: [
      { id: 'c1', status: 'negociando', followup: { data: '2026-12-10' } },
      { id: 'c2', status: 'fechado' },
    ] },
    souAdmin: () => true,
    hojeISO: () => '2026-12-15',
    stageNormal: (s) => s,
    listaOrcamentos: () => [
      { id: 'o1', status: 'aguardando_pagamento', data: '2026-12-02' },
      { id: 'o2', status: 'enviado', data: '2026-12-03' },
      { id: 'o3', status: 'aprovado', data: '2026-12-04' },
      { id: 'o4', status: 'aprovado', data: '2026-11-04' },
    ],
    listaOrdens: () => [{ id: 's1', status: 'aberta' }, { id: 's2', status: 'concluida' }],
    totalOrc: () => 1000,
    abertoOrc: () => 400,
    orcVendaFechada: (o) => ['aprovado', 'aguardando_pagamento'].includes(o.status),
    nfPendente: (o) => o.id === 'o3',
    orcamentosVencendo: () => [{ id: 'o2' }],
    pendenciasPainel: () => ({
      acompanhamentos: [{ id: 'o2' }], ordensAtrasadas: [{ id: 's1' }],
      cobrancasAtrasadas: [{ aberto: 250 }], contratosProximos: [], tarefasPendentes: [{ id: 't1' }],
    }),
    boletosAlertas: () => ({ vencidos: [{ valor: 300 }, { valor: 200 }], vencendo: [{ valor: 150 }] }),
    garantiasAlertas: () => [{ id: 'g1' }],
    resumoContratosMes: (mes, financeiro) => ({
      ativos: 3, mrr: 900, vencidos: 1, hoje: 1, em7: 2, em30: 3,
      aReceberMes: financeiro ? 900 : null, cobradoMes: financeiro ? 600 : null,
      recebidoMes: financeiro ? 300 : null, inadimplente: financeiro ? 100 : null,
    }),
    resumoClientes: (financeiro) => ({
      followupVencido: 1, incompletosNfe: 2,
      inadimplentes: financeiro ? 1 : null, valorInadimplente: financeiro ? 500 : null,
    }),
    resumoConferenciaFiscal: () => ({ incompletos: 4, baixos: 2, zerados: 3, estoqueNaoDefinido: 1, valorEstoque: 7000 }),
  };
  runInNewContext(extrair('painelIndicadores') + '\nglobalThis.__ind = painelIndicadores;', ctx);
  return ctx;
}

test('painel: indicadores conferem com as telas de origem (admin)', () => {
  const ind = contextoPainel().__ind(true);
  assert.equal(ind.contratos.mrr, 900);
  assert.equal(ind.contratos.vencidos, 1);
  assert.equal(ind.aguardandoPagamento.qtd, 1);
  assert.equal(ind.aguardandoPagamento.valor, 400, 'valor em aberto, não o total');
  assert.equal(ind.aguardandoAprovacao.qtd, 1);
  assert.equal(ind.boletosVencidos.qtd, 2);
  assert.equal(ind.boletosVencidos.valor, 500);
  assert.equal(ind.osAbertas, 1);
  assert.equal(ind.osAtrasadas, 1);
  assert.equal(ind.estoque.incompletos, 4);
  assert.equal(ind.estoque.baixos, 2);
  assert.equal(ind.estoque.zerados, 3);
  assert.equal(ind.clientesIncompletosNfe, 2);
  assert.equal(ind.inadimplentes, 1);
  assert.equal(ind.receitaMes, 2000, 'só vendas fechadas do mês atual');
});

test('painel: comum não recebe valores de Faturamentos/financeiro/estoque', () => {
  const ind = contextoPainel().__ind(false);
  assert.equal(ind.boletosVencidos, null);
  assert.equal(ind.boletosVencendo, null);
  assert.equal(ind.contasVencidas, null);
  assert.equal(ind.estoque, null);
  assert.equal(ind.inadimplentes, null);
  assert.equal(ind.valorInadimplente, null);
  assert.equal(ind.receitaMes, null);
  assert.equal(ind.contratos.aReceberMes, null);
  assert.ok(ind.osAbertas >= 0 && ind.clientesTotal === 2, 'operacional continua visível');
  assert.ok(app.includes("ind.admin&&cartaoLigado('resumo')"), 'resumo financeiro só admin');
  assert.ok(app.includes("ind.admin&&cartaoLigado('caixa')"), 'caixa só admin');
});

test('painel: KPIs e alertas clicáveis abrem a tela filtrada, sem duplicar alerta', () => {
  for (const acao of ['contratos','aguardando-pagamento','boletos-vencidos','estoque-incompleto','clientes-incompletos','os-atrasadas'])
    assert.ok(app.includes(`data-painel="${acao}"`) || app.includes(`'${acao}'`), `atalho ${acao}`);
  const ir = extrair('irPainel');
  assert.ok(ir.includes("filtroOrc.status='aguardando_pagamento'"), 'aguardando pagamento filtrado');
  assert.ok(ir.includes("filtroEstoque.filtro='incompletos'"), 'estoque incompleto filtrado');
  assert.ok(ir.includes("filtro.cadastro='incompleto'"), 'clientes incompletos filtrados');
  assert.ok(ir.includes("filtroBol.status='vencido'"), 'boletos vencidos filtrados');
  assert.ok(ir.includes("acao==='boletos-vencidos'&&admin"), 'atalho de boleto exige admin');
  assert.ok(!app.includes("data-go=\"catalogo\">Ver →</button></div>`:''}\n        ${garAlertas"), 'estoque baixo não aponta mais para o catálogo');
  assert.ok(css.includes('.painel-alerta .selo{white-space:normal'), 'selo do alerta quebra no desktop');
  assert.ok(css.includes('.painel-alerta{display:flex'), 'linha de alerta clicável inteira');
});

test('compras e contratos de serviço têm cards no celular', () => {
  assert.ok(app.includes('id="cardsReqCompra"'));
  assert.ok(app.includes('id="cardsCT"'));
  assert.ok(app.includes('class="tabela-wrap tabela-desktop"'));
  assert.ok(/@media\(max-width:760px\)\{[\s\S]*?\.cards-mobile\{display:flex\}[\s\S]*?\.tabela-desktop\{display:none\}/.test(css));
});

test('cache v97', () => {
  assert.ok(sw.includes('suportmax-crm-v101'));
});
