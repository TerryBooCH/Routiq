/*
 * Routiq offline fallback. Pages always come from the network (so you never see an old version of the
 * app); only when the network fails does a page request get /offline.html, which shows the offline
 * copies of your trips (kept in this browser by the app) read-only.
 */
const CACHE = "routiq-offline-v1";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(new Request("/offline.html", { cache: "reload" }))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || req.mode !== "navigate") return;
  e.respondWith(fetch(req).catch(async () => (await caches.match("/offline.html")) || new Response("You're offline.", { status: 503, headers: { "content-type": "text/plain" } })));
});
