const CACHE = 'qr-vault-v3';
const CORE = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(CORE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const cached =
          (await cache.match('/index.html')) || (await cache.match('/')) || null;

        // Update in the background, but never make the user wait for the network.
        const network = fetch(request)
          .then((response) => {
            if (response.ok) void cache.put('/index.html', response.clone());
            return response;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(network);
          return cached;
        }

        try {
          const response = await Promise.race([network, timeout(4000)]);
          if (response) return response;
        } catch {
          // fall through
        }
        return new Response(
          '<!doctype html><meta charset="utf-8"><body style="background:#0f1115;color:#e7e9ee;font:16px system-ui;padding:24px">' +
            '<h2>qr-vault не загрузился</h2>' +
            '<p>Нет доступа к серверу и нет кэша приложения. Проверьте, что компьютер включён, ' +
            'телефон в той же Wi-Fi сети, и откройте <b>https://192.168.1.7:47813/</b> заново.</p>' +
            '<p>Данные в хранилище при этом не удаляются.</p></body>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        );
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await Promise.race([fetch(request), timeout(5000)]);
        if (response && response.ok) void cache.put(request, response.clone());
        return response;
      } catch {
        return new Response('', { status: 504 });
      }
    })(),
  );
});
