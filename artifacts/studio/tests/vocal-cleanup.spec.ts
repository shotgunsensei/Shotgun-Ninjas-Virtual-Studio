import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const evidence = process.env.STUDIO_CLEANUP_EVIDENCE;
async function capture(name: string, bytes: string | Buffer) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await writeFile(join(evidence, name), bytes);
}

test.use({ serviceWorkers: "block", viewport: { width: 1480, height: 940 } });

async function openTake(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  if (page.viewportSize()!.width < 600) {
    await page.getByRole("navigation", { name: "Phone workspaces" }).waitFor();
  } else {
    await page.getByTestId("open-export").waitFor();
  }
  await page.evaluate(async () => {
    const { getStore, makeTrack } = await import("/src/store.ts");
    const { cleanupFixture } = await import("/tests/helpers/cleanup-recording.ts");
    const { audioBufferToWavBlob } = await import("/src/lib/audio/sampleEdits.ts");
    const { noisy } = cleanupFixture(48000);
    const blob = audioBufferToWavBlob({
      length: noisy.length, sampleRate: 48000, numberOfChannels: 1, getChannelData: () => noisy,
    });
    const store = getStore();
    const track = makeTrack("vocals", "Room check", "clean");
    const take = {
      id: "original", name: "Room and harmonic burst", start: .5, offsetSec: .1, durationSec: 1.3, sourceDurationSec: 1.5,
      reversed: true, envelope: { gainDb: -1.5, inSec: .05, outSec: .03 },
      blobKey: store.state.project.id + ":" + track.id + ":original", blob,
    };
    Reflect.set(window, "fixtureSource", blob);
    store.patchProject({ name: "Vocal cleanup study", bpm: 120, bars: 1, tracks: [{ ...track, audioClips: [take] }] });
    store.set({ selectedTrackId: track.id, selectedClipId: take.id });
  });
}

test("Vocal Lab previews independent offline cleanup, preserves edits through undo and restores real PCM", async ({ page }, testInfo) => {
  test.setTimeout(45000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await openTake(page);
  await page.getByRole("navigation", { name: "Studio workspaces" }).getByRole("button", { name: "Vocal Lab", exact: true }).click();
  const fit = page.getByRole("button", { name: "Fit song to timeline" });
  if ((await fit.getAttribute("aria-pressed")) !== "true") await fit.click();
  await page.getByRole("separator", { name: "Track editor height" }).first().press("End");
  await page.getByRole("button", { name: /Vocal pitch.*Cleanup/i }).press("Enter");
  const mode = page.getByLabel("Vocal take mode", { exact: true });
  const mix = page.getByRole("slider", { name: "Wet mix" });
  const render = page.getByRole("button", { name: "Render preview", exact: true });
  const add = page.getByRole("button", { name: "Add muted take track", exact: true });
  const preview = (name: string) => page.getByLabel(name + " take preview", { exact: true });
  const count = () => page.evaluate(async () => (await import("/src/store.ts")).getStore().state.project.tracks.length);
  await mode.selectOption("deess");
  await expect(page.getByRole("button", { name: "Analyze pitch" })).toHaveCount(0);
  if (evidence) {
    await page.getByTestId("vocal-take-tools").evaluate(el => el.scrollIntoView({ block: "start" }));
    await capture("desktop.png", await page.screenshot({ animations: "disabled" }));
  }
  await mix.fill("0");
  await expect(render).toBeDisabled();
  await expect(preview("Original")).toBeVisible();
  await mix.fill("50");
  await render.click();
  await expect(preview("De-essed")).toBeVisible();
  await expect(page.getByTestId("vocal-cleanup-report")).toHaveText(/Peak band cut [23]\./);
  await mix.fill("100");
  await expect(add).toHaveCount(0);
  await render.click();
  await expect(preview("De-essed")).toBeVisible();
  await expect(page.getByTestId("vocal-cleanup-report")).toHaveText(/Peak band cut 7\./);
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await expect(preview("Original")).toBeVisible();
  await page.getByRole("button", { name: "De-essed", exact: true }).click();
  await expect(preview("De-essed")).toBeVisible();
  expect(await count()).toBe(1);
  await add.click();
  expect(await count()).toBe(2);
  await page.getByRole("button", { name: "Undo added take" }).click();
  expect(await count()).toBe(1);
  await page.keyboard.press("Control+Shift+z");
  expect(await count()).toBe(2);
  await mode.selectOption("denoise");
  await expect(add).toHaveCount(0);
  const start = page.getByLabel("Noise start, seconds");
  await start.fill("1.4");
  await expect(render).toBeDisabled();
  await start.fill("0.25");
  await render.click();
  await expect(page.getByText(/noise level changes too much/)).toBeVisible();
  await expect(add).toHaveCount(0);
  await start.fill("0");
  await render.click();
  await expect(preview("Denoised")).toBeVisible();
  const panel = page.getByTestId("vocal-take-tools");
  expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await expect(page.getByTestId("vocal-cleanup-report")).toHaveText(/Room tone -44\./);
  await add.click();
  expect(await count()).toBe(3);
  const result = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const db = await import("/src/lib/storage/db.ts");
    const { renderStemForTrack } = await import("/src/lib/audio/export.ts");
    const project = getStore().state.project;
    await db.saveProject(project);
    const opened = (await db.loadProject(project.id))!;
    const compact = await db.projectToJson(opened, "project-compact");
    const portable = await db.projectToJson(db.parseProjectJson(compact), "project-with-samples");
    const restored = db.parseProjectJson(portable);
    // Every new take is inserted immediately after its source.
    const clips = ["Room check", "Room check · De-essed", "Room check · Denoised"].map(name =>
      restored.tracks.find(track => track.name === name)!.audioClips[0]);
    const bytes = await Promise.all(clips.map(c => c.blob!.arrayBuffer()));
    const original = new Uint8Array(await Reflect.get(window, "fixtureSource").arrayBuffer());
    const pcm = bytes.map(b => new Int16Array(b, 44));
    const rms = (data: Int16Array) => {
      let energy = 0;
      for (let i = 3000; i < 16000; i++) energy += data[i] ** 2;
      return Math.sqrt(energy / 13000);
    };
    const amount = (data: Int16Array, hz: number) => {
      let a = 0, b = 0;
      for (let i = 36480; i < 44160; i++) {
        a += data[i] * Math.cos(i * Math.PI * 2 * hz / 48000);
        b += data[i] * Math.sin(i * Math.PI * 2 * hz / 48000);
      }
      return Math.hypot(a, b);
    };
    const stemPeaks = [];
    for (const t of restored.tracks.slice(1)) {
      const wav = await renderStemForTrack(restored, t.id, {
        stemMode: "dry-source", tailSeconds: 0, wav: { sampleRate: 48000, bitDepth: 16, dither: false },
      });
      const data = new Int16Array(await wav.arrayBuffer(), 44);
      stemPeaks.push(data.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0));
    }
    return {
      writerVersions: [JSON.parse(compact).project.schemaVersion, JSON.parse(portable).project.schemaVersion],
      original: original.length === bytes[0].byteLength && new Uint8Array(bytes[0]).every((byte, i) => original[i] === byte),
      uniqueKeys: new Set(clips.map(c => c.blobKey)).size,
      aligned: clips.every(c => c.start === .5 && c.offsetSec === .1 && c.durationSec === 1.3 && c.sourceDurationSec === 1.5 &&
        c.reversed && c.envelope?.gainDb === -1.5 && c.envelope.inSec === .05 && c.envelope.outSec === .03),
      muted: restored.tracks.slice(1).every(t => t.muted && !t.armed && !t.solo),
      lengths: pcm.map(data => data.length),
      bandDb: 20 * Math.log10(amount(pcm[1], 6500) / amount(pcm[0], 6500)),
      bodyDb: 20 * Math.log10(amount(pcm[1], 200) / amount(pcm[0], 200)),
      noiseDb: 20 * Math.log10(rms(pcm[2]) / rms(pcm[0])),
      stemPeaks,
    };
  });
  await testInfo.attach("cleanup-reopen", { body: JSON.stringify(result), contentType: "application/json" });
  expect(result).toMatchObject({ writerVersions: [13, 13], original: true, uniqueKeys: 3, aligned: true, muted: true, lengths: [72000, 72000, 72000] });
  expect(result.bandDb).toBeLessThan(-7);
  expect(Math.abs(result.bodyDb)).toBeLessThan(.02);
  expect(result.noiseDb).toBeLessThan(-5);
  expect(result.stemPeaks.every(peak => peak > 200)).toBe(true);
  expect(errors).toEqual([]);
  await capture("restored.json", JSON.stringify(result, null, 2) + "\n");
});

test("take cleanup rejects oversized jobs and releases the worker on cancellation", async ({ page }) => {
  await openTake(page);
  const evidence = await page.evaluate(async () => {
    const { processVocalTake } = await import("/src/lib/audio/vocalPitchJob.ts");
    const { getStore } = await import("/src/store.ts");
    const blob = Reflect.get(window, "fixtureSource");
    const recipe = { kind: "deess", mix: 1, centerHz: 6500, depthDb: 9, thresholdDb: -10 } as const;
    const controller = new AbortController();
    const terminate = Worker.prototype.terminate;
    let terminated = 0, rejected = "", cancelled = "";
    Worker.prototype.terminate = function() {
      terminated++;
      return terminate.call(this);
    };
    try {
      try { await processVocalTake(blob, controller.signal, () => {}, recipe, 126); }
      catch (error) { rejected = (error as Error).message; }
      try {
        await processVocalTake(blob, controller.signal, phase => {
          if (phase === "Detecting sibilance") window.setTimeout(() => controller.abort(), 0);
        }, recipe, 1.5);
      } catch (error) { cancelled = (error as Error).name; }
      return { terminated, rejected, cancelled, unchanged: getStore().state.project.tracks[0].audioClips[0].blob === blob };
    } finally {
      Worker.prototype.terminate = terminate;
    }
  });
  expect(evidence.rejected).toContain("shorter source");
  expect(evidence).toMatchObject({ terminated: 1, cancelled: "AbortError", unchanged: true });
});

test.describe("compact take controls", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  test("a phone can reach cleanup and add the preview without horizontal clipping", async ({ page }, testInfo) => {
    await openTake(page);
    await page.getByRole("button", { name: /Vocal pitch.*Cleanup/i }).tap();
    const panel = page.getByTestId("vocal-take-tools");
    await panel.getByLabel("Vocal take mode", { exact: true }).selectOption("denoise");
    await panel.getByRole("button", { name: "Render preview", exact: true }).tap();
    await expect(panel.getByLabel("Denoised take preview")).toBeVisible();
    const add = panel.getByRole("button", { name: "Add muted take track" });
    await add.scrollIntoViewIfNeeded();
    expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const preview = await page.screenshot({ animations: "disabled" });
    await testInfo.attach("phone-cleanup-preview", { body: preview, contentType: "image/png" });
    await capture("phone.png", preview);
    await add.tap();
    await expect(panel.getByRole("button", { name: "Undo added take" })).toBeVisible();
  });
});
