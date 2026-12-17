import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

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

test("a long stereo range preserves sustained clips through both joins and crops the tail once", async ({ page }) => {
  test.setTimeout(90000);
  const result = await page.evaluate(async () => {
    const [{defaultProject}, {instrumentWave}, {renderProject}] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"), import("/src/lib/audio/export.ts"),
    ]);
    const base = defaultProject();
    const track = base.tracks.find(t => t.kind === "vocals")!;
    const blob = instrumentWave("sustain.wav", 3, [440, 660], 9500);
    const project = { ...base, bpm: 120, bars: 96, mixerBuses: [], tracks: [{
      ...track, volume: .5, muted: false, fxRack: {}, noteClips: [],
      fx: { filter: 1, reverb: 0, delay: 0 },
      sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
      audioClips: [90,180].map(start => ({id:"audio"+start, blobKey:"a"+start, start:start*2, durationSec:3, blob})),
    }] };
    const progress: number[] = [];
    const {blob: file} = await renderProject(project, "wav", step => {
      if (step.progress !== null) progress.push(step.progress);
    }, { customStartBeat: 2, customEndBeat: 370, tailSeconds: .25, wav: { sampleRate: 44100, bitDepth: 16 } });
    const seams = [];
    for (const t of [90,180]) {
      const first = 44 + (44100*t - 2205)*4;
      const pcm = new Int16Array(await file.slice(first, first + 4410*4).arrayBuffer());
      for (let c=0; c<2; c++) {
        let jump=0, peak=0, quietest=Infinity;
        for (let i=c; i<pcm.length; i+=2) {
          peak=Math.max(peak,Math.abs(pcm[i]));
          if (i>=2) jump=Math.max(jump, Math.abs(pcm[i]-pcm[i-2]));
          if (i%196<2 && i>1) { quietest=Math.min(quietest,peak); peak=0; }
        }
        seams.push({quietest,jump});
      }
    }
    return { frames:(file.size-44)/4, seams, monotone: progress.every((v,i)=>!i || v>=progress[i-1]), end:progress.at(-1) };
  });
  expect(result).toMatchObject({frames:184.25*44100, monotone:true,end:1});
  for(const seam of result.seams) {
    expect(seam.quietest).toBeGreaterThan(100);
    expect(seam.jump).toBeLessThan(1500);
  }
});

test("native range rendering decodes at each output rate, keeps stereo and does not feed dry audio into the effect tail", async ({ page }) => {
  test.setTimeout(60_000);
  const result = await page.evaluate(async () => {
    const [{ defaultProject }, { instrumentWave }, { renderProject, renderProjectPcm }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"), import("/src/lib/audio/export.ts"),
    ]);
    const base = defaultProject();
    const source = base.tracks.find((track) => track.kind === "vocals");
    if (!source) throw new Error("Missing fixture audio track");
    const track = { ...source, volume: 0.5, eq: undefined, fxRack: {}, muted: false, solo: false,
      sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
      audioClips: [{ id: "test-clip", blobKey: "test-blob", start: 0, durationSec: 2,
        blob: instrumentWave("test-stereo.wav", 2, [440, 660], 9500) }],
    };
    const project = { ...base, tracks: [track], bars: 1, bpm: 120, masterVolume: 1,
      masterBus: { ...base.masterBus!, glueEnabled: false }, mixerBuses: [] };
    const range = { customStartBeat: 1, customEndBeat: 2, tailSeconds: 0.5 };
    const dryPeak = (data: Float32Array, rate: number, start: number, end: number) => {
      let peak = 0;
      for (let frame = Math.ceil(start * rate); frame < Math.floor(end * rate); frame++) {
        peak = Math.max(peak, Math.abs(data[frame]));
      }
      return peak;
    };
    const measurements = [];
    const options = [
      { bitDepth: 16, sampleRate: 44100 },
      { bitDepth: 24, sampleRate: 48000 },
      { bitDepth: 24, sampleRate: 88200, normalize: true, dither: true },
      { bitDepth: 32, sampleRate: 96000, metadata: { title: "創作 Test", creator: "Fixture" } },
    ] as const;
    for (const wav of options) {
      const progress: number[] = [];
      const { blob } = await renderProject(project, "wav", (step) => {
        if (step.phase === "encoding") progress.push(step.progress);
      }, { ...range, wav });
      const bytes = await blob.arrayBuffer();
      const header = new DataView(bytes);
      const codec = header.getUint16(20, true);
      const bitDepth = header.getUint16(34, true);
      const encodedRate = header.getUint32(24, true);
      const decoder = new OfflineAudioContext(2, 1, wav.sampleRate);
      const decoded = await decoder.decodeAudioData(bytes);
      const left = decoded.getChannelData(0);
      const right = decoded.getChannelData(1);
      const rate = decoded.sampleRate;
      measurements.push({ codec, bitDepth, encodedRate, rate, channels: decoded.numberOfChannels,
        frames: decoded.length, duration: decoded.duration, peak: dryPeak(left, rate, 0, 0.5),
        dryTail: dryPeak(left, rate, 0.55, 0.95), stereo: Math.abs(left[12345] - right[12345]), progress,
      });
    }
    const wet = await renderProjectPcm({ ...project, tracks: [{ ...track, sends: { ...track.sends, tapeDelay: 1 } }] }, range);
    const tail = wet.buffer.getChannelData(0).subarray(wet.startFrame);
    const wetTail = dryPeak(tail, wet.buffer.sampleRate, 0.57, 0.77);
    return { measurements, wetTail };
  });
  for (const [index, measured] of result.measurements.entries()) {
    const rate = [44100, 48000, 88200, 96000][index];
    expect(measured).toMatchObject({
      codec: index === 3 ? 3 : 1, bitDepth: [16, 24, 24, 32][index], encodedRate: rate,
      rate, channels: 2, frames: rate, duration: 1,
    });
    expect(measured.peak).toBeGreaterThan(0.07);
    expect(measured.dryTail).toBeLessThan(0.000002);
    expect(measured.stereo).toBeGreaterThan(0.005);
    expect(measured.progress[0]).toBe(0);
    expect(measured.progress.at(-1)).toBe(1);
    expect(measured.progress).toEqual([...measured.progress].sort((a, b) => a - b));
  }
  expect(result.measurements[2].peak).toBeCloseTo(10 ** (-1 / 20), 5);
  expect(result.wetTail).toBeGreaterThan(0.003);
});

test("legacy clip IDs shared across tracks bounce only the source owned by each track", async ({ page }) => {
  const measured = await page.evaluate(async () => {
    const [{ defaultProject }, { instrumentWave }, { renderProject }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"), import("/src/lib/audio/export.ts"),
    ]);
    const base = defaultProject();
    const source = base.tracks.find((track) => track.kind === "vocals");
    if (!source) throw new Error("Missing fixture audio track");
    const frequencies = [220, 700];
    const tracks = frequencies.map((frequency, channel) => ({
      ...source, id: `track-${channel}`, name: `Source ${channel}`, volume: 0.4, pan: channel === 0 ? -1 : 1,
      muted: false, solo: false, reference: false, eq: undefined, fxRack: {},
      fx: { reverb: 0, delay: 0, filter: 1 }, sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
      audioClips: [{ id: "legacy-shared-id", blobKey: `legacy-audio-${channel}`, start: 0, durationSec: 1,
        blob: instrumentWave(`source-${channel}.wav`, 1, [frequency], 8000) }],
    }));
    const rate = 48_000;
    const { blob } = await renderProject({ ...base, tracks, bars: 1, bpm: 120, masterVolume: 1,
      masterBus: { ...base.masterBus!, glueEnabled: false }, mixerBuses: [],
    }, "wav", undefined, { tailSeconds: 0, wav: { sampleRate: rate, bitDepth: 24 } });
    const decoder = new OfflineAudioContext(2, 1, rate);
    const decoded = await decoder.decodeAudioData(await blob.arrayBuffer());
    const firstFrame = rate * 0.2;
    const endFrame = rate * 0.8;
    return [0, 1].map((channel) => frequencies.map((frequency) => {
      const pcm = decoded.getChannelData(channel);
      let real = 0;
      let imaginary = 0;
      for (let frame = firstFrame; frame < endFrame; frame++) {
        const phase = 2 * Math.PI * frequency * frame / rate;
        real += pcm[frame] * Math.cos(phase);
        imaginary += pcm[frame] * Math.sin(phase);
      }
      return 2 * Math.hypot(real, imaginary) / (endFrame - firstFrame);
    }));
  });
  expect(measured[0][0]).toBeGreaterThan(0.04);
  expect(measured[0][1]).toBeLessThan(0.001);
  expect(measured[1][1]).toBeGreaterThan(0.04);
  expect(measured[1][0]).toBeLessThan(0.001);
});

test("export dialog downloads a real 96 kHz float WAV with opt-in metadata and integer-only dither disabled", async ({ page }) => {
  await page.evaluate(async () => {
    const { defaultProject, resetStore } = await import("/src/store.ts");
    resetStore({ ...defaultProject(), bpm: 120, bars: 1, tracks: [] });
  });
  await page.getByTestId("open-export").click();
  const dialog = page.getByRole("dialog", { name: "Export song" });
  await dialog.getByRole("radio", { name: /Custom range/ }).check();
  await dialog.getByLabel("Last bar to export").fill("1");
  const depth = dialog.getByLabel("WAV bit depth");
  if (!(await depth.isVisible())) await dialog.getByText("Audio export settings", { exact: true }).click();
  await depth.selectOption("32");
  await expect(dialog.getByLabel("Dither requires integer PCM")).toBeDisabled();
  await dialog.getByLabel("WAV sample rate").selectOption("96000");
  await dialog.getByLabel("Effect tail").selectOption("0");
  const includeTags = dialog.getByLabel("Include WAV mix title and creator");
  await expect(includeTags).not.toBeChecked();
  await includeTags.check();
  await expect(dialog.getByLabel("WAV title")).not.toHaveValue("");
  await dialog.getByLabel("WAV title").fill("WAV title");
  await dialog.getByLabel("WAV creator (optional)").fill("Fixture Artist");
  const pendingDownload = page.waitForEvent("download");
  await dialog.getByTestId("export-wav").click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toMatch(/\.wav$/);
  const file = await readFile((await download.path())!);
  expect(file.toString("ascii", 0, 4)).toBe("RIFF");
  expect(file.readUInt16LE(20)).toBe(3);
  expect(file.readUInt16LE(22)).toBe(2);
  expect(file.readUInt32LE(24)).toBe(96_000);
  expect(file.readUInt16LE(34)).toBe(32);
  expect(file.readUInt32LE(46)).toBe(2 * 96_000);
  expect(file.readUInt32LE(4)).toBe(file.length - 8);
  expect(file.toString("ascii", 50, 54)).toBe("LIST");
  expect(file.toString("ascii", 58, 66)).toBe("INFOINAM");
  const titleLength = file.readUInt32LE(66);
  expect(file.toString("ascii", 70, 70 + titleLength)).toBe("WAV title\0");
  const artistChunk = 70 + titleLength + titleLength % 2;
  expect(file.toString("ascii", artistChunk, artistChunk + 4)).toBe("IART");
  const artistLength = file.readUInt32LE(artistChunk + 4);
  expect(file.toString("ascii", artistChunk + 8, artistChunk + 8 + artistLength)).toBe("Fixture Artist\0");
  const dataChunk = artistChunk + 8 + artistLength + artistLength % 2;
  expect(file.toString("ascii", dataChunk, dataChunk + 4)).toBe("data");
  expect(file.readUInt32LE(dataChunk + 4)).toBe(2 * 96_000 * 2 * 4);
  expect(file.length).toBe(dataChunk + 8 + 2 * 96_000 * 2 * 4);
});
