/* Império das Bebidas — service worker do app (só desta pasta).
   Guarda o sistema no cache do aparelho para abrir rápido e sem internet,
   e a cada atualização publicada baixa a versão nova e avisa a página,
   que recarrega sozinha uma vez (sem apagar dados nem conta aberta).
   A versão abaixo é gerada por tools/gerar-versao.mjs a partir dos
   arquivos do sistema: mudou qualquer arquivo, a versão muda sozinha. */
'use strict';

const VERSAO_APP = '2026.12.21-192edf6c';
const CACHE_APP = 'imperio-bebidas-' + VERSAO_APP;
const CACHE_CDN = 'imperio-bebidas-cdn';
const ESCOPO = new URL(self.registration.scope).pathname;

const ARQUIVOS_APP = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'logic.js',
  'versao.js',
  'manifest.webmanifest',
  'img/fotos.js',
  'img/logo.svg'
];

self.addEventListener('install', evento => {
  evento.waitUntil((async () => {
    const cache = await caches.open(CACHE_APP);
    await Promise.all(ARQUIVOS_APP.map(async caminho => {
      const url = new URL(caminho, self.registration.scope);
      url.searchParams.set('v', VERSAO_APP);
      const resposta = await fetch(url.href, { cache: 'reload' });
      if (resposta.ok) await cache.put(caminho, resposta);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', evento => {
  evento.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes
      .filter(nome => nome.startsWith('imperio-bebidas-') && nome !== CACHE_APP && nome !== CACHE_CDN)
      .map(nome => caches.delete(nome)));
    await self.clients.claim();
    const clientes = await self.clients.matchAll({ type: 'window' });
    clientes.forEach(cliente => cliente.postMessage({ tipo: 'nova-versao', versao: VERSAO_APP }));
  })());
});

self.addEventListener('message', evento => {
  if (evento.data && evento.data.tipo === 'pular-espera') self.skipWaiting();
});

function ehCodigo(url) {
  return /\.(html|js|css|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/');
}

self.addEventListener('fetch', evento => {
  const pedido = evento.request;
  if (pedido.method !== 'GET') return;
  const url = new URL(pedido.url);

  /* Bibliotecas públicas (Supabase JS e QRCode): cache para abrir offline.
     Nunca cacheia Supabase/Auth nem dados: só o código da biblioteca. */
  if (url.origin === 'https://cdn.jsdelivr.net') {
    evento.respondWith((async () => {
      const cache = await caches.open(CACHE_CDN);
      const guardado = await cache.match(pedido);
      if (guardado) return guardado;
      const resposta = await fetch(pedido);
      if (resposta.ok) cache.put(pedido, resposta.clone());
      return resposta;
    })());
    return;
  }

  /* Fora desta pasta (CRM, site) e qualquer outra origem (Supabase,
     autenticação, vendas): não intercepta, vai direto para a rede. */
  if (url.origin !== self.location.origin || !url.pathname.startsWith(ESCOPO)) return;

  const navegacao = pedido.mode === 'navigate';
  if (navegacao || ehCodigo(url)) {
    /* Código e página: rede primeiro (sempre a versão nova quando online),
       cache como reserva sem internet. */
    evento.respondWith((async () => {
      const cache = await caches.open(CACHE_APP);
      try {
        const resposta = await fetch(pedido);
        if (resposta.ok) {
          cache.put(navegacao ? 'index.html' : pedido, resposta.clone());
        }
        return resposta;
      } catch (erro) {
        const guardado = await cache.match(navegacao ? 'index.html' : pedido, { ignoreSearch: true });
        if (guardado) return guardado;
        throw erro;
      }
    })());
    return;
  }

  /* Fotos e logo: cache primeiro (rápido), atualiza em segundo plano. */
  evento.respondWith((async () => {
    const cache = await caches.open(CACHE_APP);
    const guardado = await cache.match(pedido, { ignoreSearch: true });
    const daRede = fetch(pedido).then(resposta => {
      if (resposta.ok) cache.put(pedido, resposta.clone());
      return resposta;
    }).catch(() => null);
    return guardado || (await daRede) || Response.error();
  })());
});
