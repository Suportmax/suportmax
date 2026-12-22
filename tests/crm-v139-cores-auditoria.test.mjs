import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const html = readFileSync(join(root, 'CRM-basico.html'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const bloco = css.slice(css.indexOf('v139: cores novas'));

function extrair(nome) {
  const linha = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\{[^\\n]*\\}$`, 'm'));
  if (linha) return linha[0];
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}

function montar() {
  const ctx = { console,
    db: { emissor: { chavePix: '', nome: 'SUPORT MAX', cidade: 'LAURO DE FREITAS' } },
    MARCA_NOME: 'SUPORT MAX', LOGO_DATA_URI: 'data:image/png;base64,logo',
    brl: (v) => 'R$ ' + (Number(v) || 0).toFixed(2),
    fmtData: (d) => String(d || ''), hojeISO: () => '2026-12-22',
    textoCabecalho: (s) => String(s || ''), htmlMensagemFestasDoc: () => '' };
  const nomes = ['esc', 'iniciais', 'isoLocal', 'semAcento', 'pixCRC16', 'pixCampo',
    'pixLimpar', 'normalizarChavePix', 'gerarPixCopiaCola', 'parseValorBR',
    'parseDataBR', 'pagadorBoleto', 'htmlOrcPublico'];
  runInNewContext([...nomes.map(extrair), `globalThis.__api={${nomes.join(',')}};`].join('\n'), ctx);
  return { api: ctx.__api, db: ctx.db };
}

test('cache v139', () => assert.ok(sw.includes('suportmax-crm-v140')));

/* ---------- 1. XSS ---------- */
test('XSS: nenhum atributo data-* interpolado cru (id de tarefa compartilhada incluso)', () => {
  const crus = app.match(/data-[a-zA-Z0-9-]+="\$\{(?!esc\()/g) || [];
  assert.deepEqual(crus, [], `data-* sem esc(): ${crus.slice(0, 5)}`);
  const total = (app.match(/data-[a-zA-Z0-9-]+="\$\{esc\(/g) || []).length;
  assert.ok(total >= 320, `esperava 320+ data-* escapados, achei ${total}`);
  assert.ok(app.includes('data-tarefa-card="${esc('), 'card de tarefa escapado');
});

test('XSS: src de foto/assinatura escapado e iniciais() não vira HTML', () => {
  for (const cru of ['src="${p.foto}"', 'src="${o.assinatura.img}"',
                     'src="${c.assinatura.img}"', 'src="${v.foto}"', 'src="${fotoAtual}"'])
    assert.ok(!app.includes(cru), `src cru restante: ${cru}`);
  for (const ok of ['src="${esc(p.foto)}"', 'src="${esc(o.assinatura.img)}"',
                    'src="${esc(c.assinatura.img)}"'])
    assert.ok(app.includes(ok), ok);
  const { api } = montar();
  assert.equal(api.iniciais('<img src=x> Silva'), '&lt;S');
  assert.equal(api.iniciais('Cláudio Cerqueira'), 'CC');
});

/* ---------- 2. Orçamento público ---------- */
test('htmlOrcPublico: q/dgv viram número e it não-lista não quebra', () => {
  const { api } = montar();
  const mal = api.htmlOrcPublico({ n: 'ORC-1', cl: 'Cli', dt: '2026-12-22',
    it: [{ d: 'Item', q: '2"><script>alert(1)</script>', u: 100 }],
    dg: 10, dgt: '%', dgv: '5"><svg onload=alert(1)>', tt: 190 });
  assert.ok(!mal.includes('<script>') && !mal.includes('<svg'), 'sem HTML injetado');
  assert.ok(mal.includes('(0%)'), 'dgv inválido vira 0');
  const semItens = api.htmlOrcPublico({ n: 'ORC-2', it: 'não é lista', tt: 0 });
  assert.ok(semItens.includes('ORC-2'), 'it string não quebra a página pública');
});

/* ---------- 3. CDN local + fallback jsPDF ---------- */
test('Supabase local: HTML e SW sem CDN, vendor presente', () => {
  assert.ok(html.includes('<script src="./crm-vendor/supabase.js"></script>'));
  assert.ok(!html.includes('cdn.jsdelivr.net/npm/@supabase'), 'sem CDN do Supabase no HTML');
  assert.ok(sw.includes("'./crm-vendor/supabase.js'"), 'vendor nos ESSENCIAIS do SW');
  assert.ok(!sw.includes('SDK_SUPABASE') && !sw.includes('@supabase/supabase-js'),
    'SW sem SDK do Supabase via CDN');
  const vendor = join(root, 'crm-vendor', 'supabase.js');
  assert.ok(existsSync(vendor) && statSync(vendor).size > 100000, 'vendor copiado');
  assert.ok(readFileSync(vendor, 'utf8').includes('createClient'), 'vendor expõe createClient');
  assert.ok(html.includes('jspdf@2.5.2'), 'jsPDF continua CDN');
});

test('jsPDF ausente oferece impressão em vez de erro seco', () => {
  assert.ok(app.includes('function oferecerImpressaoSemPdf(montarHtml)'));
  assert.ok(app.includes('if(window.jspdf && window.jspdf.jsPDF) return false;'));
  for (const doc of ['orcDocHTML(o)', 'osDocHTML(os)', 'reqCompraDocHTML(r)', 'docCobrancaBoletoHTML(b)'])
    assert.ok(app.includes(`oferecerImpressaoSemPdf(()=>${doc})`), `fallback p/ ${doc}`);
});

/* ---------- 4. Pix ---------- */
test('Pix: chave normalizada (CNPJ/CPF/telefone/e-mail/aleatória)', () => {
  const { api, db } = montar();
  const n = api.normalizarChavePix;
  assert.equal(n('12.345.678/0001-90'), '12345678000190', 'CNPJ só dígitos');
  assert.equal(n('529.982.247-25'), '52998224725', 'CPF formatado só dígitos');
  assert.equal(n('52998224725'), '52998224725', 'CPF válido de 11 dígitos não vira telefone');
  assert.equal(n('(71) 98158-9773'), '+5571981589773', 'celular ganha +55');
  assert.equal(n('71981589773'), '+5571981589773', '11 dígitos que não é CPF é telefone');
  assert.equal(n('71 3378-1234'), '+557133781234', 'fixo de 10 dígitos ganha +55');
  assert.equal(n('+55 71 98158-9773'), '+5571981589773', 'já com +55 mantém');
  assert.equal(n('suportmaxba@gmail.com'), 'suportmaxba@gmail.com', 'e-mail mantém');
  assert.equal(n('123e4567-e89b-12d3-a456-426614174000'),
    '123e4567-e89b-12d3-a456-426614174000', 'aleatória mantém');
  db.emissor.chavePix = '(71) 98158-9773';
  assert.ok(api.gerarPixCopiaCola(100, 'BOL1').includes('+5571981589773'),
    'payload usa a chave normalizada');
});

/* ---------- 5/6. parseValorBR / parseDataBR ---------- */
test('parseValorBR: "1.500" é milhar sem quebrar decimais', () => {
  const { api } = montar();
  assert.equal(api.parseValorBR('1.500'), 1500);
  assert.equal(api.parseValorBR('1.500.000'), 1500000);
  assert.equal(api.parseValorBR('12.345'), 12345);
  assert.equal(api.parseValorBR('1.50'), 1.5);
  assert.equal(api.parseValorBR('1,50'), 1.5);
  assert.equal(api.parseValorBR('1.500,00'), 1500);
  assert.equal(api.parseValorBR('R$ 2.750,90'), 2750.9);
  assert.equal(api.parseValorBR('1500.00'), 1500);
});

test('parseDataBR rejeita data impossível', () => {
  const { api } = montar();
  assert.equal(api.parseDataBR('31/02/2026'), '');
  assert.equal(api.parseDataBR('29/02/2026'), '', '2026 não é bissexto');
  assert.equal(api.parseDataBR('29/02/2024'), '2024-02-29');
  assert.equal(api.parseDataBR('2026-02-31'), '');
  assert.equal(api.parseDataBR('20260231'), '', 'formato OFX também valida');
  assert.equal(api.parseDataBR('22/12/2026'), '2026-12-22');
  assert.equal(api.parseDataBR('00/13/2026'), '');
});

/* ---------- 7. Fuso ---------- */
test('fluxoProjetado e dataReqCompra usam data local, não UTC', () => {
  const { api } = montar();
  assert.equal(api.isoLocal(new Date(2026, 11, 22, 23, 30)), '2026-12-22');
  assert.ok(app.includes('const limISO=isoLocal(limite);'));
  assert.ok(app.includes('return isoLocal(new Date(r.criadoEm));'));
});

/* ---------- 8. Pagador ---------- */
test('pagador sem duplicar quando cliente == empresa (HTML e PDF)', () => {
  const { api } = montar();
  assert.equal(api.pagadorBoleto({ cliente: 'Monobloco Pituba' }, { empresa: 'MONOBLOCO PITUBA' }),
    'Monobloco Pituba');
  assert.equal(api.pagadorBoleto({ cliente: 'João Silva' }, { empresa: 'Silva Peças' }),
    'João Silva — Silva Peças');
  assert.equal(api.pagadorBoleto({ cliente: '' }, { empresa: 'Silva Peças' }), 'Silva Peças');
  assert.equal(api.pagadorBoleto({ cliente: 'João' }, null), 'João');
  assert.equal((app.match(/const pagador = pagadorBoleto\(b, cli\);/g) || []).length, 2,
    'os dois documentos usam o helper');
});

/* ---------- 11/12. Atalhos e conciliação ---------- */
test('atalhos N/C/O/V bloqueados no modo somente-tarefas', () => {
  assert.ok(app.includes("somenteTarefas() && ['n','c','o','v'].includes(e.key.toLowerCase())"));
});

test('conciliação: só-valor desmarcado e baixa chama aposBaixaParcelaOS', () => {
  assert.ok(app.includes('matches.push({boleto:b, mov:m, porValor})'));
  assert.ok(app.includes("${m.porValor?'':' checked'}"), 'casamento fraco vem desmarcado');
  assert.ok(app.includes('casou só pelo valor'));
  assert.ok(app.includes('aposBaixaParcelaOS(m.boleto);'), 'parcela OS gera receita/fecha');
});

/* ---------- Cores v139 ---------- */
test('cores da marca: paleta, gradientes, laranja de destaque', () => {
  for (const cor of ['--prim:#0057b8', '--ciano:#00b4e6', '--laranja:#ff7a00', '--bg:#eef2f7'])
    assert.ok(bloco.includes(cor), cor);
  assert.ok(bloco.includes('.btn.primary{background:linear-gradient(135deg,#0057b8 0%,#0088cc 100%)'),
    'botão primário gradiente azul→ciano');
  assert.ok(bloco.includes('.sidebar{background:linear-gradient(180deg,#003a75'),
    'sidebar gradiente azul profundo');
  assert.ok(bloco.includes('.nav-item.active{background:linear-gradient(90deg,#0057b8'),
    'item ativo gradiente');
  assert.ok(bloco.includes('box-shadow:inset 4px 0 var(--laranja)'), 'borda laranja no item ativo');
  assert.ok(bloco.includes('.nav-item .pill{background:var(--laranja);color:#431f00'),
    'contador laranja com contraste');
  assert.ok(bloco.includes('.logo-img{') && bloco.includes('object-fit:contain'),
    'logo inteiro na caixa branca');
  assert.ok(bloco.includes('.stat{border-top:3px solid var(--prim)}'), 'topo colorido nos stats');
  assert.ok(bloco.includes('.kanban .col:nth-child(6n+2)'), 'tinta por coluna do kanban');
  assert.ok(bloco.includes('color-mix(in srgb,var(--laranja) 8%,var(--painel))'),
    'coluna de tarefas com tinta laranja');
  assert.ok(bloco.includes('body.tema-escuro .sidebar{background:linear-gradient'),
    'tema escuro coerente');
  assert.ok(bloco.startsWith('v139: cores novas') && bloco.includes('@media screen{'),
    'cores só em tela: impressão/documento intactos');
});

test('sidebar compacta com pista de rolagem; subtítulo sem truncar no desktop', () => {
  assert.ok(bloco.includes('.nav-item{min-height:37px'), 'itens compactos');
  assert.ok(bloco.includes('mask-image:linear-gradient(180deg,#000 calc(100% - 26px),transparent 100%)'),
    'fade na base da nav');
  assert.ok(bloco.includes('.busca-global{flex:0 1 250px;min-width:110px}'),
    'busca encolhe no desktop');
  assert.ok(bloco.includes('.topbar .sub{white-space:normal'), 'subtítulo não trunca');
});

test('toast não cruza a borda direita nem cobre o título do modal', () => {
  assert.ok(bloco.includes('@keyframes toastEntra{from{opacity:0;transform:translateY(14px)}'),
    'entra de baixo, sem translateX');
  assert.ok(!bloco.includes('translateX'), 'nada desliza para fora da direita');
  assert.ok(bloco.includes('max-width:min(360px,calc(100vw - 32px))'), 'cabe na tela');
  assert.ok(!bloco.includes('position:fixed'), 'sem elemento flutuante novo');
});
