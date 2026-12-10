import { expect, test } from "@playwright/test";

type ToneBalance = [left: number, right: number];
type Measurements = [grouped: ToneBalance, parent: ToneBalance, direct: ToneBalance, reference: ToneBalance];

declare global {
  interface Window {
    measureMixerRoutingPcm?: () => Promise<{
      live: Measurements;
      mix: Measurements;
      muted: Measurements;
      sourceStem: Measurements;
      groupStem: Measurements;
      parentStem: Measurements;
      auxStem: Measurements;
      filenames: string[];
    }>;
  }
}

test.use({ serviceWorkers: "block" });
test.setTimeout(90_000);

test("custom bus routing matches live and WAV, including isolated source and bus stems", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();

  await page.evaluate(async () => {
    const [{ audio }, { getStore, resetStore }, { instrumentWave }, { resolveNativeAudioContext },
      { renderProject, renderStemForTrack, renderStemForBus, exportStemsZip }, { DEFAULT_MASTER_BUS }] = await Promise.all([
        import("/src/lib/audio/engine.ts"), import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
        import("/src/lib/audio/toneConnection.ts"), import("/src/lib/audio/export.ts"),
        import("/src/lib/audio/master-defaults.ts"),
      ]);
    const base = getStore().state.project;
    const vocal = base.tracks.find((track) => track.kind === "vocals");
    if (!vocal) throw new Error("The demo is missing its audio track.");
    const noSends = { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 };
    const frequencies = [240, 480, 720, 960];
    const sources = frequencies.map((hz, index) => ({
      ...vocal, id: `tone-${index}`, name: `Tone ${hz}`, muted: false, solo: false, armed: false,
      volume: 0.5, pan: 0, eq: undefined, sound: undefined, groove: undefined, fxRack: {},
      fx: { reverb: 0, delay: 0, filter: 1 }, sends: noSends, automationLanes: [], noteClips: [],
      outputBusId: index === 0 ? "inner" : index === 1 ? "outer" : undefined,
      auxSends: index === 0 ? { "parallel": 0.25 } : undefined, reference: index === 3,
      audioClips: [{
        id: `tone-clip-${index}`, blobKey: `tone-blob-${index}`, start: 0.5, durationSec: 0.55,
        blob: instrumentWave(`tone-${hz}.wav`, 0.55, [hz], 3400),
      }],
    }));
    const project = {
      ...base, tracks: sources.slice(0, 3), samples: [], bpm: 120, bars: 1,
      loopEnabled: false, metronome: false, masterVolume: 1, masterBus: DEFAULT_MASTER_BUS,
      mixerBuses: [
        { id: "inner", name: "Inner group", kind: "group" as const, volume: 0.5, pan: 0, muted: false, outputBusId: "outer" },
        { id: "outer", name: "Outer group", kind: "group" as const, volume: 0.5, pan: 1, muted: false },
        { id: "parallel", name: "Parallel return", kind: "aux" as const, volume: 0.5, pan: -1, muted: false },
      ],
    };
    resetStore(project);
    const activeProject = getStore().state.project;

    const context = resolveNativeAudioContext();
    const url = URL.createObjectURL(new Blob([`
      class MixerStereoProbe extends AudioWorkletProcessor {
        left = new Float32Array(2048);
        right = new Float32Array(2048);
        offset = 0;
        process(inputs) {
          const [left, right] = inputs[0];
          if (!left || !right) return true;
          this.left.set(left, this.offset);
          this.right.set(right, this.offset);
          this.offset += left.length;
          if (this.offset === this.left.length) {
            this.port.postMessage([this.left, this.right], [this.left.buffer, this.right.buffer]);
            this.left = new Float32Array(2048);
            this.right = new Float32Array(2048);
            this.offset = 0;
          }
          return true;
        }
      }
      registerProcessor("mixer-stereo-probe", MixerStereoProbe);
    `], { type: "text/javascript" }));
    try {
      await context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const masterInput = audio.getMasterContextInput();
    const probe = new AudioWorkletNode(context, "mixer-stereo-probe", {
      channelCount: 2, channelCountMode: "explicit", outputChannelCount: [2],
    });
    masterInput.connect(probe);
    probe.connect(context.destination);
    const length = Math.ceil(context.sampleRate * 0.4);
    const stereo = [new Float32Array(length), new Float32Array(length)];
    let cursor = 0;
    const captured = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("Timed out capturing routed live tracks.")), 15_000);
      probe.port.onmessage = (event: MessageEvent<Float32Array[]>) => {
        const [left, right] = event.data;
        const start = cursor === 0 ? left.findIndex((sample) => Math.abs(sample) > 0.002) : 0;
        if (start < 0) return;
        const end = Math.min(left.length, start + length - cursor);
        stereo[0].set(left.subarray(start, end), cursor);
        stereo[1].set(right.subarray(start, end), cursor);
        cursor += end - start;
        if (cursor === length) {
          window.clearTimeout(timer);
          resolve();
        }
      };
    });

    const measure = (channels: Float32Array[], rate: number, onset: number): Measurements => {
      const begin = Math.round((onset + 0.07) * rate);
      const frames = Math.round(0.25 * rate);
      const levels = frequencies.map((frequency) => channels.map((samples) => {
        let real = 0;
        let imaginary = 0;
        for (let i = 0; i < frames; i++) {
          const phase = 2 * Math.PI * frequency * i / rate;
          real += samples[begin + i] * Math.cos(phase);
          imaginary += samples[begin + i] * Math.sin(phase);
        }
        return 2 * Math.hypot(real, imaginary) / frames;
      }));
      return levels as Measurements;
    };
    const range = { customStartBeat: 0, customEndBeat: 2 };
    const decoder = new OfflineAudioContext(2, 1, 44_100);
    const measureWav = async (blob: Blob) => {
      const pcm = await decoder.decodeAudioData(await blob.arrayBuffer());
      return measure([pcm.getChannelData(0), pcm.getChannelData(1)], pcm.sampleRate, 0.25);
    };

    window.measureMixerRoutingPcm = async () => {
      try {
        await captured;
      } finally {
        masterInput.disconnect(probe);
        probe.disconnect();
        probe.port.close();
      }
      const withReference = { ...activeProject, tracks: [...activeProject.tracks, sources[3]] };
      const mix = await measureWav((await renderProject(withReference, "wav", undefined, range)).blob);
      const mutedProject = {
        ...withReference, mixerBuses: withReference.mixerBuses!.map((bus) => bus.id === "inner" ? { ...bus, muted: true } : bus),
      };
      const muted = await measureWav((await renderProject(mutedProject, "wav", undefined, range)).blob);
      const sourceStem = await measureWav(await renderStemForTrack(withReference, "tone-0", range));
      const groupStem = await measureWav(await renderStemForBus(withReference, "inner", range));
      const parentStem = await measureWav(await renderStemForBus(withReference, "outer", range));
      const auxStem = await measureWav(await renderStemForBus(withReference, "parallel", range));
      const archive = await exportStemsZip(withReference, range);
      const { default: JSZip } = await import("/node_modules/.vite/deps/jszip.js");
      const zip = await JSZip.loadAsync(await archive.arrayBuffer());
      return {
        live: measure(stereo, context.sampleRate, 0), mix, muted, sourceStem, groupStem, parentStem, auxStem,
        filenames: Object.keys(zip.files).sort(),
      };
    };
  });

  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  const result = await page.evaluate(() => window.measureMixerRoutingPcm!());
  await testInfo.attach("live-and-wav-bus-measurements", { body: JSON.stringify(result, null, 2), contentType: "application/json" });

  const silent = 0.001;
  for (const mix of [result.live, result.mix]) {
    const [grouped, parent, direct, reference] = mix;
    expect(grouped[1]).toBeGreaterThan(0.006);
    expect(grouped[0] / grouped[1]).toBeCloseTo(0.5, 1);
    expect(parent[1] / grouped[1]).toBeCloseTo(2, 1);
    expect(parent[0]).toBeLessThan(silent);
    expect(direct[0] / direct[1]).toBeCloseTo(1, 1);
    expect(Math.max(...reference)).toBeLessThan(silent);
  }
  expect(result.muted[0][0] / result.mix[0][0]).toBeCloseTo(1, 1);
  expect(result.muted[0][1]).toBeLessThan(silent);
  expect(result.sourceStem[0][1] / result.mix[0][1]).toBeCloseTo(1, 1);
  expect(result.sourceStem[0][0] / result.mix[0][0]).toBeCloseTo(1, 1);
  expect(Math.max(...result.sourceStem[1], ...result.sourceStem[2])).toBeLessThan(silent);
  expect(result.groupStem[0][1] / result.mix[0][1]).toBeCloseTo(1, 1);
  expect(Math.max(result.groupStem[0][0], ...result.groupStem[1], ...result.groupStem[2])).toBeLessThan(silent);
  expect(result.parentStem[1][1] / result.mix[1][1]).toBeCloseTo(1, 1);
  expect(result.parentStem[0][1] / result.mix[0][1]).toBeCloseTo(1, 1);
  expect(Math.max(result.parentStem[0][0], ...result.parentStem[2])).toBeLessThan(silent);
  expect(result.auxStem[0][0] / result.mix[0][0]).toBeCloseTo(1, 1);
  expect(Math.max(result.auxStem[0][1], ...result.auxStem[1], ...result.auxStem[2])).toBeLessThan(silent);
  expect(result.filenames).toHaveLength(6);
  expect(result.filenames.some((name) => /inner.*group/i.test(name))).toBe(true);
  expect(result.filenames.some((name) => /outer.*group/i.test(name))).toBe(true);
  expect(result.filenames.some((name) => /parallel.*aux/i.test(name))).toBe(true);
  expect(result.filenames.some((name) => /960/.test(name))).toBe(false);

  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  const loaded = await page.evaluate(async () => {
    const { getStore, resetStore } = await import("/src/store.ts");
    const project = getStore().state.project;
    resetStore({ ...project, masterBus: { ...project.masterBus, glueEnabled: false } });
    const restored = getStore().state.project;
    return { glueEnabled: restored.masterBus?.glueEnabled, routes: restored.tracks.map((track) => track.outputBusId ?? null) };
  });
  expect(loaded).toEqual({ glueEnabled: false, routes: ["inner", "outer", null] });
});
