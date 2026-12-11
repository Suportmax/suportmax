import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
