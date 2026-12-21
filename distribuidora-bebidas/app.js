/* Império das Bebidas — balcão, mesas, produtos, caixa e configurações.
   Funciona em modo local (localStorage) e sincroniza no projeto Supabase
   próprio da distribuidora (separado do CRM), sem perder dados entre aparelhos. */
'use strict';
const L = window.BebidasLogic;
const SUPABASE_URL = 'https://usreblmclgsofdwymyzn.supabase.co'; // projeto distribuidora-bebidas (separado do CRM)
const SUPABASE_ANON_KEY = 'sb_publishable_2T50l5xtMDSARsCp4-xWWA_6Ie2s3DY'; // chave pública publishable
const CHAVE_LOCAL = 'distribuidora-bebidas-v1';
const CHAVE_BACKUP = 'distribuidora-bebidas-backup-v1';
const CHAVE_SYNC = 'distribuidora-bebidas-sync-v1';
const NOME_PADRAO = 'Império das Bebidas';
const LOGO_PADRAO = 'img/logo.svg';

const SQL_SUPABASE = `-- Império das Bebidas: tabela de sincronização (referência; já criada no projeto próprio)
create table if not exists public.bebidas_state (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.bebidas_state enable row level security;
drop policy if exists "bebidas dono le" on public.bebidas_state;
drop policy if exists "bebidas dono insere" on public.bebidas_state;
drop policy if exists "bebidas dono atualiza" on public.bebidas_state;
create policy "bebidas dono le" on public.bebidas_state
  for select to authenticated using (auth.uid() = owner_id);
create policy "bebidas dono insere" on public.bebidas_state
  for insert to authenticated with check (auth.uid() = owner_id);
create policy "bebidas dono atualiza" on public.bebidas_state
  for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);`;

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function esc(t) { return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function reais(centavos) { return L.formatarReais(centavos); }
function hojeISO() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function horaDe(iso) { return iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''; }
function tempoAberta(iso) {
  if (!iso) return '';
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return min + ' min';
  return Math.floor(min / 60) + 'h' + String(min % 60).padStart(2, '0');
}

function estadoPadrao() {
  return {
    config: {
      nomeEmpresa: NOME_PADRAO, logo: LOGO_PADRAO, telefone: '', endereco: '',
      chavePix: '', cidadePix: 'Lauro de Freitas', quantidadeMesas: 4, quantidadeBalcoes: 4,
      taxaServicoPercentual: 0, controlarEstoque: true,
    },
    configAtualizadoEm: new Date().toISOString(),
    catalogoVersao: L.VERSAO_CATALOGO,
    apagados: { produtos: {}, mesas: {}, balcoes: {}, vendas: {} },
    limpezaVendasInicialFeita: true,
    produtos: L.CATALOGO_EXEMPLOS.filter(item => !L.DUPLICADOS_CATALOGO[item.chave]).map(item => ({
      id: uid(), chaveExemplo: item.chave, nome: item.nome, categoria: item.categoria,
      precoUnidade: item.precoUnidade, precoCaixa: item.precoCaixa,
      ...(item.precoDose ? { precoDose: item.precoDose, precoGarrafa: item.precoGarrafa, dosesPorGarrafa: item.dosesPorGarrafa } : {}),
      unidadesPorCaixa: item.unidadesPorCaixa, estoque: item.estoque,
      codigoBarras: '', ativo: true, exemplo: true, foto: item.foto,
    })),
    mesas: {},       // numero -> { nome, abertaEm, itens:[], observacao, atualizadoEm }
    balcoes: {},     // comanda -> { nome, abertaEm, itens:[], atualizadoEm } (Balcão 1..4, contas separadas)
    vendas: [],      // { id, origem, mesa, cliente, itens, subtotal, taxaServico, desconto, total, pagamentos, fechadaEm, cancelada }
    atualizadoEm: new Date().toISOString(),
  };
}

/* Migrações seguras ao abrir: catálogo novo, fotos, nome/logo padrão.
   Não sobrescreve nome/logo/preço/estoque/foto que o dono já tenha trocado. */
function migrarEstado(dados) {
  const padrao = estadoPadrao();
  dados.config = { ...padrao.config, ...(dados.config || {}) };
  dados.produtos = dados.produtos || [];
  dados.mesas = dados.mesas || {};
  dados.balcoes = dados.balcoes || {};
  dados.vendas = dados.vendas || [];
  dados.apagados = dados.apagados || { produtos: {}, mesas: {}, balcoes: {} };
  dados.apagados.produtos = dados.apagados.produtos || {};
  dados.apagados.mesas = dados.apagados.mesas || {};
  dados.apagados.balcoes = dados.apagados.balcoes || {};
  dados.apagados.vendas = dados.apagados.vendas || {};
  let alterou = false;
  if (!dados.config.nomeEmpresa || dados.config.nomeEmpresa === 'Distribuidora de Bebidas') {
    dados.config.nomeEmpresa = NOME_PADRAO; alterou = true;
  }
  if (!dados.config.logo) { dados.config.logo = LOGO_PADRAO; alterou = true; }
  const semSufixo = L.removerSufixoExemplo(dados.produtos);
  if (semSufixo.alterados) { dados.produtos = semSufixo.produtos; alterou = true; }
  const catalogo = L.aplicarCatalogoExemplos(dados.produtos, dados.catalogoVersao, uid);
  if (catalogo.alterados) { dados.produtos = catalogo.produtos; alterou = true; }
  if (dados.catalogoVersao !== catalogo.versao) { dados.catalogoVersao = catalogo.versao; alterou = true; }
  const fotos = L.aplicarFotosExemplos(dados.produtos);
  if (fotos.alterados) { dados.produtos = fotos.produtos; alterou = true; }
  const doseGarrafa = L.aplicarDoseGarrafa(dados.produtos);
  if (doseGarrafa.alterados) { dados.produtos = doseGarrafa.produtos; alterou = true; }
  const limpezaDup = L.limparDuplicados(dados);
  if (limpezaDup.removidos.length || JSON.stringify(limpezaDup.estado.produtos) !== JSON.stringify(dados.produtos)) {
    Object.assign(dados, limpezaDup.estado); alterou = true;
  }
  // Limpeza única das vendas de teste pedida pelo dono: zera o histórico,
  // devolve o estoque e marca para venda antiga não voltar na sincronização.
  if (!dados.limpezaVendasInicialFeita) {
    Object.assign(dados, L.limparVendas(dados).estado);
    alterou = true;
  }
  const itensDose = L.migrarItensDoseGarrafa(dados);
  if (itensDose.alterados) { Object.assign(dados, itensDose.estado); alterou = true; }
  // Carrinho único antigo (se algum aparelho tiver guardado) vira Balcão 1.
  if (Array.isArray(dados.carrinhoBalcao) && dados.carrinhoBalcao.length && !dados.balcoes[1]) {
    dados.balcoes[1] = { nome: dados.clienteBalcao || '', abertaEm: new Date().toISOString(), itens: dados.carrinhoBalcao };
    alterou = true;
  }
  if ('carrinhoBalcao' in dados || 'clienteBalcao' in dados) {
    delete dados.carrinhoBalcao; delete dados.clienteBalcao; alterou = true;
  }
  return alterou;
}

let estado = carregarLocal();
let balcaoSelecionado = 1; // comanda do balcão em atendimento (Balcão 1..4)
let buscaBalcao = '', buscaProdutos = '';
let categoriaBalcao = 'Todas', categoriaMesa = 'Todas', categoriaProdutos = 'Todas';
let mesaAbertaDetalhe = null; // número da mesa em atendimento
let visaoGrade = 'compacta'; // padrão: cards compactos, foto pequena
try { if (localStorage.getItem('bebidasVisaoGrade') === 'foto') visaoGrade = 'foto'; } catch (e) {}
function htmlBotaoVisao() {
  return `<button class="btn claro alternarVisao" data-alternar-visao aria-label="Alternar tamanho dos cards">${visaoGrade === 'compacta' ? '🖼 Foto' : '▦ Compacto'}</button>`;
}
function ligarAlternarVisao(raiz, atualizarGrade) {
  const btn = raiz.querySelector('[data-alternar-visao]');
  if (!btn) return;
  btn.onclick = () => {
    visaoGrade = visaoGrade === 'compacta' ? 'foto' : 'compacta';
    try { localStorage.setItem('bebidasVisaoGrade', visaoGrade); } catch (e) {}
    btn.outerHTML = htmlBotaoVisao();
    ligarAlternarVisao(raiz, atualizarGrade);
    atualizarGrade();
  };
}
let usuario = null;           // usuário Supabase
let syncStatus = 'local';     // local | sincronizando | sincronizado | sem-tabela | erro
let supabaseClient = null;
let timerSync = null;

function carregarLocal() {
  try {
    const bruto = localStorage.getItem(CHAVE_LOCAL);
    if (bruto) {
      const dados = JSON.parse(bruto);
      if (migrarEstado(dados)) {
        try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(dados)); } catch (e) {}
      }
      return dados;
    }
  } catch (e) { /* começa do padrão */ }
  return estadoPadrao();
}

/* ---- Sincronização celular + computador, sem perder dados ----
   Tudo salva primeiro no aparelho. Alterações entram na fila de pendências
   e sobem quando há internet e login. Ao sincronizar, o estado local e o
   da nuvem são unidos por entidade (merge), nunca "o último inteiro vence". */
let pendenteSync = false;
let ultimaSyncEm = '';
try {
  const salvo = JSON.parse(localStorage.getItem(CHAVE_SYNC) || '{}');
  pendenteSync = !!salvo.pendente;
  ultimaSyncEm = salvo.ultimaSyncEm || '';
} catch (e) {}
let sincronizandoAgora = false;
let syncDeNovo = false;
let canalRealtime = null;
let snapshotSalvo = null;

function gravarSyncLocal() {
  try { localStorage.setItem(CHAVE_SYNC, JSON.stringify({ pendente: pendenteSync, ultimaSyncEm })); } catch (e) {}
}
function cloneEstado(e) { return JSON.parse(JSON.stringify(e)); }
snapshotSalvo = cloneEstado(estado);
function semCarimbo(item) {
  if (!item || typeof item !== 'object') return item;
  const copia = { ...item };
  delete copia.updatedAt; delete copia.atualizadoEm;
  return copia;
}
/* Carimba o que mudou desde o último salvamento e registra exclusões,
   para o merge saber qual edição é mais nova e o que foi apagado. */
function carimbarAlteracoes() {
  const agora = new Date().toISOString();
  estado.apagados = estado.apagados || { produtos: {}, mesas: {}, balcoes: {} };
  estado.apagados.produtos = estado.apagados.produtos || {};
  estado.apagados.mesas = estado.apagados.mesas || {};
  estado.apagados.balcoes = estado.apagados.balcoes || {};
  estado.apagados.vendas = estado.apagados.vendas || {};
  if (!snapshotSalvo) { snapshotSalvo = cloneEstado(estado); return; }
  const antesProd = new Map((snapshotSalvo.produtos || []).map(p => [p.id, p]));
  for (const p of estado.produtos || []) {
    const antes = antesProd.get(p.id);
    if (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(p))) p.updatedAt = agora;
    antesProd.delete(p.id);
  }
  for (const id of antesProd.keys()) estado.apagados.produtos[id] = agora;
  const antesVendas = new Map((snapshotSalvo.vendas || []).map(v => [v.id, v]));
  for (const v of estado.vendas || []) {
    const antes = antesVendas.get(v.id);
    if (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(v))) {
      v.updatedAt = agora;
      if (v.cancelada && !(antes && antes.cancelada)) v.canceladaEm = agora;
    }
  }
  const antesMesas = snapshotSalvo.mesas || {};
  for (const [n, mesa] of Object.entries(estado.mesas || {})) {
    const antes = antesMesas[n];
    if (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(mesa))) mesa.atualizadoEm = agora;
  }
  for (const n of Object.keys(antesMesas)) {
    if (!estado.mesas[n]) estado.apagados.mesas[n] = agora;
  }
  const antesBalcoes = snapshotSalvo.balcoes || {};
  for (const [n, comanda] of Object.entries(estado.balcoes || {})) {
    const antes = antesBalcoes[n];
    if (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(comanda))) comanda.atualizadoEm = agora;
  }
  for (const n of Object.keys(antesBalcoes)) {
    if (!estado.balcoes[n]) estado.apagados.balcoes[n] = agora;
  }
  if (JSON.stringify(snapshotSalvo.config || {}) !== JSON.stringify(estado.config || {})) {
    estado.configAtualizadoEm = agora;
  }
}

function salvar(agendarSync = true) {
  carimbarAlteracoes();
  estado.atualizadoEm = new Date().toISOString();
  try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(estado)); } catch (e) { toast('⚠️ Não consegui salvar no aparelho (memória cheia?).'); }
  snapshotSalvo = cloneEstado(estado);
  pendenteSync = true; gravarSyncLocal();
  if (agendarSync && usuario) {
    clearTimeout(timerSync);
    timerSync = setTimeout(() => sincronizar('alteracao'), 900);
  }
  atualizarTopo();
}

/* ---------------- Supabase (projeto próprio da distribuidora) ---------------- */
function iniciarSupabase() {
  if (!window.supabase) { syncStatus = 'erro'; atualizarTopo(); return; }
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  supabaseClient.auth.getSession().then(({ data }) => {
    usuario = data.session ? data.session.user : null;
    if (usuario) { assinarRealtime(); sincronizar('abertura'); } else atualizarTopo();
  });
  supabaseClient.auth.onAuthStateChange((_evento, sessao) => {
    const novo = sessao ? sessao.user : null;
    if ((novo && novo.id) !== (usuario && usuario.id)) {
      usuario = novo;
      if (usuario) { assinarRealtime(); sincronizar('login'); }
      else { syncStatus = 'local'; atualizarTopo(); renderizarTudo(); }
    }
  });
  // Volta para o app, recupera internet ou passa o tempo: sincroniza de novo.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar('volta'); });
  window.addEventListener('focus', () => sincronizar('foco'));
  window.addEventListener('online', () => { atualizarTopo(); sincronizar('online'); });
  window.addEventListener('offline', atualizarTopo);
  setInterval(() => { if (!document.hidden) sincronizar('periodico'); }, 25000);
}

function assinarRealtime() {
  if (!supabaseClient || !usuario || canalRealtime) return;
  try {
    canalRealtime = supabaseClient.channel('bebidas-' + usuario.id)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'bebidas_state', filter: 'owner_id=eq.' + usuario.id },
        () => sincronizar('realtime'))
      .subscribe();
  } catch (e) { canalRealtime = null; /* polling de 25s cobre */ }
}

async function sincronizar(motivo) {
  if (!supabaseClient || !usuario) { atualizarTopo(); return; }
  if (sincronizandoAgora) { syncDeNovo = true; return; }
  if (!navigator.onLine) { syncStatus = 'offline'; atualizarTopo(); return; }
  sincronizandoAgora = true;
  syncStatus = 'sincronizando'; atualizarTopo();
  try {
    const { data, error } = await supabaseClient
      .from('bebidas_state').select('data, updated_at').eq('owner_id', usuario.id).maybeSingle();
    if (error) throw error;
    const remoto = data && data.data && Object.keys(data.data).length ? data.data : null;
    let mudouLocal = false;
    if (remoto && !L.estadoVazio(remoto)) {
      const mesclado = L.mesclarEstados(estado, remoto);
      migrarEstado(mesclado);
      if (JSON.stringify(mesclado) !== JSON.stringify(estado)) {
        // Backup da versão anterior antes de aplicar o que veio da nuvem.
        try {
          localStorage.setItem(CHAVE_BACKUP, JSON.stringify({ quando: new Date().toISOString(), estado }));
        } catch (e) {}
        estado = mesclado;
        mudouLocal = true;
      }
      if (JSON.stringify(mesclado) !== JSON.stringify(remoto)) pendenteSync = true;
    } else {
      pendenteSync = true; // nuvem vazia: sobe o que está no aparelho, nunca apaga o local
    }
    if (pendenteSync) {
      const { error: erroEnvio } = await supabaseClient.from('bebidas_state').upsert({
        owner_id: usuario.id, data: estado, updated_at: new Date().toISOString(),
      });
      if (erroEnvio) throw erroEnvio;
      pendenteSync = false;
    }
    ultimaSyncEm = new Date().toISOString();
    gravarSyncLocal();
    try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(estado)); } catch (e) {}
    snapshotSalvo = cloneEstado(estado);
    syncStatus = 'sincronizado';
    if (mudouLocal) renderizarTudo();
  } catch (e) {
    syncStatus = !navigator.onLine ? 'offline' : 'erro';
    pendenteSync = true; gravarSyncLocal();
  } finally {
    sincronizandoAgora = false;
    atualizarTopo();
    if (syncDeNovo) { syncDeNovo = false; setTimeout(() => sincronizar('fila'), 400); }
  }
}

async function baixarDaNuvem() { return sincronizar('manual'); }
async function enviarParaNuvem() { pendenteSync = true; gravarSyncLocal(); return sincronizar('envio'); }

/* ---------------- UI geral ---------------- */
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3400);
}

function atualizarTopo() {
  const c = estado.config;
  document.getElementById('nomeEmpresa').textContent = c.nomeEmpresa || NOME_PADRAO;
  document.title = c.nomeEmpresa || NOME_PADRAO;
  const sub = document.getElementById('subEmpresa');
  if (sub) sub.textContent = 'Distribuidora e Depósito de Bebidas';
  const logo = document.getElementById('logoTopo');
  if (c.logo) { logo.src = c.logo; logo.hidden = false; } else logo.hidden = true;
  const status = document.getElementById('statusSync');
  const aviso = document.getElementById('avisoLocal');
  const horaSync = ultimaSyncEm ? ' às ' + horaDe(ultimaSyncEm) : '';
  if (!usuario) {
    status.innerHTML = '📱 Modo local<br><span style="color:#ffc400;font-weight:800">Entrar para sincronizar ›</span>';
    status.style.cursor = 'pointer';
    status.onclick = () => abrirAcesso('entrar');
    aviso.hidden = false;
    aviso.innerHTML = '<div class="faixaAcesso"><div>📱 <strong>Modo local</strong> — os dados estão só neste aparelho. Crie sua conta ou entre para sincronizar no seu Supabase (celular + computador, sem perder nada).</div>' +
      '<div class="faixaBotoes"><button class="btn primario cresce" id="faixaCriarConta">✉️ Criar conta</button>' +
      '<button class="btn claro cresce" id="faixaEntrar">Entrar</button></div></div>';
    const bc = document.getElementById('faixaCriarConta');
    const be = document.getElementById('faixaEntrar');
    if (bc) bc.onclick = () => abrirAcesso('criar');
    if (be) be.onclick = () => abrirAcesso('entrar');
  } else if (!navigator.onLine || syncStatus === 'offline') {
    status.textContent = '📴 Sem internet — salvo no aparelho';
    aviso.hidden = false;
    aviso.innerHTML = '📴 <strong>Sem internet:</strong> pode continuar vendendo, está tudo salvo neste aparelho e sincroniza sozinho quando a internet voltar.';
  } else if (syncStatus === 'sincronizando') {
    status.textContent = '☁️ Salvando…'; aviso.hidden = true;
  } else if (syncStatus === 'erro') {
    status.textContent = '⚠️ Não sincronizou — salvo no aparelho'; aviso.hidden = true;
  } else if (pendenteSync) {
    status.textContent = '☁️ Salvando…'; aviso.hidden = true;
  } else {
    status.innerHTML = '✅ Sincronizado' + horaSync + (usuario && usuario.email ? '<br><span style="opacity:.8;font-size:11.5px">' + esc(usuario.email) + '</span>' : '');
    status.style.cursor = ''; status.onclick = null; aviso.hidden = true;
  }
}

function abrirModal(titulo, html) {
  document.getElementById('modalTitulo').textContent = titulo;
  document.getElementById('modalCorpo').innerHTML = html;
  document.getElementById('modalFundo').hidden = false;
}
function fecharModal() { document.getElementById('modalFundo').hidden = true; }
document.getElementById('modalFechar').addEventListener('click', fecharModal);
document.getElementById('modalFundo').addEventListener('click', e => { if (e.target.id === 'modalFundo') fecharModal(); });

// Formulário de conta (usado na faixa do topo e em Config)
function ligarBotoesConta(ids, aoConectar) {
  const avisoConta = texto => { const el = document.getElementById(ids.aviso); if (el) el.textContent = texto; };
  const lerLogin = () => ({
    email: document.getElementById(ids.email).value.trim(),
    senha: document.getElementById(ids.senha).value,
  });
  const entrar = document.getElementById(ids.entrar);
  if (entrar) entrar.onclick = async () => {
    if (!supabaseClient) { toast('Supabase não carregou. Verifique a internet e tente de novo.'); return; }
    const { email, senha } = lerLogin();
    if (!email || !senha) { avisoConta('Informe e-mail e senha.'); toast('Informe e-mail e senha.'); return; }
    entrar.disabled = true; entrar.textContent = 'Entrando…';
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password: senha });
    if (error) {
      const msg = /email not confirmed/i.test(error.message)
        ? 'Falta confirmar o e-mail. Abra o e-mail que chegou, toque no link de confirmação e entre de novo. Se não chegou, use “Reenviar e-mail de confirmação”.'
        : /invalid login credentials/i.test(error.message)
        ? 'E-mail ou senha não conferem. Se é a primeira vez, toque em “Criar conta”.'
        : 'Não consegui entrar: ' + error.message;
      avisoConta(msg); toast(msg);
      entrar.disabled = false; entrar.textContent = 'Entrar e sincronizar';
    } else if (aoConectar) aoConectar();
  };
  const criar = document.getElementById(ids.criar);
  if (criar) criar.onclick = async () => {
    if (!supabaseClient) { toast('Supabase não carregou. Verifique a internet e tente de novo.'); return; }
    const { email, senha } = lerLogin();
    if (!email || !senha) { avisoConta('Informe e-mail e uma senha para criar a conta.'); toast('Informe e-mail e uma senha para criar a conta.'); return; }
    if (senha.length < 6) { avisoConta('A senha precisa ter pelo menos 6 caracteres.'); toast('A senha precisa ter pelo menos 6 caracteres.'); return; }
    criar.disabled = true; criar.textContent = 'Criando conta…';
    const { data, error } = await supabaseClient.auth.signUp({
      email, password: senha,
      options: { emailRedirectTo: window.location.href.split('#')[0] },
    });
    criar.disabled = false; criar.textContent = '✉️ Criar conta';
    if (error) {
      const msg = /already registered|already exists/i.test(error.message)
        ? 'Esse e-mail já tem conta. Toque em “Entrar e sincronizar”.'
        : /password/i.test(error.message)
        ? 'Senha não aceita: use pelo menos 6 caracteres.'
        : 'Não consegui criar a conta: ' + error.message;
      avisoConta(msg); toast(msg); return;
    }
    if (data && data.session) { toast('✅ Conta criada e conectada. Sincronizando…'); if (aoConectar) aoConectar(); return; }
    const msg = '✅ Conta criada! Agora abra seu e-mail (' + email + '), toque no link de confirmação e depois volte aqui e toque em “Entrar e sincronizar”.';
    avisoConta(msg); toast(msg);
  };
  const reenviar = document.getElementById(ids.reenviar);
  if (reenviar) reenviar.onclick = async () => {
    if (!supabaseClient) { toast('Supabase não carregou. Verifique a internet e tente de novo.'); return; }
    const { email } = lerLogin();
    if (!email) { avisoConta('Informe o e-mail da conta.'); toast('Informe o e-mail da conta.'); return; }
    reenviar.disabled = true; reenviar.textContent = 'Reenviando…';
    const { error } = await supabaseClient.auth.resend({
      type: 'signup', email,
      options: { emailRedirectTo: window.location.href.split('#')[0] },
    });
    reenviar.disabled = false; reenviar.textContent = 'Reenviar e-mail de confirmação';
    const msg = error ? 'Não consegui reenviar: ' + error.message
      : '✉️ E-mail de confirmação reenviado para ' + email + '. Confira também a caixa de spam.';
    avisoConta(msg); toast(msg);
  };
}

function abrirAcesso(modo) {
  abrirModal(modo === 'criar' ? '✉️ Criar conta' : 'Entrar e sincronizar', `
    <p class="muted">O sistema já está ligado no <strong>seu Supabase</strong> (projeto da distribuidora, separado do CRM). Falta só a sua conta: entrando com o <strong>mesmo e-mail e senha</strong> no celular e no computador, tudo sincroniza e nada se perde.</p>
    <p class="muted">${modo === 'criar'
      ? 'É a primeira vez? Crie a conta, confirme o e-mail que chegar e depois entre.'
      : 'Já tem conta? Entre. Se é a primeira vez, toque em “Criar conta”.'}</p>
    <div class="campo"><label>E-mail</label><input id="acessoEmail" type="email" autocomplete="username" placeholder="seu@email.com"></div>
    <div class="campo"><label>Senha</label><input id="acessoSenha" type="password" autocomplete="${modo === 'criar' ? 'new-password' : 'current-password'}"></div>
    <button class="btn primario bloco" id="acessoEntrar">Entrar e sincronizar</button>
    <button class="btn verdeBtn bloco" id="acessoCriar" style="margin-top:8px">✉️ Criar conta</button>
    <button class="btn claro bloco" id="acessoReenviar" style="margin-top:8px">Reenviar e-mail de confirmação</button>
    <p class="muted" id="acessoAviso" style="margin-top:8px"></p>`);
  ligarBotoesConta(
    { email: 'acessoEmail', senha: 'acessoSenha', entrar: 'acessoEntrar', criar: 'acessoCriar', reenviar: 'acessoReenviar', aviso: 'acessoAviso' },
    () => fecharModal());
  const campo = document.getElementById('acessoEmail');
  if (campo) setTimeout(() => campo.focus(), 50);
}

function confirmar(titulo, texto, textoBotao) {
  return new Promise(resolve => {
    abrirModal(titulo, `<p>${esc(texto)}</p>
      <div class="linha-flex">
        <button class="btn claro cresce" id="confNao">Voltar</button>
        <button class="btn primario cresce" id="confSim">${esc(textoBotao || 'Confirmar')}</button>
      </div>`);
    document.getElementById('confNao').onclick = () => { fecharModal(); resolve(false); };
    document.getElementById('confSim').onclick = () => { fecharModal(); resolve(true); };
  });
}

document.querySelectorAll('#abas button').forEach(btn => {
  btn.addEventListener('click', () => trocarAba(btn.dataset.aba));
});
function trocarAba(aba) {
  document.querySelectorAll('#abas button').forEach(b => b.classList.toggle('ativa', b.dataset.aba === aba));
  document.querySelectorAll('.tela').forEach(t => t.classList.toggle('ativa', t.id === 'tela-' + aba));
  renderizarTudo();
}
function renderizarTudo() {
  renderBalcao(); renderMesas(); renderProdutos(); renderCaixa(); renderConfig();
  atualizarTopo();
}

function produtosAtivos() { return estado.produtos.filter(p => p.ativo !== false); }
function ordenarProdutos(lista) {
  const ordem = c => { const i = L.CATEGORIAS_ORDEM.indexOf(c); return i === -1 ? 99 : i; };
  return lista.slice().sort((a, b) =>
    ordem(a.categoria) - ordem(b.categoria) ||
    String(a.categoria || '').localeCompare(String(b.categoria || ''), 'pt-BR') ||
    String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
}
function filtrarProdutos(lista, busca, categoria) {
  let saida = lista;
  if (categoria && categoria !== 'Todas') saida = saida.filter(p => (p.categoria || '') === categoria);
  const termo = L.normalizarNome(busca || '');
  if (!termo) return saida;
  return saida.filter(p => L.normalizarNome(p.nome + ' ' + (p.categoria || '') + ' ' + (p.codigoBarras || '')).includes(termo));
}
function categoriasDisponiveis() {
  const presentes = [...new Set(produtosAtivos().map(p => p.categoria).filter(Boolean))];
  const ordenadas = L.CATEGORIAS_ORDEM.filter(c => presentes.includes(c));
  return ['Todas', ...ordenadas, ...presentes.filter(c => !ordenadas.includes(c)).sort()];
}
function htmlChipsCategorias(selecionada, contexto) {
  return '<div class="chipsCategorias" role="group" aria-label="Filtrar por categoria">' +
    categoriasDisponiveis().map(c =>
      `<button class="chip ${c === selecionada ? 'sel' : ''}" data-chip="${contexto}" data-categoria="${esc(c)}">${esc(c)}</button>`).join('') +
    '</div>';
}

function resolverFoto(foto) {
  if (!L.fotoValida(foto)) return '';
  if (foto.startsWith('exemplo:')) return (window.FOTOS_EXEMPLOS || {})[foto.slice(8)] || '';
  return foto;
}

function htmlFotoProduto(p, classe) {
  const inicial = esc((p.nome || '?').trim().charAt(0).toUpperCase() || '?');
  const src = resolverFoto(p.foto);
  const foto = src
    ? `<img class="fotoProdutoImg" src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">`
    : '';
  return `<span class="fotoWrap ${classe || ''}" aria-hidden="true"><span class="fotoInicial">${inicial}</span>${foto}</span>`;
}

function estoqueBaixo(p) {
  return estado.config.controlarEstoque && L.estoqueBaixoProduto(p);
}
function htmlPrecosProduto(p) {
  if (L.ehDestilado(p)) {
    return `<span class="precoUn">Dose ${reais(p.precoDose)}</span><span class="precoCx">Garrafa ${reais(p.precoGarrafa || p.precoUnidade)}</span>`;
  }
  return `<span class="precoUn">${reais(p.precoUnidade)}</span>${p.precoCaixa ? `<span class="precoCx">Cx ${reais(p.precoCaixa)} (${p.unidadesPorCaixa} un)</span>` : ''}`;
}
/* Grade de produtos: item já lançado fica MARCADO (fundo/borda amarela,
   selo ✓ com a quantidade e controles −/+ no próprio card). */
function htmlGradeProdutos(busca, acao, categoria, itensLancados) {
  const lista = ordenarProdutos(filtrarProdutos(produtosAtivos(), busca, categoria));
  if (!lista.length) return '<p class="muted">Nenhum produto encontrado. Cadastre em 📦 Produtos.</p>';
  const lancadosDe = id => (itensLancados || []).filter(i => i.produtoId === id);
  return `<div class="gradeProdutos ${visaoGrade === 'foto' ? 'gradeFoto' : 'gradeCompacta'}">` + lista.map(p => {
    const semEstoque = estado.config.controlarEstoque && (p.estoque || 0) <= 0;
    const lancados = lancadosDe(p.id);
    const totalLancado = lancados.reduce((soma, i) => soma + i.quantidade, 0);
    const detalhe = L.detalheLancado(lancados);
    return `<div class="produtoBtn ${semEstoque ? 'semEstoque' : ''} ${totalLancado ? 'lancado' : ''}">
      <button class="produtoPrincipal" data-acao="${acao}" data-id="${p.id}" aria-label="Adicionar ${esc(p.nome)}">
        ${htmlFotoProduto(p, 'fotoGrade')}
        ${totalLancado ? `<span class="seloQtd">✓ ${totalLancado}</span>` : ''}
        <span class="nome">${esc(p.nome)}</span>
        <span class="cat">${esc(p.categoria || '')}</span>
        <span class="precos">${htmlPrecosProduto(p)}</span>
        ${estado.config.controlarEstoque ? `<span class="estoque ${semEstoque ? 'vermelho alertaEstoque' : estoqueBaixo(p) ? 'laranja alertaEstoque' : 'estoqueNormal'}">${semEstoque ? '⚠️ Sem estoque' : estoqueBaixo(p) ? '⚠️ Estoque baixo: ' + L.formatarEstoque(p) : 'Estoque: ' + L.formatarEstoque(p)}</span>` : ''}
      </button>
      ${L.ehDestilado(p) ? `<div class="doseGarrafaBotoes">
        <button data-grade-tipo="${acao}" data-id="${p.id}" data-tipo-add="dose">+ Dose</button>
        <button data-grade-tipo="${acao}" data-id="${p.id}" data-tipo-add="garrafa">+ Garrafa</button>
      </div>` : ''}
      ${totalLancado ? `<div class="marcadoBarra">
        <button data-grade-menos="${acao}" data-id="${p.id}" aria-label="Tirar 1 de ${esc(p.nome)}">−</button>
        <span>✓ ${detalhe} na conta</span>
        <button data-grade-mais="${acao}" data-id="${p.id}" aria-label="Adicionar mais 1 de ${esc(p.nome)}">+</button>
      </div>` : ''}
    </div>`;
  }).join('') + '</div>';
}
/* − no card marcado: tira primeiro da dose/unidade; se só houver garrafa/caixa, tira dela. */
function diminuirItemLancado(itens, produtoId) {
  let idx = itens.findIndex(i => i.produtoId === produtoId && i.tipo !== 'caixa' && i.tipo !== 'garrafa');
  if (idx === -1) idx = itens.findIndex(i => i.produtoId === produtoId);
  if (idx === -1) return;
  itens[idx].quantidade -= 1;
  if (itens[idx].quantidade <= 0) itens.splice(idx, 1);
}
function ligarControlesGrade(gradeId, acao, obterItens, aoMudar) {
  document.querySelectorAll(`#${gradeId} [data-acao="${acao}"]`).forEach(btn => btn.onclick = () => {
    adicionarItem(obterItens(), btn.dataset.id); aoMudar();
  });
  document.querySelectorAll(`#${gradeId} [data-grade-mais="${acao}"]`).forEach(btn => btn.onclick = () => {
    adicionarItem(obterItens(), btn.dataset.id); aoMudar();
  });
  document.querySelectorAll(`#${gradeId} [data-grade-tipo="${acao}"]`).forEach(btn => btn.onclick = () => {
    adicionarItem(obterItens(), btn.dataset.id, btn.dataset.tipoAdd); aoMudar();
  });
  document.querySelectorAll(`#${gradeId} [data-grade-menos="${acao}"]`).forEach(btn => btn.onclick = () => {
    diminuirItemLancado(obterItens(), btn.dataset.id); aoMudar();
  });
}

function htmlItens(itens, contexto) {
  if (!itens.length) return '<p class="muted">Nenhum item ainda. Toque num produto para lançar.</p>';
  return itens.map((item, i) => {
    const produto = estado.produtos.find(x => x.id === item.produtoId);
    const destilado = L.ehDestilado(produto || item) || item.tipo === 'dose' || item.tipo === 'garrafa';
    const tipos = destilado
      ? [['dose', 'Dose'], ['garrafa', 'Garrafa']]
      : [['unidade', 'Un.'], ['caixa', 'Caixa']];
    return `
    <div class="itemLinha">
      <div class="info"><strong>${esc(item.nome)}</strong><br>
        <span class="muted">${L.rotuloTipoItem(item)} · ${reais(item.precoUnitario)}</span></div>
      <div class="alternaTipo">
        ${tipos.map(([tipo, rotulo]) => `<button data-ctx="${contexto}" data-item="${i}" data-tipo="${tipo}" class="${item.tipo === tipo ? 'sel' : ''}">${rotulo}</button>`).join('')}
      </div>
      <div class="qtd">
        <button data-ctx="${contexto}" data-item="${i}" data-delta="-1" aria-label="Diminuir">−</button>
        <span class="num">${item.quantidade}</span>
        <button data-ctx="${contexto}" data-item="${i}" data-delta="1" aria-label="Aumentar">+</button>
      </div>
      <strong>${reais(L.totalItem(item))}</strong>
    </div>`;
  }).join('');
}

function ligarItens(container, obterItens, aoMudar) {
  container.querySelectorAll('[data-delta]').forEach(btn => btn.onclick = () => {
    const itens = obterItens(); const item = itens[Number(btn.dataset.item)];
    item.quantidade += Number(btn.dataset.delta);
    if (item.quantidade <= 0) itens.splice(Number(btn.dataset.item), 1);
    aoMudar();
  });
  container.querySelectorAll('[data-tipo]').forEach(btn => btn.onclick = () => {
    const itens = obterItens(); const item = itens[Number(btn.dataset.item)];
    const produto = estado.produtos.find(p => p.id === item.produtoId);
    if (!produto) return;
    if (btn.dataset.tipo === 'caixa' && !produto.precoCaixa) { toast('Esse produto não tem preço de caixa cadastrado.'); return; }
    if (btn.dataset.tipo === 'dose' && !produto.precoDose) { toast('Esse produto não tem preço da dose cadastrado.'); return; }
    if (btn.dataset.tipo === 'garrafa' && !(produto.precoGarrafa || produto.precoUnidade)) { toast('Esse produto não tem preço da garrafa cadastrado.'); return; }
    const novo = L.criarItem(produto, btn.dataset.tipo, item.quantidade);
    const idx = Number(btn.dataset.item);
    const igual = itens.findIndex((x, j) => j !== idx && x.produtoId === novo.produtoId && x.tipo === novo.tipo);
    if (igual >= 0) { itens[igual].quantidade += novo.quantidade; itens.splice(idx, 1); }
    else itens[idx] = novo;
    aoMudar();
  });
}

function adicionarItem(itens, produtoId, tipo) {
  const produto = estado.produtos.find(p => p.id === produtoId);
  if (!produto) return;
  const t = L.normalizarTipoItem(produto, tipo || L.tipoPadraoProduto(produto));
  if (t === 'dose' && !produto.precoDose) { toast('Esse produto não tem preço da dose cadastrado.'); return; }
  if (t === 'garrafa' && !(produto.precoGarrafa || produto.precoUnidade)) { toast('Esse produto não tem preço da garrafa cadastrado.'); return; }
  const existente = itens.find(i => i.produtoId === produtoId && i.tipo === t);
  if (existente) existente.quantidade += 1;
  else itens.push(L.criarItem(produto, t, 1));
}


/* Barra fixa de fechamento (celular): total + itens + botão, sempre visível.
   Tocar no total abre a conta em modal, sem perder o lugar na grade. */
function htmlBarraConta(total, qtdItens, rotuloBotao, idBotao, idResumo) {
  return `<div class="barraFinalizar">
    <button class="barraTotal" id="${idResumo}" aria-label="Ver a conta lançada">
      <small>${qtdItens} item(ns) · ver conta ›</small><strong>${reais(total)}</strong>
    </button>
    <button class="btn verdeBtn" id="${idBotao}" ${qtdItens ? '' : 'disabled'}>${rotuloBotao}</button>
  </div>`;
}
/* ---- Comandas do balcão: Balcão 1..4, cada cliente com conta separada,
   igual às mesas. Trocar de comanda não perde o que foi lançado nas outras. ---- */
function numerosBalcoes() {
  const qtd = Math.max(1, Math.min(12, estado.config.quantidadeBalcoes || 4));
  const ocupadas = Object.keys(estado.balcoes || {}).map(Number).filter(n => n > qtd);
  return [...Array.from({ length: qtd }, (_, i) => i + 1), ...ocupadas.sort((a, b) => a - b)];
}
function comandaBalcao(n) {
  if (!estado.balcoes[n]) {
    estado.balcoes[n] = { nome: '', abertaEm: new Date().toISOString(), itens: [] };
  }
  return estado.balcoes[n];
}
function itensBalcaoAtual() { return comandaBalcao(balcaoSelecionado).itens; }
function htmlSeletorBalcoes() {
  return `<div class="seletorBalcoes" role="group" aria-label="Comandas do balcão">` +
    numerosBalcoes().map(n => {
      const comanda = estado.balcoes[n];
      const itens = comanda ? comanda.itens : [];
      const total = L.calcularConta(itens, {}).total;
      const qtd = itens.reduce((soma, i) => soma + i.quantidade, 0);
      const ocupada = qtd > 0;
      return `<button class="comandaBalcao ${n === balcaoSelecionado ? 'sel' : ''} ${ocupada ? 'ocupada' : ''}" data-comanda-balcao="${n}"
        aria-label="Balcão ${n}${ocupada ? ', ' + qtd + ' item(ns), ' + reais(total) : ', livre'}">
        <strong>Balcão ${n}</strong>
        <small>${ocupada ? '● ' + qtd + ' item(ns) · ' + reais(total) : '○ livre'}${comanda && comanda.nome ? '<br>' + esc(comanda.nome) : ''}</small>
      </button>`;
    }).join('') + '</div>';
}
function abrirContaBalcaoModal() {
  const n = balcaoSelecionado;
  const comanda = comandaBalcao(n);
  const conta = L.calcularConta(comanda.itens, {});
  abrirModal('🧺 Conta do Balcão ' + n, `
    <div class="campo"><label>Nome do cliente (opcional)</label>
      <input id="clienteBalcaoModal" value="${esc(comanda.nome || '')}" placeholder="Ex.: João"></div>
    <div id="itensBalcaoModal">${htmlItens(comanda.itens, 'balcaoModal')}</div>
    <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
    <button class="btn verdeBtn bloco" id="finalizarBalcaoModal" ${comanda.itens.length ? '' : 'disabled'}>💰 Finalizar venda — Balcão ${n}</button>
    ${comanda.itens.length ? '<button class="btn claro bloco" id="limparBalcaoModal" style="margin-top:8px">Limpar comanda</button>' : ''}`);
  document.getElementById('clienteBalcaoModal').oninput = e => { comanda.nome = e.target.value; salvar(); };
  ligarItens(document.getElementById('itensBalcaoModal'), () => comanda.itens,
    () => { salvar(); renderBalcao(); abrirContaBalcaoModal(); });
  document.getElementById('finalizarBalcaoModal').onclick = () => abrirFechamento({
    titulo: 'Finalizar venda — Balcão ' + n, origem: 'balcao', balcao: n, cliente: (comanda.nome || '').trim(),
    itens: comanda.itens, taxaServicoPercentual: 0,
    aoConcluir: () => { delete estado.balcoes[n]; },
  });
  const limpar = document.getElementById('limparBalcaoModal');
  if (limpar) limpar.onclick = async () => {
    if (await confirmar('Limpar Balcão ' + n, 'Apagar os itens lançados nesta comanda? As outras comandas não são afetadas.', 'Limpar')) {
      delete estado.balcoes[n]; salvar(); fecharModal(); renderBalcao();
    }
  };
}
function abrirContaMesaModal(n) {
  const mesa = estado.mesas[n];
  if (!mesa) return;
  const conta = L.calcularConta(mesa.itens, { taxaServicoPercentual: estado.config.taxaServicoPercentual });
  abrirModal(`Conta da Mesa ${n}${mesa.nome ? ' · ' + esc(mesa.nome) : ''}`, `
    <div id="itensMesaModal">${htmlItens(mesa.itens, 'mesaModal')}</div>
    <div class="campo" style="margin-top:10px"><label>Observação (opcional)</label>
      <input id="obsMesaModal" value="${esc(mesa.observacao || '')}" placeholder="Ex.: gelo separado"></div>
    <div class="totalLinha"><span>Subtotal</span><span>${reais(conta.subtotal)}</span></div>
    ${conta.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço (${estado.config.taxaServicoPercentual}%)</span><span>${reais(conta.taxaServico)}</span></div>` : ''}
    <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
    <button class="btn verdeBtn bloco" id="fecharMesaModal" ${mesa.itens.length ? '' : 'disabled'}>💰 Fechar conta</button>
    <div class="linha-flex" style="margin-top:8px">
      <button class="btn claro cresce" id="transferirMesaModal">↔️ Transferir</button>
      <button class="btn perigo cresce" id="cancelarMesaModal">Cancelar mesa</button>
    </div>`);
  ligarItens(document.getElementById('itensMesaModal'), () => estado.mesas[n].itens,
    () => { salvar(); renderMesas(); abrirContaMesaModal(n); });
  document.getElementById('obsMesaModal').onchange = e => { mesa.observacao = e.target.value; salvar(); };
  document.getElementById('fecharMesaModal').onclick = () => abrirFechamento({
    titulo: 'Fechar conta — Mesa ' + n, origem: 'mesa', mesa: n, cliente: mesa.nome,
    itens: mesa.itens, taxaServicoPercentual: estado.config.taxaServicoPercentual,
    observacao: mesa.observacao,
    aoConcluir: () => { delete estado.mesas[n]; mesaAbertaDetalhe = null; },
  });
  document.getElementById('cancelarMesaModal').onclick = async () => {
    if (await confirmar('Cancelar Mesa ' + n, 'Cancelar a mesa e apagar os itens lançados, sem gerar venda?', 'Cancelar mesa')) {
      delete estado.mesas[n]; mesaAbertaDetalhe = null; salvar(); fecharModal(); renderMesas(); toast('Mesa ' + n + ' cancelada.');
    }
  };
  document.getElementById('transferirMesaModal').onclick = () => {
    const livres = numerosMesas().filter(x => x !== n && !estado.mesas[x]);
    if (!livres.length) { toast('Não há mesa livre para transferir.'); return; }
    abrirModal('Transferir Mesa ' + n + ' para…',
      livres.map(x => `<button class="btn claro bloco" data-destino="${x}" style="margin-bottom:8px">Mesa ${x} (livre)</button>`).join(''));
    document.querySelectorAll('[data-destino]').forEach(btn => btn.onclick = () => {
      const destino = Number(btn.dataset.destino);
      estado.mesas[destino] = estado.mesas[n];
      delete estado.mesas[n];
      mesaAbertaDetalhe = destino; salvar(); fecharModal(); renderMesas();
      toast('Conta transferida para a Mesa ' + destino + '.');
    });
  };
}

/* ---------------- Balcão / Recepção ---------------- */
function renderBalcao() {
  const el = document.getElementById('tela-balcao');
  if (!numerosBalcoes().includes(balcaoSelecionado)) balcaoSelecionado = numerosBalcoes()[0];
  const n = balcaoSelecionado;
  const comanda = comandaBalcao(n);
  const itens = comanda.itens;
  const conta = L.calcularConta(itens, {});
  const qtdItens = itens.reduce((soma, i) => soma + i.quantidade, 0);
  el.innerHTML = `
    <div class="duasColunas">
      <div class="cartao">
        <h2>🛎️ Recepção / Balcão</h2>
        <p class="muted introTela">Cada cliente tem sua comanda separada, igual às mesas. Toque no produto para lançar no <strong>Balcão ${n}</strong>.</p>
        ${htmlSeletorBalcoes()}
        <div class="ferramentasProdutos">
          <div class="linhaBusca">
            <input class="busca" id="buscaBalcao" type="search" placeholder="🔎 Buscar produto ou código…" value="${esc(buscaBalcao)}">
            ${htmlBotaoVisao()}
          </div>
          <div id="chipsBalcao">${htmlChipsCategorias(categoriaBalcao, 'balcao')}</div>
        </div>
        <div id="gradeBalcao">${htmlGradeProdutos(buscaBalcao, 'balcao', categoriaBalcao, itens)}</div>
      </div>
      <div class="cartao contaBox" id="contaBalcaoBox">
        <h3>🧺 Conta do Balcão ${n}${qtdItens ? ` · ${qtdItens} item(ns)` : ''}</h3>
        <div class="campo"><label>Nome do cliente (opcional)</label>
          <input id="clienteBalcao" value="${esc(comanda.nome || '')}" placeholder="Ex.: João"></div>
        <div id="itensBalcao">${htmlItens(itens, 'balcao')}</div>
        <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
        <button class="btn verdeBtn bloco" id="finalizarBalcao" ${itens.length ? '' : 'disabled'}>💰 Finalizar venda — Balcão ${n}</button>
        ${itens.length ? '<button class="btn claro bloco" id="limparBalcao" style="margin-top:8px">Limpar comanda</button>' : ''}
      </div>
    </div>
    ${htmlBarraConta(conta.total, qtdItens, '💰 Finalizar Balcão ' + n, 'finalizarBalcaoBarra', 'resumoBalcaoBarra')}`;
  el.querySelectorAll('[data-comanda-balcao]').forEach(btn => btn.onclick = () => {
    balcaoSelecionado = Number(btn.dataset.comandaBalcao);
    renderBalcao();
  });
  const busca = document.getElementById('buscaBalcao');
  const atualizarGradeBalcao = () => {
    document.getElementById('gradeBalcao').innerHTML = htmlGradeProdutos(buscaBalcao, 'balcao', categoriaBalcao, itensBalcaoAtual());
    document.getElementById('chipsBalcao').innerHTML = htmlChipsCategorias(categoriaBalcao, 'balcao');
    ligarGradeBalcao(); ligarChipsBalcao();
  };
  const ligarChipsBalcao = () => document.querySelectorAll('#chipsBalcao [data-chip]').forEach(btn =>
    btn.onclick = () => { categoriaBalcao = btn.dataset.categoria; atualizarGradeBalcao(); });
  busca.oninput = () => { buscaBalcao = busca.value; if (buscaBalcao.trim()) categoriaBalcao = 'Todas'; atualizarGradeBalcao(); };
  ligarChipsBalcao();
  document.getElementById('clienteBalcao').oninput = e => { comanda.nome = e.target.value; salvar(); };
  ligarGradeBalcao();
  ligarItens(document.getElementById('itensBalcao'), () => itensBalcaoAtual(),
    () => { salvar(); renderBalcao(); });
  const abrirFinalizarBalcao = () => abrirFechamento({
    titulo: 'Finalizar venda — Balcão ' + n, origem: 'balcao', balcao: n, cliente: (comanda.nome || '').trim(),
    itens: comanda.itens, taxaServicoPercentual: 0,
    aoConcluir: () => { delete estado.balcoes[n]; },
  });
  const fin = document.getElementById('finalizarBalcao');
  if (fin) fin.onclick = abrirFinalizarBalcao;
  const finBarra = document.getElementById('finalizarBalcaoBarra');
  if (finBarra) finBarra.onclick = abrirFinalizarBalcao;
  document.getElementById('resumoBalcaoBarra').onclick = abrirContaBalcaoModal;
  ligarAlternarVisao(el, atualizarGradeBalcao);
  const limpar = document.getElementById('limparBalcao');
  if (limpar) limpar.onclick = async () => {
    if (await confirmar('Limpar Balcão ' + n, 'Apagar os itens lançados nesta comanda? As outras comandas não são afetadas.', 'Limpar')) {
      delete estado.balcoes[n]; salvar(); renderBalcao();
    }
  };
}
function ligarGradeBalcao() {
  ligarControlesGrade('gradeBalcao', 'balcao', () => itensBalcaoAtual(),
    () => { salvar(); renderBalcao(); });
}

/* ---------------- Mesas ---------------- */
function numerosMesas() {
  const qtd = Math.max(1, Math.min(30, estado.config.quantidadeMesas || 4));
  return Array.from({ length: qtd }, (_, i) => i + 1);
}

function renderMesas() {
  const el = document.getElementById('tela-mesas');
  if (mesaAbertaDetalhe !== null) { renderMesaDetalhe(el, mesaAbertaDetalhe); return; }
  const ocupadas = numerosMesas().filter(n => estado.mesas[n]);
  const totalAberto = ocupadas.reduce((soma, n) =>
    soma + L.calcularConta(estado.mesas[n].itens, { taxaServicoPercentual: estado.config.taxaServicoPercentual }).total, 0);
  el.innerHTML = `
    <div class="cartao"><h2>🍻 Mesas</h2>
      <div class="faixaResumo">
        <span class="resumoPill verde">● ${numerosMesas().length - ocupadas.length} livre(s)</span>
        <span class="resumoPill laranja">● ${ocupadas.length} ocupada(s)</span>
        ${ocupadas.length ? `<span class="resumoPill">Em aberto: <strong>${reais(totalAberto)}</strong></span>` : ''}
      </div>
      <p class="muted">Toque numa mesa livre para abrir, ou numa ocupada para lançar bebidas e fechar a conta.</p>
      <div class="gradeMesas">
      ${numerosMesas().map(n => {
        const mesa = estado.mesas[n];
        if (!mesa) return `<button class="mesaCard" data-mesa="${n}">
          <span class="titulo">Mesa ${n}</span>
          <span class="situacao verde">● Livre</span>
          <span class="muted">Toque para abrir</span></button>`;
        const conta = L.calcularConta(mesa.itens, { taxaServicoPercentual: estado.config.taxaServicoPercentual });
        return `<button class="mesaCard ocupada" data-mesa="${n}">
          <span class="titulo">Mesa ${n}</span>
          <span class="situacao laranja">● Ocupada${mesa.nome ? ' · ' + esc(mesa.nome) : ''}</span>
          <span class="muted">Aberta há ${tempoAberta(mesa.abertaEm)} · ${mesa.itens.reduce((s, i) => s + i.quantidade, 0)} item(ns)</span>
          <span class="total">${reais(conta.total)}</span></button>`;
      }).join('')}
      </div>
    </div>`;
  el.querySelectorAll('[data-mesa]').forEach(btn => btn.onclick = () => {
    const n = Number(btn.dataset.mesa);
    if (!estado.mesas[n]) abrirMesa(n);
    else { mesaAbertaDetalhe = n; renderMesas(); }
  });
}

function abrirMesa(n) {
  abrirModal('Abrir Mesa ' + n, `
    <div class="campo"><label>Nome do cliente (opcional)</label>
      <input id="nomeMesa" placeholder="Ex.: Família do João"></div>
    <button class="btn verdeBtn bloco" id="confirmarAbrirMesa">🍻 Abrir mesa</button>`);
  document.getElementById('confirmarAbrirMesa').onclick = () => {
    estado.mesas[n] = {
      nome: document.getElementById('nomeMesa').value.trim(),
      abertaEm: new Date().toISOString(), itens: [], observacao: '',
    };
    salvar(); fecharModal(); mesaAbertaDetalhe = n; renderMesas();
    toast('Mesa ' + n + ' aberta.');
  };
}

let buscaMesa = '';
function renderMesaDetalhe(el, n) {
  const mesa = estado.mesas[n];
  if (!mesa) { mesaAbertaDetalhe = null; renderMesas(); return; }
  const conta = L.calcularConta(mesa.itens, { taxaServicoPercentual: estado.config.taxaServicoPercentual });
  el.innerHTML = `
    <button class="btn claro" id="voltarMesas" style="margin-bottom:12px">← Todas as mesas</button>
    <div class="duasColunas">
      <div class="cartao">
        <h2>🍻 Mesa ${n}${mesa.nome ? ' · ' + esc(mesa.nome) : ''}</h2>
        <p class="muted introTela">Aberta às ${horaDe(mesa.abertaEm)} (há ${tempoAberta(mesa.abertaEm)}). Toque nos produtos para lançar na conta.</p>
        <div class="ferramentasProdutos">
          <div class="linhaBusca">
            <input class="busca" id="buscaMesa" type="search" placeholder="🔎 Buscar produto…" value="${esc(buscaMesa)}">
            ${htmlBotaoVisao()}
          </div>
          <div id="chipsMesa">${htmlChipsCategorias(categoriaMesa, 'mesa')}</div>
        </div>
        <div id="gradeMesa">${htmlGradeProdutos(buscaMesa, 'mesa', categoriaMesa, mesa.itens)}</div>
      </div>
      <div class="cartao contaBox">
        <h3>Conta da Mesa ${n}</h3>
        <div id="itensMesa">${htmlItens(mesa.itens, 'mesa')}</div>
        <div class="campo" style="margin-top:10px"><label>Observação (opcional)</label>
          <input id="obsMesa" value="${esc(mesa.observacao || '')}" placeholder="Ex.: gelo separado"></div>
        <div class="totalLinha"><span>Subtotal</span><span>${reais(conta.subtotal)}</span></div>
        ${conta.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço (${estado.config.taxaServicoPercentual}%)</span><span>${reais(conta.taxaServico)}</span></div>` : ''}
        <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
        <button class="btn verdeBtn bloco" id="fecharMesa" ${mesa.itens.length ? '' : 'disabled'}>💰 Fechar conta</button>
        <div class="linha-flex" style="margin-top:8px">
          <button class="btn claro cresce" id="transferirMesa">↔️ Transferir</button>
          <button class="btn perigo cresce" id="cancelarMesa">Cancelar mesa</button>
        </div>
      </div>
    </div>
    ${htmlBarraConta(conta.total, mesa.itens.reduce((soma, i) => soma + i.quantidade, 0), '💰 Fechar conta', 'fecharMesaBarra', 'resumoMesaBarra')}`;
  document.getElementById('voltarMesas').onclick = () => { mesaAbertaDetalhe = null; renderMesas(); };
  const busca = document.getElementById('buscaMesa');
  const atualizarGradeMesa = () => {
    document.getElementById('gradeMesa').innerHTML = htmlGradeProdutos(buscaMesa, 'mesa', categoriaMesa, mesa.itens);
    document.getElementById('chipsMesa').innerHTML = htmlChipsCategorias(categoriaMesa, 'mesa');
    ligarGradeMesa(n); ligarChipsMesa();
  };
  const ligarChipsMesa = () => document.querySelectorAll('#chipsMesa [data-chip]').forEach(btn =>
    btn.onclick = () => { categoriaMesa = btn.dataset.categoria; atualizarGradeMesa(); });
  busca.oninput = () => { buscaMesa = busca.value; if (buscaMesa.trim()) categoriaMesa = 'Todas'; atualizarGradeMesa(); };
  ligarChipsMesa();
  ligarAlternarVisao(el, atualizarGradeMesa);
  ligarGradeMesa(n);
  ligarItens(document.getElementById('itensMesa'), () => estado.mesas[n].itens, () => { salvar(); renderMesas(); });
  document.getElementById('obsMesa').onchange = e => { mesa.observacao = e.target.value; salvar(); };
  document.getElementById('fecharMesa').onclick = () => abrirFechamento({
    titulo: 'Fechar conta — Mesa ' + n, origem: 'mesa', mesa: n, cliente: mesa.nome,
    itens: mesa.itens, taxaServicoPercentual: estado.config.taxaServicoPercentual,
    observacao: mesa.observacao,
    aoConcluir: () => { delete estado.mesas[n]; mesaAbertaDetalhe = null; },
  });
  document.getElementById('fecharMesaBarra').onclick = () => document.getElementById('fecharMesa').click();
  document.getElementById('resumoMesaBarra').onclick = () => abrirContaMesaModal(n);
  document.getElementById('cancelarMesa').onclick = async () => {
    if (await confirmar('Cancelar Mesa ' + n, 'Cancelar a mesa e apagar os itens lançados, sem gerar venda?', 'Cancelar mesa')) {
      delete estado.mesas[n]; mesaAbertaDetalhe = null; salvar(); renderMesas(); toast('Mesa ' + n + ' cancelada.');
    }
  };
  document.getElementById('transferirMesa').onclick = () => {
    const livres = numerosMesas().filter(x => x !== n && !estado.mesas[x]);
    if (!livres.length) { toast('Não há mesa livre para transferir.'); return; }
    abrirModal('Transferir Mesa ' + n + ' para…',
      livres.map(x => `<button class="btn claro bloco" data-destino="${x}" style="margin-bottom:8px">Mesa ${x} (livre)</button>`).join(''));
    document.querySelectorAll('[data-destino]').forEach(btn => btn.onclick = () => {
      const destino = Number(btn.dataset.destino);
      estado.mesas[destino] = estado.mesas[n];
      delete estado.mesas[n];
      mesaAbertaDetalhe = destino; salvar(); fecharModal(); renderMesas();
      toast('Conta transferida para a Mesa ' + destino + '.');
    });
  };
}
function ligarGradeMesa(n) {
  ligarControlesGrade('gradeMesa', 'mesa', () => estado.mesas[n].itens,
    () => { salvar(); renderMesas(); });
}

/* ---------------- Fechamento / pagamentos ---------------- */
function abrirFechamento(opcoes) {
  let desconto = 0;
  let pagamentos = [];
  let metodoSel = 'pix';
  let pessoas = 1;

  function conta() {
    return L.calcularConta(opcoes.itens, { taxaServicoPercentual: opcoes.taxaServicoPercentual || 0, desconto });
  }
  function desenhar() {
    const c = conta();
    const saldo = L.saldoRestante(c.total, pagamentos);
    const partes = L.dividirIgual(c.total, pessoas);
    const valorSugerido = saldo > 0 ? saldo : 0;
    abrirModal(opcoes.titulo, `
      ${opcoes.itens.map(i => `<div class="totalLinha"><span>${i.quantidade}x ${esc(i.nome)} (${L.rotuloTipoItem(i, true)})</span><span>${reais(L.totalItem(i))}</span></div>`).join('')}
      <div class="totalLinha"><span>Subtotal</span><span>${reais(c.subtotal)}</span></div>
      ${c.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço</span><span>${reais(c.taxaServico)}</span></div>` : ''}
      <div class="campo" style="margin-top:8px"><label>Desconto (R$)</label>
        <input id="descontoFech" inputmode="decimal" value="${desconto ? (desconto / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></div>
      <div class="totalLinha final"><span>Total a pagar</span><span>${reais(c.total)}</span></div>

      <h3 style="margin:16px 0 4px;color:#ffc400">Dividir a conta</h3>
      <div class="linha-flex">
        <div class="qtd">
          <button id="pessoasMenos" aria-label="Menos pessoas">−</button>
          <span class="num">${pessoas}</span>
          <button id="pessoasMais" aria-label="Mais pessoas">+</button>
        </div>
        <span class="cresce">${pessoas > 1
          ? partes.map((p, i) => `Pessoa ${i + 1}: <strong>${reais(p)}</strong>`).join(' · ')
          : '<span class="muted">Uma pessoa paga tudo. Aumente para dividir igualmente.</span>'}</span>
      </div>
      ${pessoas > 1 && saldo > 0 ? `<button class="btn claro bloco" id="lancarParte" style="margin-top:8px">Lançar 1 parte (${reais(partes[Math.min(pagamentos.length, partes.length - 1)])}) no método escolhido abaixo</button>` : ''}

      <h3 style="margin:16px 0 4px;color:#ffc400">Pagamento</h3>
      <div class="metodos">
        ${L.METODOS.map(m => `<button data-metodo="${m.id}" class="${metodoSel === m.id ? 'sel' : ''}">${m.id === 'pix' ? '💠' : m.id === 'dinheiro' ? '💵' : '💳'} ${m.nome}</button>`).join('')}
      </div>
      <div class="grade2">
        <div class="campo"><label>Valor deste pagamento (R$)</label>
          <input id="valorPag" inputmode="decimal" value="${valorSugerido ? (valorSugerido / 100).toFixed(2).replace('.', ',') : ''}"></div>
        <div class="campo" id="campoRecebido" ${metodoSel === 'dinheiro' ? '' : 'hidden'}><label>Dinheiro recebido (R$) — troco</label>
          <input id="recebidoPag" inputmode="decimal" placeholder="Ex.: 100,00"></div>
      </div>
      <div id="trocoInfo" class="muted"></div>
      ${metodoSel === 'pix' && estado.config.chavePix && saldo > 0 ? `
      <div class="pixBox">
        <strong>💠 Pix para o cliente pagar: <span id="pixValorInfo">${reais(valorSugerido)}</span></strong>
        <canvas id="qrPixFech" width="190" height="190"></canvas>
        <div class="muted">Chave: ${esc(estado.config.chavePix)}</div>
        <button class="btn claro bloco" id="copiarPixFech" style="margin-top:8px">📋 Copiar Pix copia-e-cola</button>
      </div>` : ''}
      <button class="btn bloco" id="adicionarPag" ${saldo > 0 ? '' : 'disabled'}>➕ Adicionar pagamento</button>

      ${pagamentos.length ? '<h3 style="margin:16px 0 4px;color:#ffc400">Pagamentos lançados</h3>' +
        pagamentos.map((p, i) => `<div class="pagLinha"><span>${esc(L.METODOS.find(m => m.id === p.metodo).nome)}</span>
          <span><strong>${reais(p.valor)}</strong> <button class="btn perigo" data-remover-pag="${i}" style="min-height:38px;padding:6px 12px">Remover</button></span></div>`).join('') : ''}
      <div class="totalLinha final"><span>${saldo > 0 ? 'Falta pagar' : saldo < 0 ? 'Passou do total' : 'Conta quitada ✓'}</span>
        <span class="${saldo === 0 ? 'verde' : 'vermelho'}">${reais(Math.abs(saldo))}</span></div>
      <button class="btn verdeBtn bloco" id="confirmarFechamento" ${saldo === 0 && c.total > 0 ? '' : 'disabled'} style="margin-top:10px">✅ Confirmar venda</button>
    `);

    document.getElementById('descontoFech').onchange = e => { desconto = L.paraCentavos(e.target.value); desenhar(); };
    document.getElementById('pessoasMenos').onclick = () => { pessoas = Math.max(1, pessoas - 1); desenhar(); };
    document.getElementById('pessoasMais').onclick = () => { pessoas = Math.min(50, pessoas + 1); desenhar(); };
    document.querySelectorAll('[data-metodo]').forEach(btn => btn.onclick = () => { metodoSel = btn.dataset.metodo; desenhar(); });
    const lancarParte = document.getElementById('lancarParte');
    if (lancarParte) lancarParte.onclick = () => {
      const parte = partes[Math.min(pagamentos.length, partes.length - 1)];
      pagamentos.push({ metodo: metodoSel, valor: Math.min(parte, saldo) });
      desenhar();
    };
    const recebido = document.getElementById('recebidoPag');
    const valorPag = document.getElementById('valorPag');
    function atualizarTroco() {
      const info = document.getElementById('trocoInfo');
      if (metodoSel !== 'dinheiro' || !recebido.value) { info.textContent = ''; return; }
      const troco = L.troco(L.paraCentavos(recebido.value), L.paraCentavos(valorPag.value));
      info.innerHTML = 'Troco: <strong class="verde">' + reais(troco) + '</strong>';
    }
    if (recebido) { recebido.oninput = atualizarTroco; valorPag.oninput = atualizarTroco; }
    const payloadPixAtual = () => L.payloadPix({
      chave: estado.config.chavePix, nome: estado.config.nomeEmpresa, cidade: estado.config.cidadePix,
      valorCentavos: L.paraCentavos(valorPag.value) || valorSugerido,
      txid: 'IMPERIO' + Date.now().toString(36).toUpperCase().slice(-10),
    });
    const desenharQrPix = () => {
      const canvas = document.getElementById('qrPixFech');
      if (!canvas || !window.QRCode) return;
      const info = document.getElementById('pixValorInfo');
      if (info) info.textContent = reais(L.paraCentavos(valorPag.value) || valorSugerido);
      window.QRCode.toCanvas(canvas, payloadPixAtual(), { width: 190, margin: 1 }, () => {});
    };
    desenharQrPix();
    valorPag.addEventListener('input', desenharQrPix);
    const copiarPix = document.getElementById('copiarPixFech');
    if (copiarPix) copiarPix.onclick = async () => {
      try { await navigator.clipboard.writeText(payloadPixAtual()); toast('📋 Pix copia-e-cola copiado.'); }
      catch (e) { toast('Não consegui copiar automaticamente.'); }
    };
    document.getElementById('adicionarPag').onclick = () => {
      const valor = L.paraCentavos(valorPag.value);
      if (valor <= 0) { toast('Informe o valor do pagamento.'); return; }
      if (valor > saldo) { toast('Valor maior que o saldo de ' + reais(saldo) + '.'); return; }
      const pagamento = { metodo: metodoSel, valor };
      if (metodoSel === 'dinheiro' && recebido.value) {
        pagamento.recebido = L.paraCentavos(recebido.value);
        pagamento.troco = L.troco(pagamento.recebido, valor);
      }
      pagamentos.push(pagamento);
      desenhar();
    };
    document.querySelectorAll('[data-remover-pag]').forEach(btn => btn.onclick = () => {
      pagamentos.splice(Number(btn.dataset.removerPag), 1); desenhar();
    });
    document.getElementById('confirmarFechamento').onclick = () => concluirVenda(opcoes, conta(), pagamentos, pessoas);
  }
  desenhar();
}

function concluirVenda(opcoes, conta, pagamentos, pessoas) {
  if (estado.config.controlarEstoque) {
    const faltas = L.estoqueInsuficiente(estado.produtos, opcoes.itens);
    if (faltas.length) {
      const nomes = faltas.map(f => `${f.nome} (estoque ${L.formatarNumero(f.estoque)}, precisa ${L.formatarNumero(f.precisa)})`).join('; ');
      if (!confirm('Estoque insuficiente: ' + nomes + '.\n\nFinalizar mesmo assim, deixando o estoque negativo?')) return;
    }
    estado.produtos = L.movimentarEstoque(estado.produtos, opcoes.itens, -1);
  }
  const venda = {
    id: uid(), origem: opcoes.origem, mesa: opcoes.mesa || null, balcao: opcoes.balcao || null,
    cliente: opcoes.cliente || '', observacao: opcoes.observacao || '',
    itens: JSON.parse(JSON.stringify(opcoes.itens)),
    subtotal: conta.subtotal, taxaServico: conta.taxaServico,
    desconto: conta.desconto, total: conta.total,
    pagamentos: JSON.parse(JSON.stringify(pagamentos)),
    divisaoPessoas: pessoas > 1 ? pessoas : null,
    fechadaEm: new Date().toISOString(), cancelada: false,
  };
  estado.vendas.unshift(venda);
  if (opcoes.aoConcluir) opcoes.aoConcluir();
  salvar();
  renderizarTudo();
  mostrarConfirmacaoVenda(venda);
  toast('✅ Venda registrada: ' + reais(venda.total));
}

/* ---------------- Confirmação da venda + cupom 80mm (opcional) ---------------- */
function nomeMetodo(id) {
  const m = L.METODOS.find(x => x.id === id);
  return m ? m.nome : id;
}
function resumoPagamentos(venda) {
  return venda.pagamentos.map(pg => nomeMetodo(pg.metodo) + ' ' + reais(pg.valor)).join(' + ');
}

/* Confirmação curta após a venda: nada de cupom automático.
   Imprimir cupom (80mm) é opcional, pelo botão. */
function mostrarConfirmacaoVenda(venda) {
  abrirModal('✅ Venda registrada', `
    <div class="confirmacaoVenda">
      <div class="confirmacaoTotal">${reais(venda.total)}</div>
      <p class="muted">${venda.origem === 'mesa' ? 'Mesa ' + venda.mesa : 'Balcão' + (venda.balcao ? ' ' + venda.balcao : '')}${venda.cliente ? ' · ' + esc(venda.cliente) : ''}
        · ${venda.itens.reduce((soma, i) => soma + i.quantidade, 0)} item(ns)<br>${esc(resumoPagamentos(venda))}</p>
    </div>
    <button class="btn verdeBtn bloco" id="confirmacaoNova">🛎️ Nova venda</button>
    <button class="btn claro bloco" id="confirmacaoCupom" style="margin-top:8px">🖨️ Imprimir cupom (80mm)</button>`);
  document.getElementById('confirmacaoNova').onclick = fecharModal;
  document.getElementById('confirmacaoCupom').onclick = () => imprimirCupom(venda);
}

/* Cupom para impressora térmica de 80mm: estreito, monoespaçado,
   colunas alinhadas, sem fundo escuro. Só imprime quando pedem. */
function htmlCupom(venda) {
  const c = estado.config;
  const linha = (esq, dir) => `<tr><td>${esq}</td><td class="dir">${dir}</td></tr>`;
  return `<div class="cupom80">
    <div class="centro">
      ${c.logo ? `<img src="${c.logo}" alt="">` : ''}
      <div class="cupomNome">${esc(c.nomeEmpresa)}</div>
      <div>Distribuidora e Depósito de Bebidas</div>
      ${c.endereco ? `<div>${esc(c.endereco)}</div>` : ''}
      ${c.telefone ? `<div>${esc(c.telefone)}</div>` : ''}
      <div>${new Date(venda.fechadaEm).toLocaleString('pt-BR')}</div>
      <div><strong>${venda.origem === 'mesa' ? 'MESA ' + venda.mesa : 'BALCÃO' + (venda.balcao ? ' ' + venda.balcao : '')}</strong>${venda.cliente ? ' · ' + esc(venda.cliente) : ''}</div>
    </div>
    <hr>
    <table>
      <tr><th class="esq">Item</th><th class="dir">Valor</th></tr>
      ${venda.itens.map(i => linha(
        `${i.quantidade}x ${esc(i.nome)}<br><span class="cupomDetalhe">${L.rotuloTipoItem(i, true)} · ${reais(i.precoUnitario)}</span>`,
        reais(L.totalItem(i)))).join('')}
    </table>
    <hr>
    <table>
      ${linha('Subtotal', reais(venda.subtotal))}
      ${venda.taxaServico ? linha('Taxa de serviço', reais(venda.taxaServico)) : ''}
      ${venda.desconto ? linha('Desconto', '-' + reais(venda.desconto)) : ''}
      <tr class="cupomTotal"><td>TOTAL</td><td class="dir">${reais(venda.total)}</td></tr>
      ${venda.divisaoPessoas ? linha('Dividido por ' + venda.divisaoPessoas + ' pessoas',
        L.dividirIgual(venda.total, venda.divisaoPessoas).map(reais).join(' / ')) : ''}
    </table>
    <hr>
    <table>
      ${venda.pagamentos.map(pg => linha(esc(nomeMetodo(pg.metodo)), reais(pg.valor)) +
        (pg.troco ? linha('<span class="cupomDetalhe">recebido ' + reais(pg.recebido) + '</span>',
          '<span class="cupomDetalhe">troco ' + reais(pg.troco) + '</span>') : '')).join('')}
    </table>
    ${c.chavePix && venda.pagamentos.some(pg => pg.metodo === 'pix')
      ? `<hr><div class="centro">Chave Pix<br><strong>${esc(c.chavePix)}</strong></div>` : ''}
    ${venda.observacao ? `<hr><div>Obs.: ${esc(venda.observacao)}</div>` : ''}
    ${venda.cancelada ? '<hr><div class="centro"><strong>*** VENDA CANCELADA ***</strong></div>' : ''}
    <hr>
    <div class="centro">Obrigado pela preferência!</div>
  </div>`;
}

function imprimirCupom(venda) {
  const area = document.getElementById('impressaoArea');
  area.innerHTML = htmlCupom(venda);
  area.hidden = false;
  document.body.classList.add('imprimindo-cupom');
  const limpar = () => { document.body.classList.remove('imprimindo-cupom'); area.hidden = true; };
  window.addEventListener('afterprint', limpar, { once: true });
  setTimeout(() => { window.print(); setTimeout(limpar, 600); }, 60);
}

/* Detalhe de uma venda (a partir do relatório): ver itens/pagamentos,
   imprimir cupom 80mm se quiser, ou cancelar devolvendo o estoque. */
function mostrarDetalheVenda(venda) {
  if (!venda) return;
  abrirModal((venda.origem === 'mesa' ? '🍻 Mesa ' + venda.mesa : '🛎️ Balcão' + (venda.balcao ? ' ' + venda.balcao : '')) + ' · ' + reais(venda.total), `
    <p class="muted">${new Date(venda.fechadaEm).toLocaleString('pt-BR')}${venda.cliente ? ' · ' + esc(venda.cliente) : ''}
      ${venda.cancelada ? ' · <span class="selo cancelada">cancelada</span>' : ''}</p>
    ${venda.itens.map(i => `<div class="totalLinha"><span>${i.quantidade}x ${esc(i.nome)} (${L.rotuloTipoItem(i, true)})</span><span>${reais(L.totalItem(i))}</span></div>`).join('')}
    <div class="totalLinha"><span>Subtotal</span><span>${reais(venda.subtotal)}</span></div>
    ${venda.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço</span><span>${reais(venda.taxaServico)}</span></div>` : ''}
    ${venda.desconto ? `<div class="totalLinha"><span>Desconto</span><span>-${reais(venda.desconto)}</span></div>` : ''}
    <div class="totalLinha final"><span>Total</span><span>${reais(venda.total)}</span></div>
    ${venda.pagamentos.map(pg => `<div class="totalLinha"><span>${esc(nomeMetodo(pg.metodo))}${pg.troco ? ` (recebido ${reais(pg.recebido)}, troco ${reais(pg.troco)})` : ''}</span><span>${reais(pg.valor)}</span></div>`).join('')}
    ${venda.observacao ? `<p class="muted">Obs.: ${esc(venda.observacao)}</p>` : ''}
    <button class="btn claro bloco" id="detalheCupom" style="margin-top:12px">🖨️ Imprimir cupom (80mm)</button>
    ${venda.cancelada ? '' : '<button class="btn perigo bloco" id="detalheCancelar" style="margin-top:8px">Cancelar venda (estoque volta)</button>'}
    <button class="btn verdeBtn bloco" id="detalheFechar" style="margin-top:8px">Fechar</button>`);
  document.getElementById('detalheCupom').onclick = () => imprimirCupom(venda);
  document.getElementById('detalheFechar').onclick = fecharModal;
  const cancelar = document.getElementById('detalheCancelar');
  if (cancelar) cancelar.onclick = async () => {
    if (await confirmar('Cancelar venda', `Cancelar a venda de ${reais(venda.total)}? O estoque volta e ela sai dos totais do relatório.`, 'Cancelar venda')) {
      venda.cancelada = true;
      venda.canceladaEm = new Date().toISOString();
      if (estado.config.controlarEstoque) estado.produtos = L.movimentarEstoque(estado.produtos, venda.itens, +1);
      salvar(); fecharModal(); renderizarTudo(); toast('Venda cancelada e estoque restaurado.');
    }
  };
}

/* ---------------- Produtos ---------------- */
function renderProdutos() {
  const el = document.getElementById('tela-produtos');
  const lista = ordenarProdutos(filtrarProdutos(estado.produtos, buscaProdutos, categoriaProdutos));
  const baixos = estado.config.controlarEstoque
    ? estado.produtos.filter(p => p.ativo !== false && ((p.estoque || 0) <= 0 || L.estoqueBaixoProduto(p))) : [];
  const grupos = [];
  for (const p of lista) {
    const cat = p.categoria || 'Sem categoria';
    let grupo = grupos.find(g => g.categoria === cat);
    if (!grupo) { grupo = { categoria: cat, itens: [] }; grupos.push(grupo); }
    grupo.itens.push(p);
  }
  el.innerHTML = `
    <div class="cartao">
      <div class="linha-flex"><h2 class="cresce">📦 Produtos</h2>
        <button class="btn primario" id="novoProduto">➕ Novo produto</button></div>
      <div class="faixaResumo">
        <span class="resumoPill">${estado.produtos.filter(p => p.ativo !== false).length} produto(s) ativo(s)</span>
        ${baixos.length ? `<span class="resumoPill laranja">⚠️ ${baixos.length} com estoque baixo ou zerado</span>` : ''}
      </div>
      <p class="muted">Preços e estoque iniciais: ajuste do seu jeito, edite ou apague o que não vende.</p>
      <div class="ferramentasProdutos">
        <input class="busca" id="buscaProdutos" type="search" placeholder="🔎 Buscar produto, categoria ou código…" value="${esc(buscaProdutos)}">
        <div id="chipsProdutos">${htmlChipsCategorias(categoriaProdutos, 'produtos')}</div>
      </div>
      <div id="listaProdutos">
      ${grupos.length ? grupos.map(g => `
        <h3 class="grupoCategoria">${esc(g.categoria)} <span class="muted">(${g.itens.length})</span></h3>
        ${g.itens.map(p => `
        <div class="vendaLinha">
          ${htmlFotoProduto(p, 'fotoMini')}
          <div class="cresce"><strong>${esc(p.nome)}</strong> ${p.ativo === false ? '<span class="selo cancelada">inativo</span>' : ''}
            <br><span class="muted">${L.ehDestilado(p)
              ? `Dose ${reais(p.precoDose)} · Garrafa ${reais(p.precoGarrafa || p.precoUnidade)} · ${p.dosesPorGarrafa || 1} doses/garrafa`
              : `Un. ${reais(p.precoUnidade)}${p.precoCaixa ? ` · Caixa ${reais(p.precoCaixa)} (${p.unidadesPorCaixa} un)` : ''}`}</span>
            ${estado.config.controlarEstoque ? `<br><span class="${(p.estoque || 0) <= 0 ? 'vermelho' : estoqueBaixo(p) ? 'laranja' : 'muted'}">${(p.estoque || 0) <= 0 ? '⚠️ Sem estoque' : estoqueBaixo(p) ? '⚠️ Estoque baixo' : 'Estoque'}: ${L.formatarEstoque(p)}</span>` : ''}</div>
          ${estado.config.controlarEstoque ? `<div class="qtd qtdEstoque" title="Ajustar estoque">
            <button data-estoque-delta="-1" data-id="${p.id}" aria-label="Tirar 1 do estoque">−</button>
            <button data-estoque-delta="1" data-id="${p.id}" aria-label="Pôr 1 no estoque">+</button>
          </div>` : ''}
          <button class="btn claro" data-editar="${p.id}">Editar</button>
        </div>`).join('')}`).join('')
      : '<p class="muted">Nenhum produto encontrado. Toque em ➕ Novo produto para cadastrar.</p>'}
      </div>
    </div>`;
  const busca = document.getElementById('buscaProdutos');
  busca.oninput = () => { buscaProdutos = busca.value; renderProdutos(); const b = document.getElementById('buscaProdutos'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); };
  document.getElementById('novoProduto').onclick = () => formularioProduto(null);
  el.querySelectorAll('#chipsProdutos [data-chip]').forEach(btn =>
    btn.onclick = () => { categoriaProdutos = btn.dataset.categoria; renderProdutos(); });
  el.querySelectorAll('[data-editar]').forEach(btn => btn.onclick = () => {
    formularioProduto(estado.produtos.find(p => p.id === btn.dataset.editar));
  });
  el.querySelectorAll('[data-estoque-delta]').forEach(btn => btn.onclick = () => {
    const produto = estado.produtos.find(p => p.id === btn.dataset.id);
    if (!produto) return;
    produto.estoque = Math.round(((produto.estoque || 0) + Number(btn.dataset.estoqueDelta)) * 10000) / 10000;
    salvar(); renderProdutos();
  });
}

function campoValor(rotulo, id, centavos) {
  return `<div class="campo"><label>${rotulo}</label>
    <input id="${id}" inputmode="decimal" value="${centavos ? (centavos / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></div>`;
}

function formularioProduto(produto) {
  const p = produto || { nome: '', categoria: '', precoUnidade: 0, precoCaixa: 0, precoDose: 0, precoGarrafa: 0, dosesPorGarrafa: 20, unidadesPorCaixa: 12, estoque: 0, codigoBarras: '', ativo: true, foto: '' };
  let fotoAtual = L.fotoValida(p.foto) ? p.foto : '';
  let fotoRemovida = !!p.fotoRemovida;
  abrirModal(produto ? 'Editar produto' : 'Novo produto', `
    <div class="campo"><label>Foto do produto</label>
      <div class="fotoFormLinha">
        <span id="prodFotoPreview">${htmlFotoProduto({ nome: p.nome || '?', foto: fotoAtual }, 'fotoForm')}</span>
        <div class="cresce">
          <input type="file" id="prodFotoArquivo" accept="image/*">
          <p class="muted" style="margin:6px 0">Tire uma foto ou escolha da galeria. Ela é reduzida automaticamente.</p>
          <button class="btn perigo" id="prodFotoRemover" ${fotoAtual ? '' : 'hidden'}>Remover foto</button>
        </div>
      </div>
      <input id="prodFotoUrl" placeholder="…ou cole o endereço (URL) de uma imagem" value="${fotoAtual && /^https?:\/\//i.test(fotoAtual) ? esc(fotoAtual) : ''}" style="margin-top:8px">
    </div>
    <div class="campo"><label>Nome *</label><input id="prodNome" value="${esc(p.nome)}" placeholder="Ex.: Cerveja lata 350ml"></div>
    <div class="campo"><label>Categoria</label><input id="prodCategoria" value="${esc(p.categoria || '')}" placeholder="Ex.: Cervejas ou Destilados e vinhos" list="categoriasProduto">
      <datalist id="categoriasProduto">${L.CATEGORIAS_ORDEM.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
    <div class="grade2" id="camposUnidadeCaixa">
      ${campoValor('Preço da unidade (R$)', 'prodPrecoUnidade', p.precoUnidade)}
      ${campoValor('Preço da caixa (R$) — 0 se não vende caixa', 'prodPrecoCaixa', p.precoCaixa)}
      <div class="campo"><label>Unidades por caixa</label><input id="prodUnidadesCaixa" type="number" min="1" value="${p.unidadesPorCaixa || 1}"></div>
    </div>
    <div class="grade2" id="camposDoseGarrafa">
      ${campoValor('Preço da dose (R$)', 'prodPrecoDose', p.precoDose)}
      ${campoValor('Preço da garrafa (R$)', 'prodPrecoGarrafa', p.precoGarrafa || p.precoUnidade)}
      <div class="campo"><label>Doses por garrafa</label><input id="prodDosesGarrafa" type="number" min="1" step="1" value="${p.dosesPorGarrafa || 20}"></div>
    </div>
    <div class="campo"><label id="prodEstoqueRotulo">Estoque (unidades)</label>
      <input id="prodEstoque" type="number" step="any" value="${p.estoque || 0}">
      <p class="muted" id="prodEstoqueAjuda" style="margin:4px 0 0"></p></div>
    <div class="campo"><label>Código de barras (opcional)</label><input id="prodCodigo" value="${esc(p.codigoBarras || '')}"></div>
    <label class="check"><input type="checkbox" id="prodAtivo" ${p.ativo !== false ? 'checked' : ''}> Produto ativo (aparece no balcão e nas mesas)</label>
    <button class="btn verdeBtn bloco" id="salvarProduto">💾 Salvar produto</button>
    ${produto ? '<button class="btn perigo bloco" id="excluirProduto" style="margin-top:8px">🗑️ Excluir produto</button>' : ''}
  `);
  const atualizarCamposProduto = () => {
    const destilado = L.ehDestilado(document.getElementById('prodCategoria').value);
    document.getElementById('camposUnidadeCaixa').hidden = destilado;
    document.getElementById('camposDoseGarrafa').hidden = !destilado;
    document.getElementById('prodEstoqueRotulo').textContent = destilado ? 'Estoque (garrafas)' : 'Estoque (unidades)';
    document.getElementById('prodEstoqueAjuda').textContent = destilado
      ? 'Pode usar fração: 3,5 = 3 garrafas e meia. Vender dose baixa uma fração da garrafa.'
      : '';
  };
  document.getElementById('prodCategoria').oninput = atualizarCamposProduto;
  atualizarCamposProduto();
  const preview = () => {
    document.getElementById('prodFotoPreview').innerHTML =
      htmlFotoProduto({ nome: document.getElementById('prodNome').value || '?', foto: fotoAtual }, 'fotoForm');
    document.getElementById('prodFotoRemover').hidden = !fotoAtual;
  };
  document.getElementById('prodFotoArquivo').onchange = e => {
    const arquivo = e.target.files && e.target.files[0];
    if (!arquivo) return;
    const img = new Image();
    img.onload = () => {
      const max = 512;
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * escala));
      canvas.height = Math.max(1, Math.round(img.height * escala));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      fotoAtual = canvas.toDataURL('image/jpeg', 0.82);
      fotoRemovida = false;
      document.getElementById('prodFotoUrl').value = '';
      URL.revokeObjectURL(img.src);
      preview();
      toast('🖼️ Foto pronta. Toque em Salvar produto.');
    };
    img.onerror = () => toast('Não consegui ler essa imagem.');
    img.src = URL.createObjectURL(arquivo);
  };
  document.getElementById('prodFotoUrl').oninput = e => {
    const url = e.target.value.trim();
    if (!url) { if (!fotoAtual.startsWith('data:')) { fotoAtual = ''; preview(); } return; }
    if (L.fotoValida(url) && /^https?:\/\//i.test(url)) { fotoAtual = url; fotoRemovida = false; preview(); }
  };
  document.getElementById('prodFotoRemover').onclick = () => {
    fotoAtual = ''; fotoRemovida = true;
    document.getElementById('prodFotoUrl').value = '';
    preview();
  };
  document.getElementById('salvarProduto').onclick = () => {
    const nome = document.getElementById('prodNome').value.trim();
    if (!nome) { toast('Informe o nome do produto.'); return; }
    const urlDigitada = document.getElementById('prodFotoUrl').value.trim();
    if (urlDigitada && !L.fotoValida(urlDigitada)) { toast('Esse endereço de imagem não parece válido. Use um link http(s) de foto ou envie da galeria.'); return; }
    const categoria = document.getElementById('prodCategoria').value.trim();
    const destilado = L.ehDestilado(categoria);
    const precoGarrafa = L.paraCentavos(document.getElementById('prodPrecoGarrafa').value);
    const dados = {
      nome,
      categoria,
      precoUnidade: destilado ? precoGarrafa : L.paraCentavos(document.getElementById('prodPrecoUnidade').value),
      precoCaixa: destilado ? 0 : L.paraCentavos(document.getElementById('prodPrecoCaixa').value),
      precoDose: destilado ? L.paraCentavos(document.getElementById('prodPrecoDose').value) : 0,
      precoGarrafa: destilado ? precoGarrafa : 0,
      dosesPorGarrafa: destilado ? Math.max(1, parseInt(document.getElementById('prodDosesGarrafa').value, 10) || 1) : 0,
      unidadesPorCaixa: Math.max(1, parseInt(document.getElementById('prodUnidadesCaixa').value, 10) || 1),
      estoque: Math.round((parseFloat(String(document.getElementById('prodEstoque').value).replace(',', '.')) || 0) * 10000) / 10000,
      codigoBarras: document.getElementById('prodCodigo').value.trim(),
      ativo: document.getElementById('prodAtivo').checked,
      exemplo: false,
      foto: fotoAtual,
      fotoRemovida: fotoAtual ? false : fotoRemovida,
    };
    if (produto) Object.assign(produto, dados);
    else estado.produtos.push({ id: uid(), ...dados });
    salvar(); fecharModal(); renderizarTudo(); toast('Produto salvo.');
  };
  const excluir = document.getElementById('excluirProduto');
  if (excluir) excluir.onclick = async () => {
    if (await confirmar('Excluir produto', `Excluir “${p.nome}” de vez?`, 'Excluir')) {
      estado.produtos = estado.produtos.filter(x => x.id !== p.id);
      salvar(); fecharModal(); renderizarTudo(); toast('Produto excluído.');
    }
  };
}

/* ---------------- Relatório de vendas por dia ---------------- */
let relatorioData = null; // 'AAAA-MM-DD' escolhido; null = hoje
function dataRelatorio() { return relatorioData || hojeISO(); }
function deslocarDia(dataISO, dias) {
  const [ano, mes, dia] = dataISO.split('-').map(Number);
  const d = new Date(ano, mes - 1, dia + dias);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function rotuloDia(dataISO) {
  if (dataISO === hojeISO()) return 'Hoje';
  if (dataISO === deslocarDia(hojeISO(), -1)) return 'Ontem';
  const [ano, mes, dia] = dataISO.split('-').map(Number);
  return new Date(ano, mes - 1, dia).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}
function barraPercentual(valor, maior) {
  const pct = maior > 0 ? Math.max(2, Math.round(valor / maior * 100)) : 0;
  return `<div class="barraFundo"><div class="barraPreenchida" style="width:${pct}%"></div></div>`;
}

function htmlRelatorioImpressao(rel) {
  const c = estado.config;
  const linha = (esq, dir) => `<tr><td>${esq}</td><td class="dir">${dir}</td></tr>`;
  return `<div class="relatorioPrint">
    <div class="centro">
      ${c.logo ? `<img src="${c.logo}" alt="">` : ''}
      <div class="relPrintNome">${esc(c.nomeEmpresa)}</div>
      <div>Relatório de vendas — ${esc(rotuloDia(rel.data))} (${rel.data.split('-').reverse().join('/')})</div>
    </div>
    <hr>
    <table>
      ${linha('<strong>Total vendido</strong>', '<strong>' + reais(rel.total) + '</strong>')}
      ${linha('Número de vendas', rel.quantidade)}
      ${linha('Ticket médio', reais(rel.ticketMedio))}
      ${linha('Balcão', reais(rel.porOrigem.balcao.total) + ' (' + rel.porOrigem.balcao.quantidade + ')')}
      ${linha('Mesas', reais(rel.porOrigem.mesa.total) + ' (' + rel.porOrigem.mesa.quantidade + ')')}
      ${rel.canceladas.quantidade ? linha('Canceladas (fora do total)', rel.canceladas.quantidade + ' · ' + reais(rel.canceladas.total)) : ''}
    </table>
    <hr><strong>Formas de pagamento</strong>
    <table>${L.METODOS.map(m => linha(m.nome, reais(rel.porMetodo[m.id] || 0))).join('')}</table>
    ${rel.maisVendidos.length ? `<hr><strong>Mais vendidos</strong>
    <table>${rel.maisVendidos.slice(0, 15).map(p => linha(esc(p.nome) + ' · ' + esc(p.detalhe), reais(p.valor))).join('')}</table>` : ''}
    ${rel.vendas.length ? `<hr><strong>Vendas do dia</strong>
    <table>${rel.vendas.slice().reverse().map(v => linha(
      horaDe(v.fechadaEm) + ' · ' + (v.origem === 'mesa' ? 'Mesa ' + v.mesa : 'Balcão') + (v.cliente ? ' · ' + esc(v.cliente) : ''),
      reais(v.total))).join('')}</table>` : ''}
  </div>`;
}

async function limparVendasComConfirmacao() {
  const total = estado.vendas.length;
  if (!total) { toast('🧹 Já está sem vendas no histórico.'); return; }
  const ok = await confirmar('Limpar todas as vendas',
    'Apagar as ' + total + ' venda(s) do histórico e zerar o relatório? O estoque baixado por elas volta. Produtos, mesas/comandas abertas e configurações ficam. Não dá para desfazer.',
    'Limpar vendas');
  if (!ok) return;
  const resultado = L.limparVendas(estado);
  estado = resultado.estado;
  snapshotSalvo = null;
  salvar();
  renderizarTudo();
  toast('🧹 ' + resultado.removidas + ' venda(s) apagada(s). Relatório zerado e estoque devolvido.');
}

function renderCaixa() {
  const el = document.getElementById('tela-caixa');
  const data = dataRelatorio();
  const rel = L.relatorioDia(estado.vendas, data);
  const maiorMetodo = Math.max(0, ...L.METODOS.map(m => rel.porMetodo[m.id] || 0));
  const maiorProduto = Math.max(0, ...rel.maisVendidos.map(p => p.valor));
  const maiorHora = Math.max(0, ...rel.porHora.map(h => h.total));
  const comp = rel.diaAnterior;
  const compTexto = comp.total === 0 && rel.total === 0 ? 'Sem vendas hoje nem ontem.'
    : comp.percentual === null ? 'Ontem não teve venda para comparar.'
    : `${comp.diferenca >= 0 ? '▲' : '▼'} ${reais(Math.abs(comp.diferenca))} (${comp.percentual >= 0 ? '+' : ''}${String(comp.percentual).replace('.', ',')}%) contra o dia anterior (${reais(comp.total)})`;
  el.innerHTML = `
    <div class="cartao">
      <h2>📊 Relatório de vendas por dia</h2>
      <div class="relatorioNavegacao">
        <button class="btn claro" id="relDiaAnterior" aria-label="Dia anterior">‹</button>
        <button class="btn ${data === hojeISO() ? 'primario' : 'claro'} cresce" id="relHoje">Hoje</button>
        <button class="btn ${data === deslocarDia(hojeISO(), -1) ? 'primario' : 'claro'} cresce" id="relOntem">Ontem</button>
        <input type="date" id="relData" value="${data}" max="${hojeISO()}" aria-label="Escolher o dia">
        <button class="btn claro" id="relDiaSeguinte" aria-label="Dia seguinte" ${data >= hojeISO() ? 'disabled' : ''}>›</button>
      </div>
      <p class="muted" style="margin:8px 0 0">${esc(rotuloDia(data))} · ${data.split('-').reverse().join('/')}</p>
      <div class="kpis">
        <div class="kpi destaque"><small>Total vendido</small><strong>${reais(rel.total)}</strong></div>
        <div class="kpi"><small>Vendas</small><strong>${rel.quantidade}</strong></div>
        <div class="kpi"><small>Ticket médio</small><strong>${reais(rel.ticketMedio)}</strong></div>
      </div>
      <p class="${comp.diferenca >= 0 ? 'verde' : 'vermelho'}" style="font-weight:700;margin:4px 0 0">${esc(compTexto)}</p>
      ${rel.canceladas.quantidade ? `<p class="muted" style="margin:4px 0 0">${rel.canceladas.quantidade} venda(s) cancelada(s) fora dos totais (${reais(rel.canceladas.total)}).</p>` : ''}
      <div class="linha-flex" style="margin-top:12px">
        <button class="btn claro cresce" id="relExportarCsv">⬇️ Exportar CSV</button>
        <button class="btn claro cresce" id="relImprimir">🖨️ Imprimir relatório</button>
      </div>
      <button class="btn perigo bloco" id="relLimparVendas" style="margin-top:8px">🧹 Limpar vendas</button>
    </div>

    <div class="duasColunas relatorioColunas">
      <div class="cartao">
        <h3>💳 Formas de pagamento</h3>
        ${L.METODOS.map(m => `
          <div class="relLinha">
            <div class="linha-flex"><span class="cresce">${m.id === 'pix' ? '💠' : m.id === 'dinheiro' ? '💵' : '💳'} ${m.nome}</span>
            <strong>${reais(rel.porMetodo[m.id] || 0)}</strong></div>
            ${barraPercentual(rel.porMetodo[m.id] || 0, maiorMetodo)}
          </div>`).join('')}
        <h3 style="margin-top:16px">🛎️ Balcão × 🍻 Mesas</h3>
        <div class="totalLinha"><span>Balcão · ${rel.porOrigem.balcao.quantidade} venda(s)</span><strong>${reais(rel.porOrigem.balcao.total)}</strong></div>
        ${barraPercentual(rel.porOrigem.balcao.total, Math.max(rel.porOrigem.balcao.total, rel.porOrigem.mesa.total))}
        <div class="totalLinha" style="margin-top:8px"><span>Mesas · ${rel.porOrigem.mesa.quantidade} venda(s)</span><strong>${reais(rel.porOrigem.mesa.total)}</strong></div>
        ${barraPercentual(rel.porOrigem.mesa.total, Math.max(rel.porOrigem.balcao.total, rel.porOrigem.mesa.total))}
        ${rel.porHora.length ? `<h3 style="margin-top:16px">🕐 Vendas por hora</h3>
        ${rel.porHora.map(h => `
          <div class="relLinha">
            <div class="linha-flex"><span class="cresce">${String(h.hora).padStart(2, '0')}h · ${h.quantidade} venda(s)</span>
            <strong>${reais(h.total)}</strong></div>
            ${barraPercentual(h.total, maiorHora)}
          </div>`).join('')}` : ''}
      </div>

      <div class="cartao">
        <h3>🏆 Mais vendidos do dia</h3>
        ${rel.maisVendidos.length ? rel.maisVendidos.slice(0, 10).map((p, i) => `
          <div class="relLinha">
            <div class="linha-flex"><span class="cresce"><strong>${i + 1}.</strong> ${esc(p.nome)}<br>
              <span class="muted">${esc(p.detalhe)}</span></span>
            <strong>${reais(p.valor)}</strong></div>
            ${barraPercentual(p.valor, maiorProduto)}
          </div>`).join('')
        : '<p class="muted">Nenhuma venda neste dia ainda.</p>'}
      </div>
    </div>

    <div class="cartao">
      <h3>🧾 Vendas de ${esc(rotuloDia(data).toLowerCase())}</h3>
      ${rel.vendas.length ? rel.vendas.map(v => `
        <button class="vendaBotao" data-detalhe-venda="${v.id}">
          <span class="cresce"><strong>${v.origem === 'mesa' ? '🍻 Mesa ' + v.mesa : '🛎️ Balcão' + (v.balcao ? ' ' + v.balcao : '')}</strong>${v.cliente ? ' · ' + esc(v.cliente) : ''}
            <br><span class="muted">${horaDe(v.fechadaEm)} · ${v.itens.reduce((soma, i) => soma + i.quantidade, 0)} item(ns) · ${esc(resumoPagamentos(v))}</span></span>
          <strong>${reais(v.total)}</strong>
          <span class="muted">›</span>
        </button>`).join('')
      : '<p class="muted">Nenhuma venda neste dia. Faça a primeira no Balcão ou numa Mesa.</p>'}
      ${rel.canceladas.quantidade ? `<p class="muted" style="margin-top:10px">Canceladas neste dia: ${rel.canceladas.quantidade} (${reais(rel.canceladas.total)}), fora dos totais acima.</p>` : ''}
    </div>`;

  document.getElementById('relLimparVendas').onclick = limparVendasComConfirmacao;
  document.getElementById('relHoje').onclick = () => { relatorioData = hojeISO(); renderCaixa(); };
  document.getElementById('relOntem').onclick = () => { relatorioData = deslocarDia(hojeISO(), -1); renderCaixa(); };
  document.getElementById('relDiaAnterior').onclick = () => { relatorioData = deslocarDia(data, -1); renderCaixa(); };
  const seguinte = document.getElementById('relDiaSeguinte');
  if (seguinte) seguinte.onclick = () => { relatorioData = deslocarDia(data, 1); renderCaixa(); };
  document.getElementById('relData').onchange = e => {
    if (e.target.value) { relatorioData = e.target.value; renderCaixa(); }
  };
  document.getElementById('relExportarCsv').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + L.csvRelatorioDia(rel)], { type: 'text/csv;charset=utf-8' }));
    a.download = 'relatorio-vendas-' + data + '.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('⬇️ Relatório do dia exportado em CSV.');
  };
  document.getElementById('relImprimir').onclick = () => {
    const area = document.getElementById('impressaoArea');
    area.innerHTML = htmlRelatorioImpressao(rel);
    area.hidden = false;
    document.body.classList.add('imprimindo-relatorio');
    const limpar = () => { document.body.classList.remove('imprimindo-relatorio'); area.hidden = true; };
    window.addEventListener('afterprint', limpar, { once: true });
    setTimeout(() => { window.print(); setTimeout(limpar, 600); }, 60);
  };
  el.querySelectorAll('[data-detalhe-venda]').forEach(btn => btn.onclick = () => {
    mostrarDetalheVenda(estado.vendas.find(v => v.id === btn.dataset.detalheVenda));
  });
}

/* ---------------- Configurações ---------------- */
function renderConfig() {
  const el = document.getElementById('tela-config');
  const c = estado.config;
  el.innerHTML = `
    <div class="cartao"><h2>⚙️ Empresa</h2>
      <div class="campo"><label>Nome da empresa</label><input id="cfgNome" value="${esc(c.nomeEmpresa)}"></div>
      <div class="campo"><label>Logo da empresa</label>
        ${c.logo ? `<img src="${c.logo}" alt="Logo atual" style="max-height:90px;max-width:240px;object-fit:contain;background:#111;border:1px solid #4a4a4a;border-radius:10px;padding:6px">` : '<span class="muted">Sem logo ainda.</span>'}
        <input type="file" id="cfgLogo" accept="image/*" style="margin-top:8px">
        ${c.logo ? '<button class="btn perigo" id="removerLogo" style="margin-top:8px">Remover logo</button>' : ''}
      </div>
      <h3 style="margin-top:16px">📞 Contato e Pix</h3>
      <div class="grade2">
        <div class="campo"><label>Telefone / WhatsApp</label><input id="cfgTelefone" value="${esc(c.telefone)}" placeholder="(71) 99999-9999"></div>
        <div class="campo"><label>Endereço (opcional)</label><input id="cfgEndereco" value="${esc(c.endereco)}"></div>
        <div class="campo"><label>Chave Pix (QR no fechamento e no cupom)</label><input id="cfgPix" value="${esc(c.chavePix)}" placeholder="CPF, CNPJ, telefone ou e-mail"></div>
        <div class="campo"><label>Cidade (Pix)</label><input id="cfgCidade" value="${esc(c.cidadePix)}"></div>
      </div>
      <h3 style="margin-top:6px">🍻 Operação</h3>
      <div class="grade2">
        <div class="campo"><label>Quantidade de mesas</label><input id="cfgMesas" type="number" min="1" max="30" value="${c.quantidadeMesas}"></div>
        <div class="campo"><label>Espaços no balcão (comandas)</label><input id="cfgBalcoes" type="number" min="1" max="12" value="${c.quantidadeBalcoes || 4}"></div>
        <div class="campo"><label>Taxa de serviço nas mesas (%)</label><input id="cfgTaxa" type="number" min="0" step="0.5" value="${c.taxaServicoPercentual}"></div>
      </div>
      <label class="check"><input type="checkbox" id="cfgEstoque" ${c.controlarEstoque ? 'checked' : ''}> Controlar estoque (baixa automática na venda)</label>
      <button class="btn verdeBtn bloco" id="salvarConfig">💾 Salvar configurações</button>
    </div>

    <div class="cartao"><h3>☁️ Conta e sincronização (celular + computador)</h3>
      <p class="muted">Entrando com a <strong>mesma conta</strong> no celular e no computador, tudo sincroniza sozinho: vendas, mesas, comandas do balcão, produtos e configurações. Sem internet, continua salvando no aparelho e envia quando a internet voltar — nada se perde.</p>
      ${usuario ? `
        <p>Conectado como <strong>${esc(usuario.email || '')}</strong>.</p>
        <p class="muted">${syncStatus === 'sincronizado' && !pendenteSync ? '✅ Sincronizado' + (ultimaSyncEm ? ' às ' + horaDe(ultimaSyncEm) : '') + '.' :
          !navigator.onLine ? '📴 Sem internet: salvo neste aparelho, sincroniza quando voltar.' :
          '☁️ Salvando…'}</p>
        <div class="linha-flex">
          <button class="btn claro cresce" id="sincronizarAgora">🔄 Sincronizar agora</button>
          <button class="btn perigo cresce" id="sairConta">Sair da conta</button>
        </div>`
      : `
        <p class="muted">É a primeira vez? Toque em <strong>Criar conta</strong>, confirme o e-mail que chegar e depois entre. A conta é só deste sistema, separada do CRM.</p>
        <div class="campo"><label>E-mail</label><input id="loginEmail" type="email" autocomplete="username" placeholder="seu@email.com"></div>
        <div class="campo"><label>Senha</label><input id="loginSenha" type="password" autocomplete="current-password"></div>
        <button class="btn primario bloco" id="entrarConta">Entrar e sincronizar</button>
        <button class="btn verdeBtn bloco" id="criarConta" style="margin-top:8px">✉️ Criar conta</button>
        <button class="btn claro bloco" id="reenviarConfirmacao" style="margin-top:8px">Reenviar e-mail de confirmação</button>
        <p class="muted" id="avisoConta" style="margin-top:8px"></p>`}
    </div>

    <div class="cartao"><h3>💾 Backup de segurança</h3>
      <p class="muted">Baixe uma cópia de tudo (produtos, mesas, comandas do balcão, vendas e configurações) ou restaure de um arquivo de backup. Antes de aplicar dados vindos da nuvem, o sistema guarda sozinho a versão anterior neste aparelho.</p>
      <div class="linha-flex">
        <button class="btn claro cresce" id="baixarBackup">⬇️ Baixar backup</button>
        <label class="btn claro cresce" style="text-align:center">⬆️ Restaurar backup
          <input type="file" id="restaurarBackup" accept="application/json,.json" hidden>
        </label>
      </div>
      <button class="btn perigo bloco" id="cfgLimparVendas" style="margin-top:8px">🧹 Limpar vendas (zerar histórico e relatório)</button>
    </div>

    <div class="cartao"><details>
      <summary style="font-weight:800;color:#ffc400;cursor:pointer;min-height:44px">🗄️ Banco de dados (referência)</summary>
      <p class="muted">O projeto Supabase da distribuidora já está criado, separado do CRM, com a tabela pronta. O SQL abaixo fica só como referência/backup — não precisa rodar nada.</p>
      <textarea class="sql" id="sqlTexto" readonly>${esc(SQL_SUPABASE)}</textarea>
      <div class="linha-flex" style="margin-top:10px">
        <button class="btn claro cresce" id="copiarSql">📋 Copiar SQL</button>
        <button class="btn claro cresce" id="baixarSql">⬇️ Baixar supabase.sql</button>
      </div>
    </details></div>`;

  document.getElementById('salvarConfig').onclick = () => {
    c.nomeEmpresa = document.getElementById('cfgNome').value.trim() || 'Distribuidora de Bebidas';
    c.telefone = document.getElementById('cfgTelefone').value.trim();
    c.endereco = document.getElementById('cfgEndereco').value.trim();
    c.chavePix = document.getElementById('cfgPix').value.trim();
    c.cidadePix = document.getElementById('cfgCidade').value.trim() || 'Lauro de Freitas';
    c.quantidadeMesas = Math.max(1, Math.min(30, parseInt(document.getElementById('cfgMesas').value, 10) || 4));
    c.quantidadeBalcoes = Math.max(1, Math.min(12, parseInt(document.getElementById('cfgBalcoes').value, 10) || 4));
    c.taxaServicoPercentual = Math.max(0, parseFloat(document.getElementById('cfgTaxa').value) || 0);
    c.controlarEstoque = document.getElementById('cfgEstoque').checked;
    salvar(); renderizarTudo(); toast('⚙️ Configurações salvas.');
  };
  const inputLogo = document.getElementById('cfgLogo');
  inputLogo.onchange = () => {
    const arquivo = inputLogo.files && inputLogo.files[0];
    if (!arquivo) return;
    const img = new Image();
    img.onload = () => {
      const max = 512;
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * escala);
      canvas.height = Math.round(img.height * escala);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      c.logo = canvas.toDataURL('image/png');
      URL.revokeObjectURL(img.src);
      salvar(); renderizarTudo(); toast('🖼️ Logo salva.');
    };
    img.onerror = () => toast('Não consegui ler essa imagem.');
    img.src = URL.createObjectURL(arquivo);
  };
  const removerLogo = document.getElementById('removerLogo');
  if (removerLogo) removerLogo.onclick = () => { c.logo = ''; salvar(); renderizarTudo(); };

  ligarBotoesConta(
    { email: 'loginEmail', senha: 'loginSenha', entrar: 'entrarConta', criar: 'criarConta', reenviar: 'reenviarConfirmacao', aviso: 'avisoConta' },
    null);
  const sair = document.getElementById('sairConta');
  if (sair) sair.onclick = async () => { await supabaseClient.auth.signOut(); toast('Você saiu. Modo local ativo, dados salvos no aparelho.'); };
  const sincronizarBtn = document.getElementById('sincronizarAgora');
  if (sincronizarBtn) sincronizarBtn.onclick = async () => {
    await sincronizar('manual');
    toast(syncStatus === 'sincronizado' && !pendenteSync ? '✅ Sincronizado.' :
      !navigator.onLine ? '📴 Sem internet: salvo no aparelho.' : 'Ainda não sincronizou. Tente de novo.');
    renderConfig();
  };

  document.getElementById('cfgLimparVendas').onclick = limparVendasComConfirmacao;
  const baixarBackup = document.getElementById('baixarBackup');
  if (baixarBackup) baixarBackup.onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(estado, null, 2)], { type: 'application/json' }));
    a.download = 'backup-imperio-das-bebidas-' + hojeISO() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('💾 Backup baixado.');
  };
  const restaurar = document.getElementById('restaurarBackup');
  if (restaurar) restaurar.onchange = async () => {
    const arquivo = restaurar.files && restaurar.files[0];
    if (!arquivo) return;
    try {
      const dados = JSON.parse(await arquivo.text());
      if (!dados || !Array.isArray(dados.produtos)) throw new Error('formato');
      if (!(await confirmar('Restaurar backup',
        'Restaurar este backup? Ele será unido com os dados atuais e da nuvem, sem apagar vendas. A versão atual fica guardada neste aparelho.',
        'Restaurar'))) return;
      try { localStorage.setItem(CHAVE_BACKUP, JSON.stringify({ quando: new Date().toISOString(), estado })); } catch (e) {}
      migrarEstado(dados);
      estado = L.mesclarEstados(dados, estado);
      migrarEstado(estado);
      snapshotSalvo = null;
      salvar();
      renderizarTudo();
      toast('💾 Backup restaurado e unido aos dados atuais.');
    } catch (e) {
      toast('Esse arquivo não parece um backup válido do sistema.');
    }
  };

  document.getElementById('copiarSql').onclick = async () => {
    try { await navigator.clipboard.writeText(SQL_SUPABASE); toast('📋 SQL copiado (referência).'); }
    catch (e) { document.getElementById('sqlTexto').select(); toast('Selecione o texto e copie.'); }
  };
  document.getElementById('baixarSql').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([SQL_SUPABASE], { type: 'text/plain' }));
    a.download = 'supabase.sql'; a.click();
    URL.revokeObjectURL(a.href);
  };
}

/* ---------------- Início ---------------- */
renderizarTudo();
iniciarSupabase();
setInterval(() => { if (document.getElementById('tela-mesas').classList.contains('ativa') && mesaAbertaDetalhe === null) renderMesas(); }, 60000);
