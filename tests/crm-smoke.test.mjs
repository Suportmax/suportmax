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
