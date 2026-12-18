// ShopTalk service worker: keeps the app usable with no Wi-Fi (gyms, shop rooms).
// - Page loads: network first, fall back to the saved app shell (so QR deep links open offline).
// - Built files: cache first (their names change on every release).
// - /api/config: network first, fall back to the last saved copy.
// - Other /api calls are never cached; the in-app queue retries them.
const CACHE = 'shoptalk-v3';
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(fallbackUrl ?? request, response.clone());
    return response;
  } catch {
    return (await cache.match(fallbackUrl ?? request)) ?? Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;

  if (request.mode === 'navigate') return event.respondWith(networkFirst(request, '/'));
  if (url.pathname === '/api/config') return event.respondWith(networkFirst(request));
  if (url.pathname.startsWith('/api/')) return;
  event.respondWith(cacheFirst(request));
});
