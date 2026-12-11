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
  assert.match(essentials, /['"]\.\/CRM-basico\.css['"]/);
  assert.match(essentials, /['"]\.\/CRM-basico\.js['"]/);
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
    `${getFunction('textoCompetenciaRecibo')}\n${getFunction('reciboMensalContratoHTML')}\n` +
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
    hojeISO: () => '2026-12-10'
  };
  runInNewContext(
    `${model[0]}\nfunction modeloContratoTexto(){return MODELO_CONTRATO_PADRAO;}\n` +
      `${getFunction('textoServicosContrato')}\n${getFunction('textoContratoFinal')}\n` +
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
    podeMarcarNF: () => false
  };
  runInNewContext(
    `${getFunction('cardsOrcHTML')}\nglobalThis.resultado = cardsOrcHTML();`,
    quotationContext
  );
  assert.match(quotationContext.resultado, /data-act="orc-ver"/);
  assert.match(quotationContext.resultado, /data-act="orc-editar"/);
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
