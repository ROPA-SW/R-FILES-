const CACHE_NAME = 'rfiles-shell-v3';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
];

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  const assets = new Set(APP_SHELL);

  try {
    const response = await fetch('/index.html', { cache: 'no-cache' });
    if (response.ok) {
      const html = await response.text();
      const matches = html.matchAll(/(?:src|href)="([^"]+)"/g);
      for (const match of matches) {
        const url = new URL(match[1], self.location.origin);
        if (url.origin !== self.location.origin) continue;
        if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
          assets.add(url.pathname);
        }
      }
    }
  } catch {
    // Shell precache below still runs
  }

  await cache.addAll([...assets]);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('rfiles-shell-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }
  event.respondWith(
    caches.match(url.pathname, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy));
        }
        return response;
      });
    })
  );
});
