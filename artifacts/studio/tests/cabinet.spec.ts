import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { waveHeader } from "../src/lib/export/wav";

test.use({ serviceWorkers: "block", viewport: { width: 1460, height: 960 } });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByTestId("project-name-input").waitFor();
});

const evidence = process.env.STUDIO_CABINET_EVIDENCE;
async function retain(name: string, data: Buffer | object) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await writeFile(join(evidence, name), Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
}

// Original 48 kHz synthetic cabinet. A 0.5 ms reflection and inverted 60 ms tail.
function impulse(resonance = false) {
  const taps = Buffer.alloc(2881 * 2);
  if (resonance) for (let i = 1; i < 2880; i++) {
    const t = i / 48000;
    taps.writeInt16LE(Math.round(125 * Math.exp(-180 * t) * Math.sin(2400 * Math.PI * t)), i * 2);
  }
  taps.writeInt16LE(16384, 0);
  taps.writeInt16LE(16384, 24 * 2);
  taps.writeInt16LE(-8192, 2880 * 2);
  return Buffer.concat([Buffer.from(waveHeader(2881, 1, 48000, 16)), taps]);
}

async function addCabinet(page: Page) {
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const store = getStore();
    const guitar = store.state.project.tracks.find(t => t.kind === "guitar")!;
    store.set({ selectedTrackId: guitar.id });
  });
  await page.getByRole("navigation", { name: "Studio workspaces" }).getByRole("button", { name: "Amp Arsenal" }).click();
  const editor = page.getByRole("region", { name: "Bottom editor" });
  await editor.getByRole("combobox", { name: "Amplifier preset" }).selectOption("Crunch");
  await editor.getByRole("button", { name: "Add amplifier", exact: true }).click();
  const picker = editor.getByLabel("Amplifier cabinet impulse WAV");
  await picker.setInputFiles({ name: "Twin pulse.wav", mimeType: "audio/wav", buffer: impulse() });
  await expect(editor.getByRole("slider", { name: "Cabinet wet mix" })).toHaveValue("1");
  return picker;
}

test("Amp Arsenal keeps a loaded IR reversible and signed stereo audio survives save, backup, reopen and export", async ({ page }, info) => {
  const picker = await addCabinet(page);
  const editor = page.getByRole("region", { name: "Bottom editor" });
  const wet = editor.getByRole("slider", { name: "Cabinet wet mix" });
  await wet.press("ArrowLeft");
  await expect(wet).toHaveValue("0.99");
  await editor.getByRole("button", { name: "Bypass cabinet" }).click();
  await expect(editor.getByRole("button", { name: "Bypass cabinet" })).toHaveAttribute("aria-pressed", "true");
  await picker.setInputFiles({ name: "truncated.wav", mimeType: "audio/wav", buffer: impulse().subarray(0, 48) });
  await expect(editor.getByText(/must be a complete mono or stereo/)).toBeVisible();
  await expect(wet).toHaveValue("0.99");
  await expect(editor.getByText("Twin pulse.wav", { exact: true })).toBeVisible();
  await picker.setInputFiles({ name: "Ember.wav", mimeType: "audio/wav", buffer: impulse(true) });
  await expect(editor.getByText("Ember.wav", { exact: true })).toBeVisible();
  await expect(wet).toHaveValue("0.99");
  await editor.getByRole("button", { name: "Remove cabinet" }).click();
  await expect(wet).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(wet).toHaveValue("0.99");
  await editor.getByRole("button", { name: "Bypass cabinet" }).click();
  await wet.press("End");
  await expect(wet).toHaveValue("1");
  await wet.evaluate(el => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: info.outputPath("cabinet.png"), animations: "disabled" });

  const result = await page.evaluate(async () => {
    const [{ getStore }, { saveProject, loadProject, projectToJson, parseProjectJson }, { renderProject }, { encodeWav }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"), import("/src/lib/audio/export.ts"), import("/src/lib/export/wav.ts"),
    ]);
    const project = getStore().state.project;
    const guitar = project.tracks.find(t => t.kind === "guitar")!;
    const bus = project.mixerBuses!.find(b => b.id === guitar.outputBusId)!;
    const rate = 48000;
    // Four original synthesized double-stops. The last rings up to the range boundary.
    const pluck = await encodeWav({
      length: rate, numberOfChannels: 2, sampleRate: rate,
      getChannelData(c: number) {
        return Float32Array.from({ length: rate }, (_, i) => {
          const t = i / rate;
          const local = t % .25;
          const hz = [110, 146.83, 164.81, 220][Math.floor(t * 4)] * (c ? 1.5 : 1);
          const phase = 2 * Math.PI * hz * local;
          return .25 * Math.min(1, local * 800) * Math.exp(-7 * local) *
            (Math.sin(phase) + .6 * Math.sin(3 * phase) + .35 * Math.sin(7 * phase));
        });
      },
    }, 0, { bitDepth: 24 });
    const song = {
      ...project, bpm: 120, bars: 1, masterVolume: 1, loopEnabled: false,
      masterBus: { ...project.masterBus!, glueEnabled: false }, mixerBuses: [bus],
      tracks: [{ ...guitar, muted: false, solo: false, eq: undefined, fxRack: {}, noteClips: [],
        fx: { filter: 1, delay: 0, reverb: 0 }, sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
        audioClips: [{ id: "pluck", blobKey: "pluck-source", start: 0, durationSec: 1, blob: pluck.blob }],
      }],
    };
    const options = { customStartBeat: 0, customEndBeat: 2, tailSeconds: .1,
      wav: { bitDepth: 24 as const, sampleRate: 48000 as const } };
    const before = await renderProject(song, "wav", undefined, options);
    await saveProject(song);
    const reopened = (await loadProject(song.id))!;
    const json = await projectToJson(reopened, "project-compact");
    const restored = parseProjectJson(json);
    const group = restored.mixerBuses![0];
    const insert = group.inserts![1];
    if (insert.kind !== "cabinet") throw Error("Missing cabinet");
    const corrupt = JSON.parse(json);
    corrupt.project.mixerBuses[0].inserts[1].response.samples = "AA==";
    let rejected = false;
    try { parseProjectJson(JSON.stringify(corrupt)); } catch (error) { rejected = /cabinet/.test(String(error)); }
    const stripped = await projectToJson(restored, "project-only");
    const emptySlot = parseProjectJson(stripped).mixerBuses![0].inserts![1];
    const redacted = !stripped.includes(insert.response!.samples) && !stripped.includes(insert.response!.name)
      && emptySlot.kind === "cabinet" && emptySlot.response === null;
    const wet = await renderProject(restored, "wav", undefined, options);
    const dry = await renderProject({ ...restored, mixerBuses: [{ ...group,
      inserts: [group.inserts![0], { ...insert, enabled: false }] }] }, "wav", undefined, options);
    const tailOnly = await renderProject(restored, "wav", undefined, {
      ...options, customStartBeat: 2, customEndBeat: 2.2, tailSeconds: 0,
    });
    const decode = async (file: Blob) => new OfflineAudioContext(2, 1, rate).decodeAudioData(await file.arrayBuffer());
    const [original, withIR, withoutIR, tail] = await Promise.all([
      decode(before.blob), decode(wet.blob), decode(dry.blob), decode(tailOnly.blob),
    ]);
    function rms(buffer: AudioBuffer, from: number, to: number) {
      const samples = buffer.getChannelData(0).subarray(from, to);
      return Math.sqrt(samples.reduce((acc, x) => acc + x * x, 0) / samples.length);
    }
    function error(a: AudioBuffer, b: AudioBuffer, offset = 0, count = a.length) {
      let value = 0;
      for (let c = 0; c < 2; c++) {
        const x = a.getChannelData(c), y = b.getChannelData(c);
        for (let i = 0; i < count; i++) value = Math.max(value, Math.abs(x[offset + i] - y[i]));
      }
      return value;
    }
    async function payload(blob: Blob) {
      const data = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192));
      return btoa(binary);
    }
    return {
      dry: await payload(dry.blob), wet: await payload(wet.blob),
      metrics: {
        rejected, redacted, schema: JSON.parse(json).project.schemaVersion, name: insert.response!.name, mix: insert.mix,
        rate: withIR.sampleRate, frames: withIR.length, restoredError: error(original, withIR),
        alternativePeakDifference: error(withIR, withoutIR), dryTail: rms(withoutIR, 49680, 50640),
        wetTail: rms(withIR, 49680, 50640), rangeTail: rms(tail, 1680, 2640),
        rangeError: error(withIR, tail, 48000, 4600),
      },
    };
  });
  expect(result.metrics).toMatchObject({ rejected: true, redacted: true, schema: 15, name: "Ember.wav", mix: 1,
    rate: 48000, frames: 52800, restoredError: 0 });
  expect(result.metrics.alternativePeakDifference).toBeGreaterThan(0.005);
  expect(result.metrics.wetTail).toBeGreaterThan(0.0001);
  expect(result.metrics.wetTail).toBeGreaterThan(result.metrics.dryTail * 2);
  expect(result.metrics.rangeTail).toBeGreaterThan(0.0001);
  expect(result.metrics.rangeError).toBeLessThan(0.00001);
  await retain("amp.wav", Buffer.from(result.dry, "base64"));
  await retain("cabinet.wav", Buffer.from(result.wet, "base64"));
  await retain("impulse.wav", impulse(true));
  await retain("reopen.json", result.metrics);
});


test("metadata-only relinking and local sync serialization preserve mix automation and separate the IR asset", async ({ page }) => {
  await addCabinet(page);
  const checks = await page.evaluate(async () => {
    const [{ getStore, resetStore }, { projectToJson, parseProjectJson, projectHasUnembeddableSamples },
      { captureCloudProject, saveCloudCopy }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"), import("/src/lib/storage/cloudProjects.ts"),
    ]);
    const store = getStore();
    const song = store.state.project;
    const guitar = song.tracks.find(t => t.kind === "guitar")!;
    const bus = song.mixerBuses!.find(b => b.id === guitar.outputBusId)!;
    const cabinet = bus.inserts![1];
    if (cabinet.kind !== "cabinet" || !cabinet.response) throw Error("No cabinet response");
    store.updateMixerBus(bus.id, {
      automationLanes: [{ param: "mix", targetId: cabinet.id, interpolation: "linear",
        breakpoints: [{ beat: 0, value: .2 }, { beat: 1, value: .8 }] }],
    });
    const current = store.state.project;
    const noMedia = parseProjectJson(await projectToJson(current, "project-only"));
    const backup = parseProjectJson(await projectToJson(current, "project-with-samples"));
    const captured = await captureCloudProject(current, 1024 * 1024);
    const hash = captured.document.project.assets["cabinet-0-1"];
    let rejected = false;
    try { await saveCloudCopy(captured.document, async () => new Blob(["broken"])); }
    catch (e) { rejected = /integrity/.test(String(e)); }
    // No provider or service is used. All bytes come from the in-memory asset map.
    const restored = await saveCloudCopy(captured.document, async digest => captured.blobs.get(digest)!);
    const matching = [restored, backup].every(project => {
      const slot = project.mixerBuses![0].inserts![1];
      return slot.kind === "cabinet" && slot.response?.samples === cabinet.response!.samples &&
        project.mixerBuses![0].automationLanes?.[0].breakpoints[0].value === .2;
    });
    resetStore(noMedia);
    getStore().set({ selectedTrackId: guitar.id });
    return {
      matching, rejected, hashed: !!hash && hash.length === 64 && captured.blobs.has(hash),
      stripped: !JSON.stringify(captured.document).includes(cabinet.response.samples),
      missing: projectHasUnembeddableSamples(noMedia).hasMissing,
    };
  });
  expect(checks).toEqual({ matching: true, rejected: true, hashed: true, stripped: true, missing: true });
  const editor = page.getByRole("region", { name: "Bottom editor" });
  await expect(editor.getByText("Missing cabinet · bypassed")).toBeVisible();
  await editor.getByLabel("Amplifier cabinet impulse WAV").setInputFiles({
    name: "Relinked.wav", mimeType: "audio/wav", buffer: impulse(),
  });
  await expect(editor.getByText("Relinked.wav", { exact: true })).toBeVisible();
  expect(await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    return getStore().state.project.mixerBuses![0].automationLanes?.[0].breakpoints[1].value;
  })).toBe(.8);
});

test("a mixer cabinet can be loaded, floated, reset and bypassed without replacing its IR", async ({ page }, info) => {
  await page.getByRole("separator", { name: "Mixer height" }).press("End");
  await page.getByRole("button", { name: "Add auxiliary bus" }).click();
  const strip = page.locator("[data-mixer-bus-id]").first();
  const name = await strip.getByRole("textbox", { name: "Bus name" }).inputValue();
  await strip.getByRole("button", { name: `Settings for ${name}` }).click();
  await strip.getByText("Inserts", { exact: true }).click();
  await strip.getByRole("combobox", { name: /Insert type for/ }).selectOption("cabinet");
  await strip.getByLabel(`Cabinet on ${name} impulse WAV`).setInputFiles({
    name: "Ember.wav", mimeType: "audio/wav", buffer: impulse(true),
  });
  await strip.getByRole("button", { name: "Edit Cabinet insert 1 in a floating window" }).click();
  const dialog = page.getByRole("dialog", { name: `Cabinet insert 1 on ${name}` });
  const mix = dialog.getByLabel("Cabinet insert 1 wet mix");
  await mix.fill("45");
  await mix.press("Enter");
  await expect(mix).toHaveValue("45");
  await dialog.getByRole("button", { name: "Bypass Cabinet insert 1" }).click();
  await page.screenshot({ path: info.outputPath("floating.png"), animations: "disabled" });
  await dialog.getByRole("button", { name: "Reset Cabinet insert 1" }).click();
  await expect(mix).toHaveValue("100");
  await expect(dialog.getByText("Ember.wav", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Bypass Cabinet insert 1" })).toHaveAttribute("aria-pressed", "true");
});
