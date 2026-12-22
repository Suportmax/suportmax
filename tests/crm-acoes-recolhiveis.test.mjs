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

/* DOM mínimo para exercitar prepararAcoesRecolhiveis sem navegador */
class El {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parent = null;
    this.id = '';
    this.textContent = '';
    this.attrs = {};
    this.listeners = {};
    this.onclick = null;
    this.isConnected = true;
    const classes = new Set();
    this._classes = classes;
    this.classList = {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c) => { if (classes.has(c)) { classes.delete(c); return false; } classes.add(c); return true; }
    };
  }
  set className(v) { this._classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => this._classes.add(c)); }
  get className() { return [...this._classes].join(' '); }
  get firstChild() { return this.children[0] || null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  insertBefore(el, ref) {
    el.parent = this;
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i >= 0) this.children.splice(i, 0, el); else this.children.push(el);
    return el;
  }
  appendChild(el) { return this.insertBefore(el, null); }
  addEventListener(tipo, fn) { (this.listeners[tipo] ||= []).push(fn); }
  closest(sel) {
    let el = this;
    while (el) {
      if (sel === 'button' && el.tagName === 'BUTTON') return el;
      el = el.parent;
    }
    return null;
  }
  querySelector(sel) {
    const classe = sel.startsWith('.') ? sel.slice(1) : null;
    const fila = [...this.children];
    while (fila.length) {
      const el = fila.shift();
      if (classe && el._classes.has(classe)) return el;
      fila.push(...el.children);
    }
    return null;
  }
  clicar() {
    if (this.onclick) this.onclick();
    let el = this;
    while (el) {
      (el.listeners.click || []).forEach((fn) => fn({ target: this }));
      el = el.parent;
    }
  }
}

function montarRodape() {
  const modal = new El('div');
  const rodape = new El('div');
  rodape.className = 'modal-f modal-f-acoes';
  const botoes = ['Fechar', 'Editar', 'Clonar', 'WhatsApp', 'Imprimir'].map((rotulo) => {
    const b = new El('button');
    b.className = 'btn ghost';
    b.textContent = rotulo;
    rodape.appendChild(b);
    return b;
  });
  modal.appendChild(rodape);
  const timers = [];
  const ctx = {
    console,
    document: { createElement: (tag) => new El(tag) },
    setTimeout: (fn) => { timers.push(fn); return timers.length; }
  };
  const match = app.match(/^function prepararAcoesRecolhiveis\([^\n]*\)\s*\{[\s\S]*?^\}/m);
  assert.ok(match, 'Esperava prepararAcoesRecolhiveis no CRM-basico.js');
  const decl = app.match(/^let seqAcoesDoc = 0;$/m);
  assert.ok(decl, 'Esperava seqAcoesDoc');
  runInNewContext([decl[0], match[0], 'globalThis.__preparar = prepararAcoesRecolhiveis;'].join('\n'), ctx);
  return { modal, rodape, botoes, timers, preparar: ctx.__preparar };
}

test('ações recolhíveis: começa recolhido, com barra "⋯ Ações" e aria-expanded=false', () => {
  const { modal, rodape, botoes, preparar } = montarRodape();
  preparar(modal);
  const alternar = rodape.children[0];
  assert.equal(alternar.textContent, '⋯ Ações');
  assert.ok(alternar._classes.has('btn-acoes-toggle'));
  assert.equal(alternar.getAttribute('aria-expanded'), 'false');
  assert.equal(alternar.getAttribute('aria-controls'), rodape.id);
  assert.ok(rodape.id, 'rodapé ganha id para o aria-controls');
  assert.equal(rodape.classList.contains('acoes-abertas'), false, 'começa recolhido');
  assert.equal(rodape.children.length, botoes.length + 1, 'nenhuma ação removida');
  botoes.forEach((b) => assert.ok(rodape.children.includes(b), `ação ${b.textContent} continua presente`));
});

test('ações recolhíveis: tocar em Ações expande e tocar de novo recolhe', () => {
  const { modal, rodape, preparar } = montarRodape();
  preparar(modal);
  const alternar = rodape.children[0];
  alternar.clicar();
  assert.equal(rodape.classList.contains('acoes-abertas'), true);
  assert.equal(alternar.getAttribute('aria-expanded'), 'true');
  assert.equal(alternar.textContent, '✕ Fechar ações');
  alternar.clicar();
  assert.equal(rodape.classList.contains('acoes-abertas'), false);
  assert.equal(alternar.getAttribute('aria-expanded'), 'false');
  assert.equal(alternar.textContent, '⋯ Ações');
});

test('ações recolhíveis: executar uma ação com o modal aberto recolhe de volta', () => {
  const { modal, rodape, botoes, timers, preparar } = montarRodape();
  preparar(modal);
  const alternar = rodape.children[0];
  alternar.clicar();
  assert.equal(rodape.classList.contains('acoes-abertas'), true);
  botoes[3].clicar(); /* WhatsApp */
  timers.forEach((fn) => fn());
  assert.equal(rodape.classList.contains('acoes-abertas'), false, 'recolheu após a ação');
  assert.equal(alternar.getAttribute('aria-expanded'), 'false');
});

test('ações recolhíveis: preparar duas vezes não duplica a barra; sem rodapé não quebra', () => {
  const { modal, rodape, preparar } = montarRodape();
  preparar(modal);
  preparar(modal);
  assert.equal(rodape.children.filter((b) => b._classes.has('btn-acoes-toggle')).length, 1);
  assert.doesNotThrow(() => preparar(new El('div')));
  assert.doesNotThrow(() => preparar(null));
});

test('ações recolhíveis: orçamento, OS, comprovante e contrato marcados; nenhuma ação some', () => {
  assert.equal((app.match(/class="modal-f modal-f-acoes"/g) || []).length, 5, /* v123: + documento da requisição de compra */
    'verOrc, verOrdem, verComprovanteOS e verContrato');
  for (const id of ['btnEditFromView', 'btnClonarOrc', 'btnAssinarOrc', 'btnContratoOrc',
    'btnNfeXml', 'btnRecibo', 'btnImprimir',
    'btnEditOS', 'btnSebraeOS', 'btnPdfZapOS', 'btnPrintOS',
    'btnOSDoComp', 'btnCopiarComp', 'btnZapComp', 'btnCupomComp', 'btnPrintComp',
    'ctVerEditar', 'ctVerAssinar', 'ctVerCopiar', 'ctVerLink', 'ctVerImprimir']) {
    assert.ok(app.includes(`id="${id}"`), `ação ${id} continua no código`);
  }
  for (const act of ['orc-copiar', 'orc-mail', 'orc-zap', 'orc-pdf-zap']) {
    assert.ok(app.includes(`data-act="${act}"`), `ação ${act} continua no código`);
  }
  assert.ok(app.includes('prepararAcoesRecolhiveis(modal);'), 'abrirModal prepara as ações');
  assert.ok(app.includes('prepararAcoesRecolhiveis(modal2);'), 'abrirModal2 prepara as ações');
});

test('ações recolhíveis: CSS esconde só no mobile; desktop e impressão intactos', () => {
  assert.match(css, /\.btn-acoes-toggle\{display:none\}/, 'barra invisível fora do mobile');
  assert.match(css, /@media print\{\.btn-acoes-toggle\{display:none !important\}\}/);
  const bloco = css.slice(css.indexOf('Ações do documento recolhíveis'));
  assert.match(bloco, /@media\(max-width:640px\)/, 'regras só até 640px');
  assert.match(bloco, /:not\(\.acoes-abertas\)>\.btn:not\(\.btn-acoes-toggle\)\{display:none\}/,
    'recolhido esconde os botões de ação');
  assert.match(bloco, /\.acoes-abertas\{max-height:60dvh;overflow-y:auto\}/,
    'expandido com rolagem própria até 60% da tela');
  assert.match(bloco, /min-height:48px/, 'barra com alvo de toque grande');
  assert.match(bloco, /min-height:46px/, 'botões expandidos com alvo ≥46px');
  assert.match(sw, /suportmax-crm-v139/, 'cache v100');
});
