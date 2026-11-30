/* Routiq service worker: offline access to locally cached travel data.
   - App shell + static assets: cache-first / stale-while-revalidate
   - Personal GET APIs (places, trips, itineraries, journal…): network-first, cached copy when offline
   - Never caches auth, Google photo proxy, or any non-GET request. Caches are wiped on logout. */
const VERSION = "v1";
const STATIC = `routiq-static-${VERSION}`;
const DATA = `routiq-data-${VERSION}`;
const PAGES = `routiq-pages-${VERSION}`;
const DATA_PATHS = [/^\/api\/(places|trips|collections|journal|stats|map|visits|expenses|categories|tags|settings|config)(\/|$|\?)/, /^\/api\/files\//];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(PAGES).then((c) => c.add("/offline")).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => { for (const k of await caches.keys()) if (![STATIC, DATA, PAGES].includes(k)) await caches.delete(k); await self.clients.claim(); })());
});
self.addEventListener("message", (e) => {
  if (e.data === "clear-user-data") e.waitUntil(Promise.all([caches.delete(DATA), caches.delete(PAGES)]));
});

self.addEventListener("fetch", (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    e.respondWith(caches.open(STATIC).then(async (c) => { const hit = await c.match(req); if (hit) return hit; const res = await fetch(req); if (res.ok) c.put(req, res.clone()); return res; }));
    return;
  }
  if (DATA_PATHS.some((re) => re.test(url.pathname + url.search))) {
    e.respondWith((async () => {
      const c = await caches.open(DATA);
      try { const res = await fetch(req); if (res.ok) c.put(req, res.clone()); return res; }
      catch { const hit = await c.match(req); if (hit) return hit; return new Response(JSON.stringify({ error: "Offline and not cached" }), { status: 503, headers: { "Content-Type": "application/json" } }); }
    })());
    return;
  }
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      const c = await caches.open(PAGES);
      try { const res = await fetch(req); if (res.ok && res.type === "basic") c.put(req, res.clone()); return res; }
      catch { return (await c.match(req)) || (await c.match("/offline")) || new Response("Offline", { status: 503 }); }
    })());
  }
});
