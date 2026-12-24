/* Império das Bebidas — service worker do app (só desta pasta).
   Guarda o sistema no cache do aparelho para abrir rápido e sem internet,
   e a cada atualização publicada baixa a versão nova e avisa a página,
   que mostra o bloqueio de atualização: só libera depois de tocar em
   Atualizar (sem apagar dados nem conta aberta).
   A versão abaixo é gerada por tools/gerar-versao.mjs a partir dos
   arquivos do sistema: mudou qualquer arquivo, a versão muda sozinha. */
'use strict';

const VERSAO_APP = '2026.12.24-c20ae2d8';
const CACHE_APP = 'imperio-bebidas-' + VERSAO_APP;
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
  'img/logo.svg', 'img/icone-caneca.svg',
  'vendor/supabase.js',
  'vendor/qrcode.min.js'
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
    /* Sem skipWaiting automático: a versão nova só assume quando a
       pessoa toca em Atualizar (mensagem 'pular-espera'). Assumir
       sozinho fazia o aviso de atualização aparecer repetido e o
       cache trocar por baixo de quem estava usando. Primeira
       instalação não tem versão anterior, ativa sozinha igual. */
  })());
});

self.addEventListener('activate', evento => {
  evento.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes
      .filter(nome => nome.startsWith('imperio-bebidas-') && nome !== CACHE_APP)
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

  /* Bibliotecas (Supabase JS e QRCode) são arquivos locais em vendor/,
     guardados no cache do app: abrem offline, sem CDN externo. */
  /* Fora desta pasta (CRM, site) e qualquer outra origem (Supabase,
     autenticação, vendas): não intercepta, vai direto para a rede. */
  if (url.origin !== self.location.origin || !url.pathname.startsWith(ESCOPO)) return;

  /* versao.js é a régua da checagem de atualização: só rede, nunca
     cache. Servir um versao.js velho guardado fazia o aparelho já
     atualizado achar que tinha atualização nova e bloquear de novo.
     Sem rede, a checagem falha e não bloqueia ninguém. */
  if (url.pathname.endsWith('/versao.js') && url.searchParams.has('t')) {
    evento.respondWith(fetch(pedido.url, { cache: 'no-store', credentials: 'same-origin' }));
    return;
  }

  const navegacao = pedido.mode === 'navigate';
  if (navegacao || ehCodigo(url)) {
    /* Código e página: rede primeiro (sempre a versão nova quando online),
       cache como reserva sem internet. */
    evento.respondWith((async () => {
      const cache = await caches.open(CACHE_APP);
      try {
        /* cache:'reload' fura o cache HTTP: sem isso o reload do botão
         Atualizar podia receber o código velho e bloquear de novo. */
        const resposta = await fetch(pedido.url, { cache: 'reload', credentials: 'same-origin' });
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
