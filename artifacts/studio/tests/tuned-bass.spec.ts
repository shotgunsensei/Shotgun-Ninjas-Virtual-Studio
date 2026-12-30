import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Both tests need the editor. A fresh profile can open the welcome dialog
// between mounting the transport and locating its audio button.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false, autosaveEnabled: false,
    }));
  });
});

test("linked 808 pitches survive undo, storage and restore and slide on the transport and dry WAV", async ({ page }, testInfo) => {
  test.setTimeout(75_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1480, height: 940 });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
  await page.evaluate(async () => {
    const { getStore, resetStore } = await import("/src/store.ts");
    const { findPreset, presetSoundParams } = await import("/src/lib/audio/sounds/presets.ts");
    const project = getStore().state.project;
    const bass = project.tracks.find(t => t.kind === "bass") ?? project.tracks.find(t => t.kind === "piano")!;
    const track = {
      ...bass, id: "glide-test", name: "Octave link", kind: "bass", presetId: "bass.808", sampleInstrument: undefined,
      sound: { ...presetSoundParams(findPreset("bass.808")!), glide: 0, attack: .002, decay: .2, sustain: 1, release: .04, drive: 0 },
      volume: .7, pan: 0, muted: false, solo: false, armed: false, groove: undefined,
      noteClips: [{ id: "glide-clip", name: "Lift", start: 0, length: 4, notes: [
        { note: "A3", time: 1, duration: 1, velocity: .8 },
        { note: "A2", time: 0, duration: .65, velocity: .8 },
      ] }],
      audioClips: [], automationLanes: [], fxRack: {}, fx: { reverb: 0, delay: 0, filter: 1 },
      sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
    };
    resetStore({ ...project, id: "tuned-bass", tracks: [track], bpm: 120, bars: 1, mixerBuses: [],
      metronome: false, loopEnabled: false, globalGroove: undefined, modulationRoutings: [] });
  });
  const slider = page.getByLabel("808 glide milliseconds");
  const snapshot = () => page.evaluate(async () => {
    const track = (await import("/src/store.ts")).getStore().state.project.tracks[0];
    return [track.sound?.glide, track.noteClips[0].notes[1].duration];
  });
  await expect(slider).toHaveValue("0");
  await slider.fill("200");
  await page.getByRole("button", { name: "Apply glide" }).click();
  expect(await snapshot()).toEqual([.2, .65]);
  await page.getByRole("button", { name: "Undo glide" }).click();
  expect(await snapshot()).toEqual([0, .65]);
  await page.evaluate(async () => (await import("/src/store.ts")).getStore().replayTrackHistory("redo"));
  await page.getByRole("button", { name: "Link notes", exact: true }).click();
  expect(await snapshot()).toEqual([.2, 1]);
  await page.getByRole("button", { name: "Separate notes", exact: true }).click();
  expect(await snapshot()).toEqual([.2, .75]);
  await page.evaluate(async () => {
    const { getStore, resetStore } = await import("/src/store.ts");
    const db = await import("/src/lib/storage/db.ts");
    const { audio } = await import("/src/lib/audio/engine.ts");
    getStore().replayTrackHistory("undo");
    const project = getStore().state.project;
    await db.saveLibraryProject(project);
    const loaded = (await db.loadProject(project.id))!;
    const restored = db.parseProjectJson(await db.projectToJson(loaded, "project-compact"));
    resetStore(restored);
    const track = getStore().state.project.tracks[0];
    audio.ensureTrack(track, { reason: "bass-probe", allowHeavy: true });
    const { resolveNativeAudioContext } = await import("/src/lib/audio/toneConnection.ts");
    const ctx = resolveNativeAudioContext();
    const url = URL.createObjectURL(new Blob([`
      class Probe extends AudioWorkletProcessor {
        data = new Float32Array(Math.floor(sampleRate * 1.25));
        offset = 0;
        process(inputs, outputs) {
          const channel = inputs[0][0];
          if (!channel && !this.offset) return true;
          for (let i = 0; i < (channel?.length ?? outputs[0][0].length); i++) {
            const sample = channel?.[i] ?? 0;
            if (!this.offset && Math.abs(sample) < .0001) continue;
            this.data[this.offset++] = sample;
            if (this.offset === this.data.length) {
              this.port.postMessage(this.data, [this.data.buffer]);
              return false;
            }
          }
          return true;
        }
      }
      registerProcessor("bass-test-probe", Probe);`], { type: "text/javascript" }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    const probe = new AudioWorkletNode(ctx, "bass-test-probe");
    // Observe the real transport before all channel inserts. No microphone or loopback.
    const voice = audio.voices.get(track.id).poly;
    voice.output.connect(probe);
    probe.connect(ctx.destination);
    const capture = new Promise<Float32Array>(resolve => {
      probe.port.onmessage = event => {
        voice.output.disconnect(probe);
        probe.disconnect();
        probe.port.close();
        resolve(event.data);
      };
    });
    Reflect.set(window, "bassCapture", { capture, voice });
  });
  expect(await snapshot()).toEqual([.2, 1]);
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  const results = await page.evaluate(async collect => {
    const { getStore } = await import("/src/store.ts");
    const { resolveNativeAudioContext } = await import("/src/lib/audio/toneConnection.ts");
    const { renderStemForTrack } = await import("/src/lib/audio/export.ts");
    const ctx = resolveNativeAudioContext();
    const rate = ctx.sampleRate;
    const project = getStore().state.project;
    const { capture, voice } = Reflect.get(window, "bassCapture");
    let timeout: number | undefined;
    const pcm = await Promise.race([
      capture, new Promise((_, reject) => {
        timeout = window.setTimeout(() => reject(Error("Silent transport")), 6000);
      }),
    ]).finally(() => window.clearTimeout(timeout));
    const frequency = (data: Float32Array, start: number, end: number) => {
      const times: number[] = [];
      for (let i = Math.floor(rate * start); i < rate * end; i++) {
        if (data[i - 1] < 0 && data[i] >= 0) times.push(i - data[i] / (data[i] - data[i - 1]));
      }
      if (times.length < 3) throw Error("Missing pitch in window " + start);
      return rate * (times.length - 1) / (times[times.length - 1] - times[0]);
    };
    const measure = (data: Float32Array) => ({
      start: frequency(data, .27, .45),
      middle: frequency(data, .572, .628),
      end: frequency(data, .76, .93),
      release: data.subarray(Math.floor(rate * 1.15), Math.floor(rate * 1.24)).reduce((peak, v) => Math.max(peak, Math.abs(v)), 0),
      peak: data.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0),
    });
    const live = measure(pcm);
    async function render(glide: number) {
      const song = structuredClone(project);
      const track = song.tracks[0];
      track.sound!.glide = glide;
      const wav = await renderStemForTrack(song, track.id, {
        stemMode: "dry-source", customStartBeat: 0, customEndBeat: 2.5, tailSeconds: 0,
        wav: { sampleRate: 48000, bitDepth: 16, normalize: false, dither: false },
      });
      const data = (await ctx.decodeAudioData(await wav.arrayBuffer())).getChannelData(0);
      let base64 = "";
      if (collect) {
        const reader = new FileReader();
        base64 = await new Promise<string>(resolve => {
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.readAsDataURL(wav);
        });
      }
      return { metrics: measure(data), base64 };
    }
    return { rate, live, glide: await render(.2), off: await render(0), remaining: voice.source.voiceCount };
  }, !!process.env.STUDIO_BASS_EVIDENCE);
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  const { rate, live, glide, off, remaining } = results;
  const measures = { rate, live, wav: glide.metrics, disabled: off.metrics, remaining };
  await testInfo.attach("808-measurements", { body: JSON.stringify(measures), contentType: "application/json" });
  console.log(JSON.stringify(measures));
  for (const value of [live, glide.metrics]) {
    expect(value.start).toBeCloseTo(110, 1);
    expect(value.middle).toBeGreaterThan(151);
    expect(value.middle).toBeLessThan(160);
    expect(value.end).toBeCloseTo(220, 1);
    expect(value.release).toBeLessThan(.0002);
    expect(value.peak).toBeCloseTo(.32, 2);
  }
  expect(Math.abs(live.middle - glide.metrics.middle)).toBeLessThan(2);
  expect(off.metrics.middle).toBeGreaterThan(215);
  expect(remaining).toBe(0);
  expect(errors).toEqual([]);
  if (process.env.STUDIO_BASS_EVIDENCE) {
    const dir = process.env.STUDIO_BASS_EVIDENCE;
    await mkdir(dir, { recursive: true });
    for (const [name, file] of [["slide", glide.base64], ["retrigger", off.base64]]) {
      await writeFile(join(dir, name + ".wav"), Buffer.from(file, "base64"));
    }
    await writeFile(join(dir, "results.json"), JSON.stringify(measures, null, 2) + "\n");
  }
});

test("Tactical 808 retains its preset glide without sound overrides and releases the current key", async ({ page }) => {
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first()).toBeVisible();
  const result = await page.evaluate(async () => {
    const { Tuned808 } = await import("/src/lib/audio/tuned808.ts");
    const { findPreset } = await import("/src/lib/audio/sounds/presets.ts");
    const { renderStemForTrack } = await import("/src/lib/audio/export.ts");
    const { getStore } = await import("/src/store.ts");
    const recipe = findPreset("bass.short-808")!.synth;
    const rate = 44100;
    const ctx = new OfflineAudioContext(1, rate * 2, rate);
    const voice = new Tuned808(ctx, ctx.destination, recipe);
    voice.play(110, 0, .7);
    voice.play(220, .5, .7);
    voice.release(110, .51);
    voice.release(220, 1);
    const data = (await ctx.startRendering()).getChannelData(0);
    voice.dispose();
    const initial = getStore().state.project;
    const track = {
      ...initial.tracks.find(t => t.kind === "bass")!, id: "legacy", kind: "bass", presetId: "bass.short-808",
      sampleInstrument: undefined, sound: undefined, groove: undefined, muted: false, solo: false, audioClips: [],
      noteClips: [{ id: "legacy-clip", start: 0, length: 4, notes: [
        { note: "A2", time: 0, duration: 1, velocity: .7 },
        { note: "A3", time: 1, duration: 1, velocity: .7 },
      ] }],
    };
    const wav = await renderStemForTrack({ ...initial, bpm: 120, globalGroove: undefined, bars: 1, tracks: [track] }, track.id, {
      stemMode: "dry-source", tailSeconds: 0, wav: { sampleRate: 44100, bitDepth: 16, dither: false },
    });
    const exported = (await ctx.decodeAudioData(await wav.arrayBuffer())).getChannelData(0);
    let maxError = 0;
    for (let i = 0; i < data.length; i++) maxError = Math.max(maxError, Math.abs(exported[i] - data[i]));
    const aborted = new OfflineAudioContext(1, rate, rate);
    const pending = new Tuned808(aborted, aborted.destination, recipe);
    pending.play(110, .25, .8);
    pending.silence();
    const silent = (await aborted.startRendering()).getChannelData(0).every(v => v === 0);
    pending.dispose();
    return { maxError, silent, voices: voice.voiceCount + pending.voiceCount,
      length: exported.length, held: data.slice(.94 * rate, rate).some(v => Math.abs(v) > .1),
      released: data.slice(1.92 * rate).every(v => v === 0) };
  });
  expect(result.length).toBeGreaterThanOrEqual(88200);
  expect(result.maxError).toBeLessThan(.0001);
  expect(result.held && result.released && result.silent).toBe(true);
  expect(result.voices).toBe(0);
});
