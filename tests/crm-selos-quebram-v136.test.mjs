import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const js = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('cache v136', () => assert.ok(sw.includes('suportmax-crm-v138')));

test('selo da OS parcelada quebra linha em vez de vazar do cartão', () => {
  const bloco = css.slice(css.indexOf('v136: selos/badges longos'));
  assert.ok(bloco.includes('.selo,.badge'));
  assert.ok(bloco.includes('white-space:normal'));
  assert.ok(bloco.includes('overflow-wrap:anywhere'));
  assert.ok(bloco.includes('max-width:100%'));
  assert.ok(bloco.includes('box-sizing:border-box'));
  // o texto longo continua existindo (saldo só para admin)
  assert.ok(js.includes("parcela(s) paga(s) · aguardando"));
});

test('varredura: pílulas/chips parecidos também não estouram', () => {
  const bloco = css.slice(css.indexOf('v136: selos/badges longos'));
  for (const sel of ['.prio', '.tk-prioridade', '.pick-badge', '.tabela-wrap td .pill',
                     '.funil-resumo-enxuto .fr-item', '.tk-contadores span', '.rel-bar-lbl', '.chip', '.cal-chip']) {
    assert.ok(bloco.includes(sel), sel);
  }
});
