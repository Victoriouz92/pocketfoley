// Only maintain this app's cache. Other apps may share the origin.
const PREFIX = 'pocketfoley-v';
const CACHE = PREFIX + '3';
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE);
    // The first page load runs before this worker controls the tab.
    const shell = await cache.match('./index.html');
    const html = await shell.text();
    const entries = html.matchAll(/(?:src|href)=["'](\.\/assets\/[^"']+\.(?:js|css))["']/gi);
    const files = [...new Set(Array.from(entries, (entry) => entry[1]))];
    if (files.length) await cache.addAll(files);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const obsolete = keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE);
    await Promise.all(obsolete.map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  const local = url.origin === self.location.origin;
  const font = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'].includes(url.origin);
  if (!local && !font) return;

  const page = request.mode === 'navigate';
  const key = page ? './index.html' : request;
  const cache = caches.open(CACHE).catch(() => null);
  const cached = cache.then((store) => store?.match(key)).catch(() => undefined);
  const refresh = async () => {
    const response = await fetch(request);
    if (response.status === 200 || (font && response.type === 'opaque')) {
      const copy = response.clone();
      // Keep writes alive, but let the browser consume the response immediately.
      const store = await cache;
      if (store) pendingWrite = store.put(key, copy).catch(() => {});
    }
    return response;
  };
  let pendingWrite;
  // Prefer fresh HTML. Reuse immutable assets without another network trip.
  const immutable = font || /[-.][a-zA-Z0-9_-]{8,}\.(js|css)$/.test(url.pathname);
  const network = immutable && !page ? cached.then((hit) => hit || refresh()) : refresh();
  event.waitUntil(network.then(() => pendingWrite, () => undefined));
  const fallback = network.catch(async (error) => {
    const hit = await cached;
    if (hit) return hit;
    throw error;
  });
  event.respondWith(page || immutable ? fallback : cached.then((hit) => hit || fallback));
});
