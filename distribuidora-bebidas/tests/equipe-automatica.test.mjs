/* Regressão 25/12/2026: equipe automática para TODOS os usuários e
   para os novos que o admin criar. Banco SIMULADO (nunca o Supabase
   real), três perfis de navegador separados:
   A) Irlan Administrador legado (cadastro só no aparelho, sem token),
      com o SQL novo ainda NÃO rodado: falha em silêncio, sem prompt,
      sem travar; quando o "SQL roda", o retry entra sozinho.
   B) Admin cria usuária nova (Rosa) e muda o acesso dela: sobe pro
      banco sozinho, sem botão de enviar.
   C) Emily Caixa legada: recupera token sozinha, sem Relatório/Config,
      lança balcão+mesa, admin vê sem refresh, Emily fecha a conta.
   D) Aparelho novo: Rosa entra só com usuário+senha e sincroniza.
   E) Reload da Emily: sessão persiste, sem login de novo.
   Sem Chromium disponível, o teste é pulado com aviso. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const pasta = join(dirname(fileURLToPath(import.meta.url)), '..');
const chrome = ['/opt/hatch/bin/hatch-chromium-sandbox', '/usr/bin/chromium', '/usr/bin/google-chrome']
  .find(c => existsSync(c));
if (!chrome) { console.log('pulado - sem Chromium para o teste de perfis'); process.exit(0); }

const hash = (sal, senha) => 'sha256:' + createHash('sha256').update(sal + ':' + senha).digest('hex');
const usuariosSeed = [
  { id: 'u-irlan', nome: 'Irlan', papel: 'admin', ativo: true, sal: 'sal-irlan', hash: hash('sal-irlan', '1234'), atualizadoEm: '2026-12-24T00:00:00Z' },
  { id: 'u-emily', nome: 'Emily', papel: 'caixa', ativo: true, sal: 'sal-emily', hash: hash('sal-emily', '5678'), atualizadoEm: '2026-12-24T00:00:00Z' },
];
const mockSupabase = `
Object.defineProperty(navigator, 'onLine', { value: true });
window.__promptChamado = false;
window.prompt = () => { window.__promptChamado = true; return null; };
window.__banco = JSON.parse(localStorage.getItem('__bancoSimulado') ||
  '{"sqlNovo":false,"usuarios":[],"estado":{},"sessoes":{}}');
window.__salvarBanco = () => localStorage.setItem('__bancoSimulado', JSON.stringify(window.__banco));
window.__bancoAtual = () => localStorage.getItem('__bancoSimulado');
window.__definirBanco = txt => { window.__banco = JSON.parse(txt); window.__salvarBanco(); };
const __norm = n => String(n || '').trim().toLowerCase();
const __emitir = u => { const token = 'tok-' + Math.random().toString(36).slice(2) + Date.now();
  window.__banco.sessoes[token] = u.nome;
  return { ok: true, token, empresaId: 'empresa-1', empresaNome: '',
    usuario: { id: u.idBanco || u.id, nome: u.nome, papel: u.papel } }; };
async function __rpc(nome, args) { (window.__rpcLog = window.__rpcLog || []).push(nome);
  const banco = window.__banco;
  try {
    if (!banco.sqlNovo && nome === 'bebidas_recuperar_sessao_local')
      return { error: { message: 'Could not find the function public.bebidas_recuperar_sessao_local', code: 'PGRST202' } };
    if (!banco.sqlNovo && nome === 'bebidas_bootstrap_usuarios_senha')
      return { error: { message: 'Senha do Administrador não confere.' } };
    if (nome === 'bebidas_recuperar_sessao_local') {
      const p = args.p_payload;
      const u = banco.usuarios.find(x => __norm(x.nome) === __norm(p.nome));
      if (!u) return { data: { ok: false, motivo: 'nao-encontrado' } };
      if (u.sal !== p.sal || u.hash.toLowerCase() !== String(p.hash).toLowerCase())
        return { data: { ok: false, motivo: 'divergente' } };
      return { data: __emitir(u) };
    }
    if (nome === 'bebidas_bootstrap_usuarios_senha') {
      if (banco.usuarios.length) return { error: { message: 'Bootstrap já feito: já existem usuários no banco.' } };
      banco.usuarios = args.p_payload.usuarios.map(u => ({ ...u, idBanco: 'db-' + u.id }));
      banco.estado.usuariosLocais = args.p_payload.usuarios;
      const sessao = banco.usuarios.find(u => __norm(u.nome) === __norm(args.p_payload.sessao_nome) &&
        u.sal === args.p_payload.sessao_sal) || banco.usuarios.find(u => u.papel === 'admin');
      return { data: { ...__emitir(sessao), bootstrap: true, importados: banco.usuarios.length } };
    }
    if (nome === 'bebidas_login_usuario') {
      const u = banco.usuarios.find(x => __norm(x.nome) === __norm(args.p_nome));
      if (!u) return { data: { ok: false, motivo: 'nao-encontrado' } };
      let h;
      if (u.hash.startsWith('reserva-')) {
        const texto = u.sal + ':' + args.p_senha;
        let h1 = 0x811c9dc5, h2 = 0x01000193;
        for (let volta = 0; volta < 2000; volta++)
          for (let i = 0; i < texto.length; i++) {
            h1 = Math.imul(h1 ^ texto.charCodeAt(i), 0x01000193) >>> 0;
            h2 = Math.imul(h2 + texto.charCodeAt(i) + volta, 0x85ebca6b) >>> 0;
          }
        h = 'reserva-' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
      } else {
        const digest = await crypto.subtle.digest('SHA-256',
          new TextEncoder().encode(u.sal + ':' + args.p_senha));
        h = 'sha256:' + [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
      }
      if (h !== u.hash) return { data: { ok: false, motivo: 'senha' } };
      return { data: __emitir(u) };
    }
    const quem = banco.sessoes[args && args.p_token];
    const eu = banco.usuarios.find(u => u.nome === quem);
    if (nome === 'bebidas_ler_estado_token') {
      if (!eu) return { error: { message: 'Sessão inválida.' } };
      return { data: { data: banco.estado, usuario: { id: eu.idBanco, nome: eu.nome, papel: eu.papel } } };
    }
    if (nome === 'bebidas_gravar_estado_token') {
      if (!eu) return { error: { message: 'Sessão inválida.' } };
      if (eu.papel === 'admin') {
        banco.estado = args.p_data;
        banco.usuarios = (args.p_data.usuariosLocais || []).map(u => {
          const velho = banco.usuarios.find(x => __norm(x.nome) === __norm(u.nome));
          return { ...u, idBanco: velho ? velho.idBanco : 'db-' + u.id };
        });
      } else {
        banco.estado = { ...banco.estado, ...args.p_data,
          usuariosLocais: banco.estado.usuariosLocais, config: banco.estado.config };
      }
      return { data: new Date().toISOString() };
    }
    if (nome === 'bebidas_sair_usuario') { delete banco.sessoes[args.p_token]; return { data: true }; }
    if (nome === 'bebidas_meu_acesso') return { data: { temEmpresa: false } };
    return { error: { message: 'função simulada desconhecida: ' + nome } };
  } finally { window.__salvarBanco(); }
}
window.supabase = { createClient: () => ({
  auth: { getSession: async () => ({ data: { session: null } }),
    onAuthStateChange: () => {}, signOut: async () => {} },
  rpc: __rpc,
  channel: () => { const c = { on: () => c, subscribe: () => c, send: () => {} }; return c; },
  removeChannel: () => {},
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
}) };`;
function entradasSeed(perfil, bancoTxt) {
  const sessao = perfil === 'emily'
    ? { id: 'u-emily', nome: 'Emily', papel: 'caixa' }
    : { id: 'u-irlan', nome: 'Irlan', papel: 'admin' };
  const estado = {
    config: { nomeEmpresa: 'Império das Bebidas', logo: '', telefone: '', endereco: '',
      chavePix: '', cidadePix: 'Lauro de Freitas', quantidadeMesas: 4, quantidadeBalcoes: 4,
      taxaServicoPercentual: 0, controlarEstoque: true },
    configAtualizadoEm: '2026-12-24T00:00:00Z', produtos: [], vendas: [], clientes: [],
    mesas: { 1: { nome: 'Cliente Mesa', abertaEm: '2026-12-25T10:00:00Z', itens: [], atualizadoEm: '2026-12-25T10:00:00Z' } },
    balcoes: { 1: { nome: 'Cliente Balcão', abertaEm: '2026-12-25T10:00:00Z', itens: [], atualizadoEm: '2026-12-25T10:00:00Z' } },
    usuariosLocais: usuariosSeed, limpezasContas: [], caixaDias: {},
    apagados: { produtos: {}, mesas: {}, balcoes: {}, vendas: {}, usuariosLocais: {} },
    limpezaVendasInicialFeita: true,
    precosReaisLauro: { versao: 1, em: '2026-12-21T00:00:00Z' },
    atualizadoEm: '2026-12-25T10:00:00Z',
  };
  if (perfil === 'novo') return { '__bancoSimulado': bancoTxt || '' };
  return {
    'distribuidora-bebidas-v1': JSON.stringify(estado),
    'distribuidora-bebidas-usuarios-v1': JSON.stringify(
      { usuariosLocais: usuariosSeed, apagadosUsuariosLocais: {} }),
    'distribuidora-bebidas-sessao-local-v1': JSON.stringify(sessao),
    '__bancoSimulado': bancoTxt || '',
  };
}
/* Chromium sandboxado não tem rede nem file://: o app roda inline
   (setDocumentContent) com localStorage simulado e o banco simulado
   dentro da página, transferido entre perfis pelo próprio teste. */
const lerApp = f => readFileSync(join(pasta, f), 'utf8');
function montarHtml(entradas) {
  const polyfill = `<script>
    (() => { const dados = ${JSON.stringify(entradas)};
      const fazer = inicial => { const mapa = new Map(Object.entries(inicial || {}));
        return { getItem: k => mapa.has(k) ? mapa.get(k) : null,
          setItem: (k, v) => mapa.set(k, String(v)),
          removeItem: k => mapa.delete(k), clear: () => mapa.clear(),
          key: i => [...mapa.keys()][i] ?? null, get length() { return mapa.size; },
          __mapa: mapa }; };
      Object.defineProperty(window, 'localStorage', { value: fazer(dados) });
      Object.defineProperty(window, 'sessionStorage', { value: fazer({}) });
    })();
  <\/script>`;
  let html = lerApp('index.html');
  html = html.replace(/<link rel="manifest"[^>]*>/, '')
    .replace(/<link rel="icon"[^>]*>/, '')
    .replace(/<link rel="apple-touch-icon"[^>]*>/, '')
    .replace('<link rel="stylesheet" href="styles.css">',
      '<style>' + lerApp('styles.css') + '</style>')
    .replace('<script src="vendor/supabase.js"></script>',
      polyfill + '<script>' + mockSupabase + '<\/script>')
    .replace('<script src="vendor/qrcode.min.js"></script>',
      '<script>window.QRCode = function() {}; window.QRCode.CorrectLevel = { M: 0 };<\/script>')
    .replace('<script src="img/fotos.js"></script>',
      '<script>window.FOTOS_EXEMPLOS = {};<\/script>')
    .replace('<script src="versao.js"></script>',
      '<script>' + lerApp('versao.js') + '<\/script>')
    .replace('<script src="logic.js"></script>',
      '<script>' + lerApp('logic.js') + '<\/script>')
    .replace('<script src="app.js"></script>',
      '<script>' + lerApp('app.js') + '<\/script>');
  return html;
}
async function bancoDo(perfilObj) {
  const txt = await perfilObj.avaliar('window.__bancoAtual()');
  return txt ? JSON.parse(txt) : { usuarios: [], estado: {}, sessoes: {} };
}
async function esperarBanco(perfilObj, predicado, rotulo) {
  const fim = Date.now() + 20000;
  while (Date.now() < fim) {
    const b = await bancoDo(perfilObj).catch(() => null);
    if (b && predicado(b)) return b;
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error('tempo esgotado esperando banco: ' + rotulo);
}
async function perfil() {
  const dir = mkdtempSync(join(pasta, '..', '.equipe-perfil-'));
  mkdirSync(dir, { recursive: true });
  const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu',
    '--disable-dev-shm-usage', '--remote-debugging-pipe',
    '--user-data-dir=' + dir, 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
  proc.stderr.on('data', () => {});
  let id = 0; const pendentes = new Map(); let resto = '';
  proc.stdio[4].on('data', d => {
    resto += d;
    const partes = resto.split('\0'); resto = partes.pop();
    for (const parte of partes) {
      if (!parte) continue;
      const m = JSON.parse(parte);
      if (m.id && pendentes.has(m.id)) { pendentes.get(m.id)(m); pendentes.delete(m.id); }
      if (m.method === 'Runtime.exceptionThrown')
        console.log('EXCECAO PAGINA:', JSON.stringify(m.params).slice(0, 500));
    }
  });
  const cdpBruto = (method, params = {}, sessionId) => new Promise(ok => {
    const meu = ++id; pendentes.set(meu, ok);
    proc.stdio[3].write(JSON.stringify({ id: meu, method, params, sessionId }) + '\0');
  });
  const alvos = await cdpBruto('Target.getTargets');
  const pagina = alvos.result.targetInfos.find(t => t.type === 'page');
  assert.ok(pagina, 'Chromium abriu');
  const anexo = await cdpBruto('Target.attachToTarget',
    { targetId: pagina.targetId, flatten: true });
  const sessionId = anexo.result.sessionId;
  const cdp = (method, params = {}) => cdpBruto(method, params, sessionId);
  await cdp('Page.enable'); await cdp('Runtime.enable');
  const avaliar = async expr => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails)
      throw new Error('erro na página: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  const esperar = async (expr, rotulo, ms = 20000) => {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      if (await avaliar(expr).catch(() => false)) return;
      await new Promise(r => setTimeout(r, 300));
    }
    const texto = await avaliar('document.body ? document.body.innerText.slice(0,200) + " | rpc:" + (window.__rpcLog||[]).join(",") + " | online:" + navigator.onLine + " supa:" + typeof window.supabase + " banco:" + (window.__bancoAtual()||"").slice(0,150) : location.href').catch(() => '?');
    throw new Error('tempo esgotado esperando: ' + rotulo + ' | tela: ' + texto);
  };
  const arvore = await cdp('Page.getFrameTree');
  const frameId = arvore.result.frameTree.frame.id;
  const ir = async html => {
    await cdp('Page.navigate', { url: 'about:blank' });
    await new Promise(r => setTimeout(r, 300));
    const arvore2 = await cdp('Page.getFrameTree');
    await cdp('Page.setDocumentContent',
      { frameId: arvore2.result.frameTree.frame.id, html });
    await new Promise(r => setTimeout(r, 800));
  };
  const recarregar = async () => {
    const entradas = await avaliar(
      'Object.fromEntries(window.localStorage.__mapa)');
    await ir(montarHtml(entradas));
  };
  const foto = async (nome, largura, altura) => {
    await cdp('Emulation.setDeviceMetricsOverride',
      { width: largura, height: altura, deviceScaleFactor: 1, mobile: largura < 600 });
    await new Promise(r => setTimeout(r, 400));
    const overflow = await avaliar('document.documentElement.scrollWidth - window.innerWidth');
    assert.ok(overflow <= 0, nome + ' sem overflow horizontal (' + overflow + ')');
    const r = await cdp('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(tmpdir(), nome), Buffer.from(r.result.data, 'base64'));
    console.log('foto', join(tmpdir(), nome), largura + 'x' + altura, 'overflow', overflow);
  };
  const fechar = async () => {
    await Promise.race([cdpBruto('Browser.close'), new Promise(r => setTimeout(r, 2000))]);
    proc.kill();
  };
  return { proc, cdp, avaliar, esperar, ir, recarregar, foto, fechar };
}
const temToken = "!!localStorage.getItem('distribuidora-bebidas-token-senha-v1')";
try {
  /* A) Admin legado, SQL novo ainda não rodado: silêncio + retry. */
  const admin = await perfil();
  await admin.ir(montarHtml(entradasSeed('admin')));
  await admin.esperar("document.body.innerText.includes('Irlan')", 'admin legado abriu');
  await new Promise(r => setTimeout(r, 3500));
  assert.equal(await admin.avaliar(temToken), false, 'sem SQL novo, ainda sem token');
  assert.equal(await admin.avaliar('window.__promptChamado'), false, 'nenhum prompt');
  assert.equal(await admin.avaliar("!!document.getElementById('enviarUsuariosBanco')"), false, 'sem botão enviar');
  assert.equal((await bancoDo(admin)).usuarios.length, 0, 'banco continua vazio antes do SQL');
  await admin.avaliar('window.__banco.sqlNovo = true; window.__salvarBanco();'); // pai roda o SQL
  await admin.esperar(temToken, 'retry automático pegou token depois do SQL');
  assert.equal((await bancoDo(admin)).usuarios.length, 2, 'bootstrap automático subiu Irlan+Emily');
  console.log('ok - admin legado: silêncio antes do SQL, bootstrap automático depois');

  /* B) Admin cria usuária nova e muda acesso: sobe sozinho. */
  await admin.avaliar("document.querySelector('[data-aba=config]').click()");
  await admin.esperar("!!document.getElementById('cadastrarLocal')", 'config abriu');
  await admin.avaliar(`document.getElementById('localNome').value='Rosa';
    document.getElementById('localSenha').value='9999';
    document.getElementById('localPapel').value='garcom';
    document.getElementById('cadastrarLocal').click();`);
  await esperarBanco(admin, b => b.usuarios.some(u => u.nome === 'Rosa' && u.papel === 'garcom'),
    'usuária nova subiu pro banco sozinha');
  await admin.esperar("document.body.innerText.includes('Rosa')", 'Rosa na lista');
  await admin.avaliar(`(() => { const s=[...document.querySelectorAll('[data-local-papel]')]
    .find(x=>x.closest('.usuarioLinha').innerText.includes('Rosa'));
    s.value='caixa'; s.dispatchEvent(new Event('change')); })()`);
  await esperarBanco(admin,
    b => (b.usuarios.find(u => u.nome === 'Rosa') || {}).papel === 'caixa',
    'edição de acesso subiu sozinha');
  await admin.foto('equipe-admin-config-390.png', 390, 844);
  await admin.foto('equipe-admin-config-desktop.png', 1280, 800);
  console.log('ok - usuário novo criado/editado pelo admin sobe sozinho');

  /* C) Emily legada: token sozinha, Caixa sem Relatório/Config. */
  const emily = await perfil();
  await emily.ir(montarHtml(entradasSeed('emily', await admin.avaliar('window.__bancoAtual()'))));
  await emily.esperar(temToken, 'Emily recuperou token sozinha');
  const abasEmily = await emily.avaliar(
    "[...document.querySelectorAll('#abas button')].filter(b=>b.offsetParent!==null).map(b=>b.dataset.aba).join(',')");
  assert.equal(abasEmily, 'balcao,avulsa,mesas', 'Emily Caixa só Balcão/Venda avulsa/Mesas: ' + abasEmily);
  assert.equal(await emily.avaliar('window.__promptChamado'), false, 'Emily sem prompt');
  /* Emily lança balcão e mesa; admin vê sem refresh/login. */
  await emily.avaliar("document.querySelector('[data-aba=balcao]').click()");
  await emily.esperar("!!document.querySelector('[data-tipo-add=unidade]')", 'grade balcão');
  await emily.avaliar("document.querySelector('[data-tipo-add=unidade]').click()");
  await emily.esperar("!document.getElementById('finalizarBalcaoBarra').disabled", 'item no balcão');
  await esperarBanco(emily, b => b.estado.balcoes && b.estado.balcoes[1].itens.length > 0,
    'item do balcão subiu');
  await admin.avaliar('window.__definirBanco(' +
    JSON.stringify(await emily.avaliar('window.__bancoAtual()')) + ')');
  await admin.esperar(`(() => { const e=JSON.parse(localStorage.getItem('distribuidora-bebidas-v1'));
    return e.balcoes && e.balcoes[1] && e.balcoes[1].itens.length>0; })()`,
    'admin viu item do balcão da Emily sem refresh');
  await emily.avaliar("document.querySelector('[data-aba=mesas]').click()");
  await emily.esperar("!!document.querySelector('[data-mesa]') || document.body.innerText.includes('Mesa 1')", 'mesas');
  await emily.avaliar(`(() => { const b=document.querySelector('[data-mesa="1"]') ||
    [...document.querySelectorAll('button')].find(x=>/Mesa 1/.test(x.innerText)); if(b) b.click(); })()`);
  await emily.esperar("!!document.querySelector('#tela-mesas [data-tipo-add=unidade]')", 'grade mesa');
  await emily.avaliar("document.querySelector('#tela-mesas [data-tipo-add=unidade]').click()");
  await esperarBanco(emily, b => b.estado.mesas && b.estado.mesas[1].itens.length > 0,
    'item da mesa subiu');
  await admin.avaliar('window.__definirBanco(' +
    JSON.stringify(await emily.avaliar('window.__bancoAtual()')) + ')');
  await admin.esperar(`(() => { const e=JSON.parse(localStorage.getItem('distribuidora-bebidas-v1'));
    return e.mesas && e.mesas[1] && e.mesas[1].itens.length>0; })()`,
    'admin viu item da mesa da Emily sem refresh');
  /* Emily fecha a conta do balcão. */
  await emily.avaliar("document.querySelector('[data-aba=balcao]').click()");
  await emily.esperar("!document.getElementById('finalizarBalcaoBarra').disabled", 'fechar balcão');
  await emily.avaliar("document.getElementById('finalizarBalcaoBarra').click()");
  await emily.esperar("!!document.querySelector('[data-rapido=dinheiro]')", 'modal fechar');
  await emily.avaliar("document.querySelector('[data-rapido=dinheiro]').click()");
  await esperarBanco(emily, b => (b.estado.vendas || []).length === 1,
    'Emily Caixa fechou a conta');
  await emily.foto('equipe-emily-balcao-390.png', 390, 844);
  console.log('ok - Emily legada sincronizou, lançou balcão/mesa e fechou conta');

  /* E) Reload da Emily: sessão persiste. */
  await emily.recarregar();
  await emily.esperar("document.body.innerText.includes('Emily') && " + temToken, 'sessão após reload');
  assert.equal(await emily.avaliar(
    "!!document.getElementById('gateAcesso') && !document.getElementById('gateAcesso').hidden"),
    false, 'reload não pede login de novo');
  console.log('ok - sessão persiste após reload');

  /* D) Aparelho novo: Rosa (criada depois) entra só usuário+senha. */
  const novo = await perfil();
  await novo.ir(montarHtml(entradasSeed('novo', await emily.avaliar('window.__bancoAtual()'))));
  await novo.esperar("!!document.getElementById('gateUsuario')", 'tela de login aparelho novo');
  await novo.avaliar(`document.getElementById('gateUsuario').value='Rosa';
    document.getElementById('gateSenha').value='9999';
    document.getElementById('gateForm').requestSubmit();`);
  await novo.esperar(temToken + " && document.body.innerText.includes('Rosa')", 'Rosa entrou no aparelho novo');
  const abasRosa = await novo.avaliar(
    "[...document.querySelectorAll('#abas button')].filter(b=>b.offsetParent!==null).map(b=>b.dataset.aba).join(',')");
  assert.equal(abasRosa, 'balcao,avulsa,mesas', 'Rosa Caixa no aparelho novo: ' + abasRosa);
  await novo.esperar(`(() => { const e=JSON.parse(localStorage.getItem('distribuidora-bebidas-v1'));
    return e.mesas && e.mesas[1] && e.mesas[1].itens.length>0; })()`,
    'Rosa viu a mesa sincronizada no aparelho novo');
  console.log('ok - usuária nova entra em outro perfil só com usuário+senha e sincroniza');
  await admin.fechar(); await emily.fechar(); await novo.fechar();
} catch (e) {
  console.error(e);
  process.exit(1);
}
console.log('equipe automática: todos os perfis passaram');
