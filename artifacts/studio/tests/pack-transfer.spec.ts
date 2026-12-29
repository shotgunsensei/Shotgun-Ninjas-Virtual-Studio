import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test.use({ serviceWorkers: "block" });

async function open(page: Page, touchPoints?: number) {
  // Headless Chrome can inherit a Windows digitizer even with hasTouch: false.
  // Isolate the hardware signal for the budget cases only, leaving viewport
  // and pointer media queries to the browser.
  if (touchPoints !== undefined) {
    await page.addInitScript(points => {
      Object.defineProperty(navigator, "maxTouchPoints", { value: points, configurable: true });
    }, touchPoints);
  }
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().waitFor();
}

for (const [kind, width, height, touchPoints, expectedPeak] of [
  ["desktop", 1480, 940, 0, 4],
  ["touch-desktop", 1480, 940, 10, 2],
  ["phone", 390, 844, 1, 2],
] as const) {
  test.describe(kind, () => {
    test.use({ viewport: { width, height }, hasTouch: kind === "phone" });
    test("Hollow Five fetches exactly 104 verified FLACs and rechecks from cache", async ({ page, browser }, info) => {
      test.setTimeout(60000);
      await open(page, touchPoints);
      const result = await page.evaluate(async (delay) => {
        const { addRecordedBank, installed, profileInfo } = await import("/src/lib/creative/shogun.ts");
        const { getStore } = await import("/src/store.ts");
        const signal = new AbortController().signal;
        const before = getStore().state.project;
        const original = window.fetch;
        const paths = new Set<string>();
        const progress: number[] = [];
        let calls = 0, peak = 0, pending = 0;
        window.fetch = async (input, init) => {
          if (!String(input).includes("/fret/")) return original(input, init);
          paths.add(String(input));
          calls++;
          peak = Math.max(peak, ++pending);
          try {
            // Wait before calling the real localhost server. The first file
            // is intentionally slower so completion order differs from SFZ order.
            const ms = calls === 1 ? delay * 2 : delay;
            await new Promise(resolve => window.setTimeout(resolve, ms));
            return await original(input, init);
          } finally { pending--; }
        };
        try {
          const initial = await installed("finger");
          const start = performance.now();
          await addRecordedBank("finger", "install", signal, done => progress.push(done));
          const coldMs = Math.round(performance.now() - start), coldCalls = calls;
          const warmStart = performance.now();
          await addRecordedBank("finger", "install", signal, () => {});
          return {
            initial, delayMs: delay, coldMs, warmMs: Math.round(performance.now() - warmStart),
            coldCalls, warmCalls: calls - coldCalls, unique: paths.size, peak, pending,
            stored: await installed("finger"), ...profileInfo("finger"),
            unchanged: before === getStore().state.project, steps: progress.length,
            ordered: progress.every((value, i) => value === i + 1),
          };
        } finally {
          window.fetch = original;
        }
      }, 60);
      const data = JSON.stringify({ browser: browser.version(), width, height, simulatedTouchPoints: touchPoints, ...result }, null, 2) + "\n";
      await info.attach("measurements", { body: data, contentType: "application/json" });
      if (process.env.STUDIO_PACK_REPORT) {
        await mkdir(process.env.STUDIO_PACK_REPORT, { recursive: true });
        await writeFile(join(process.env.STUDIO_PACK_REPORT, kind + ".json"), data);
      }
      expect(result).toMatchObject({
        initial: 0, coldCalls: 104, warmCalls: 0, unique: 104, stored: 104, steps: 104,
        pending: 0, bytes: 2894092, count: 104, unchanged: true, ordered: true,
        peak: expectedPeak,
      });
    });
  });
}

test("cancelling an install preserves exactly the ordered prefix and releases ownership for resume", async ({ page }) => {
  await open(page);
  const result = await page.evaluate(async () => {
    const { addRecordedBank, installed, removeShogun } = await import("/src/lib/creative/shogun.ts");
    const { default: entries } = await import("/src/lib/creative/fret.json");
    const original = window.fetch;
    const controller = new AbortController();
    const progress: number[] = [];
    const requests: string[] = [];
    const error = (e: Error) => e.name === "AbortError" ? e.name : e.message;
    const install = () => addRecordedBank("finger", "install", new AbortController().signal, () => {});
    const conflict = await navigator.locks.request("sn-recorded-bank", () => install().catch(error));
    const first = addRecordedBank("finger", "install", controller.signal, n => {
      progress.push(n);
      if (n === 3) controller.abort();
    }).catch(error);
    const other = await install().catch(error);
    const removal = await removeShogun("finger").catch(error);
    const cancelled = await first;
    const prefix = entries.finger.slice(0, 3).map(r => r.sha256);
    const cache = await caches.open("sn-instruments-fret-finger-v1");
    const retained = (await cache.keys()).map(k => k.url.split("/").at(-1)!.split(".")[0]);
    window.fetch = async (input, init) => {
      if (String(input).includes("/fret/")) requests.push(String(input));
      return original(input, init);
    };
    try {
      await install();
      return {
        conflict, other, removal, progress, cancelled, retained, prefix,
        requests: requests.length, unique: new Set(requests).size, stored: await installed("finger"),
        repeated: requests.some(url => prefix.some(hash => url.includes(hash))),
      };
    } finally { window.fetch = original; }
  });
  expect(result.retained).toEqual(result.prefix);
  for (const error of [result.conflict, result.other, result.removal])
    expect(error).toContain("Another instrument transfer is active");
  expect(result).toMatchObject({
    progress: [1, 2, 3], cancelled: "AbortError", requests: 101, unique: 101, stored: 104, repeated: false,
  });
});

test("a corrupt concurrent take aborts a stalled first read and leaves no writes", async ({ page }) => {
  await open(page);
  const result = await page.evaluate(async () => {
    const { addRecordedBank, installed } = await import("/src/lib/creative/shogun.ts");
    const { default: { finger } } = await import("/src/lib/creative/fret.json");
    const original = window.fetch;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    let stopped = false, pending = 0, committed = 0;
    window.fetch = async (input, init) => {
      const path = String(input);
      if (!path.includes("/fret/")) return original(input, init);
      pending++;
      try {
        if (path.includes(finger[0].sha256)) {
          const signal = init!.signal!;
          return await new Promise<Response>((_, reject) => {
            signal.addEventListener("abort", () => {
              stopped = true;
              reject(signal.reason);
            }, { once: true });
          });
        }
        const response = await original(input, init);
        if (!path.includes(finger[1].sha256)) return response;
        const data = new Uint8Array(await response.arrayBuffer());
        data[0] ^= 1; // Same declared length, invalid SHA-256.
        return new Response(data);
      } finally { pending--; }
    };
    try {
      const error = await addRecordedBank("finger", "install", controller.signal, n => { committed = n; })
        .catch(e => e.message);
      return { error, pending, committed, stopped, timedOut: controller.signal.aborted, stored: await installed("finger") };
    } finally {
      clearTimeout(timeout);
      window.fetch = original;
    }
  });
  expect(result.error).toContain("checksum mismatch");
  expect(result).toMatchObject({ pending: 0, committed: 0, stopped: true, timedOut: false, stored: 0 });
});

test("reopening the same project during decode or cancelling the final take prevents track edits", async ({ page }) => {
  await open(page);
  const result = await page.evaluate(async () => {
    const { addRecordedBank, profileInfo } = await import("/src/lib/creative/shogun.ts");
    const { getStore, resetStore } = await import("/src/store.ts");
    const original = getStore().state.project;
    const reopened = { ...original, name: "Reopened" };
    const controller = new AbortController();
    let staleSteps = 0, cancelSteps = 0;
    const stale = await addRecordedBank("nylon", "playable", controller.signal, n => {
      staleSteps = n;
      if (n === 1) resetStore(reopened);
    }).catch(e => e.message);
    const last = profileInfo("nylon").count;
    const cancelled = await addRecordedBank("nylon", "study", controller.signal, n => {
      cancelSteps = n;
      if (n === last) controller.abort();
    }).catch(e => e.name);
    const current = getStore().state.project;
    return {
      stale, staleSteps, cancelled, cancelSteps, name: current.name,
      unchanged: current.tracks.length === original.tracks.length && current.samples?.length === original.samples?.length,
    };
  });
  expect(result.stale).toContain("intended project");
  expect(result).toMatchObject({
    staleSteps: 1, cancelled: "AbortError", cancelSteps: 34, name: "Reopened", unchanged: true,
  });
});

for (const [width, touchPoints, limitKiB] of [[1480, 0, 1024], [1480, 10, 512], [768, 0, 512]] as const) {
  test(`reserve ${limitKiB} KiB at ${width}px with ${touchPoints} touch points and reject oversized files before fetch`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, touchPoints);
    const result = await page.evaluate(async limit => {
      const { orderedPackFiles } = await import("/src/lib/creative/packTransfer.ts");
      const signal = new AbortController().signal;
      const started: number[] = [];
      const read = async ({ id }: { id: number }) => { started.push(id); return id; };
      const rows = [0, 1, 2].map(id => ({ id, bytes: limit / 2 + 1 }));
      const transfer = orderedPackFiles(rows, signal, () => {}, read);
      const first = await transfer.next();
      const reserved = started.slice();
      const remaining: number[] = [];
      for await (const entry of transfer) remaining.push(entry.payload);
      const oversized = orderedPackFiles([{ bytes: limit + 1, id: 3 }], signal, () => {}, read);
      const error = await oversized.next().catch(e => e.message);
      return { first: first.value?.payload, reserved, remaining, started, error };
    }, limitKiB * 1024);
    expect(result).toMatchObject({ first: 0, reserved: [0], remaining: [1, 2], started: [0, 1, 2] });
    expect(result.error).toContain("encoded transfer budget");
  });
}

test("one failed GET can recover without retrying a bad response or an aborted request", async ({page}) => {
  await open(page);
  const result = await page.evaluate(async () => {
    const { addRecordedBank, installed, removeShogun } = await import("/src/lib/creative/shogun.ts");
    const fetch = window.fetch.bind(window);
    let url = "", attempts = 0;
    const outcomes = [];
    for (const mode of ["transient", "http", "cancel", "persistent"]) {
      url = "";
      attempts = 0;
      const controller = new AbortController();
      await removeShogun("violin");
      window.fetch = async (input, init) => {
        if (!url && String(input).includes("/bow/")) url = String(input);
        if (url === String(input)) {
          attempts++;
          if (mode === "http") return new Response("missing", { status: 404 });
          if (mode === "cancel") controller.abort();
          if (mode !== "transient" || attempts === 1) throw new TypeError("Failed to fetch");
        }
        return fetch(input, init);
      };
      try {
        const ok = await addRecordedBank("violin", "install", controller.signal, () => {}).then(
          () => true, () => false);
        outcomes.push([mode, ok, attempts, await installed("violin")]);
      } finally { window.fetch = fetch; }
    }
    return outcomes;
  });
  expect(result).toEqual([
    ["transient", true, 2, 90],
    ["http", false, 1, 0],
    ["cancel", false, 1, 0],
    ["persistent", false, 2, 0],
  ]);
});
