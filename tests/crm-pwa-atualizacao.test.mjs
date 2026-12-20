import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

function extrair(nome) {
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}

test('decisão de atualização: recarrega uma vez, avisa editando, ignora 1ª instalação', () => {
  const ctx = {};
  runInNewContext(extrair('pwaDecisaoAtualizacao') + '\nthis.f = pwaDecisaoAtualizacao;', ctx);
  const f = ctx.f;
  assert.equal(f({ tinhaController: false }), 'ignorar');
  assert.equal(f({ tinhaController: true, jaRecarregou: true }), 'ignorar');
  assert.equal(f({ tinhaController: true, modalAberto: true }), 'avisar');
  assert.equal(f({ tinhaController: true, campoFocado: true }), 'avisar');
  assert.equal(f({ tinhaController: true }), 'recarregar');
});

test('app confere atualização ao abrir/voltar e recarrega no controllerchange', () => {
  for (const trecho of ["updateViaCache:'none'", 'reg.update()', "addEventListener('controllerchange'",
    'pwaMostrarAvisoAtualizacao', 'Nova versão disponível', "window.addEventListener('focus', checar)",
    "window.addEventListener('online', checar)", "document.addEventListener('visibilitychange'"]) {
    assert.ok(app.includes(trecho), `faltou ${trecho}`);
  }
  assert.match(app, /pwaAtualizacaoPendente && !pwaRecarregou/);
});

test('sw v112: principais rede-primeiro, skipWaiting, claim e limpa caches antigos', () => {
  assert.ok(sw.includes('suportmax-crm-v136'));
  assert.match(sw, /CRM-basico\\\.\(html\|js\|css\)/);
  assert.ok(sw.includes('self.skipWaiting()'));
  assert.ok(sw.includes('self.clients.claim()'));
  assert.match(sw, /ks\.filter\(\(k\) => k !== CACHE\)\.map\(\(k\) => caches\.delete\(k\)\)/);
  assert.match(sw, /req\.mode === 'navigate'/);
});

test('sync continua disparando ao voltar ao app (sem esperar o ciclo)', () => {
  assert.match(app, /const aoVoltar = \(\)=>\{\s*if\(!nuvemLigada \|\| !nuvemPronta\) return;/);
  assert.ok(app.includes('nuvemVerificarRemoto();'));
});
