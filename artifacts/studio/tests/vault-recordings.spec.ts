import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { VaultRecording } from "../src/lib/creative/recordingCatalog";

const { recordings }: { recordings: VaultRecording[] } = JSON.parse(readFileSync(new URL("../public/vault/catalog-v1.json", import.meta.url), "utf8"));
const loop = recordings.find(r => r.kind === "loop")!;
const largest = recordings.reduce((a, b) => a.bytes > b.bytes ? a : b);
const wav = "**/vault/audio/*.wav";

async function open(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false, autosaveEnabled: false }));
  });
  await page.goto("/studio");
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  await page.getByRole("button", { name: "Browse Sound Vault catalog" }).click();
  return page.getByRole("dialog", { name: "Sound Vault catalog" });
}

test("a recorded loop previews through the master and stops without editing", async ({ page }) => {
  const vault = await open(page);
  await vault.getByLabel("Search catalog").fill(loop.name);
  await expect(vault.getByRole("img", { name: loop.name + " preview waveform" })).toBeVisible();
  await expect(vault.getByRole("button", { name: "Add as MIDI" })).toHaveCount(0);
  const before = await page.evaluate(async () => (await import("/src/store.ts")).getStore().state.project.updatedAt);
  const level = () => page.evaluate(async () => Math.max(...(await import("/src/lib/audio/engine.ts")).audio.getMasterLevels().peakDb));
  for (const action of ["stop", "switch", "panic", "close"]) {
    await vault.getByLabel("Search catalog").fill(loop.name);
    await vault.getByRole("button", { name: "Preview", exact: true }).click();
    await expect.poll(level).toBeGreaterThan(-45);
    if (action === "stop") await vault.getByRole("button", { name: "Stop preview" }).click();
    if (action === "switch") await vault.getByLabel("Search catalog").fill("Spanish guitar E2");
    if (action === "panic") await page.evaluate(async () => {
      const store = (await import("/src/store.ts")).getStore();
      (await import("/src/lib/audio/engine.ts")).audio.panicStopAll();
      store.set({ panicRevision: store.state.panicRevision + 1 });
    });
    if (action === "close") await page.keyboard.press("Escape");
    await expect.poll(level).toBeLessThan(-60);
  }
  expect(await page.evaluate(async () => (await import("/src/store.ts")).getStore().state.project.updatedAt)).toBe(before);
});

test("corrupt index and WAV are rejected, originals remain available and retries work", async ({ page }) => {
  await page.route("**/vault/catalog-v1.json?*", route => route.fulfill({ json: { version: 1, recordings: [] } }), { times: 1 });
  const vault = await open(page);
  await expect(vault.getByRole("alert")).toContainText("Recording index changed");
  await vault.getByLabel("Search catalog").fill("Relay pulse");
  await expect(vault.getByRole("img", { name: "Relay pulse preview waveform" })).toBeVisible();
  await vault.getByRole("button", { name: "Retry recordings" }).click();
  await vault.getByLabel("Search catalog").fill(loop.name);
  await expect(vault.getByRole("img", { name: loop.name + " preview waveform" })).toBeVisible();
  await page.route(wav, route => route.fulfill({ body: Buffer.alloc(loop.bytes) }), { times: 1 });
  const add = vault.getByRole("button", { name: "Add to project" });
  await add.click();
  await expect(vault.getByRole("alert")).toContainText("integrity");
  expect(await page.evaluate(async () => (await import("/src/store.ts")).getStore().state.undoTrackLabel)).toBeNull();
  await add.click();
  await expect(vault).toBeHidden();
});

test("count-in prevents fetching and an interrupted preview cannot double-fetch or play late", async ({ page }) => {
  const vault = await open(page);
  let requests = 0;
  let release!: () => void;
  const stalled = new Promise<void>(resolve => { release = resolve; });
  await page.route(wav, async route => {
    requests++;
    await stalled;
    await route.continue().catch(() => {});
  });
  await vault.getByLabel("Search catalog").fill(loop.name);
  await expect(vault.getByRole("img", { name: loop.name + " preview waveform" })).toBeVisible();
  const add = vault.getByRole("button", { name: "Add to project" });
  await page.evaluate(async () => (await import("/src/store.ts")).getStore().set({ countingIn: true }));
  await add.click();
  await expect(vault.getByRole("alert")).toContainText("Finish recording");
  expect(requests).toBe(0);
  await page.evaluate(async () => (await import("/src/store.ts")).getStore().set({ countingIn: false }));
  await vault.getByRole("button", { name: "Preview", exact: true }).click();
  await expect.poll(() => requests).toBe(1);
  await expect(add).toBeDisabled();
  await expect(vault.getByRole("button", { name: "Download", exact: true })).toBeDisabled();
  const failed = page.waitForEvent("requestfailed", req => req.url().includes("/vault/audio/"));
  await vault.getByRole("button", { name: "Stop preview" }).click();
  release();
  await failed;
  await expect(add).toBeEnabled();
  expect(requests).toBe(1);
});

test("closing or replacing the project during a download cannot insert stale audio", async ({ page }) => {
  const vault = await open(page);
  for (const action of ["cancel", "reset", "close"]) {
    await vault.getByLabel("Search catalog").fill(loop.name);
    await expect(vault.getByRole("img", { name: loop.name + " preview waveform" })).toBeVisible();
    let release!: () => void;
    const stalled = new Promise<void>(resolve => { release = resolve; });
    await page.route(wav, async route => {
      await stalled;
      await route.continue().catch(() => {});
    }, { times: 1 });
    const request = page.waitForRequest(wav);
    await vault.getByRole("button", { name: "Add to project" }).click();
    await request;
    const failed = page.waitForEvent("requestfailed", req => req.url().includes("/vault/audio/"));
    if (action === "reset") await page.evaluate(async () => {
      const { getStore, resetStore } = await import("/src/store.ts");
      resetStore(getStore().state.project);
    });
    if (action === "close") await page.keyboard.press("Escape");
    if (action === "cancel") await vault.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(vault.getByRole("button", { name: "Cancel", exact: true })).toBeHidden();
    release();
    await failed;
    expect(await page.evaluate(async name => (await import("/src/store.ts")).getStore().state.project.tracks.some(t => t.name === name), loop.name)).toBe(false);
  }
});

test("largest recording survives offline local save, portable backup, undo and redo", async ({ page }, info) => {
  test.setTimeout(90_000);
  const vault = await open(page);
  await vault.getByLabel("Search catalog").fill(largest.name);
  await expect(vault.getByRole("img", { name: largest.name + " preview waveform" })).toBeVisible();
  await vault.getByRole("button", { name: "Add to project" }).click();
  await expect(vault).toBeHidden();
  const result = await page.evaluate(async name => {
    const [{ getStore }, db, { assetDigest }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"), import("/src/lib/storage/cloudProjects.ts"),
    ]);
    // Import the test helpers before disconnecting, as Vite serves them on demand.
    const store = getStore();
    const find = (project: typeof store.state.project) => project.tracks.find(t => t.name === name)?.audioClips[0]?.blob;
    const undo = store.replayTrackHistory("undo") && !find(store.state.project);
    const redo = store.replayTrackHistory("redo") && !!find(store.state.project);
    const project = store.state.project;
    (window as any).checkVaultMedia = async () => {
      await db.saveProject(project);
      const saved = (await db.loadProject(project.id))!;
      const start = performance.now();
      const json = await db.projectToJson(saved, "project-with-samples");
      const middle = performance.now();
      const restored = db.parseProjectJson(json);
      const end = performance.now();
      return { saved: await assetDigest(find(saved)!), portable: await assetDigest(find(restored)!),
        exportMs: middle - start, parseMs: end - middle, length: json.length };
    };
    return { undo, redo };
  }, largest.name);
  expect(result).toEqual({ undo: true, redo: true });
  await page.context().setOffline(true);
  const media = await page.evaluate(() => (window as any).checkVaultMedia());
  if (process.env.STUDIO_PROFILE_VAULT) console.log(JSON.stringify(media));
  await info.attach("portable-recording", { body: JSON.stringify(media), contentType: "application/json" });
  expect(media.saved).toBe(largest.sha256);
  expect(media.portable).toBe(largest.sha256);
});
