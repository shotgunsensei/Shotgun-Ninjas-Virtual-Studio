import { expect, test } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

test.use({ serviceWorkers: "block" });
const folder = process.env.TRUE_PEAK_EVIDENCE;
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
  await page.evaluate(async () => {
    const { truePeakProject } = await import("/tests/helpers/truePeakFixture.ts");
    const { resetStore } = await import("/src/store.ts");
    resetStore(await truePeakProject());
  });
  if (folder) await mkdir(folder, { recursive: true });
});

test("WAV and FLAC apply the same linked gain at all integer resolutions and leave the source alone", async ({ page, browser }) => {
  test.setTimeout(90000);
  const measurements = [];
  for (const sampleRate of [44100, 48000, 88200, 96000]) for (const bitDepth of [16, 24]) {
    const result = await page.evaluate(async ({ sampleRate, bitDepth, capture }) => {
      const { getStore } = await import("/src/store.ts");
      const { renderProject } = await import("/src/lib/audio/export.ts");
      const project = getStore().state.project;
      const audio = project.tracks[0].audioClips[0].blob;
      const original = new Uint8Array(await audio.arrayBuffer());
      const revision = getStore().state.projectRevision;
      const progress: number[] = [];
      const options = { wav: { sampleRate, bitDepth, dither: bitDepth === 16 }, tailSeconds: 0,
        customStartBeat: 1.5, customEndBeat: 2.5, truePeakCeilingDbtp: -6 };
      const wav = await renderProject(project, "wav", p => {
        if (p.phase === "encoding") progress.push(p.progress);
      }, options);
      const flac = await renderProject(project, "flac", undefined, options);
      const context = new OfflineAudioContext(2, 1, sampleRate);
      const a = await context.decodeAudioData(await wav.blob.arrayBuffer());
      const b = await context.decodeAudioData(await flac.blob.arrayBuffer());
      let samplePeak = 0;
      for (const c of [0, 1]) {
        const left = a.getChannelData(c), right = b.getChannelData(c);
        for (let i = 0; i < left.length; i++) {
          if (left[i] !== right[i]) throw Error("Decoded channels differ");
          samplePeak = Math.max(samplePeak, Math.abs(left[i]));
        }
      }
      async function data(file: Blob) {
        if (!capture) return "";
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return btoa(binary);
      }
      const current = getStore().state;
      const source = new Uint8Array(await current.project.tracks[0].audioClips[0].blob.arrayBuffer());
      return {
        wav: await data(wav.blob), flac: await data(flac.blob),
        report: wav.truePeak, same: JSON.stringify(wav.truePeak) === JSON.stringify(flac.truePeak),
        sampleRate, bitDepth, samplePeak, frames: a.length, sameLength: b.length === a.length,
        unchanged: current.project === project && current.projectRevision === revision &&
          source.length === original.length && source.every((word, i) => word === original[i]),
        progress: progress.at(-1) === 1 && progress.includes(0.75) &&
          progress.every((v, i) => i === 0 || v >= progress[i - 1]),
      };
    }, { sampleRate, bitDepth, capture: !!folder });
    const { wav, flac, ...stats } = result;
    measurements.push(stats);
    if (folder) {
      const base = join(folder, "mix-" + sampleRate + "-" + bitDepth);
      await writeFile(base + ".wav", Buffer.from(wav, "base64"));
      await writeFile(base + ".flac", Buffer.from(flac, "base64"));
    }
    expect(stats).toMatchObject({ same: true, frames: sampleRate / 2, sameLength: true, unchanged: true, progress: true });
    expect(stats.samplePeak).toBeLessThan(10 ** (-6 / 20));
    expect(stats.report!.inputDbtp).toBeGreaterThan(-5);
    expect(stats.report!.outputDbtp).toBeLessThanOrEqual(-6.24);
    expect(stats.report!.maxReductionDb).toBeGreaterThan(1.24);
  }
  if (folder) await writeFile(join(folder, "browser.json"), JSON.stringify({ browser: browser.version(), measurements }));
});

test("invalid modes fail before render, cancellation releases its worker and the default path is byte-transparent", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { renderProject, renderStemForTrack } = await import("/src/lib/audio/export.ts");
    const { encodeWav } = await import("/src/lib/export/wav.ts");
    const { renderProjectPcm } = await import("/src/lib/audio/export.ts");
    const { getStore } = await import("/src/store.ts");
    const project = getStore().state.project;
    const limit = { truePeakCeilingDbtp: -1, tailSeconds: 0 };
    const error = (e: Error) => e.name + " " + e.message;
    const Original = window.Worker;
    let workers = 0, terminated = 0, transferred = 0, fail = false;
    const controller = new AbortController();
    window.Worker = class extends Original {
      constructor(url: URL | string, options?: WorkerOptions) {
        if (fail) throw Error("Worker unavailable");
        super(url, options);
        workers++;
      }
      postMessage(message, list) {
        super.postMessage(message, list);
        if (++transferred === 2) controller.abort();
      }
      terminate() { terminated++; super.terminate(); }
    };
    try {
      const invalid = [
        await renderProject(project, "mp3", undefined, limit).catch(error),
        await renderProject(project, "wav", undefined, { ...limit, wav: { bitDepth: 32 } }).catch(error),
        await renderStemForTrack(project, project.tracks[0].id, limit).catch(error),
        await renderProject(project, "flac", undefined, { ...limit, wav: { normalize: true } }).catch(error),
        await renderProject({ ...project, bars: 90 }, "wav", undefined, { ...limit, tailSeconds: 1 }).catch(error),
      ];
      const aborted = await renderProject(project, "flac", undefined, { ...limit, signal: controller.signal }).catch(error);
      fail = true;
      const unavailable = await renderProject(project, "wav", undefined, limit).catch(error);
      const bypass = await renderProject(project, "wav", undefined, { tailSeconds: 0 });
      const raw = await renderProjectPcm(project, { tailSeconds: 0 });
      const expected = await encodeWav(raw.buffer, raw.startFrame);
      const a = new Uint8Array(await bypass.blob.arrayBuffer());
      const b = new Uint8Array(await expected.blob.arrayBuffer());
      return { aborted, invalid, unavailable, workers, terminated, transferred,
        transparent: !bypass.truePeak && a.length === b.length && a.every((v, i) => b[i] === v) };
    } finally { window.Worker = Original; }
  });
  for (const mode of result.invalid.slice(0, 3)) expect(mode).toContain("final stereo");
  expect(result.invalid[3]).toContain("normalization");
  expect(result.invalid[4]).toContain("180 seconds");
  expect(result.aborted).toContain("AbortError");
  expect(result.unavailable).toContain("Worker unavailable");
  expect(result).toMatchObject({ workers: 1, terminated: 1, transferred: 2, transparent: true });
});

for (const mode of ["dry.wav", "limited.wav", "limited.flac"]) {
  test("Export song saves Night Signal " + mode, async ({ page }) => {
    if (mode === "limited.wav") {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.getByRole("navigation", { name: "Project actions" }).getByRole("button", { name: "Export" }).click();
    } else await page.getByTestId("open-export").click();
    const dialog = page.getByRole("dialog", { name: "Export song" });
    const ceiling = dialog.getByLabel("True-peak ceiling");
    const depth = dialog.getByLabel("WAV bit depth");
    if (!(await depth.isVisible())) await dialog.getByText("Audio export settings", { exact: true }).click();
    await expect(ceiling).toHaveValue("");
    await depth.selectOption("32");
    await expect(ceiling).toBeDisabled();
    await depth.selectOption("24");
    const normalize = dialog.getByLabel(/Normalize WAV/);
    await normalize.check();
    await expect(ceiling).toBeDisabled();
    await normalize.uncheck();
    await dialog.getByLabel("WAV sample rate").selectOption("48000");
    await dialog.getByLabel("Effect tail").selectOption("0");
    if (mode !== "dry.wav") {
      await ceiling.selectOption("-6");
      await ceiling.evaluate(node => node.scrollIntoView({ block: "center" }));
      await expect(ceiling).toBeInViewport({ ratio: 1 });
      if (folder) await page.screenshot({ path: join(folder, mode + "-settings.png") });
    }
    const extension = mode.split(".")[1];
    const pending = page.waitForEvent("download");
    await dialog.getByTestId("export-" + extension).click();
    const file = await pending;
    const receipt = page.getByTestId("peak-export-report");
    if (mode !== "dry.wav") {
      await expect(receipt).toContainText("→ -6.25 dBTP · max reduction");
      await expect(receipt).toBeInViewport();
      expect(await receipt.evaluate(node => {
        const modal = node.closest('[role="dialog"]')!;
        return modal.scrollWidth - modal.clientWidth;
      })).toBeLessThanOrEqual(1);
      await expect(page.getByRole("dialog").locator("canvas")).toHaveAttribute("width", "1200", { timeout: 3000 });
      if (folder) await page.screenshot({ path: join(folder, mode + "-receipt.png"), animations: "disabled" });
    } else {
      await expect(page.getByRole("button", { name: "Download Card", exact: true })).toBeVisible();
      await expect(receipt).toHaveCount(0);
    }
    const bytes = await readFile((await file.path())!);
    expect(bytes.subarray(0, 4).toString()).toBe(extension === "flac" ? "fLaC" : "RIFF");
    expect(bytes.length).toBeGreaterThan(100000);
    if (folder) await writeFile(join(folder, "night-signal-" + mode), bytes);
  });
}

test("the worker catches an intersample overload across a block edge and ignores the discarded pre-roll", async ({ page }) => {
  const result = await page.evaluate(async capture => {
    const { prepareCeiling } = await import("/src/lib/export/truePeakJob.ts");
    const { encodeWavWindows } = await import("/src/lib/export/wav.ts");
    const frames = 48000, first = 161;
    const source = new AudioBuffer({ sampleRate: 48000, numberOfChannels: 2, length: first + frames });
    const left = source.getChannelData(0);
    const right = source.getChannelData(1);
    left.fill(16, 0, first);
    let samplePeak = 0;
    for (let i = 0; i < frames; i++) {
      const fade = Math.max(0, Math.min(1, (1500 - Math.abs(i - 32768)) / 480));
      left[first + i] = 1.15 * fade * Math.sin(Math.PI / 2 * i + Math.PI / 4);
      right[first + i] = -0.25 * left[first + i];
      samplePeak = Math.max(samplePeak, Math.abs(left[first + i]));
    }
    const original = left.slice();
    const { windows, report } = await prepareCeiling(source, first, -1, () => {});
    const files: string[] = [];
    for (const ext of ["wav", "flac"] as const) {
      const result = await encodeWavWindows(frames, 48000, 2, windows, { bitDepth: 16, dither: true }, undefined, undefined, ext);
      const pcm = new OfflineAudioContext(2, 1, 48000);
      const audio = await pcm.decodeAudioData(await result.blob.arrayBuffer());
      if (audio.length !== frames || audio.getChannelData(0)[32768] < 0.55)
        throw Error("Peak shifted or lost.");
      if (capture) {
        let binary = "";
        const bytes = new Uint8Array(await result.blob.arrayBuffer());
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        files.push(btoa(binary));
      }
    }
    return { files, report, samplePeak, unchanged: original.every((x, i) => x === left[i]) };
  }, !!folder);
  expect(result.unchanged).toBe(true);
  expect(result.samplePeak).toBeLessThan(0.82);
  expect(result.report.inputDbtp).toBeGreaterThan(1);
  expect(result.report.inputDbtp).toBeLessThan(1.3);
  expect(result.report.outputDbtp).toBeLessThanOrEqual(-1.24);
  if (folder) {
    await writeFile(join(folder, "intersample.wav"), Buffer.from(result.files[0], "base64"));
    await writeFile(join(folder, "intersample.flac"), Buffer.from(result.files[1], "base64"));
    await writeFile(join(folder, "intersample.json"), JSON.stringify(result.report));
  }
});
