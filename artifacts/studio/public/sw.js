/* Shotgun Ninjas Virtual Studio — service worker.
 * Hand-rolled to keep the dep tree small. The CACHE_VERSION token is
 * replaced at build time by the snVirtualStudioPwaPlugin in vite.config.ts
 * so every new build invalidates the prior cache and triggers the in-app
 * "App Update Available" toast. */
const CACHE_VERSION = "__SN_SW_VERSION__";
const SHELL_CACHE = `sn-studio-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE_PREFIX = "sn-studio-runtime-";
const RUNTIME_CACHE = RUNTIME_CACHE_PREFIX + CACHE_VERSION;
const PREVIOUS_ASSET_CACHE = "sn-studio-previous-build-assets";
const BASE = new URL(self.registration.scope).pathname;
const BUILD_ASSET_ROOT = BASE + "assets/";
const STUDIO_URL = new URL("studio", self.registration.scope);

// Build-time injected: only the entry JS/CSS referenced by index.html. Lazy
// Studio and panel chunks are cached on demand so visiting the landing page
// does not download the complete DAW in the background.
const BUILD_ASSETS = __SN_PRECACHE_URLS__;

// Always-precached app shell.
const SHELL_URLS = Array.from(new Set([
  BASE,
  BASE + "index.html",
  BASE + "manifest.webmanifest",
  BASE + "favicon.svg",
  BASE + "pwa-icon.svg",
  BASE + "pwa-icon-maskable.svg",
  ...BUILD_ASSETS.map((p) => BASE + p),
]));

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // Drain each response before fetching the next, so unread response
      // bodies cannot occupy all connections and stall the shell install.
      // Installation succeeds only after every required cache write finishes.
      for (const url of SHELL_URLS) {
        const request = new Request(url, { cache: "reload" });
        const response = await fetch(request);
        const target = new URL(request.url);
        if (!response.ok || (isFingerprintedBuildAsset(target) && !validBuildResponse(target, response))) {
          throw new Error(`Failed to precache ${url}: ${response.status}`);
        }
        await cache.put(request, response);
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      // Keep warmed immutable chunks available to pages that have not yet
      // accepted the upgrade, even if the host has replaced its build assets.
      const previousRuntime = keys.reverse().find((key) =>
        key.startsWith(RUNTIME_CACHE_PREFIX) && key !== RUNTIME_CACHE);
      await retainPreviousAssets(previousRuntime);
      await Promise.all(
        keys
          .filter(
            (k) =>
              (k.startsWith("sn-studio-shell-") && k !== SHELL_CACHE) ||
              (k.startsWith(RUNTIME_CACHE_PREFIX) && k !== RUNTIME_CACHE),
          )
          .map((k) => caches.delete(k)),
      );
      // Record this generation even if it handles no cacheable fetches.
      await caches.open(RUNTIME_CACHE);
      await self.clients.claim();
      // Tell every controlled client the new SW is in charge so the
      // app can flip its "Offline Ready" indicator without a reload.
      const clients = await self.clients.matchAll({ type: "window" });
      for (const c of clients) c.postMessage({ type: "SW_ACTIVATED", version: CACHE_VERSION });
    })(),
  );
});

function isFingerprintedBuildAsset(url) {
  return url.origin === self.location.origin && url.pathname.startsWith(BUILD_ASSET_ROOT) &&
    /^[\w.-]+-[\w-]{8}\.(?:js|css)$/.test(url.pathname.slice(BUILD_ASSET_ROOT.length));
}

// Hosts can return an HTML fallback with status 200 during a rollout. Never
// promote one to an immutable hit, even if an earlier worker cached it.
function validBuildResponse(url, response) {
  if (!response || response.status !== 200 || response.redirected) return false;
  const mime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  return url.pathname.endsWith(".js")
    ? /^(?:application|text)\/(?:x-)?(?:java|ecma)script$/.test(mime)
    : mime === "text/css";
}

async function retainPreviousAssets(previousRuntime) {
  try {
    await caches.delete(PREVIOUS_ASSET_CACHE);
    if (!previousRuntime) return;
    const source = await caches.open(previousRuntime);
    const requests = (await source.keys()).filter((request) =>
      isFingerprintedBuildAsset(new URL(request.url)));
    if (requests.length === 0) return;
    const retained = await caches.open(PREVIOUS_ASSET_CACHE);
    for (const request of requests) {
      const response = await source.match(request);
      if (validBuildResponse(new URL(request.url), response)) await retained.put(request, response);
    }
  } catch {
    // Cache eviction or quota pressure must not prevent a working upgrade.
  }
}

async function cachedDocument(shell) {
  const scope = self.registration.scope;
  return (await shell.match(new Request(new URL("index.html", scope)))) ||
    (await shell.match(new Request(scope)));
}

async function fillStudioCache(urls) {
  if (!Array.isArray(urls) || !urls.length || urls.length > 160) return false;
  // Resource timing may have evicted the entry JS and CSS by the time the
  // editor is ready. Check the worker's own entry list as well.
  const required = BUILD_ASSETS.map(name => new URL(name, self.registration.scope).href);
  const files = Array.from(new Set([...urls, ...required]), name => new URL(name));
  if (files.some(url => !isFingerprintedBuildAsset(url) || url.search || url.hash || url.username || url.password)) return false;
  const cache = await caches.open(RUNTIME_CACHE);
  const shell = await caches.open(SHELL_CACHE);
  const document = await cachedDocument(shell);
  if (document?.status !== 200 || !/^text\/html(?:;|$)/i.test(document.headers.get("content-type") || "")) return false;
  // The worker is active here. Bound parallelism and drain each body before
  // reusing its slot. Keep installation sequential on constrained browsers.
  async function fill(url) {
    const request = new Request(url.href, { cache: "force-cache", mode: "same-origin" });
    if (validBuildResponse(url, await shell.match(request)) ||
        validBuildResponse(url, await cache.match(request))) return true;
    const response = await fetch(request);
    if (!validBuildResponse(url, response)) return false;
    await cache.put(request, response);
    // Some stores resolve put() without retaining an entry. Confirm that
    // the same request will actually find a usable script or stylesheet.
    return validBuildResponse(url, await cache.match(request));
  }
  for (let i = 0; i < files.length; i += 3) {
    const results = await Promise.all(files.slice(i, i + 3).map(url => fill(url).catch(() => false)));
    if (!results.every(Boolean)) return false;
  }
  return true;
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "CHECK_STUDIO_CACHE") {
    const port = event.ports?.[0];
    if (!port || event.origin !== self.location.origin || event.source?.type !== "window" ||
        !event.source.url.startsWith(self.registration.scope)) return;
    event.waitUntil(fillStudioCache(event.data.urls).catch(() => false).then(ok => port.postMessage(ok)));
    return;
  }
  if (event.data?.type !== "SKIP_WAITING" || event.origin !== self.location.origin) return;
  const source = event.source;
  if (source?.type !== "window" || !source.url.startsWith(self.registration.scope)) return;

  event.waitUntil((async () => {
    if (event.data.reloadOnAlreadyActive === false) {
      await self.skipWaiting();
      return;
    }

    // Older Studio tabs listen only for controllerchange after clicking the
    // update button. If another tab already switched the controller, deliver
    // that explicit reload to the sender without touching sibling windows.
    const clients = await self.clients.matchAll({ type: "window" });
    const client = clients.find((candidate) => candidate.id === source.id);
    if (!client) {
      await self.skipWaiting();
      return;
    }
    const url = new URL(client.url);
    // The Client URL can be the document's creation URL after SPA routing.
    // The legacy update control is only available inside Studio.
    const target = url.pathname === STUDIO_URL.pathname ? url : STUDIO_URL;
    await client.navigate?.(target.href).catch(() => undefined);
  })());
});

/** True for things we never want to cache (user samples live in IndexedDB
 * as Blobs, and POSTs / streaming media are out of scope). */
function isUncacheable(request, url) {
  if (request.method !== "GET") return true;
  if (url.protocol === "blob:" || url.protocol === "data:") return true;
  if (url.origin !== self.location.origin) return true;
  // Vite HMR / dev endpoints — never intercept while developing.
  if (url.pathname.includes("/@vite/") || url.pathname.includes("/@react-refresh"))
    return true;
  if (url.pathname.endsWith(".hot-update.json")) return true;
  // Range requests should pass through. Factory instruments are immutable
  // build assets and may be runtime-cached after first use; user/imported
  // samples remain IndexedDB/network-owned and never enter Cache Storage.
  if (request.headers.get("range")) return true;
  if (isFactorySample(url)) return false;
  // Other audio/video requests and worklets should pass through.
  if (request.destination === "audio" || request.destination === "video") return true;
  if (url.pathname.includes("/api/")) return true;
  if (url.pathname.includes("/samples/") || url.pathname.includes("/user-samples/"))
    return true;
  return false;
}

function isFactorySample(url) {
  return url.pathname.includes("/samples/factory/vcsl/");
}

function normalizedPath(url) {
  return url.pathname.endsWith("/") ? url.pathname : url.pathname.replace(/\/$/, "");
}

function isShellUrl(url) {
  const path = normalizedPath(url);
  return SHELL_URLS.some((entry) => normalizedPath(new URL(entry, self.location.origin)) === path);
}

function isStaticAsset(request, url) {
  if (isShellUrl(url)) return true;
  if (isFactorySample(url)) {
    return request.destination === "" || request.destination === "audio";
  }
  if (url.pathname.startsWith(BUILD_ASSET_ROOT)) {
    return ["script", "style", "worker", "font", "image", ""].includes(request.destination);
  }
  return ["manifest", "font", "image"].includes(request.destination);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (isUncacheable(request, url)) return;

  // Navigation: network-first with cached index.html fallback so the
  // app shell still boots when the user is offline.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          // A host routing error must not replace the working offline shell
          // with a 404/500 body. Preserve the HTTP error for the online visit.
          if (fresh.ok) {
            const cache = await caches.open(SHELL_CACHE);
            cache.put(BASE + "index.html", fresh.clone()).catch(() => undefined);
          }
          return fresh;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          const cached = await cachedDocument(cache);
          if (cached) return cached;
          return new Response(
            "<h1>Offline</h1><p>Studio is offline and the cached shell is missing. Reconnect once to install it.</p>",
            { status: 503, headers: { "Content-Type": "text/html" } },
          );
        }
      })(),
    );
    return;
  }

  // Static app-shell assets only: cache-first with background refresh.
  // Do not cache arbitrary same-origin GETs; user projects and samples live
  // in IndexedDB and future runtime endpoints must stay network-owned.
  if (!isStaticAsset(request, url)) return;

  event.respondWith(
    (async () => {
      const shellCache = await caches.open(SHELL_CACHE);
      const shellCached = await shellCache.match(request);
      const immutable = isFingerprintedBuildAsset(url);
      if (shellCached && (!immutable || validBuildResponse(url, shellCached))) return shellCached;

      const cache = await caches.open(RUNTIME_CACHE);
      const cached = await cache.match(request);
      if (immutable) {
        if (validBuildResponse(url, cached)) return cached;
        const previous = await caches.match(request, { cacheName: PREVIOUS_ASSET_CACHE });
        if (validBuildResponse(url, previous)) return previous;
        // A stale HTTP cache entry can survive clearing Cache Storage. On a
        // miss refresh both on this attempt so the next reload can recover.
        const response = await fetch(request, { cache: "reload" }).catch(() => null);
        if (!response) return new Response("", { status: 504, statusText: "Offline" });
        if (!response.ok) return response;
        if (!validBuildResponse(url, response)) return new Response("", { status: 502, statusText: "Invalid build asset" });
        event.waitUntil(cache.put(request, response.clone()).catch(() => undefined));
        return response;
      }
      const network = fetch(request)
        .then((res) => {
          if (res && res.ok && res.type === "basic") {
            cache.put(request, res.clone()).catch(() => undefined);
          }
          return res;
        })
        .catch(() => null);
      if (cached) {
        // Fire-and-forget revalidation.
        network.catch(() => undefined);
        return cached;
      }
      const fresh = await network;
      if (fresh) return fresh;
      return new Response("", { status: 504, statusText: "Offline" });
    })(),
  );
});
