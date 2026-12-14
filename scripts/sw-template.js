// Service worker template. scripts/build-sw.mjs fills in the version and file list.
// Offline-first: everything the app needs is precached on install and served from cache.
const VERSION = __SW_VERSION__;
const PRECACHE_URLS = __PRECACHE_URLS__;
const CACHE = `pdfdark-${VERSION}`;
const scope = self.registration.scope;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // cache: "reload" bypasses the HTTP cache so a new version never precaches stale files.
      await Promise.all(
        PRECACHE_URLS.map(async (path) => {
          const response = await fetch(new Request(new URL(path, scope), { cache: "reload" }));
          if (!response.ok) throw new Error(`Precache failed: ${path} (${response.status})`);
          await cache.put(new URL(path, scope), response);
        }),
      );
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("pdfdark-") && key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

// The page asks for activation only when the user accepts the "update ready" prompt, so a
// PDF being read is never reloaded out from under them.
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  // Next.js prefetches routes with HEAD; answer those from the cache too.
  if (request.method !== "GET" && request.method !== "HEAD") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(scope)) return;
  event.respondWith(respond(request, url));
});

// A worker's location comes from its script response's URL. A response straight from the
// cache carries the stored URL, which has no "#fragment", so a worker started as
// "worker.js#params=..." would lose its config (Turbopack workers read it from the hash).
// A synthetic Response has no URL of its own, so the worker keeps the request URL instead.
async function withRequestUrl(cached) {
  return new Response(await cached.blob(), { status: 200, headers: cached.headers });
}

async function respond(request, url) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true, ignoreMethod: true });
  if (hit) return request.destination === "worker" ? withRequestUrl(hit) : hit;
  try {
    return await fetch(request);
  } catch (error) {
    if (request.mode === "navigate") {
      const fallback = await cache.match(new URL("./", scope));
      if (fallback) return fallback;
    }
    throw error;
  }
}
