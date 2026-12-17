/* Service worker do Meus Gastos (gerado no build a partir de src/sw-modelo.js).
   Guarda os arquivos do próprio app para abrir offline.
   Não faz nenhuma requisição a outros domínios e não toca nos seus dados. */

const CACHE = 'meus-gastos-__VERSAO__';
const ARQUIVOS = __ARQUIVOS__;

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ARQUIVOS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith('meus-gastos-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (evento) => {
  const pedido = evento.request;
  if (pedido.method !== 'GET') return;
  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin) return;

  // ignoreVary: alguns servidores mandam "Vary: Origin" e os scripts do app
  // pedem com cabeçalho Origin; sem isso o cache não casaria e o app não abriria offline.
  const opcoes = { ignoreSearch: true, ignoreVary: true };

  if (pedido.mode === 'navigate') {
    // Abrir o app: sempre a página guardada (funciona sem internet).
    evento.respondWith(
      caches.match(new URL('./index.html', self.registration.scope).href, opcoes).then((r) => r || fetch(pedido)),
    );
    return;
  }
  evento.respondWith(caches.match(url.href, opcoes).then((r) => r || fetch(pedido)));
});
