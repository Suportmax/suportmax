/* Distribuidora de Bebidas — balcão, mesas, produtos, caixa e configurações.
   Funciona em modo local (localStorage) e sincroniza no Supabase após rodar supabase.sql. */
'use strict';
const L = window.BebidasLogic;
const SUPABASE_URL = 'https://rjjduwtjrncjyqexdbqz.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_ZQa1E-hZ0sYGgrnkth67fQ_xPPVe7Dt';
const CHAVE_LOCAL = 'distribuidora-bebidas-v1';

const SQL_SUPABASE = `-- Distribuidora de Bebidas: tabela de sincronização (rodar 1 vez no SQL Editor do Supabase)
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
  const exemplos = [
    ['Cerveja lata 350ml (exemplo)', 'Cerveja', 600, 6600, 12, 240, 'exemplo:cerveja-lata'],
    ['Cerveja long neck (exemplo)', 'Cerveja', 900, 9600, 12, 120, 'exemplo:cerveja-long-neck'],
    ['Refrigerante lata 350ml (exemplo)', 'Refrigerante', 500, 5400, 12, 120, 'exemplo:refrigerante-lata'],
    ['Refrigerante 2L (exemplo)', 'Refrigerante', 1200, 6600, 6, 60, 'exemplo:refrigerante-2l'],
    ['Água mineral 500ml (exemplo)', 'Água', 300, 3000, 12, 120, 'exemplo:agua-mineral'],
    ['Energético lata (exemplo)', 'Energético', 1000, 10800, 12, 60, 'exemplo:energetico'],
    ['Gelo 5kg (exemplo)', 'Gelo', 1500, 0, 1, 30, 'exemplo:gelo'],
  ];
  return {
    config: {
      nomeEmpresa: 'Distribuidora de Bebidas', logo: '', telefone: '', endereco: '',
      chavePix: '', cidadePix: 'Lauro de Freitas', quantidadeMesas: 4,
      taxaServicoPercentual: 0, controlarEstoque: true,
    },
    produtos: exemplos.map(([nome, categoria, pu, pc, upc, estoque, foto]) => ({
      id: uid(), nome, categoria, precoUnidade: pu, precoCaixa: pc,
      unidadesPorCaixa: upc, estoque, codigoBarras: '', ativo: true, exemplo: true, foto,
    })),
    mesas: {},       // numero -> { nome, abertaEm, itens:[], observacao }
    vendas: [],      // { id, origem, mesa, cliente, itens, subtotal, taxaServico, desconto, total, pagamentos, fechadaEm, cancelada }
    atualizadoEm: new Date().toISOString(),
  };
}

let estado = carregarLocal();
let carrinhoBalcao = [];
let clienteBalcao = '';
let buscaBalcao = '', buscaProdutos = '';
let mesaAbertaDetalhe = null; // número da mesa em atendimento
let usuario = null;           // usuário Supabase
let syncStatus = 'local';     // local | sincronizando | sincronizado | sem-tabela | erro
let supabaseClient = null;
let timerSync = null;

function carregarLocal() {
  try {
    const bruto = localStorage.getItem(CHAVE_LOCAL);
    if (bruto) {
      const dados = JSON.parse(bruto);
      const padrao = estadoPadrao();
      dados.config = { ...padrao.config, ...(dados.config || {}) };
      dados.produtos = dados.produtos || [];
      dados.mesas = dados.mesas || {};
      dados.vendas = dados.vendas || [];
      const migracao = L.aplicarFotosExemplos(dados.produtos);
      if (migracao.alterados) {
        dados.produtos = migracao.produtos;
        try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(dados)); } catch (e) {}
      }
      return dados;
    }
  } catch (e) { /* começa do padrão */ }
  return estadoPadrao();
}

function salvar(agendarSync = true) {
  estado.atualizadoEm = new Date().toISOString();
  try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(estado)); } catch (e) { toast('⚠️ Não consegui salvar no aparelho (memória cheia?).'); }
  if (agendarSync && usuario) {
    clearTimeout(timerSync);
    timerSync = setTimeout(enviarParaNuvem, 1200);
  }
  atualizarTopo();
}

/* ---------------- Supabase ---------------- */
function iniciarSupabase() {
  if (!window.supabase) { syncStatus = 'erro'; atualizarTopo(); return; }
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  supabaseClient.auth.getSession().then(({ data }) => {
    usuario = data.session ? data.session.user : null;
    if (usuario) baixarDaNuvem(); else atualizarTopo();
  });
  supabaseClient.auth.onAuthStateChange((_evento, sessao) => {
    const novo = sessao ? sessao.user : null;
    if ((novo && novo.id) !== (usuario && usuario.id)) {
      usuario = novo;
      if (usuario) baixarDaNuvem(); else { syncStatus = 'local'; atualizarTopo(); renderizarTudo(); }
    }
  });
}

async function baixarDaNuvem() {
  if (!supabaseClient || !usuario) return;
  syncStatus = 'sincronizando'; atualizarTopo();
  const { data, error } = await supabaseClient
    .from('bebidas_state').select('data, updated_at').eq('owner_id', usuario.id).maybeSingle();
  if (error) {
    syncStatus = /bebidas_state|relation|schema cache/i.test(error.message || '') ? 'sem-tabela' : 'erro';
    atualizarTopo(); renderizarTudo();
    return;
  }
  if (data && data.data && Object.keys(data.data).length) {
    const remotoEm = data.data.atualizadoEm || data.updated_at;
    if (!estado.atualizadoEm || remotoEm > estado.atualizadoEm) {
      const padrao = estadoPadrao();
      estado = data.data;
      estado.config = { ...padrao.config, ...(estado.config || {}) };
      estado.produtos = estado.produtos || [];
      estado.mesas = estado.mesas || {};
      estado.vendas = estado.vendas || [];
      const migracao = L.aplicarFotosExemplos(estado.produtos);
      if (migracao.alterados) estado.produtos = migracao.produtos;
      try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(estado)); } catch (e) {}
      if (migracao.alterados) await enviarParaNuvem();
      toast('☁️ Dados carregados da nuvem.');
    } else if (remotoEm < estado.atualizadoEm) {
      await enviarParaNuvem();
    }
  } else {
    await enviarParaNuvem(); // primeira vez: sobe o que está no aparelho
  }
  syncStatus = 'sincronizado'; atualizarTopo(); renderizarTudo();
}

async function enviarParaNuvem() {
  if (!supabaseClient || !usuario) return;
  const { error } = await supabaseClient.from('bebidas_state').upsert({
    owner_id: usuario.id, data: estado, updated_at: new Date().toISOString(),
  });
  if (error) {
    syncStatus = /bebidas_state|relation|schema cache/i.test(error.message || '') ? 'sem-tabela' : 'erro';
  } else if (syncStatus !== 'sincronizado') {
    syncStatus = 'sincronizado';
  }
  atualizarTopo();
}

/* ---------------- UI geral ---------------- */
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3400);
}

function atualizarTopo() {
  const c = estado.config;
  document.getElementById('nomeEmpresa').textContent = c.nomeEmpresa || 'Distribuidora de Bebidas';
  document.title = c.nomeEmpresa || 'Distribuidora de Bebidas';
  const logo = document.getElementById('logoTopo');
  if (c.logo) { logo.src = c.logo; logo.hidden = false; } else logo.hidden = true;
  const status = document.getElementById('statusSync');
  const aviso = document.getElementById('avisoLocal');
  if (!usuario) {
    status.textContent = '📱 Modo local';
    aviso.hidden = false;
    aviso.innerHTML = '📱 <strong>Modo local de teste:</strong> os dados ficam só neste aparelho. Entre com seu e-mail em <strong>⚙️ Config</strong> para sincronizar no Supabase.';
  } else if (syncStatus === 'sem-tabela') {
    status.textContent = '⚠️ Falta rodar o SQL';
    aviso.hidden = false;
    aviso.innerHTML = '⚠️ Você entrou, mas a tabela da distribuidora ainda não existe no Supabase. Em <strong>⚙️ Config</strong> tem o SQL pronto para copiar e colar no SQL Editor (1 vez só). Enquanto isso, funciona em modo local.';
  } else if (syncStatus === 'sincronizando') {
    status.textContent = '☁️ Sincronizando…'; aviso.hidden = true;
  } else if (syncStatus === 'erro') {
    status.textContent = '⚠️ Sem sincronizar'; aviso.hidden = true;
  } else {
    status.textContent = '☁️ Sincronizado'; aviso.hidden = true;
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
function filtrarProdutos(lista, busca) {
  const termo = (busca || '').trim().toLowerCase();
  if (!termo) return lista;
  return lista.filter(p => (p.nome + ' ' + (p.categoria || '') + ' ' + (p.codigoBarras || '')).toLowerCase().includes(termo));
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

function htmlGradeProdutos(busca, acao) {
  const lista = filtrarProdutos(produtosAtivos(), busca);
  if (!lista.length) return '<p class="muted">Nenhum produto encontrado. Cadastre em 📦 Produtos.</p>';
  return '<div class="gradeProdutos">' + lista.map(p => {
    const semEstoque = estado.config.controlarEstoque && (p.estoque || 0) <= 0;
    return `<button class="produtoBtn ${semEstoque ? 'semEstoque' : ''}" data-acao="${acao}" data-id="${p.id}">
      ${htmlFotoProduto(p, 'fotoGrade')}
      <span class="nome">${esc(p.nome)}</span>
      <span class="cat">${esc(p.categoria || '')}</span>
      <span class="precos">Un. ${reais(p.precoUnidade)}${p.precoCaixa ? ` · Cx ${reais(p.precoCaixa)} (${p.unidadesPorCaixa} un)` : ''}</span>
      ${estado.config.controlarEstoque ? `<span class="estoque">Estoque: ${p.estoque || 0} un</span>` : ''}
    </button>`;
  }).join('') + '</div>';
}

function htmlItens(itens, contexto) {
  if (!itens.length) return '<p class="muted">Nenhum item ainda. Toque num produto para lançar.</p>';
  return itens.map((item, i) => `
    <div class="itemLinha">
      <div class="info"><strong>${esc(item.nome)}</strong><br>
        <span class="muted">${item.tipo === 'caixa' ? 'Caixa c/ ' + item.unidadesPorCaixa : 'Unidade'} · ${reais(item.precoUnitario)}</span></div>
      <div class="alternaTipo">
        <button data-ctx="${contexto}" data-item="${i}" data-tipo="unidade" class="${item.tipo === 'unidade' ? 'sel' : ''}">Un.</button>
        <button data-ctx="${contexto}" data-item="${i}" data-tipo="caixa" class="${item.tipo === 'caixa' ? 'sel' : ''}">Caixa</button>
      </div>
      <div class="qtd">
        <button data-ctx="${contexto}" data-item="${i}" data-delta="-1" aria-label="Diminuir">−</button>
        <span class="num">${item.quantidade}</span>
        <button data-ctx="${contexto}" data-item="${i}" data-delta="1" aria-label="Aumentar">+</button>
      </div>
      <strong>${reais(L.totalItem(item))}</strong>
    </div>`).join('');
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
    const novo = L.criarItem(produto, btn.dataset.tipo, item.quantidade);
    itens[Number(btn.dataset.item)] = novo;
    aoMudar();
  });
}

function adicionarItem(itens, produtoId) {
  const produto = estado.produtos.find(p => p.id === produtoId);
  if (!produto) return;
  const existente = itens.find(i => i.produtoId === produtoId && i.tipo === 'unidade');
  if (existente) existente.quantidade += 1;
  else itens.push(L.criarItem(produto, 'unidade', 1));
}

/* ---------------- Balcão / Recepção ---------------- */
function renderBalcao() {
  const el = document.getElementById('tela-balcao');
  const conta = L.calcularConta(carrinhoBalcao, {});
  el.innerHTML = `
    <div class="duasColunas">
      <div class="cartao">
        <h2>🛎️ Recepção / Balcão</h2>
        <p class="muted">Venda rápida para levar ou consumir no balcão. Toque no produto, ajuste Unidade/Caixa e a quantidade.</p>
        <input class="busca" id="buscaBalcao" type="search" placeholder="🔎 Buscar produto ou código de barras…" value="${esc(buscaBalcao)}">
        <div id="gradeBalcao">${htmlGradeProdutos(buscaBalcao, 'balcao')}</div>
      </div>
      <div class="cartao contaBox">
        <h3>Conta do balcão</h3>
        <div class="campo"><label>Nome do cliente (opcional)</label>
          <input id="clienteBalcao" value="${esc(clienteBalcao)}" placeholder="Ex.: João"></div>
        <div id="itensBalcao">${htmlItens(carrinhoBalcao, 'balcao')}</div>
        <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
        <button class="btn verdeBtn bloco" id="finalizarBalcao" ${carrinhoBalcao.length ? '' : 'disabled'}>💰 Finalizar venda</button>
        ${carrinhoBalcao.length ? '<button class="btn claro bloco" id="limparBalcao" style="margin-top:8px">Limpar conta</button>' : ''}
      </div>
    </div>`;
  const busca = document.getElementById('buscaBalcao');
  busca.oninput = () => {
    buscaBalcao = busca.value;
    document.getElementById('gradeBalcao').innerHTML = htmlGradeProdutos(buscaBalcao, 'balcao');
    ligarGradeBalcao();
  };
  document.getElementById('clienteBalcao').oninput = e => { clienteBalcao = e.target.value; };
  ligarGradeBalcao();
  ligarItens(document.getElementById('itensBalcao'), () => carrinhoBalcao, renderBalcao);
  const fin = document.getElementById('finalizarBalcao');
  if (fin) fin.onclick = () => abrirFechamento({
    titulo: 'Finalizar venda do balcão', origem: 'balcao', cliente: clienteBalcao.trim(),
    itens: carrinhoBalcao, taxaServicoPercentual: 0,
    aoConcluir: () => { carrinhoBalcao = []; clienteBalcao = ''; },
  });
  const limpar = document.getElementById('limparBalcao');
  if (limpar) limpar.onclick = async () => {
    if (await confirmar('Limpar conta', 'Apagar os itens lançados no balcão?', 'Limpar')) {
      carrinhoBalcao = []; clienteBalcao = ''; renderBalcao();
    }
  };
}
function ligarGradeBalcao() {
  document.querySelectorAll('#gradeBalcao [data-acao="balcao"]').forEach(btn => btn.onclick = () => {
    adicionarItem(carrinhoBalcao, btn.dataset.id); renderBalcao();
  });
}

/* ---------------- Mesas ---------------- */
function numerosMesas() {
  const qtd = Math.max(1, Math.min(30, estado.config.quantidadeMesas || 4));
  return Array.from({ length: qtd }, (_, i) => i + 1);
}

function renderMesas() {
  const el = document.getElementById('tela-mesas');
  if (mesaAbertaDetalhe !== null) { renderMesaDetalhe(el, mesaAbertaDetalhe); return; }
  el.innerHTML = `
    <div class="cartao"><h2>🍻 Mesas</h2>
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
        <p class="muted">Aberta às ${horaDe(mesa.abertaEm)} (há ${tempoAberta(mesa.abertaEm)}). Toque nos produtos para lançar na conta.</p>
        <input class="busca" id="buscaMesa" type="search" placeholder="🔎 Buscar produto…" value="${esc(buscaMesa)}">
        <div id="gradeMesa">${htmlGradeProdutos(buscaMesa, 'mesa')}</div>
      </div>
      <div class="cartao contaBox">
        <h3>Conta da Mesa ${n}</h3>
        <div id="itensMesa">${htmlItens(mesa.itens, 'mesa')}</div>
        <div class="campo" style="margin-top:10px"><label>Observação (opcional)</label>
          <input id="obsMesa" value="${esc(mesa.observacao || '')}" placeholder="Ex.: gelo separado"></div>
        <div class="totalLinha"><span>Subtotal</span><span>${reais(conta.subtotal)}</span></div>
        ${conta.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço (${estado.config.taxaServicoPercentual}%)</span><span>${reais(conta.taxaServico)}</span></div>` : ''}
        <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
        <button class="btn verdeBtn bloco" id="fecharMesa" ${mesa.itens.length ? '' : 'disabled'}>🧾 Fechar conta</button>
        <div class="linha-flex" style="margin-top:8px">
          <button class="btn claro cresce" id="transferirMesa">↔️ Transferir</button>
          <button class="btn perigo cresce" id="cancelarMesa">Cancelar mesa</button>
        </div>
      </div>
    </div>`;
  document.getElementById('voltarMesas').onclick = () => { mesaAbertaDetalhe = null; renderMesas(); };
  const busca = document.getElementById('buscaMesa');
  busca.oninput = () => {
    buscaMesa = busca.value;
    document.getElementById('gradeMesa').innerHTML = htmlGradeProdutos(buscaMesa, 'mesa');
    ligarGradeMesa(n);
  };
  ligarGradeMesa(n);
  ligarItens(document.getElementById('itensMesa'), () => estado.mesas[n].itens, () => { salvar(); renderMesas(); });
  document.getElementById('obsMesa').onchange = e => { mesa.observacao = e.target.value; salvar(); };
  document.getElementById('fecharMesa').onclick = () => abrirFechamento({
    titulo: 'Fechar conta — Mesa ' + n, origem: 'mesa', mesa: n, cliente: mesa.nome,
    itens: mesa.itens, taxaServicoPercentual: estado.config.taxaServicoPercentual,
    observacao: mesa.observacao,
    aoConcluir: () => { delete estado.mesas[n]; mesaAbertaDetalhe = null; },
  });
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
  document.querySelectorAll('#gradeMesa [data-acao="mesa"]').forEach(btn => btn.onclick = () => {
    adicionarItem(estado.mesas[n].itens, btn.dataset.id);
    salvar(); renderMesas();
  });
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
      ${opcoes.itens.map(i => `<div class="totalLinha"><span>${i.quantidade}x ${esc(i.nome)} (${i.tipo === 'caixa' ? 'caixa' : 'un.'})</span><span>${reais(L.totalItem(i))}</span></div>`).join('')}
      <div class="totalLinha"><span>Subtotal</span><span>${reais(c.subtotal)}</span></div>
      ${c.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço</span><span>${reais(c.taxaServico)}</span></div>` : ''}
      <div class="campo" style="margin-top:8px"><label>Desconto (R$)</label>
        <input id="descontoFech" inputmode="decimal" value="${desconto ? (desconto / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></div>
      <div class="totalLinha final"><span>Total a pagar</span><span>${reais(c.total)}</span></div>

      <h3 style="margin:16px 0 4px;color:#0b3d5c">Dividir a conta</h3>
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

      <h3 style="margin:16px 0 4px;color:#0b3d5c">Pagamento</h3>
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
      <button class="btn bloco" id="adicionarPag" ${saldo > 0 ? '' : 'disabled'}>➕ Adicionar pagamento</button>

      ${pagamentos.length ? '<h3 style="margin:16px 0 4px;color:#0b3d5c">Pagamentos lançados</h3>' +
        pagamentos.map((p, i) => `<div class="pagLinha"><span>${esc(L.METODOS.find(m => m.id === p.metodo).nome)}</span>
          <span><strong>${reais(p.valor)}</strong> <button class="btn perigo" data-remover-pag="${i}" style="min-height:38px;padding:6px 12px">Remover</button></span></div>`).join('') : ''}
      <div class="totalLinha final"><span>${saldo > 0 ? 'Falta pagar' : saldo < 0 ? 'Passou do total' : 'Conta quitada ✓'}</span>
        <span class="${saldo === 0 ? 'verde' : 'vermelho'}">${reais(Math.abs(saldo))}</span></div>
      <button class="btn verdeBtn bloco" id="confirmarFechamento" ${saldo === 0 && c.total > 0 ? '' : 'disabled'} style="margin-top:10px">✅ Confirmar e gerar recibo</button>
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
      const nomes = faltas.map(f => `${f.nome} (estoque ${f.estoque}, precisa ${f.precisa})`).join('; ');
      if (!confirm('Estoque insuficiente: ' + nomes + '.\n\nFinalizar mesmo assim, deixando o estoque negativo?')) return;
    }
    estado.produtos = L.movimentarEstoque(estado.produtos, opcoes.itens, -1);
  }
  const venda = {
    id: uid(), origem: opcoes.origem, mesa: opcoes.mesa || null,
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
  mostrarRecibo(venda);
  toast('✅ Venda registrada: ' + reais(venda.total));
}

/* ---------------- Recibo ---------------- */
function htmlRecibo(venda) {
  const c = estado.config;
  const temPix = venda.pagamentos.some(p => p.metodo === 'pix') && c.chavePix;
  const valorPix = venda.pagamentos.filter(p => p.metodo === 'pix').reduce((s, p) => s + p.valor, 0);
  const payload = temPix ? L.payloadPix({
    chave: c.chavePix, nome: c.nomeEmpresa, cidade: c.cidadePix,
    valorCentavos: valorPix, txid: 'VENDA' + venda.id.slice(-8).toUpperCase(),
  }) : '';
  return `<div class="recibo">
    <div class="centro">
      ${c.logo ? `<img src="${c.logo}" alt="">` : ''}
      <div><strong>${esc(c.nomeEmpresa)}</strong></div>
      ${c.endereco ? `<div>${esc(c.endereco)}</div>` : ''}
      ${c.telefone ? `<div>${esc(c.telefone)}</div>` : ''}
      <div>${new Date(venda.fechadaEm).toLocaleString('pt-BR')}</div>
      <div>${venda.origem === 'mesa' ? 'MESA ' + venda.mesa : 'BALCÃO'}${venda.cliente ? ' · ' + esc(venda.cliente) : ''}</div>
    </div>
    <hr>
    <table>${venda.itens.map(i => `<tr><td>${i.quantidade}x ${esc(i.nome)} (${i.tipo === 'caixa' ? 'caixa c/ ' + i.unidadesPorCaixa : 'un.'})</td><td class="dir">${reais(L.totalItem(i))}</td></tr>`).join('')}</table>
    <hr>
    <table>
      <tr><td>Subtotal</td><td class="dir">${reais(venda.subtotal)}</td></tr>
      ${venda.taxaServico ? `<tr><td>Taxa de serviço</td><td class="dir">${reais(venda.taxaServico)}</td></tr>` : ''}
      ${venda.desconto ? `<tr><td>Desconto</td><td class="dir">-${reais(venda.desconto)}</td></tr>` : ''}
      <tr><td><strong>TOTAL</strong></td><td class="dir"><strong>${reais(venda.total)}</strong></td></tr>
      ${venda.divisaoPessoas ? `<tr><td>Dividido por ${venda.divisaoPessoas} pessoas</td><td class="dir">${L.dividirIgual(venda.total, venda.divisaoPessoas).map(reais).join(' / ')}</td></tr>` : ''}
    </table>
    <hr>
    <table>${venda.pagamentos.map(p => `<tr><td>${esc(L.METODOS.find(m => m.id === p.metodo).nome)}${p.troco ? ` (recebido ${reais(p.recebido)}, troco ${reais(p.troco)})` : ''}</td><td class="dir">${reais(p.valor)}</td></tr>`).join('')}</table>
    ${temPix ? `<hr><div class="centro"><strong>Pix: ${reais(valorPix)}</strong><br>Chave: ${esc(c.chavePix)}</div>
      <canvas id="qrPix" width="180" height="180"></canvas>
      <div class="pixCodigo">${esc(payload)}</div>` : ''}
    ${venda.observacao ? `<hr><div>Obs.: ${esc(venda.observacao)}</div>` : ''}
    <hr><div class="centro">Obrigado pela preferência!</div>
  </div>`;
}

function textoWhatsApp(venda) {
  const c = estado.config;
  const linhas = [
    '*' + c.nomeEmpresa + '*',
    (venda.origem === 'mesa' ? 'Mesa ' + venda.mesa : 'Balcão') + (venda.cliente ? ' · ' + venda.cliente : ''),
    ...venda.itens.map(i => `${i.quantidade}x ${i.nome} (${i.tipo === 'caixa' ? 'caixa' : 'un.'}) — ${reais(L.totalItem(i))}`),
    venda.taxaServico ? 'Taxa de serviço: ' + reais(venda.taxaServico) : '',
    venda.desconto ? 'Desconto: -' + reais(venda.desconto) : '',
    '*Total: ' + reais(venda.total) + '*',
    ...venda.pagamentos.map(p => L.METODOS.find(m => m.id === p.metodo).nome + ': ' + reais(p.valor)),
    c.chavePix && venda.pagamentos.some(p => p.metodo === 'pix') ? 'Chave Pix: ' + c.chavePix : '',
  ].filter(Boolean);
  return linhas.join('\n');
}

function mostrarRecibo(venda) {
  abrirModal('🧾 Recibo', `
    <div id="reciboTela">${htmlRecibo(venda)}</div>
    <div class="linha-flex" style="margin-top:14px">
      <button class="btn primario cresce" id="imprimirRecibo">🖨️ Imprimir</button>
      <button class="btn claro cresce" id="copiarWhats">📋 Copiar p/ WhatsApp</button>
      <button class="btn verdeBtn cresce" id="fecharRecibo">Concluir</button>
    </div>`);
  const canvas = document.getElementById('qrPix');
  if (canvas && window.QRCode) {
    const c = estado.config;
    const valorPix = venda.pagamentos.filter(p => p.metodo === 'pix').reduce((s, p) => s + p.valor, 0);
    const payload = L.payloadPix({ chave: c.chavePix, nome: c.nomeEmpresa, cidade: c.cidadePix, valorCentavos: valorPix, txid: 'VENDA' + venda.id.slice(-8).toUpperCase() });
    window.QRCode.toCanvas(canvas, payload, { width: 180, margin: 1 }, () => {});
  }
  document.getElementById('imprimirRecibo').onclick = () => {
    const area = document.getElementById('reciboImpressao');
    area.innerHTML = htmlRecibo(venda);
    area.hidden = false;
    const canvasPrint = area.querySelector('#qrPix');
    if (canvasPrint && window.QRCode) {
      const c = estado.config;
      const valorPix = venda.pagamentos.filter(p => p.metodo === 'pix').reduce((s, p) => s + p.valor, 0);
      const payload = L.payloadPix({ chave: c.chavePix, nome: c.nomeEmpresa, cidade: c.cidadePix, valorCentavos: valorPix, txid: 'VENDA' + venda.id.slice(-8).toUpperCase() });
      window.QRCode.toCanvas(canvasPrint, payload, { width: 180, margin: 1 }, () => setTimeout(() => window.print(), 150));
    } else window.print();
  };
  document.getElementById('copiarWhats').onclick = async () => {
    try { await navigator.clipboard.writeText(textoWhatsApp(venda)); toast('📋 Resumo copiado. Cole no WhatsApp.'); }
    catch (e) { toast('Não consegui copiar automaticamente.'); }
  };
  document.getElementById('fecharRecibo').onclick = fecharModal;
}

/* ---------------- Produtos ---------------- */
function renderProdutos() {
  const el = document.getElementById('tela-produtos');
  const lista = filtrarProdutos(estado.produtos, buscaProdutos);
  el.innerHTML = `
    <div class="cartao">
      <div class="linha-flex"><h2 class="cresce">📦 Produtos</h2>
        <button class="btn primario" id="novoProduto">➕ Novo produto</button></div>
      <p class="muted">Preço da unidade e preço da caixa, com foto para achar rápido no balcão. Os itens marcados “(exemplo)” são só para testar: edite ou apague.</p>
      <input class="busca" id="buscaProdutos" type="search" placeholder="🔎 Buscar produto, categoria ou código…" value="${esc(buscaProdutos)}">
      <div id="listaProdutos">
      ${lista.length ? lista.map(p => `
        <div class="vendaLinha">
          ${htmlFotoProduto(p, 'fotoMini')}
          <div class="cresce"><strong>${esc(p.nome)}</strong> ${p.ativo === false ? '<span class="selo cancelada">inativo</span>' : ''}
            <br><span class="muted">${esc(p.categoria || 'Sem categoria')} · Un. ${reais(p.precoUnidade)}${p.precoCaixa ? ` · Caixa ${reais(p.precoCaixa)} (${p.unidadesPorCaixa} un)` : ''}${estado.config.controlarEstoque ? ` · Estoque ${p.estoque || 0} un` : ''}</span></div>
          <button class="btn claro" data-editar="${p.id}">Editar</button>
        </div>`).join('') : '<p class="muted">Nenhum produto encontrado.</p>'}
      </div>
    </div>`;
  const busca = document.getElementById('buscaProdutos');
  busca.oninput = () => { buscaProdutos = busca.value; renderProdutos(); const b = document.getElementById('buscaProdutos'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); };
  document.getElementById('novoProduto').onclick = () => formularioProduto(null);
  el.querySelectorAll('[data-editar]').forEach(btn => btn.onclick = () => {
    formularioProduto(estado.produtos.find(p => p.id === btn.dataset.editar));
  });
}

function campoValor(rotulo, id, centavos) {
  return `<div class="campo"><label>${rotulo}</label>
    <input id="${id}" inputmode="decimal" value="${centavos ? (centavos / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></div>`;
}

function formularioProduto(produto) {
  const p = produto || { nome: '', categoria: '', precoUnidade: 0, precoCaixa: 0, unidadesPorCaixa: 12, estoque: 0, codigoBarras: '', ativo: true, foto: '' };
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
    <div class="campo"><label>Categoria</label><input id="prodCategoria" value="${esc(p.categoria || '')}" placeholder="Ex.: Cerveja"></div>
    <div class="grade2">
      ${campoValor('Preço da unidade (R$)', 'prodPrecoUnidade', p.precoUnidade)}
      ${campoValor('Preço da caixa (R$) — 0 se não vende caixa', 'prodPrecoCaixa', p.precoCaixa)}
      <div class="campo"><label>Unidades por caixa</label><input id="prodUnidadesCaixa" type="number" min="1" value="${p.unidadesPorCaixa || 1}"></div>
      <div class="campo"><label>Estoque (unidades)</label><input id="prodEstoque" type="number" value="${p.estoque || 0}"></div>
    </div>
    <div class="campo"><label>Código de barras (opcional)</label><input id="prodCodigo" value="${esc(p.codigoBarras || '')}"></div>
    <label class="check"><input type="checkbox" id="prodAtivo" ${p.ativo !== false ? 'checked' : ''}> Produto ativo (aparece no balcão e nas mesas)</label>
    <button class="btn verdeBtn bloco" id="salvarProduto">💾 Salvar produto</button>
    ${produto ? '<button class="btn perigo bloco" id="excluirProduto" style="margin-top:8px">🗑️ Excluir produto</button>' : ''}
  `);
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
    const dados = {
      nome,
      categoria: document.getElementById('prodCategoria').value.trim(),
      precoUnidade: L.paraCentavos(document.getElementById('prodPrecoUnidade').value),
      precoCaixa: L.paraCentavos(document.getElementById('prodPrecoCaixa').value),
      unidadesPorCaixa: Math.max(1, parseInt(document.getElementById('prodUnidadesCaixa').value, 10) || 1),
      estoque: parseInt(document.getElementById('prodEstoque').value, 10) || 0,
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

/* ---------------- Caixa / Histórico ---------------- */
function renderCaixa() {
  const el = document.getElementById('tela-caixa');
  const resumo = L.resumoDia(estado.vendas, hojeISO());
  const recentes = estado.vendas.slice(0, 60);
  el.innerHTML = `
    <div class="cartao"><h2>🧾 Caixa de hoje</h2>
      <div class="totalLinha final"><span>${resumo.quantidade} venda(s)</span><span>${reais(resumo.total)}</span></div>
    </div>
    <div class="resumoMetodos">
      ${L.METODOS.map(m => `<div class="cartao"><div class="muted">${m.nome}</div><div class="grande">${reais(resumo.porMetodo[m.id] || 0)}</div></div>`).join('')}
    </div>
    <div class="cartao" style="margin-top:12px"><h3>Histórico de vendas</h3>
      ${recentes.length ? recentes.map(v => `
        <div class="vendaLinha">
          <div class="cresce">
            <strong>${v.origem === 'mesa' ? 'Mesa ' + v.mesa : 'Balcão'}</strong>${v.cliente ? ' · ' + esc(v.cliente) : ''}
            ${v.cancelada ? '<span class="selo cancelada">cancelada</span>' : ''}
            <br><span class="muted">${new Date(v.fechadaEm).toLocaleDateString('pt-BR')} ${horaDe(v.fechadaEm)} · ${v.itens.reduce((s, i) => s + i.quantidade, 0)} item(ns) · ${v.pagamentos.map(p => L.METODOS.find(m => m.id === p.metodo).nome).join(' + ')}</span>
          </div>
          <strong>${reais(v.total)}</strong>
          <button class="btn claro" data-recibo="${v.id}">Recibo</button>
          ${v.cancelada ? '' : `<button class="btn perigo" data-cancelar="${v.id}">Cancelar</button>`}
        </div>`).join('') : '<p class="muted">Nenhuma venda ainda. Faça a primeira no Balcão ou numa Mesa.</p>'}
    </div>`;
  el.querySelectorAll('[data-recibo]').forEach(btn => btn.onclick = () => {
    mostrarRecibo(estado.vendas.find(v => v.id === btn.dataset.recibo));
  });
  el.querySelectorAll('[data-cancelar]').forEach(btn => btn.onclick = async () => {
    const venda = estado.vendas.find(v => v.id === btn.dataset.cancelar);
    if (await confirmar('Cancelar venda', `Cancelar a venda de ${reais(venda.total)}? O estoque volta.`, 'Cancelar venda')) {
      venda.cancelada = true;
      if (estado.config.controlarEstoque) estado.produtos = L.movimentarEstoque(estado.produtos, venda.itens, +1);
      salvar(); renderizarTudo(); toast('Venda cancelada e estoque restaurado.');
    }
  });
}

/* ---------------- Configurações ---------------- */
function renderConfig() {
  const el = document.getElementById('tela-config');
  const c = estado.config;
  el.innerHTML = `
    <div class="cartao"><h2>⚙️ Configurações da empresa</h2>
      <div class="campo"><label>Nome da empresa</label><input id="cfgNome" value="${esc(c.nomeEmpresa)}"></div>
      <div class="campo"><label>Logo da empresa</label>
        ${c.logo ? `<img src="${c.logo}" alt="Logo atual" style="max-height:90px;max-width:240px;object-fit:contain;background:#fff;border:1px solid #dbe5ec;border-radius:10px;padding:6px">` : '<span class="muted">Sem logo ainda.</span>'}
        <input type="file" id="cfgLogo" accept="image/*" style="margin-top:8px">
        ${c.logo ? '<button class="btn perigo" id="removerLogo" style="margin-top:8px">Remover logo</button>' : ''}
      </div>
      <div class="grade2">
        <div class="campo"><label>Telefone / WhatsApp</label><input id="cfgTelefone" value="${esc(c.telefone)}" placeholder="(71) 99999-9999"></div>
        <div class="campo"><label>Endereço (opcional)</label><input id="cfgEndereco" value="${esc(c.endereco)}"></div>
        <div class="campo"><label>Chave Pix (para o QR do recibo)</label><input id="cfgPix" value="${esc(c.chavePix)}" placeholder="CPF, CNPJ, telefone ou e-mail"></div>
        <div class="campo"><label>Cidade (Pix)</label><input id="cfgCidade" value="${esc(c.cidadePix)}"></div>
        <div class="campo"><label>Quantidade de mesas</label><input id="cfgMesas" type="number" min="1" max="30" value="${c.quantidadeMesas}"></div>
        <div class="campo"><label>Taxa de serviço nas mesas (%)</label><input id="cfgTaxa" type="number" min="0" step="0.5" value="${c.taxaServicoPercentual}"></div>
      </div>
      <label class="check"><input type="checkbox" id="cfgEstoque" ${c.controlarEstoque ? 'checked' : ''}> Controlar estoque (baixa automática na venda)</label>
      <button class="btn verdeBtn bloco" id="salvarConfig">💾 Salvar configurações</button>
    </div>

    <div class="cartao"><h3>☁️ Conta e sincronização (Supabase)</h3>
      ${usuario ? `
        <p>Conectado como <strong>${esc(usuario.email || '')}</strong>.</p>
        <p class="muted">${syncStatus === 'sincronizado' ? '✅ Dados sincronizando na nuvem.' :
          syncStatus === 'sem-tabela' ? '⚠️ Falta rodar o SQL abaixo uma vez no Supabase para ligar a sincronização.' :
          'Situação: ' + esc(syncStatus)}</p>
        <div class="linha-flex">
          <button class="btn claro cresce" id="sincronizarAgora">🔄 Sincronizar agora</button>
          <button class="btn perigo cresce" id="sairConta">Sair da conta</button>
        </div>`
      : `
        <p class="muted">Entre com o mesmo e-mail e senha que você usa no Supabase/CRM. Sem entrar, o sistema funciona em modo local neste aparelho.</p>
        <div class="campo"><label>E-mail</label><input id="loginEmail" type="email" autocomplete="username" placeholder="seu@email.com"></div>
        <div class="campo"><label>Senha</label><input id="loginSenha" type="password" autocomplete="current-password"></div>
        <button class="btn primario bloco" id="entrarConta">Entrar e sincronizar</button>`}
    </div>

    <div class="cartao"><h3>🗄️ SQL do Supabase (rodar 1 vez)</h3>
      <p class="muted">No Supabase, abra <strong>SQL Editor → New query</strong>, cole o texto abaixo e clique em <strong>Run</strong>. Isso cria a tabela da distribuidora com segurança por dono. Depois volte aqui e toque em “Sincronizar agora”.</p>
      <textarea class="sql" id="sqlTexto" readonly>${esc(SQL_SUPABASE)}</textarea>
      <div class="linha-flex" style="margin-top:10px">
        <button class="btn claro cresce" id="copiarSql">📋 Copiar SQL</button>
        <button class="btn claro cresce" id="baixarSql">⬇️ Baixar supabase.sql</button>
      </div>
    </div>`;

  document.getElementById('salvarConfig').onclick = () => {
    c.nomeEmpresa = document.getElementById('cfgNome').value.trim() || 'Distribuidora de Bebidas';
    c.telefone = document.getElementById('cfgTelefone').value.trim();
    c.endereco = document.getElementById('cfgEndereco').value.trim();
    c.chavePix = document.getElementById('cfgPix').value.trim();
    c.cidadePix = document.getElementById('cfgCidade').value.trim() || 'Lauro de Freitas';
    c.quantidadeMesas = Math.max(1, Math.min(30, parseInt(document.getElementById('cfgMesas').value, 10) || 4));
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

  const entrar = document.getElementById('entrarConta');
  if (entrar) entrar.onclick = async () => {
    if (!supabaseClient) { toast('Supabase não carregou. Verifique a internet.'); return; }
    const email = document.getElementById('loginEmail').value.trim();
    const senha = document.getElementById('loginSenha').value;
    if (!email || !senha) { toast('Informe e-mail e senha.'); return; }
    entrar.disabled = true; entrar.textContent = 'Entrando…';
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password: senha });
    if (error) { toast('Não consegui entrar: ' + error.message); entrar.disabled = false; entrar.textContent = 'Entrar e sincronizar'; }
  };
  const sair = document.getElementById('sairConta');
  if (sair) sair.onclick = async () => { await supabaseClient.auth.signOut(); toast('Você saiu. Modo local ativo.'); };
  const sincronizar = document.getElementById('sincronizarAgora');
  if (sincronizar) sincronizar.onclick = async () => { await baixarDaNuvem(); toast(syncStatus === 'sincronizado' ? '☁️ Sincronizado.' : 'Ainda não sincronizou. Confira o SQL.'); };

  document.getElementById('copiarSql').onclick = async () => {
    try { await navigator.clipboard.writeText(SQL_SUPABASE); toast('📋 SQL copiado. Cole no SQL Editor do Supabase.'); }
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
