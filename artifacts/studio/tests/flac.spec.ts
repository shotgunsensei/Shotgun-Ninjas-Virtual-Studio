import { expect, test } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
    Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: undefined });
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByTestId("open-export").waitFor();
});

test("FLAC and WAV renders match sample for sample at all eight integer resolutions", async ({ page }) => {
  test.setTimeout(60000);
  const folder = process.env.STUDIO_FLAC_EVIDENCE;
  if (folder) await mkdir(folder, { recursive: true });
  for (const bitDepth of [16, 24] as const) {
    for (const sampleRate of [44100, 48000, 88200, 96000] as const) {
      const result = await page.evaluate(async ({ sampleRate, bitDepth, capture }) => {
        const [{ defaultProject }, { instrumentWave }, { renderProject }] = await Promise.all([
          import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"), import("/src/lib/audio/export.ts"),
        ]);
        const base = defaultProject();
        const source = base.tracks.find(t => t.kind === "vocals")!;
        const track = { ...source, volume: 0.5, eq: undefined, fxRack: {}, muted: false, solo: false,
          fx: { filter: 1, reverb: 0, delay: 0 },
          sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
          audioClips: [{ id: "test-clip", blobKey: "test-blob", start: 0, durationSec: 2,
            blob: instrumentWave("stereo.wav", 2, [440, 660], 9500) }],
        };
        const project = { ...base, tracks: [track], bars: 1, bpm: 120, masterVolume: 1,
          masterBus: { ...base.masterBus!, glueEnabled: false }, mixerBuses: [] };
        const options = { customStartBeat: 1, customEndBeat: 2, tailSeconds: 0.1,
          wav: { sampleRate, bitDepth, normalize: sampleRate >= 88200, dither: sampleRate === 48000 || sampleRate === 96000 } };
        const wav = await renderProject(project, "wav", undefined, options);
        const progress: number[] = [];
        const flac = await renderProject(project, "flac", p => {
          if (p.phase === "encoding") progress.push(p.progress);
        }, options);
        const wavBytes = await wav.blob.arrayBuffer();
        const flacBytes = await flac.blob.arrayBuffer();
        const pcm = new DataView(wavBytes, 44);
        const frames = pcm.byteLength / (2 * bitDepth / 8);
        const decoder = new OfflineAudioContext(2, 1, sampleRate);
        const decoded = await decoder.decodeAudioData(flacBytes.slice(0));
        const reference = await decoder.decodeAudioData(wavBytes.slice(0));
        let peak = 0;
        let maxError = 0;
        let lowBytes = 0;
        for (let c = 0; c < 2; c++) {
          const samples = decoded.getChannelData(c);
          const expected = reference.getChannelData(c);
          for (let i = 0; i < frames; i++) {
            const pos = (2 * i + c) * bitDepth / 8;
            const value = bitDepth === 16 ? pcm.getInt16(pos, true)
              : (pcm.getInt8(pos + 2) << 16) | pcm.getUint16(pos, true);
            peak = Math.max(peak, Math.abs(value));
            if (value & 0xff) lowBytes++;
            maxError = Math.max(maxError, Math.abs((expected[i] - samples[i]) * 2 ** (bitDepth - 1)));
          }
        }
        function base64(bytes: ArrayBuffer) {
          if (!capture) return "";
          const data = new Uint8Array(bytes);
          let text = "";
          for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192));
          return btoa(text);
        }
        return { channels: decoded.numberOfChannels, rate: decoded.sampleRate, frames: decoded.length, expectedFrames: frames,
          maxError, peak, lowBytes, extension: flac.extension, type: flac.blob.type, route: flac.route,
          compressed: flacBytes.byteLength < wavBytes.byteLength,
          monotone: progress.every((p,i) => !i || p >= progress[i-1]), end: progress.at(-1),
          wav: base64(wavBytes), flac: base64(flacBytes) };
      }, { sampleRate, bitDepth, capture: !!folder });
      if (folder) {
        for (const ext of ["wav", "flac"] as const) {
          await writeFile(join(folder, `mix-${sampleRate}-${bitDepth}.${ext}`), Buffer.from(result[ext], "base64"), { flag: "wx" });
        }
      }
      expect(result).toMatchObject({
        channels: 2, rate: sampleRate, frames: sampleRate * 0.6, expectedFrames: sampleRate * 0.6,
        maxError: 0, extension: "flac", type: "audio/flac", route: "native-flac", compressed: true, monotone: true, end: 1,
      });
      expect(result.peak).toBeGreaterThan(2 ** (bitDepth - 6));
      expect(result.lowBytes).toBeGreaterThan(100);
    }
  }
});

test("irregular PCM windows preserve nonfinite replacement, entropy and a one-sample last block", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { encodeWavWindows } = await import("/src/lib/export/wav.ts");
    const frames = 4096 * 129 + 1;
    let state = 17;
    const samples = Float32Array.from({ length: frames }, (_, i) => {
      if (i === frames - 1) return -1;
      if (i < 4096) return 1;
      if (i < 8192) return 0;
      if (i === 8300) return NaN;
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return (state / 0x80000000 - 1) * (i < 100000 ? 1 : .22);
    });
    async function* windows() {
      yield [samples.subarray(0, 33)];
      yield [samples.subarray(33, 17971)];
      yield [samples.subarray(17971)];
    }
    const encode = (format: "wav" | "flac") => encodeWavWindows(frames, 44100, 1, windows,
      { bitDepth: 24, normalize: true, dither: true }, undefined, undefined, format);
    const wav = await encode("wav");
    const flac = await encode("flac");
    const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await flac.blob.arrayBuffer());
    const pcm = new DataView(await wav.blob.arrayBuffer(), 44);
    const channel = decoded.getChannelData(0);
    let maxError = 0;
    for (let i = 0; i < frames; i++) {
      const v = (pcm.getInt8(i * 3 + 2) << 16) | pcm.getUint16(i * 3, true);
      maxError = Math.max(maxError, Math.abs(channel[i] * 0x800000 - v));
    }
    return { maxError, count: decoded.length, bad: flac.nonFiniteSamples, peak: flac.sourcePeak };
  });
  expect(result).toEqual({ maxError: 0, count: 4096 * 129 + 1, bad: 1, peak: 1 });
});

test("cancellation stops the worker and failed or unsupported FLAC releases the export slot", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const [{ defaultProject }, { renderProject }] = await Promise.all([import("/src/store.ts"), import("/src/lib/audio/export.ts")]);
    const project = { ...defaultProject(), bpm: 120, bars: 1, tracks: [] };
    const Original = Worker;
    const abort = new AbortController();
    let terminated = 0;
    let started = 0;
    let failWorker = false;
    let posted = 0;
    window.Worker = class extends Original {
      constructor(url: URL | string, options?: WorkerOptions) {
        if (failWorker) throw new Error("Worker unavailable");
        super(url, options);
        started++;
      }
      postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
        super.postMessage(message, options as Transferable[]);
        if (++posted === 2) abort.abort();
      }
      terminate() { terminated++; super.terminate(); }
    };
    async function failure(task: Promise<unknown>) {
      try { await task; return "unexpected success"; }
      catch (error) { return [(error as Error).name, (error as Error).message].join(" "); }
    }
    try {
      const invalid = await failure(renderProject(project, "flac", undefined, { wav: { bitDepth: 32 } }));
      const cancelled = await failure(renderProject(project, "flac", undefined, { signal: abort.signal }));
      failWorker = true;
      const failed = await failure(renderProject(project, "flac"));
      const next = await renderProject(project, "wav", undefined, { tailSeconds: 0 });
      return { invalid, cancelled, failed, posted, terminated, started, type: next.blob.type };
    } finally {
      window.Worker = Original;
    }
  });
  expect(result.invalid).toContain("16-bit or 24-bit");
  expect(result.cancelled).toContain("AbortError");
  expect(result.failed).toContain("Worker unavailable");
  expect(result).toMatchObject({ started: 1, posted: 2, terminated: 1, type: "audio/wav" });
});

test("the export dialog offers an actual tagged FLAC and preserves the float WAV choice", async ({ page }) => {
  await page.evaluate(async () => {
    const [{ defaultProject, resetStore }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const base = defaultProject();
    const track = base.tracks.find(t => t.kind === "vocals")!;
    resetStore({ ...base, bpm: 120, bars: 1, tracks: [{
      ...track, muted: false, solo: false, audioClips: [{
        id: "tones", blobKey: "tones", start: 0, durationSec: 2,
        blob: instrumentWave("tones.wav", 2, [330, 494], 9500),
      }],
    }] });
  });
  await page.getByTestId("open-export").click();
  const dialog = page.getByRole("dialog", { name: "Export song" });
  const depth = dialog.getByLabel("WAV bit depth");
  if (!(await depth.isVisible())) await dialog.getByText("Audio export settings", { exact: true }).click();
  const flac = dialog.getByTestId("export-flac");
  await depth.selectOption("32");
  await expect(flac).toBeDisabled();
  await expect(dialog.getByTestId("export-wav")).toBeEnabled();
  await depth.selectOption("24");
  await dialog.getByLabel("WAV sample rate").selectOption("96000");
  await dialog.getByLabel("Effect tail").selectOption("0");
  await dialog.getByLabel("Include WAV mix title and creator").check();
  await dialog.getByLabel("WAV title").fill("原音 Studio");
  await dialog.getByLabel("WAV creator (optional)").fill("Fixture Artist");
  const pending = page.waitForEvent("download");
  await flac.click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.flac$/);
  const bytes = await readFile((await download.path())!);
  expect(bytes.subarray(0, 4).toString()).toBe("fLaC");
  expect(bytes.byteLength).toBeGreaterThan(10000);
  expect(bytes.readUInt32BE(18) >>> 12).toBe(96000);
  expect((bytes.readUInt32BE(18) >>> 4) & 31).toBe(23);
  expect(bytes.readUInt32BE(22)).toBe(192000);
  expect(bytes.includes("TITLE=原音 Studio")).toBe(true);
  expect(bytes.includes("ARTIST=Fixture Artist")).toBe(true);
});


test("lossless choices and tags stay reachable without horizontal scrolling", async ({ page }, info) => {
  for (const [width, height] of [[1366, 768], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    if (width > 1000) await page.getByTestId("open-export").click();
    else await page.getByRole("navigation", { name: "Project actions" }).getByRole("button", { name: "Export" }).click();
    const dialog = page.getByRole("dialog", { name: "Export song" });
    await dialog.waitFor();
    const depth = dialog.getByLabel("WAV bit depth");
    if (!(await depth.isVisible())) await dialog.getByText("Audio export settings", { exact: true }).click();
    await depth.selectOption("24");
    await dialog.getByLabel("Include WAV mix title and creator").check();
    const flac = dialog.getByTestId("export-flac");
    await flac.evaluate(node => node.scrollIntoView({ block: "center" }));
    await expect(flac).toBeInViewport({ ratio: 1 });
    const tag = dialog.getByLabel("WAV creator (optional)");
    expect(await tag.evaluate(el => el.getBoundingClientRect().right <= el.closest("details")!.getBoundingClientRect().right)).toBe(true);
    await dialog.getByTestId("export-wav").focus();
    await page.keyboard.press("Tab");
    await expect(flac).toBeFocused();
    await page.screenshot({ path: info.outputPath("export-" + width + ".png") });
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});
