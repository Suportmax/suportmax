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

test('textoCabecalho: e-mail minúsculo e caixa alta vira caixa normal', () => {
  const ctx = {};
  runInNewContext(extrair('textoCabecalho') + '\nthis.f = textoCabecalho;', ctx);
  assert.equal(ctx.f('SUPORTMAXBA@GMAIL.COM'), 'suportmaxba@gmail.com');
  assert.equal(ctx.f('SUPORT MAX | TECNOLOGIA DA INFORMAÇÃO'), 'Suport Max | Tecnologia da Informação');
  assert.equal(ctx.f('RUA RIO DAS GRAÇAS, 15 — RECREIO IPITANGA, LAURO DE FREITAS/BA'),
    'Rua Rio das Graças, 15 — Recreio Ipitanga, Lauro de Freitas/BA');
  assert.equal(ctx.f('Suport Max | Tecnologia da Informação'), 'Suport Max | Tecnologia da Informação');
  assert.equal(ctx.f(''), '');
});

test('cabeçalho v115: logo grande e inteira, dados compactos, mobile empilha', () => {
  const bloco = css.slice(css.lastIndexOf('v115: cabeçalho'));
  assert.match(bloco, /\.doc-logo[^{]*\{[^}]*width:150px/);
  assert.match(bloco, /max-width:min\(168px,72vw\)/);
  assert.match(bloco, /flex-direction:column/);
  assert.match(bloco, /text-transform:none/);
  assert.match(bloco, /width:38mm/);
  assert.match(bloco, /bol-doc \.orc-logo\{width:28mm/);
});

test('PDF: logo maior e sem forçar caixa alta no nome/e-mail', () => {
  assert.match(app, /const largLogo=40/);
  assert.match(app, /largLogo = 34/);
  assert.ok(!app.includes('(textoLimpo(em.nome)||MARCA_NOME).toUpperCase()'));
});

test('cache v116', () => {
  assert.ok(sw.includes('suportmax-crm-v139'));
});

test('v116: letras do cabeçalho centralizadas (tela, mobile, impressão, PDF)', () => {
  const bloco = css.slice(css.lastIndexOf('v116: letras'));
  assert.match(bloco, /justify-content:center;text-align:center/);
  assert.match(bloco, /align-items:center/);
  assert.match(bloco, /@media print\{[\s\S]*text-align:center/);
  // PDF orçamento/OS/requisição (3 geradores) + boleto: nome e dados centrados na coluna (v123)
  assert.equal((app.match(/textoEm\(l,xEmp\+largEmp\/2,yEmp,10\.5,true,AZUL,'center'\)/g)||[]).length, 3);
  assert.equal((app.match(/textoEm\(l,xEmp\+largEmp\/2,yEmp,10,true,AZUL,'center'\)/g)||[]).length, 1);
  assert.equal((app.match(/textoEm\(l,xEmp\+largEmp\/2,yEmp,8\.5,false,CINZA,'center'\)/g)||[]).length, 4);
});
