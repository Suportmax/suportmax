import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(root, file), 'utf8');

test('the CRM links its local assets and the service worker caches them', () => {
  const html = read('CRM-basico.html');
  const worker = read('sw.js');
  const essentials = worker.match(/const ESSENCIAIS = \[([\s\S]*?)\];/)?.[1] || '';

  assert.match(html, /href=["']\.\/CRM-basico\.css["']/);
  assert.match(html, /src=["']\.\/CRM-basico\.js["']/);
  assert.match(html, /src=["']https:\/\/cdn\.jsdelivr\.net\/npm\/jspdf@2\.5\.2\/dist\/jspdf\.umd\.min\.js["']/);
  assert.match(essentials, /['"]\.\/CRM-basico\.css['"]/);
  assert.match(essentials, /['"]\.\/CRM-basico\.js['"]/);
  assert.match(worker, /const SDK_JSPDF = ['"]https:\/\/cdn\.jsdelivr\.net\/npm\/jspdf@2\.5\.2\/dist\/jspdf\.umd\.min\.js['"]/);
  /* v139: SDK do Supabase é local (crm-vendor/), só o jsPDF vem de CDN */
  assert.match(html, /src=["']\.\/crm-vendor\/supabase\.js["']/);
  assert.doesNotMatch(html, /@supabase\/supabase-js/);
  assert.match(essentials, /['"]\.\/crm-vendor\/supabase\.js['"]/);
  assert.doesNotMatch(worker, /SDK_SUPABASE/);
  assert.match(worker, /const sdkUrl = SDK_JSPDF/);
  assert.match(worker, /caches\.match\(sdkUrl\)/);
  assert.match(worker, /\.put\(sdkUrl, copia\)/);
});

test('the extracted CRM script parses successfully', () => {
  execFileSync(process.execPath, ['--check', join(root, 'CRM-basico.js')]);
});

test('cloud snapshots are private, read-only to users, and retained for 30 days', () => {
  const schema = read('crm-schema.sql');

  assert.match(schema, /alter table public\.crm_backups enable row level security/i);
  assert.match(schema, /create policy "crm_backups_select_own"[\s\S]*?using\s*\(\(select auth\.uid\(\)\)\s*=\s*user_id\)/i);
  assert.match(schema, /revoke all on public\.crm_backups from public, anon, authenticated/i);
  assert.match(schema, /security definer[\s\S]*?set search_path = ''[\s\S]*?insert into public\.crm_backups/i);
  assert.match(schema, /interval '30 days'/i);
  assert.match(schema, /function public\.crm_purge_old_backups\(\)[\s\S]*?where user_id = \(select auth\.uid\(\)\)[\s\S]*?interval '30 days'/i);
});

test('administrator access fails closed until the Supabase role is confirmed', () => {
  const app = read('CRM-basico.js');
  const schema = read('crm-schema.sql');

  assert.match(app, /function souAdmin\(\)\{\s*return papelConfirmado && db\.role === 'admin';\s*\}/);
  assert.match(schema, /role\s+text not null default 'comum'/i);
});

test('monthly contract receipts include the selected company, service, and period', () => {
  const app = read('CRM-basico.js');
  const getFunction = (name) => {
    const match = app.match(new RegExp(`^function ${name}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
    assert.ok(match, `Expected ${name} to exist`);
    return match[0];
  };
  const context = {
    db: { emissor: { nome: 'Prestador Exemplo', doc: '00.000.000/0001-00' } },
    MARCA_NOME: 'SUPORT MAX',
    LOGO_DATA_URI: 'data:image/png;base64,logo-test',
    emissorVazio: () => ({}),
    buscarCli: () => ({
      nome: 'Maria Souza',
      empresa: 'Empresa Exemplo Ltda.',
      endereco: 'Rua de Teste, 10'
    }),
    docCliente: () => ({ rotulo: 'CNPJ', valor: '12.345.678/0001-90' }),
    esc: (value) => String(value ?? ''),
    brl: (value) => `R$ ${Number(value).toFixed(2)}`,
    valorEmTexto: () => 'mil e quinhentos reais',
    fmtData: (value) => value
  };

  runInNewContext(
    `${getFunction('textoCabecalho')}\n${getFunction('textoCompetenciaRecibo')}\n${getFunction('reciboMensalContratoHTML')}\n` +
      `globalThis.resultado = reciboMensalContratoHTML(` +
      `{ id: 'contrato-123456', clienteId: 'cliente-1', descricao: 'Suporte mensal' }, ` +
      `{ competencia: '2026-12', dataPagamento: '2026-12-10', valor: 1500, forma: 'Pix' });`,
    context
  );

  assert.match(context.resultado, /RECIBO MENSAL Nº RM-202612-123456/);
  assert.match(context.resultado, /<img class="rc-logo" src="data:image\/png;base64,logo-test"/);
  assert.match(context.resultado, /Empresa Exemplo Ltda\./);
  assert.match(context.resultado, /CNPJ: 12\.345\.678\/0001-90/);
  assert.match(context.resultado, /Suporte mensal/);
  assert.match(context.resultado, /competência <b>dezembro de 2026<\/b>/i);
  assert.match(context.resultado, /R\$ 1500\.00/);
});

test('the recurring-contract receipt button requires confirmation of payment', () => {
  const app = read('CRM-basico.js');

  assert.match(app, /data-act="cont-recibo"/);
  assert.match(app, /function formReciboMensalContrato\(id\)/);
  assert.match(app, /name="confirmado" required/);
  assert.match(app, /if\(!d\.confirmado\)/);
});

test('service contracts describe their items and identify the parties correctly', () => {
  const app = read('CRM-basico.js');
  const getFunction = (name) => {
    const match = app.match(new RegExp(`^function ${name}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
    assert.ok(match, `Expected ${name} to exist`);
    return match[0];
  };
  const model = app.match(/const MODELO_CONTRATO_PADRAO = `[\s\S]*?`;/);
  assert.ok(model, 'Expected the default service-contract text');

  const context = {
    db: { emissor: { nome: 'Prestador Exemplo', doc: '00.000.000/0001-00' } },
    MARCA_NOME: 'SUPORT MAX',
    nomeClienteCT: () => 'Empresa Cliente Ltda.',
    totalCT: () => 850,
    brl: (value) => `R$ ${Number(value).toFixed(2)}`,
    fmtData: (value) => value,
    hojeISO: () => '2026-12-10',
    buscarCli: () => null,
    docCliente: () => null,
    enderecoClienteTexto: () => '',
    fmtDoc: (v) => v,
    valorEmTexto: (v) => 'extenso ' + v,
    dataDeISO: (iso) => { const p = String(iso).slice(0,10).split('-'); return new Date(+p[0], +p[1]-1, +p[2]); }
  };
  runInNewContext(
    `${model[0]}\nfunction modeloContratoTexto(){return MODELO_CONTRATO_PADRAO;}\n` +
      `${getFunction('textoServicosContrato')}\n${getFunction('dataExtenso')}\n${getFunction('chaveTagContrato')}\n${getFunction('substituirTagsContrato')}\n${getFunction('textoContratoFinal')}\n` +
    `const contrato={data:'2026-12-10',itens:[{desc:'Suporte remoto',qtd:2}]};\n` +
    `globalThis.resultado = textoContratoFinal(contrato);\n` +
    `globalThis.legado = textoContratoFinal({...contrato,clausulas:` +
    '`Pelo presente instrumento particular, de um lado {{empresa}}, doravante denominada CONTRATANTE, e de outro lado {{cliente}}, doravante denominada CONTRATADA.\\n\\n' +
    '1. OBJETO\\n1.1. Constitui objeto deste contrato a prestação, pela CONTRATANTE, dos serviços relacionados na planilha de valores deste instrumento.\\n\\n' +
    '2. VALORES E FORMA DE PAGAMENTO\\n2.1. O valor total dos serviços é de {{total}}.`});',
    context
  );

  assert.match(context.resultado, /Empresa Cliente Ltda\., doravante denominada CONTRATANTE/);
  assert.match(context.resultado, /Prestador Exemplo, doravante denominada CONTRATADA/);
  assert.match(context.resultado, /A CONTRATADA prestará à CONTRATANTE/);
  assert.match(context.resultado, /1\. Suporte remoto — quantidade: 2/);
  assert.match(context.legado, /de um lado Empresa Cliente Ltda\., doravante denominada CONTRATANTE, e de outro lado Prestador Exemplo, doravante denominada CONTRATADA/);
  assert.match(context.legado, /prestação, pela CONTRATADA, dos serviços relacionados/);
  assert.match(context.legado, /SERVIÇOS CONTRATADOS\n1\. Suporte remoto — quantidade: 2/);
});

test('mobile quotation and service-order cards keep primary actions together', () => {
  const app = read('CRM-basico.js');
  const css = read('CRM-basico.css');
  const getFunction = (name) => {
    const match = app.match(new RegExp(`^function ${name}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
    assert.ok(match, `Expected ${name} to exist`);
    return match[0];
  };
  const quotationContext = {
    filtroOrc: { aba: 'ativos' },
    STATUS_ORC: [{ id: 'novo', label: 'Novo' }],
    orcsAtivos: () => [{ id: 'orc-1' }],
    orcsArquivados: () => [],
    listaOrcFiltrada: () => [{
      id: 'orc-1', numero: 'ORC-001', data: '2026-12-10', clienteId: 'cli-1',
      status: 'novo', itens: []
    }],
    osDeOrcamento: () => null,
    esc: (value) => String(value ?? ''),
    fmtData: (value) => value,
    totalOrc: () => 120,
    nomeClienteOrc: () => 'Cliente Exemplo',
    buscarCli: () => ({ empresa: 'Empresa Exemplo' }),
    subtotalOrc: () => 120,
    brl: (value) => `R$ ${value}`,
    seloValidade: () => '',
    precisaNF: () => false,
    badgeNF: () => '',
    seloArquivado: () => '',
    podeMarcarNF: () => false,
    orcAprovadoOuAguardandoPagamento: (o) => !!o && (o.status === 'aprovado' || o.status === 'aguardando_pagamento')
  };
  runInNewContext(
    `${getFunction('cardsOrcHTML')}\nglobalThis.resultado = cardsOrcHTML();`,
    quotationContext
  );
  assert.match(quotationContext.resultado, /data-act="orc-ver"/);
  assert.match(quotationContext.resultado, /data-act="orc-editar"/);
  assert.match(quotationContext.resultado, /data-act="orc-pdf-zap"/);
  assert.match(quotationContext.resultado, /<details class="mobile-action-more">/);
  assert.match(quotationContext.resultado, /data-act="orc-arquivar"/);

  const orderContext = {
    STATUS_OS: [{ id: 'aberta', label: 'Aberta' }],
    listaOrdens: () => [{ id: 'os-1' }],
    listaOSFiltrada: () => [{
      id: 'os-1', numero: 'OS-001', data: '2026-12-10', clienteId: 'cli-1',
      descricao: 'Suporte técnico', status: 'aberta'
    }],
    osProgresso: () => ({ feito: 0, total: 0, pct: 0 }),
    osArquivada: (o) => !!(o && o.arquivadaEm),
    osArquivavel: (o) => !!(o && o.status === 'concluida' && !o.arquivadaEm),
    osAguardandoPagamento: (o) => !!(o && o.status === 'aguardando_pagamento'),
    seloBoletoOS: () => '',
    vendaDaOS: () => null,
    esc: (value) => String(value ?? ''),
    buscarForn: () => null,
    buscarCli: () => ({ empresa: 'Empresa Exemplo' }),
    nomeClienteOrdem: () => 'Cliente Exemplo',
    fmtData: (value) => value,
    totalOS: () => 120,
    brl: (value) => `R$ ${value}`
  };
  runInNewContext(
    `${getFunction('cardsOSHTML')}\nglobalThis.resultado = cardsOSHTML();`,
    orderContext
  );
  assert.match(orderContext.resultado, /data-act="os-ver"/);
  assert.match(orderContext.resultado, /data-act="os-editar"/);
  assert.match(orderContext.resultado, /data-act="os-venda"/);
  assert.match(orderContext.resultado, /data-act="os-excluir"/);

  assert.match(css, /\.tabela-orc-desktop,\.tabela-os-desktop\{display:none\}/);
  assert.match(css, /\.orc-cards-mobile,\.os-cards-mobile\{display:flex/);
});

test('quotation PDF contains client, item, and total details', () => {
  const app = read('CRM-basico.js');
  const getFunction = (name) => {
    const match = app.match(new RegExp(`^function ${name}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
    assert.ok(match, `Expected ${name} to exist`);
    return match[0];
  };
  class FakePdf {
    constructor() {
      this.textos = [];
      this.internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    }
    setProperties() {}
    setFont() {}
    setFontSize() {}
    setDrawColor() {}
    line() {}
    addPage() {}
    splitTextToSize(text) { return [String(text)]; }
    text(texto) { this.textos.push(String(texto)); }
  }
  const context = {
    window: { jspdf: { jsPDF: FakePdf } },
    db: { emissor: { nome: 'SUPORT MAX' } },
    MARCA_NOME: 'SUPORT MAX',
    emissorVazio: () => ({}),
    buscarCli: () => ({ nome: 'Maria Souza', telefone: '(71) 99999-0000' }),
    docCliente: () => null,
    nomeClienteOrc: () => 'Maria Souza',
    fmtData: (value) => value,
    brl: (value) => `R$ ${Number(value).toFixed(2)}`,
    itemDescV: () => 0,
    itemTotal: () => 120,
    buscarProd: () => null,
    subtotalBrutoOrc: () => 120,
    descItensOrc: () => 0,
    freteOrc: () => 0,
    descGeralV: () => 0,
    totalOrc: () => 120,
    nfEmitida: () => false,
    nfDe: () => null
  };
  runInNewContext(
    `${getFunction('textoCabecalho')}\n${getFunction('dataBahiaISO')}\n${getFunction('mensagemFestasAtiva')}\n${getFunction('gerarPdfOrc')}\n` +
      `globalThis.resultado = gerarPdfOrc({numero:'ORC-001',data:'2026-12-10',clienteId:'cli-1',itens:[{desc:'Suporte técnico',qtd:1,un:'UN',unit:120}]});`,
    context
  );

  assert.ok(context.resultado instanceof FakePdf);
  assert.ok(context.resultado.textos.some((text) => text.includes('ORÇAMENTO')));
  assert.ok(context.resultado.textos.some((text) => text.includes('Maria Souza')));
  assert.ok(context.resultado.textos.some((text) => text.includes('Suporte técnico')));
  assert.ok(context.resultado.textos.some((text) => text.includes('R$ 120.00')));
});

test('quotation print content stays active until the print lifecycle ends', () => {
  const app = read('CRM-basico.js');
  const match = app.match(/^function imprimirDoc\([^\n]*\)\s*\{[\s\S]*?^\}/m);
  assert.ok(match, 'Expected imprimirDoc to exist');
  const classes = new Set();
  const handlers = {};
  const documentHandlers = {};
  const area = { dataset: {}, innerHTML: '' };
  const context = {
    document: {
      body: { classList: {
        add: (...names) => names.forEach((name) => classes.add(name)),
        remove: (...names) => names.forEach((name) => classes.delete(name))
      } },
      hidden: false,
      getElementById: () => area,
      addEventListener: (name, callback) => { documentHandlers[name] = callback; },
      removeEventListener: (name) => { delete documentHandlers[name]; }
    },
    window: {
      addEventListener: (name, callback) => { handlers[name] = callback; },
      removeEventListener: (name) => { delete handlers[name]; },
      print: () => {}
    },
    toast: () => {},
    setTimeout: () => 0
  };
  runInNewContext(`${match[0]}\nglobalThis.imprimir = () => imprimirDoc('<p>Orçamento</p>');`, context);
  context.imprimir();

  assert.ok(classes.has('imprimindo'));
  assert.ok(classes.has('com-doc'));
  handlers.afterprint();
  assert.ok(!classes.has('imprimindo'));
  assert.ok(!classes.has('com-doc'));
});

test('the mobile PDF action shares a PDF file through the native share sheet', async () => {
  const app = read('CRM-basico.js');
  const match = app.match(/^function enviarPdfOrcZap\([^\n]*\)\s*\{[\s\S]*?^\}/m);
  assert.ok(match, 'Expected enviarPdfOrcZap to exist');
  let compartilhado;
  const orcamento = { id: 'orc-1', numero: 'ORC-001' };
  const context = {
    buscarOrc: () => orcamento,
    gerarPdfOrc: () => ({ output: () => ({ conteudo: 'PDF' }) }),
    File: class {
      constructor(parts, name, options) {
        this.parts = parts;
        this.name = name;
        this.type = options.type;
      }
    },
    navigator: {
      canShare: ({ files }) => files[0].type === 'application/pdf',
      share: (dados) => { compartilhado = dados; return Promise.resolve(); }
    },
    window: {},
    totalOrc: () => 120,
    brl: () => 'R$ 120,00',
    toast: () => {},
    console
  };
  runInNewContext(`${match[0]}\nglobalThis.resultado = enviarPdfOrcZap('orc-1');`, context);
  await context.resultado;

  assert.equal(compartilhado.files[0].name, 'orcamento-ORC-001.pdf');
  assert.equal(compartilhado.files[0].type, 'application/pdf');
  assert.match(compartilhado.text, /ORC-001/);
});

test('unsupported file sharing downloads the PDF and opens WhatsApp with a message', () => {
  const app = read('CRM-basico.js');
  const getFunction = (name) => {
    const match = app.match(new RegExp(`^function ${name}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
    assert.ok(match, `Expected ${name} to exist`);
    return match[0];
  };
  const anchor = { click() { this.clicked = true; }, remove() {} };
  const avisos = [];
  let linkWhatsApp = '';
  const context = {
    buscarOrc: () => ({ id: 'orc-1', numero: 'ORC-001' }),
    gerarPdfOrc: () => ({ output: () => ({ conteudo: 'PDF' }) }),
    navigator: {},
    URL: { createObjectURL: () => 'blob:orcamento', revokeObjectURL: () => {} },
    document: {
      body: { appendChild: () => {} },
      createElement: () => anchor
    },
    window: {
      setTimeout: () => 1,
      open: (link) => { linkWhatsApp = link; return null; }
    },
    totalOrc: () => 120,
    textoProntoOrc: () => 'Segue o orçamento ORC-001.',
    linkZap: () => null,
    toast: (message) => avisos.push(message)
  };
  runInNewContext(
    `${getFunction('baixarBlob')}\n${getFunction('enviarPdfOrcZap')}\n` +
      `globalThis.enviar = () => enviarPdfOrcZap('orc-1');`,
    context
  );
  context.enviar();

  assert.equal(anchor.clicked, true);
  assert.equal(anchor.href, 'blob:orcamento');
  assert.equal(anchor.download, 'orcamento-ORC-001.pdf');
  assert.match(linkWhatsApp, /^https:\/\/wa\.me\/\?text=/);
  assert.match(avisos[0], /Anexe o arquivo/);
});

test('the dashboard identifies quote follow-ups and overdue work across CRM areas', () => {
  const app = read('CRM-basico.js');
  const getFunction = (name) => {
    const match = app.match(new RegExp(`^function ${name}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
    assert.ok(match, `Expected ${name} to exist`);
    return match[0];
  };
  const context = {
    hojeISO: () => '2026-12-10',
    diasAte: (date) => date < '2026-12-10' ? -1 : date === '2026-12-10' ? 0 : 1,
    listaOrcamentos: () => [
      { status: 'enviado', acompanhamento: { proximoContato: '2026-12-10' } },
      { status: 'aprovado', acompanhamento: { proximoContato: '2026-12-09' } }
    ],
    listaOrdens: () => [
      { status: 'aberta', prazo: '2026-12-09' },
      { status: 'concluida', prazo: '2026-12-01' }
    ],
    contasReceber: () => [{ vencido: true }],
    contratosUrgentes: () => [{ id: 'contract-1' }],
    listaTarefas: () => [
      { data: '2026-12-10', status: 'pendente', arquivada: false },
      { data: '2026-12-09', status: 'concluida', arquivada: false },
      { data: '2026-12-09', status: 'pendente', arquivada: true }
    ],
    statusTarefa: (task) => task.status
  };
  runInNewContext(
    `${getFunction('acompanhamentoOrcPendente')}\n${getFunction('pendenciasPainel')}\n` +
      'globalThis.resultado = pendenciasPainel();',
    context
  );

  assert.equal(context.resultado.acompanhamentos.length, 1);
  assert.equal(context.resultado.ordensAtrasadas.length, 1);
  assert.equal(context.resultado.cobrancasAtrasadas.length, 1);
  assert.equal(context.resultado.contratosProximos.length, 1);
  assert.equal(context.resultado.tarefasPendentes.length, 1);
});

test('financial summaries distinguish forecast, near-term receivables, and amounts overdue', () => {
  const app = read('CRM-basico.js');
  const match = app.match(/^function resumoCaixa\(\)\s*\{[\s\S]*?^\}/m);
  assert.ok(match, 'Expected resumoCaixa to exist');
  const helpers = ['orcAprovadoOuAguardandoPagamento', 'orcVendaFechada'].map((nome) => {
    const m = app.match(new RegExp(`^function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
    assert.ok(m, `Expected ${nome} to exist`);
    return m[0];
  }).join('\n');
  const context = {
    listaOrcamentos: () => [
      { status: 'aprovado', total: 100, recebido: 30 },
      { status: 'entregue', total: 50, recebido: 50 }
    ],
    totalOrc: (orc) => orc.total,
    pagoOrc: (orc) => orc.recebido,
    abertoOrc: (orc) => orc.total - orc.recebido,
    contasReceber: () => [
      { vencido: true, aberto: 10, venc: 'atrasado' },
      { vencido: false, aberto: 60, venc: 'em-30-dias' },
      { vencido: false, aberto: 20, venc: 'depois' }
    ],
    diasAte: (date) => ({ atrasado: -1, 'em-30-dias': 30, depois: 31 })[date],
    hojeISO: () => '2026-12-10',
    pagamentosDe: () => []
  };
  runInNewContext(`${helpers}\n${match[0]}\nglobalThis.resultado = resumoCaixa();`, context);

  assert.equal(context.resultado.previsto, 150);
  assert.equal(context.resultado.recebido, 80);
  assert.equal(context.resultado.aberto, 70);
  assert.equal(context.resultado.vencido, 10);
  assert.equal(context.resultado.aVencer30, 60);
});

test('order photos upload only to the authenticated user’s private storage folder', async () => {
  const app = read('CRM-basico.js');
  const getFunction = (name) => {
    const match = app.match(new RegExp(`^async function ${name}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
    assert.ok(match, `Expected ${name} to exist`);
    return match[0];
  };
  const uploads = [];
  const storage = {
    upload: async (path, blob, options) => {
      uploads.push({ path, blob, options });
      return { error: null };
    },
    remove: async () => ({ error: null }),
    createSignedUrls: async (paths) => ({
      data: paths.map((path) => ({ signedUrl: `https://private.example/${path}` })),
      error: null
    })
  };
  const context = {
    BUCKET_FOTOS_OS: 'crm-os-fotos',
    navigator: { onLine: true },
    nuvemLigada: true,
    crmClient: {
      auth: { getUser: async () => ({ data: { user: { id: 'user-123' } }, error: null }) },
      storage: { from: (bucket) => { assert.equal(bucket, 'crm-os-fotos'); return storage; } }
    },
    uid: () => 'photo-uuid',
    agoraDT: () => '2026-12-10T12:00:00'
  };
  runInNewContext(
    `${getFunction('enviarFotosPendentesOS')}\n${getFunction('urlsFotosOS')}\n` +
      'globalThis.resultado = enviarFotosPendentesOS("os-1", [{id:"photo-1",etapa:"antes",blob:{size:100}}]);',
    context
  );
  const references = await context.resultado;
  assert.equal(references[0].etapa, 'antes');
  assert.match(references[0].path, /^user-123\/os-1\/photo-uuid\.jpg$/);
  assert.equal(uploads[0].options.contentType, 'image/jpeg');

  context.resultado = context.urlsFotosOS(references);
  const signed = await context.resultado;
  assert.match(signed[0].url, /^https:\/\/private\.example\/user-123\//);

  context.navigator.onLine = false;
  await assert.rejects(context.enviarFotosPendentesOS('os-1', [{ id: 'photo-2', blob: {} }]), /Conecte-se à nuvem/);
});

test('Supabase schema supports manual snapshots and private order-photo storage', () => {
  const schema = read('crm-schema.sql');
  const app = read('CRM-basico.js');

  assert.match(schema, /backup_type text not null default 'automatico'/i);
  assert.match(schema, /create unique index if not exists crm_backups_one_automatic_per_day_idx/i);
  assert.match(schema, /create or replace function public\.crm_create_manual_backup\(\)[\s\S]*?security definer[\s\S]*?insert into public\.crm_backups[\s\S]*?'manual'/i);
  assert.match(schema, /grant execute on function public\.crm_create_manual_backup\(\) to authenticated/i);
  assert.match(schema, /insert into storage\.buckets[\s\S]*?'crm-os-fotos'[\s\S]*?false/i);
  assert.match(schema, /create policy "crm_os_photos_select_own"[\s\S]*?storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)::text\)/i);
  assert.match(schema, /create policy "crm_os_photos_insert_own"/i);
  assert.match(schema, /create policy "crm_os_photos_delete_own"/i);
  assert.doesNotMatch(schema, /create policy "crm_os_photos_update_own"/i);
  const deleteOrder = app.match(/^async function excluirOrdem\([^\n]*\)\s*\{[\s\S]*?^\}/m);
  assert.ok(deleteOrder, 'Expected excluirOrdem to exist');
  assert.doesNotMatch(deleteOrder[0], /storage\.from\(BUCKET_FOTOS_OS\)\.remove/);
});
