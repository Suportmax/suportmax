/* Service Worker do SuportMax CRM — permite abrir o app sem internet.
   Estratégia:
   - Navegação e arquivos principais (HTML/JS/CSS/manifest): rede primeiro,
     caindo para o cache quando offline — nunca JS velho com HTML novo.
   - Demais requisições do mesmo site: cache primeiro, atualizando em segundo plano.
   - Requisições para outros domínios são ignoradas, exceto os SDKs necessários ao app. */

const CACHE = 'suportmax-crm-v123';
const SDK_SUPABASE = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
const SDK_JSPDF = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js';
const ESSENCIAIS = [
  './',
  './CRM-basico.html',
  './CRM-basico.css',
  './CRM-basico.js',
  './index.html',
  './manifest.webmanifest',
  './crm-icon.svg'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(ESSENCIAIS.map((u) => c.add(new Request(u, { cache: 'reload' })))))
      .catch(() => {})
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  const ehSdkSupabase = req.url === SDK_SUPABASE;
  const ehSdkJspdf = req.url === SDK_JSPDF;
  if (url.origin !== self.location.origin && !ehSdkSupabase && !ehSdkJspdf) return;

  /* Navegação: tenta a rede, cai para o cache (abre offline) */
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((resp) => {
          const copia = resp.clone();
          caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
          return resp;
        })
        .catch(() =>
          caches.match(req).then((r) => r || caches.match('./CRM-basico.html') || caches.match('./'))
        )
    );
    return;
  }

  /* Guarda o SDK após uma carga online para restaurar sessões já autenticadas offline. */
  if (ehSdkSupabase || ehSdkJspdf) {
    const sdkUrl = ehSdkSupabase ? SDK_SUPABASE : SDK_JSPDF;
    e.respondWith(
      caches.match(sdkUrl).then((cacheado) => cacheado ||
        fetch(req).then((resp) => {
          const copia = resp.clone();
          caches.open(CACHE).then((c) => c.put(sdkUrl, copia)).catch(() => {});
          return resp;
        }).catch(() => caches.match(sdkUrl))
      )
    );
    return;
  }

  /* Arquivos principais do app: rede primeiro (atualização chega na abertura),
     cache só como reserva offline. */
  if(/\/(CRM-basico\.(html|js|css)|index\.html|manifest\.webmanifest)$/.test(url.pathname)){
    e.respondWith(
      fetch(req)
        .then((resp) => {
          const copia = resp.clone();
          caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
          return resp;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  /* Demais: cache primeiro, atualiza em segundo plano */
  e.respondWith(
    caches.match(req).then((cacheado) => {
      const rede = fetch(req)
        .then((resp) => {
          const copia = resp.clone();
          caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
          return resp;
        })
        .catch(() => cacheado);
      return cacheado || rede;
    })
  );
});
