import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
test('cache v120', () => assert.ok(sw.includes('suportmax-crm-v130')));
test('arquivar só concluída, campo arquivadaEm no JSON (sync sem coluna nova)', () => {
  assert.ok(app.includes("function osArquivada(o){ return !!(o && o.arquivadaEm); }"));
  assert.ok(app.includes("o.status==='concluida' && !osArquivada(o)"));
  assert.ok(app.includes("os.arquivadaEm = agoraDT()"));
  assert.ok(app.includes("delete os.arquivadaEm"));
});
test('massa com contagem/confirmação e nada apagado', () => {
  assert.ok(app.includes('function arquivarConcluidasOS()'));
  assert.ok(app.includes('Arquivar concluídas (${concluidasArquivaveis.length})'));
  assert.ok(app.includes('nada é apagado: ficam em 📦 Arquivadas'));
  assert.ok(app.includes('function desarquivarTodasOS()'));
});
test('lista padrão esconde arquivadas; aba Arquivadas busca e desarquiva', () => {
  assert.ok(app.includes('arquivadas:false'));
  assert.ok(app.includes('if(osArquivada(o)!==!!filtroOS.arquivadas) return false;'));
  assert.ok(app.includes('data-act="os-ver-arquivadas"'));
  assert.ok(app.includes('data-act="os-arquivar"'));
  assert.ok(app.includes('data-act="os-desarquivar"'));
  assert.ok(app.includes('btnArquivarOS') && app.includes('btnDesarquivarOS'));
});
test('reabrir OS sai do arquivo (lista e formulário)', () => {
  assert.ok((app.match(/sai do arquivo/g)||[]).length >= 2);
});
test('sem botão flutuante reintroduzido', () => {
  assert.ok(!app.includes('criarFabMobile'));
});
