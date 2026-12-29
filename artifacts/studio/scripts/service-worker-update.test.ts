import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const origin = "https://studio.test";
const scope = `${origin}/app/`;
const workerScript = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");

function createClient(id: string, url: string) {
  const navigations: string[] = [];
  return {
    id,
    type: "window",
    url,
    navigations,
    postMessage() {},
    async navigate(next: string) {
      navigations.push(next);
    },
  };
}

function createCaches(beforePut?: (request: Request) => Promise<void | false>) {
  const buckets = new Map<string, Map<string, Response>>();
  async function open(name: string) {
    const bucket = buckets.get(name) ?? new Map<string, Response>();
    buckets.set(name, bucket);
    return {
      keys: async () => [...bucket.keys()].map((url) => new Request(url)),
      match: async (request: Request) => bucket.get(request.url)?.clone(),
      put: async (request: Request, response: Response) => {
        if (await beforePut?.(request) === false) return;
        bucket.set(request.url, response.clone());
      },
    };
  }
  return {
    open,
    buckets,
    keys: async () => [...buckets.keys()],
    delete: async (name: string) => buckets.delete(name),
    match: async (request: Request, options: { cacheName: string }) =>
      buckets.get(options.cacheName)?.get(request.url)?.clone(),
  };
}

function createWorker(
  version = "next",
  caches = createCaches(),
  fetchResponse: () => Promise<Response> = async () =>
    new Response("removed from host", { status: 404 }),
  precache: string[] = [],
) {
  const handlers = new Map<string, (event: unknown) => void>();
  const clients: ReturnType<typeof createClient>[] = [];
  const networkRequests: string[] = [];
  let activationsRequested = 0;
  const source = workerScript
    .replace("__SN_PRECACHE_URLS__", JSON.stringify(precache))
    .replace("__SN_SW_VERSION__", version);
  runInNewContext(source, {
    URL,
    Request: class extends Request {
      constructor(input: string | URL, init?: RequestInit) {
        super(new URL(input, origin), init);
      }
    },
    Response,
    self: {
      registration: { scope },
      location: { origin },
      addEventListener: (type: string, handler: (event: unknown) => void) =>
        handlers.set(type, handler),
      skipWaiting: async () => { activationsRequested++; },
      clients: {
        claim: async () => undefined,
        matchAll: async (options: { type: string; includeUncontrolled?: boolean }) => {
          assert.equal(options.type, "window");
          assert.ok(!options.includeUncontrolled);
          return clients;
        },
      },
    },
    fetch: async (request: Request) => {
      networkRequests.push(request.url);
      return fetchResponse();
    },
    caches,
  });
  async function dispatch(type: string, fields = {}) {
    let work: Promise<void> | undefined;
    handlers.get(type)!({
      waitUntil: (operation: Promise<void>) => { work = operation; },
      ...fields,
    });
    await work;
  }
  return {
    clients,
    networkRequests,
    get activationsRequested() { return activationsRequested; },
    install: () => dispatch("install"),
    activate: () => dispatch("activate"),
    async confirm(urls: string[]) {
      let ready: boolean | undefined;
      await dispatch("message", {source: createClient("editor", scope + "studio"), origin,
        data: {type: "CHECK_STUDIO_CACHE", urls}, ports: [{postMessage: (ok:boolean) => {ready=ok;}}]});
      return ready;
    },
    message: (client: Pick<ReturnType<typeof createClient>, "id" | "type" | "url">,
      data = { type: "SKIP_WAITING" } as { type: string; reloadOnAlreadyActive?: boolean },
      messageOrigin = origin) => dispatch("message", { source: client, data, origin: messageOrigin }),
    async fetch(url: string) {
      let response: Promise<Response> | undefined;
      const writes: Promise<void>[] = [];
      handlers.get("fetch")!({
        request: new Request(url),
        respondWith: (value: Promise<Response>) => { response = value; },
        waitUntil: (work: Promise<void>) => { writes.push(work); },
      });
      assert.ok(response);
      const result = await response;
      await Promise.all(writes);
      return result;
    },
  };
}

function buildResponse(mime: string, body = "chunk") {
  return new Response(body, { headers: { "content-type": mime } });
}

function withShell(version: string, caches = createCaches()) {
  caches.buckets.set("sn-studio-shell-" + version, new Map([
    [scope + "index.html", buildResponse("text/html", "<html></html>")],
  ]));
  return caches;
}

test("offline readiness requires a readable navigation shell even with valid chunks", async () => {
  const caches = createCaches();
  const worker = createWorker("empty", caches, async () => buildResponse("text/javascript"));
  const chunk = scope + "assets/App-aBcD1234.js";
  assert.equal(await worker.confirm([chunk]), false);
  const shell = await caches.open("sn-studio-shell-empty");
  await shell.put(new Request(scope), buildResponse("text/html"));
  assert.equal(await worker.confirm([chunk]), true);
  await shell.put(new Request(scope + "index.html"), buildResponse("text/plain"));
  assert.equal(await worker.confirm([chunk]), false);
});

test("a resolved cache write without a readable file cannot confirm offline readiness", async () => {
  let drop = true;
  const caches = withShell("silent", createCaches(async () => { if (drop) return false as const; }));
  const worker = createWorker("silent", caches, async () => buildResponse("text/javascript"));
  const chunk = scope + "assets/App-aBcD1234.js";
  assert.equal(await worker.confirm([chunk]), false);
  drop = false;
  assert.equal(await worker.confirm([chunk]), true);
  assert.equal(await worker.confirm([chunk]), true);
  assert.deepEqual(worker.networkRequests, [chunk, chunk]);
});

test("offline readiness also checks required entry assets absent from the resource timeline", async () => {
  const entry = "assets/index-aBcD1234.js";
  const chunk = scope + "assets/App-aBcD1234.js";
  const caches = withShell("entry");
  await (await caches.open("sn-studio-runtime-entry")).put(new Request(chunk), buildResponse("text/javascript"));
  const worker = createWorker("entry", caches, async () => buildResponse("text/html"), [entry]);
  assert.equal(await worker.confirm([chunk]), false);
  assert.deepEqual(worker.networkRequests, [scope + entry]);
});

test("a 200 HTML fallback or redirected build response cannot poison retry or offline readiness", async () => {
  for (const [name, mime] of [
    ["App-aBcD1234.js", "application/javascript; charset=utf-8"],
    ["editor-FG4oo_33.css", "text/css; charset=utf-8"],
  ] as const) {
    const url = scope + "assets/" + name;
    const redirected = Object.defineProperty(buildResponse(mime), "redirected", { value: true });
    const replies = [buildResponse("text/html"), redirected, buildResponse("text/html"), buildResponse(mime)];
    const worker = createWorker("retry", withShell("retry"), async () => replies.shift()!);
    assert.equal((await worker.fetch(url)).status, 502);
    assert.equal((await worker.fetch(url)).status, 502);
    assert.equal(await worker.confirm([url]), false);
    assert.equal(await (await worker.fetch(url)).text(), "chunk");
    assert.equal(await worker.confirm([url]), true);
    assert.equal(await (await worker.fetch(url)).text(), "chunk");
    assert.equal(worker.networkRequests.length, 4);
  }
});

test("invalid build entries in earlier caches are ignored and a valid response repairs the runtime", async () => {
  const url = scope + "assets/App-aBcD1234.js";
  const caches = createCaches();
  for (const bucket of ["sn-studio-shell-repair", "sn-studio-runtime-repair", "sn-studio-previous-build-assets"]) {
    await (await caches.open(bucket)).put(new Request(url), buildResponse("text/html", "wrong"));
  }
  const worker = createWorker("repair", caches, async () => buildResponse("text/javascript", "fixed"));
  assert.equal(await (await worker.fetch(url)).text(), "fixed");
  assert.equal(await (await worker.fetch(url)).text(), "fixed");
  assert.deepEqual(worker.networkRequests, [url]);
});

test("an HTML fallback for a required entry module fails installation before activation", async () => {
  const worker = createWorker("bad", createCaches(), async () => buildResponse("text/html"), ["assets/index-abcdefgh.js"]);
  await assert.rejects(worker.install(), /Failed to precache .*index-abcdefgh\.js/);
});

test("first controlled editor backfills immutable chunks only once and refuses unrelated URLs", async () => {
  const worker = createWorker("prime", withShell("prime"), async () =>
    new Response("export default 1", {headers: {"content-type":"text/javascript"}}));
  const chunk = scope + "assets/App-aBcD1234.js";
  for (const name of [scope+"api/private", "https://else.test/app/assets/App-aBcD1234.js", scope+"assets/beat.wav", chunk+"?v=0"]) {
    assert.equal(await worker.confirm([name]), false);
  }
  assert.equal(await worker.confirm([chunk, chunk]), true);
  assert.equal(await worker.confirm([chunk]), true);
  assert.equal((await worker.fetch(chunk)).status, 200);
  assert.deepEqual(worker.networkRequests, [chunk]);
  const broken = createWorker("missing", withShell("missing"), async () => new Response("<html/>", {headers:{"content-type":"text/html"}}));
  assert.equal(await broken.confirm([chunk]), false);
});

test("editor backfill overlaps at most three writes and waits for the last write", async () => {
  let active = 0, peak = 0, writes = 0;
  const release = Promise.withResolvers<void>();
  const caches = createCaches(async () => {
    peak = Math.max(peak, ++active);
    writes++;
    await release.promise;
    active--;
  });
  const worker = createWorker("limited", withShell("limited", caches), async () => buildResponse("text/javascript", "script"));
  const urls = Array.from({length: 8}, (_, i) => scope + "assets/part"+i+"-abcd1234.js");
  const invalid = createWorker("invalid", withShell("invalid"), async () => buildResponse("text/javascript", "script"));
  assert.equal(await invalid.confirm([...urls, scope + "audio.wav"]), false);
  assert.equal(invalid.networkRequests.length, 0);
  const result = worker.confirm(urls);
  await new Promise(resolve => setImmediate(resolve));
  release.resolve();
  assert.equal(writes, 3);
  assert.equal(await result, true);
  assert.equal(peak, 3);
  assert.equal(writes, urls.length);
  assert.equal(active, 0);
});

test("precache consumes each response before opening the next fetch", async () => {
  const entered = Promise.withResolvers<void>();
  const finishWrite = Promise.withResolvers<void>();
  const caches = createCaches(async (request) => {
    if (request.url === scope) {
      entered.resolve();
      await finishWrite.promise;
    }
  });
  const worker = createWorker("next", caches, async () => new Response("shell"));
  const installed = worker.install();
  await entered.promise;
  assert.deepEqual(worker.networkRequests, [scope]);
  finishWrite.resolve();
  await installed;
  assert.equal(worker.networkRequests.length, 6);
  assert.equal(caches.buckets.get("sn-studio-shell-next")!.size, 6);
});

test("waiting worker activates without navigating the old Studio shell", async () => {
  const worker = createWorker();
  const tab = createClient("a", `${scope}studio`);
  await worker.message(tab);
  assert.equal(worker.activationsRequested, 1);
  assert.deepEqual(tab.navigations, []);
});

test("active worker reloads only the legacy Studio tab that requests an update", async () => {
  const worker = createWorker();
  const tab = createClient("a", `${scope}studio?mode=basic#transport`);
  const otherTab = createClient("b", `${scope}studio`);
  worker.clients.push(tab, otherTab);
  await worker.message(tab);
  assert.deepEqual(tab.navigations, [tab.url]);
  assert.deepEqual(otherTab.navigations, []);
  assert.equal(worker.activationsRequested, 0);
});

test("legacy update stays in Studio when the browser reports the landing creation URL", async () => {
  const worker = createWorker();
  const tab = createClient("a", scope);
  worker.clients.push(tab);
  await worker.message(tab);
  assert.deepEqual(tab.navigations, [`${scope}studio`]);
});

test("current clients own their reload and invalid legacy senders cannot navigate", async () => {
  const worker = createWorker();
  const tab = createClient("a", `${scope}studio`);
  worker.clients.push(tab);
  await worker.message(tab, { type: "SKIP_WAITING", reloadOnAlreadyActive: false });
  await worker.message(tab, { type: "SKIP_WAITING" }, "https://elsewhere.test");
  await worker.message({ ...tab, url: `${origin}/other/studio` });
  await worker.message({ ...tab, type: "worker" });
  assert.deepEqual(tab.navigations, []);
  assert.equal(worker.activationsRequested, 1);
});

test("only the latest warmed fingerprinted scripts and styles survive a worker upgrade", async () => {
  const caches = createCaches();
  const oldChunk = `${scope}assets/Studio-DedE333x.js`;
  const oldStyle = `${scope}assets/style-A_c-348x.css`;
  const outdatedChunk = `${scope}assets/Older-A1A1A1A1.js`;
  const assetCache = await caches.open("sn-studio-runtime-older");
  await assetCache.put(new Request(outdatedChunk), new Response("too old"));

  const oldRuntime = await caches.open("sn-studio-runtime-old");
  for (const url of [oldChunk, oldStyle, `${scope}assets/unhashed.js`, `${scope}index.html`,
    `${scope}samples/factory/vcsl/sample.wav`, `${origin}/other/assets/Other-B2B2B2B2.js`]) {
    await oldRuntime.put(new Request(url), buildResponse(url.endsWith(".css") ? "text/css" : "text/javascript", `cached ${url}`));
  }
  await oldRuntime.put(new Request(scope + "assets/Bad-1234abcd.js"), buildResponse("text/html"));
  await caches.open("sn-studio-shell-old");
  await caches.open("another-app");

  const next = createWorker("next", caches);
  await next.activate();
  assert.deepEqual([...caches.buckets.get("sn-studio-previous-build-assets")!.keys()], [oldChunk, oldStyle]);
  assert.deepEqual(await caches.keys(), ["another-app", "sn-studio-previous-build-assets", "sn-studio-runtime-next"]);
  assert.equal(await (await next.fetch(oldChunk)).text(), `cached ${oldChunk}`);
  assert.deepEqual(next.networkRequests, []);

  const following = createWorker("following", caches);
  await following.activate();
  assert.equal(caches.buckets.has("sn-studio-previous-build-assets"), false);
  assert.equal((await following.fetch(oldChunk)).status, 404);
  assert.deepEqual(following.networkRequests, [oldChunk]);
});
