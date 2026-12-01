// Corridor offline support. Keeps the app, its data (including the locked private file) and the map tiles you've looked
// at on the phone, so Corridor opens and shows assets and rail km with no reception. Only tiles you actually view are
// kept (no bulk downloading), up to MAX_TILES, oldest dropped first.
const V = 'corridor-202612010413', TILES = 'corridor-tiles', MAX_TILES = 6000;
const SHELL = ['./', 'manifest.webmanifest', 'manifest-private.webmanifest', 'data/sa.json', 'data/osm-signalling.json', 'data/private.bin',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/private/icon.svg', 'icons/private/icon-192.png', 'icons/private/apple-touch-icon.png',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'];
const TILE_HOST = /(^|\.)tile\.openstreetmap\.org$|^server\.arcgisonline\.com$|(^|\.)tiles\.openrailwaymap\.org$/;
const STATIC_HOST = /^(cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/;

self.addEventListener('install', e => {
  self.skipWaiting();
  // each file on its own, so one missing file doesn't stop the rest being saved
  e.waitUntil(caches.open(V).then(c => Promise.allSettled(SHELL.map(u => c.add(new Request(u, { cache: 'reload' }))))));
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== V && k !== TILES) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (TILE_HOST.test(u.hostname)) return e.respondWith(tile(req));
  if (STATIC_HOST.test(u.hostname)) return e.respondWith(cacheFirst(req));
  if (u.origin !== location.origin || u.pathname.endsWith('/sw.js')) return; // routing, search and live map data go straight out
  // the page is stored once, whatever is after the ? (the unlock code), so the home-screen icon opens it offline
  const scope = new URL('./', self.registration.scope).href;
  const key = req.mode === 'navigate' || u.href.split('?')[0] === scope || u.pathname.endsWith('/index.html') ? scope : u.origin + u.pathname;
  e.respondWith(netFirst(req, key));
});

// newest copy when there's signal; the saved copy straight away with none, or after 4 s on a weak signal
async function netFirst(req, key) {
  const c = await caches.open(V);
  const net = fetch(req).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
  const saved = await c.match(key);
  if (!saved) return net;
  return Promise.race([net.catch(() => saved), new Promise(r => setTimeout(() => r(saved), 4000))]);
}
async function cacheFirst(req) {
  const c = await caches.open(V), hit = await c.match(req.url); if (hit) return hit;
  const r = await fetch(req); if (r.ok || r.type === 'opaque') c.put(req.url, r.clone()); return r;
}
let puts = 0;
async function tile(req) {
  const c = await caches.open(TILES), hit = await c.match(req.url); if (hit) return hit;
  try {
    const r = await fetch(req);
    if (r.ok && r.type !== 'opaque') { await c.put(req.url, r.clone()); if (++puts % 200 === 0) trim(c); }
    return r;
  } catch { return new Response('', { status: 504 }); }
}
async function trim(c) { const ks = await c.keys(); for (const k of ks.slice(0, Math.max(0, ks.length - MAX_TILES))) await c.delete(k); }
