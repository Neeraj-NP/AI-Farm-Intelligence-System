/* Krishi Buddy service worker: keeps the app's own files on the phone so it opens without internet.
 *
 * - Pages: fetched fresh when there is a connection (waiting at most a few seconds on a slow
 *   one), otherwise the saved copy of the app opens.
 * - Built files under static/ never change once built (their names carry a hash), so the saved
 *   copy is used first. The build's asset-manifest.json lists them; they are saved when the app
 *   is first opened and after each update.
 * - Server answers (prices, weather, ...) are not handled here: the app saves those itself,
 *   with the time, so it can say how old they are.
 */
const SHELL = 'kb-shell-v1';
const ASSETS = 'kb-assets-v1';
const BASE = new URL(self.registration.scope).pathname;          // '/' or '/sub/'
const INDEX = `${BASE}index.html`;
const EXTRA = ['manifest.webmanifest', 'favicon.ico', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/maskable-512.png', 'icons/apple-touch-icon.png'].map(f => BASE + f);
const PAGE_WAIT_MS = 4000;

/** Save every built file the current version needs, then forget older versions' files. */
async function syncAssets() {
  const res = await fetch(`${BASE}asset-manifest.json`, { cache: 'no-store' });
  if (!res.ok) return;
  const { files = {} } = await res.json();
  const wanted = [...new Set(Object.values(files))].filter(u => u.includes('/static/') && !u.endsWith('.map'));
  const cache = await caches.open(ASSETS);
  for (const url of wanted) {
    if (!(await cache.match(url))) {
      const r = await fetch(url);
      if (!r.ok) return;              // try again on the next visit; keep the old files meanwhile
      await cache.put(url, r);
    }
  }
  const keepUrls = new Set(wanted.map(u => new URL(u, self.location.origin).href));
  for (const req of await cache.keys()) {
    if (!keepUrls.has(req.url)) await cache.delete(req);
  }
}

// Browsers refuse a saved page that came from a redirect (some hosts send /index.html → /)
const plain = async res => (res.redirected ? new Response(await res.blob(), { status: res.status, headers: res.headers }) : res);

async function saveShell() {
  const cache = await caches.open(SHELL);
  const page = await fetch(BASE, { cache: 'no-store' });
  if (page.ok) await cache.put(INDEX, await plain(page));
  await Promise.all(EXTRA.map(u => fetch(u).then(r => (r.ok ? cache.put(u, r) : null)).catch(() => null)));
}

self.addEventListener('install', event => {
  event.waitUntil(Promise.all([saveShell(), syncAssets()]).catch(() => null).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== SHELL && name !== ASSETS) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function openPage(event) {
  const cache = await caches.open(SHELL);
  const fresh = fetch(event.request).then(res => {
    const html = (res.headers.get('content-type') || '').includes('text/html');
    if (res.ok && html) {
      event.waitUntil(plain(res.clone()).then(copy => cache.put(INDEX, copy)).then(syncAssets).catch(() => null));
    }
    return res;
  });
  const saved = await cache.match(INDEX);
  if (!saved) return fresh;
  event.waitUntil(fresh.catch(() => null));
  // Fresh page if it comes quickly; the saved app if the network fails or is very slow
  return Promise.race([fresh.catch(() => saved), wait(PAGE_WAIT_MS).then(() => saved)]);
}

async function savedFirst(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone()).catch(() => null);
  return res;
}

async function savedThenUpdate(event) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(event.request);
  const fresh = fetch(event.request).then(res => {
    if (res.ok) cache.put(event.request, res.clone()).catch(() => null);
    return res;
  });
  if (hit) { event.waitUntil(fresh.catch(() => null)); return hit; }
  return fresh;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;                 // the API on another host
  const path = url.pathname;
  if (path.startsWith(`${BASE}api/`) || path === `${BASE}health` || path.endsWith('/sw.js')) return;

  if (request.mode === 'navigate') event.respondWith(openPage(event));
  else if (path.startsWith(`${BASE}static/`)) event.respondWith(savedFirst(request));
  else if (EXTRA.includes(path)) event.respondWith(savedThenUpdate(event));
});
