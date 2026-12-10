import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { keys, makeBank, velocity, zone } from "./helpers/soundFontFixture";

const fixtureName = "Twin Carrier Keys";
const sampleRate = 44_100;
const carrier = (frequency: number) => Array.from({ length: sampleRate }, (_, frame) =>
  Math.round(16_000 * Math.sin(2 * Math.PI * frequency * frame / sampleRate)));

const bank = makeBank({
  presets: [
    { name: "Unsupported loop", bank: 0, program: 0, zones: [zone([41, 1])] },
    { name: fixtureName, bank: 3, program: 14, zones: [zone([41, 0])] },
  ],
  instruments: [
    { name: "Twin carriers", zones: [
      zone(keys(60, 64), velocity(1, 63), [53, 0]),
      zone(keys(60, 64), velocity(64, 127), [53, 1]),
    ] },
    { name: "Looped carrier", zones: [zone([54, 1], [53, 0])] },
  ],
  samples: [
    { name: "Soft carrier", pcm: carrier(220), root: 60, rate: sampleRate },
    { name: "Hard carrier", pcm: carrier(880), root: 72, rate: sampleRate },
  ],
});

test.setTimeout(120_000);

async function openStudio(page: Page): Promise<string> {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: true,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.locator("header").waitFor({ state: "visible", timeout: 40_000 });
  const trackId = await page.evaluate(async () => {
    const { getStore, resetStore } = await import("/src/store.ts");
    const { project } = getStore().state;
    const piano = project.tracks.find((track) => track.kind === "piano");
    if (!piano) throw new Error("Studio did not provide a piano track for the test.");
    resetStore({
      ...project,
      name: "SoundFont acceptance",
      bpm: 120,
      bars: 2,
      loopEnabled: false,
      metronome: false,
      masterVolume: 1,
      globalGroove: undefined,
      modulationSources: [],
      modulationRoutings: [],
      samples: [],
      tracks: [{
        ...piano,
        muted: false,
        solo: false,
        volume: 1,
        pan: 0,
        noteClips: [],
        audioClips: [],
        automationLanes: [],
        groove: undefined,
        fx: { reverb: 0, delay: 0, filter: 1 },
        fxRack: {},
        sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
      }],
    });
    return piano.id;
  });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
  return trackId;
}

async function choosePreset(page: Page, name: string) {
  const panel = page.getByTestId("sample-instrument-panel");
  await panel.getByRole("button", { name: "Import SF2 or SFZ", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import multisample instrument", exact: true });
  await dialog.getByLabel("Instrument file", { exact: true }).setInputFiles({
    name: "studio-original-fixture.sf2",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(bank),
  });
  await dialog.getByRole("combobox", { name: "SoundFont preset", exact: true }).selectOption({ label: name });
  const importButton = dialog.getByRole("button", { name: "Import to track", exact: true });
  await expect(importButton).toBeEnabled();
  await importButton.click();
  return dialog;
}

async function importTwinCarriers(page: Page) {
  const dialog = await choosePreset(page, `${fixtureName} (bank 3, program 14)`);
  await expect(dialog).not.toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("sample-instrument-status")).toHaveText("Multisample instrument ready", { timeout: 25_000 });
  await expect(page.getByTestId("sample-instrument-panel")).toContainText(`${fixtureName} · 2 sample zones`);
}

function instrumentState(page: Page, trackId: string) {
  return page.evaluate(async (id) => {
    const { getStore } = await import("/src/store.ts");
    const { project } = getStore().state;
    const track = project.tracks.find((item) => item.id === id);
    return {
      projectId: project.id,
      config: track?.sampleInstrument,
      library: (project.samples ?? []).map((sample) => ({
        blobKey: sample.blobKey, name: sample.name, bytes: sample.blob?.size,
      })),
    };
  }, trackId);
}

test("SoundFont import selects audible velocity layers and rejects an unsupported preset without mutation", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const trackId = await openStudio(page);
  await importTwinCarriers(page);

  const result = await page.evaluate(async (id) => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    const play = async (note: string, strength: number) => {
      audio.startNote(id, note, strength);
      const state = audio.getSampleInstrumentSnapshot().find((item) => item.trackId === id);
      if (!state) throw new Error("No active sampled instrument.");
      let peak = -Infinity;
      if (state.activeSources > 0) {
        for (let attempt = 0; attempt < 25 && peak < -55; attempt++) {
          await new Promise((resolve) => window.setTimeout(resolve, 15));
          const level = audio.getTrackMeter(id)?.getValue() ?? -Infinity;
          peak = Math.max(peak, ...[level].flat());
        }
      }
      audio.stop();
      return { activeSources: state.activeSources, playbackRates: state.playbackRates, peak };
    };
    return {
      soft: await play("C4", 40 / 127),
      hard: await play("C4", 100 / 127),
      outOfRange: await play("A4", 100 / 127),
    };
  }, trackId);
  expect(result.soft).toMatchObject({ activeSources: 1, playbackRates: [1] });
  expect(result.hard).toMatchObject({ activeSources: 1, playbackRates: [0.5] });
  expect(result.soft.peak).toBeGreaterThan(-55);
  expect(result.hard.peak).toBeGreaterThan(-55);
  expect(result.outOfRange).toMatchObject({ activeSources: 0, playbackRates: [] });

  const beforeRejectedImport = await instrumentState(page, trackId);
  expect(beforeRejectedImport.config?.definition).toMatchObject({ source: "sf2", name: fixtureName });
  expect(beforeRejectedImport.library).toHaveLength(2);
  const rejected = await choosePreset(page, "Unsupported loop (bank 0, program 0)");
  await expect(rejected.getByRole("alert")).toContainText(/requires loop/);
  await rejected.getByRole("button", { name: "Close", exact: true }).click();
  expect(await instrumentState(page, trackId)).toEqual(beforeRejectedImport);
  await expect(page.getByTestId("sample-instrument-status")).toHaveText("Multisample instrument ready");
  expect(errors).toEqual([]);
});

function wavWindow(wav: Buffer, start: number, duration: number) {
  expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
  expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
  expect(wav.readUInt16LE(34)).toBe(16);
  const frameBytes = wav.readUInt16LE(32);
  const rate = wav.readUInt32LE(24);
  const firstFrame = Math.floor(start * rate);
  const frames = Math.floor(duration * rate);
  let offset = 12;
  while (offset + 8 <= wav.length && wav.toString("ascii", offset, offset + 4) !== "data") {
    const length = wav.readUInt32LE(offset + 4);
    offset += 8 + length + length % 2;
  }
  const data = offset + 8;
  expect(data + (firstFrame + frames) * frameBytes).toBeLessThanOrEqual(wav.length);
  let peak = 0;
  let previous = 0;
  let crossings = 0;
  for (let frame = firstFrame; frame < firstFrame + frames; frame++) {
    const sample = wav.readInt16LE(data + frame * frameBytes);
    peak = Math.max(peak, Math.abs(sample));
    if (frame > firstFrame && previous <= 0 && sample > 0) crossings++;
    previous = sample;
  }
  return { peak, frequency: crossings * rate / frames };
}

test("SoundFont waves survive project reload and the exported mix preserves velocity selection", async ({ page }, testInfo) => {
  const trackId = await openStudio(page);
  await importTwinCarriers(page);
  await page.evaluate(async (id) => {
    const { getStore } = await import("/src/store.ts");
    getStore().patchTrack(id, { noteClips: [{
      id: "sf2-velocity-mix", start: 0, length: 6,
      notes: [
        { note: "C4", time: 0, duration: 0.35, velocity: 40 / 127 },
        { note: "C4", time: 2, duration: 0.35, velocity: 100 / 127 },
        { note: "A4", time: 4, duration: 0.35, velocity: 100 / 127 },
      ],
    }] });
  }, trackId);
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Project saved" }).first()).toBeVisible();
  const saved = await instrumentState(page, trackId);
  expect(saved.library).toHaveLength(2);
  expect(saved.library.every((sample) => sample.bytes === 44 + sampleRate * 2)).toBe(true);
  expect(saved.library.every((sample) => sample.blobKey.startsWith(`${saved.projectId}:sample:`))).toBe(true);
  expect(saved.config?.definition?.assets.map((asset) => asset.blobKey)).toEqual(saved.library.map((sample) => sample.blobKey));

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("project-name-input")).toHaveValue("SoundFont acceptance", { timeout: 40_000 });
  expect(await instrumentState(page, trackId)).toEqual(saved);
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
  await expect(page.getByTestId("sample-instrument-status")).toHaveText("Multisample instrument ready", { timeout: 25_000 });

  await page.getByTestId("open-export").click();
  const pendingDownload = page.waitForEvent("download", { timeout: 45_000 });
  await page.getByTestId("export-wav").click();
  const download = await pendingDownload;
  const path = testInfo.outputPath("soundfont-acceptance.wav");
  await download.saveAs(path);
  const wav = await readFile(path);
  const soft = wavWindow(wav, 0.08, 0.16);
  const hard = wavWindow(wav, 1.08, 0.16);
  const silent = wavWindow(wav, 2.08, 0.16);
  expect(soft.peak).toBeGreaterThan(100);
  expect(hard.peak).toBeGreaterThan(100);
  expect(Math.abs(soft.frequency - 220)).toBeLessThan(12);
  expect(Math.abs(hard.frequency - 440)).toBeLessThan(12);
  expect(silent.peak).toBeLessThan(10);

  const storage = await page.evaluate(async (projectId) => {
    const [{ getStore }, { clearDraft, deleteProject, duplicateProject, loadProject }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"),
    ]);
    const original = getStore().state.project;
    const duplicate = await duplicateProject(original, "Owned SoundFont duplicate");
    await clearDraft();
    await deleteProject(projectId);
    const hydrated = await loadProject(duplicate.id);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("shotgun-ninjas-studio");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const request = db.transaction("blobs").objectStore("blobs").getAllKeys();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return {
      sourceAssets: (original.samples ?? []).filter((sample) => keys.includes(sample.blobKey)).length,
      duplicateAssets: hydrated?.samples?.filter((sample) => sample.blob && sample.blobKey.startsWith(`${duplicate.id}:sample:`)).length,
    };
  }, saved.projectId);
  expect(storage).toEqual({ sourceAssets: 0, duplicateAssets: 2 });
});
