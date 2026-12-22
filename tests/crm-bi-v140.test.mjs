import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const html = readFileSync(join(root, 'CRM-basico.html'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

function extrair(nome) {
  const linha = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\{[^\\n]*\\}$`, 'm'));
  if (linha) return linha[0];
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}

test('cache v140', () => assert.ok(sw.includes('suportmax-crm-v140')));

test('BI é admin-only: menu, VIEWS_ADMIN e guarda na tela', () => {
  assert.ok(html.includes('data-view="bi" data-needs-admin'), 'item BI com data-needs-admin');
  assert.ok(app.includes("const VIEWS_ADMIN = ['dados','catalogo','faturamentos','estoque','bi']"));
  assert.ok(app.includes('[data-view="bi"]'), 'aplicarPermissoes esconde BI do comum');
  assert.ok(app.includes("if(!souAdmin()) return `<div class=\"vazio\"><span class=\"big\">🔒</span>BI é somente do administrador.</div>`;"));
  assert.ok(app.includes("else if(view==='bi'){ el.innerHTML = htmlBI(); ligarBI(); }"));
});

test('BI sem CDN nova: gráficos SVG/div próprios', () => {
  const bi = app.slice(app.indexOf('BI (v140)'), app.indexOf('function resumoRelatorio()'));
  assert.ok(bi.includes('<svg'), 'gráfico SVG próprio');
  assert.ok(!/https?:\/\//.test(bi), 'sem URL externa no BI');
  assert.ok(css.includes('.bi-kpis') && css.includes('@media print'), 'CSS do BI e impressão');
});

function montar() {
  const ctx = { console,
    db: { clientes: [{ id: 'c1', nome: 'Cliente <b>Um</b>', criadoEm: '2026-12-02' }],
      orcamentos: [], ordens: [], boletos: [], contasPagar: [], lancamentos: [],
      produtos: [{ id: 'p1', nome: 'Câmera', estoque: 1, estoqueMinimo: 2 }],
      tarefas: [{ id: 't1', titulo: 'Visita', data: '2026-12-10', status: 'concluida' }],
      emissor: { nome: 'SUPORT MAX', telefone: '(71) 98158-9773' } },
    MARCA_NOME: 'SUPORT MAX', LOGO_DATA_URI: 'data:image/png;base64,logo',
    STATUS_OS: [{ id: 'aberta', label: 'Aberta', cor: '#2563eb' }, { id: 'concluida', label: 'Concluída', cor: '#10b981' }, { id: 'vendida', label: 'Vendida', cor: '#0d9488' }, { id: 'cancelada', label: 'Cancelada', cor: '#ef4444' }],
    STATUS_TAREFAS: [{ id: 'pendente' }, { id: 'andamento' }, { id: 'concluida' }],
    nomeStatusTarefa: (s) => ({ pendente: 'A fazer', andamento: 'Em andamento', concluida: 'Concluída' }[s]),
    statusTarefa: (t) => t.status,
    hojeISO: () => '2026-12-22',
    fmtData: (d) => String(d || ''),
    brl: (v) => 'R$ ' + (Number(v) || 0).toFixed(2),
    diasAte: (iso) => iso ? Math.round((new Date(iso + 'T12:00:00') - new Date('2026-12-22T12:00:00')) / 86400000) : null,
    orcAprovadoOuAguardandoPagamento: (o) => ['aprovado', 'aguardando_pagamento', 'aguardando_entrega'].includes(o.status),
    totalOrc: (o) => Number(o.total) || 0,
    pagamentosDe: (o) => o.pagamentos || [],
    nomeClienteOrc: () => 'Cliente <b>Um</b>',
    nomeClienteOrdem: () => 'Cliente <b>Um</b>',
    itensDe: (o) => o.itens || [], itensOS: (o) => o.itens || [],
    itemTotal: (i) => (Number(i.qtd) || 0) * (Number(i.preco) || 0),
    valorVendaOS: (o) => Number(o.total) || 0,
    dataVendaOS: (o) => o.data || '',
    osArquivada: () => false,
    statusBoleto: (b) => b.status === 'pago' ? 'pago' : (b.vencimento < '2026-12-22' ? 'vencido' : 'aberto'),
    valorLanc: (l) => Math.abs(Number(l.valor) || 0),
    listaOrcamentos: () => ctx.db.orcamentos, listaOrdens: () => ctx.db.ordens,
    listaBoletos: () => ctx.db.boletos, listaContasPagar: () => ctx.db.contasPagar,
    listaLancamentos: () => ctx.db.lancamentos, listaProdutos: () => ctx.db.produtos,
    listaTarefas: () => ctx.db.tarefas,
    contasReceber: () => [{ aberto: 300, vencido: true, venc: '2026-11-01' }],
    emissorVazio: () => ({ nome: '', telefone: '' }),
    csvEsc: (v) => String(v == null ? '' : v),
    baixar: () => {}, toast: () => {},
    souAdmin: () => true,
  };
  ctx.db.orcamentos = [
    { id: 'o1', clienteId: 'c1', status: 'aprovado', data: '2026-12-05', total: 1000,
      itens: [{ desc: 'Câmera <script>', qtd: 2, preco: 500 }],
      pagamentos: [{ valor: 400, data: '2026-12-06' }] },
    { id: 'o2', clienteId: 'c1', status: 'enviado', data: '2026-12-07', total: 500, itens: [], pagamentos: [] },
  ];
  ctx.db.boletos = [{ id: 'b1', status: 'pago', valor: 200, dataPagamento: '2026-12-08', vencimento: '2026-12-08' },
                    { id: 'b2', status: 'aberto', valor: 150, vencimento: '2026-10-01' }];
  ctx.db.lancamentos = [{ tipo: 'despesa', valor: 100, data: '2026-12-09' }];
  const nomes = ['esc', 'biPeriodoDatas', 'biNoPeriodo', 'biMeses', 'biDados', 'biBarras', 'biGraficoMeses', 'biSecao', 'htmlBI'];
  runInNewContext(['let biFiltro = { periodo:\'mes\', ini:\'\', fim:\'\' };',
    ...nomes.map(extrair), `globalThis.__api={${nomes.join(',')}};`].join('\n'), ctx);
  return ctx.__api;
}

test('BI calcula KPIs dos dados reais sem inventar', () => {
  const api = montar();
  const d = api.biDados();
  assert.equal(d.faturamento, 1000);
  assert.equal(d.recebido, 600); // 400 pagamento + 200 boleto pago
  assert.equal(d.saidas, 100);
  assert.equal(d.ticket, 1000);
  assert.equal(d.conversao, 50);
  assert.equal(d.aReceberVencido, 450); // 300 orçamento + 150 boleto
  assert.equal(d.faixas[1].valor, 300); // 51 dias
  assert.equal(d.faixas[2].valor, 150); // 82 dias
  assert.equal(d.clientesNovos, 1);
  assert.equal(d.estoqueBaixo, 1);
  assert.equal(d.temDados, true);
});

test('BI escapa nome de cliente/item e mostra estado vazio honesto', () => {
  const api = montar();
  const tela = api.htmlBI();
  assert.ok(!tela.includes('<script>'), 'item escapado');
  assert.ok(!tela.includes('Cliente <b>Um</b>'), 'cliente escapado');
  assert.ok(tela.includes('Faturamento no período'));
  assert.ok(tela.includes('data-bi-periodo="12m"'));
});
