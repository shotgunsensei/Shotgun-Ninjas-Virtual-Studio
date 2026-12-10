import { expect, test } from "@playwright/test";
import type { MixerBusAutomationLane } from "../src/types";

test.use({ serviceWorkers: "block" });
test.setTimeout(90_000);

test("bus inserts, solo, automation and chained sends match live and ranged WAV", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();

  const result = await page.evaluate(async () => {
    const [{ audio }, { getStore, resetStore }, { instrumentWave }, { resolveNativeAudioContext },
      { renderProject, renderStemForBus, renderStems }, { DEFAULT_MASTER_BUS }] = await Promise.all([
        import("/src/lib/audio/engine.ts"), import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
        import("/src/lib/audio/toneConnection.ts"), import("/src/lib/audio/export.ts"), import("/src/lib/audio/master-defaults.ts"),
      ]);
    const base = getStore().state.project;
    const audioTrack = base.tracks.find((track) => track.kind === "vocals");
    if (!audioTrack) throw new Error("The demo is missing its audio track.");
    const frequencies = [120, 1440, 760];
    const tracks = frequencies.map((hz, index) => ({
      ...audioTrack, id: `bus-processing-tone-${index}`, name: `Tone ${hz}`, muted: false, solo: false,
      armed: false, reference: false, volume: 0.7, pan: 0, eq: undefined, sound: undefined,
      groove: undefined, fxRack: {}, fx: { reverb: 0, delay: 0, filter: 1 },
      sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0.7, darkSlapback: 0 },
      automationLanes: [], noteClips: [], outputBusId: index < 2 ? "source" : undefined,
      audioClips: [{
        id: `bus-processing-clip-${index}`, blobKey: `bus-processing-blob-${index}`,
        start: 0, durationSec: 2.15, blob: instrumentWave(`tone-${hz}.wav`, 2.15, [hz], 14000),
      }],
    }));
    const project = {
      ...base, tracks, samples: [], bpm: 120, bars: 2, loopEnabled: false,
      metronome: false, masterVolume: 1, masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false },
      mixerBuses: [
        {
          id: "source", name: "Source", kind: "group" as const,
          volume: 1, pan: 0, muted: false, outputBusId: "dry", auxSends: { "first-aux": 0.7 },
          inserts: [
            { id: "hpf", kind: "highpass" as const, enabled: true, frequency: 720 },
            { id: "compressor", kind: "compressor" as const, enabled: true, threshold: -26, ratio: 5 },
          ],
          automationLanes: [{ param: "volume" as const, interpolation: "step" as const,
            breakpoints: [{ beat: 0, value: 0.3 }, { beat: 2, value: 0.7 }],
          }],
        },
        { id: "dry", name: "Dry parent", kind: "group" as const, volume: 1, pan: 1, muted: false },
        { id: "first-aux", name: "First return", kind: "aux" as const, volume: 1, pan: 0, muted: false,
          auxSends: { "solo-aux": 0.6 },
        },
        { id: "solo-aux", name: "Solo return", kind: "aux" as const, volume: 1, pan: 0, muted: false, solo: true,
          automationLanes: [{ param: "pan" as const, interpolation: "linear" as const,
            breakpoints: [{ beat: 1, value: -1 }, { beat: 3, value: 1 }],
          }],
        },
      ],
    };
    resetStore(project);
    const current = getStore().state.project;

    const context = resolveNativeAudioContext();
    const url = URL.createObjectURL(new Blob([`
      class BusProcessingProbe extends AudioWorkletProcessor {
        block = new Float32Array(4096);
        cursor = 0;
        process(inputs) {
          const [left, right] = inputs[0];
          if (!left || !right) return true;
          this.block.set(left, this.cursor);
          this.block.set(right, 2048 + this.cursor);
          this.cursor += left.length;
          if (this.cursor === 2048) {
            this.port.postMessage(this.block, [this.block.buffer]);
            this.block = new Float32Array(4096);
            this.cursor = 0;
          }
          return true;
        }
      }
      registerProcessor("bus-processing-probe", BusProcessingProbe);
    `], { type: "text/javascript" }));
    try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }

    const capture = async (beat: number, duration: number) => {
      const project = getStore().state.project;
      audio.setBpm(project.bpm);
      audio.setLoop(false, 0, 8);
      const ready: Promise<void>[] = [];
      for (const track of project.tracks) {
        audio.ensureTrack(track, { mode: "tone", reason: "project-schedule", allowHeavy: true });
        for (const clip of track.audioClips) {
          const scheduled = audio.scheduleAudioClip(track, clip);
          if (!scheduled) throw new Error(`Unable to prepare ${track.name}.`);
          ready.push(scheduled.ready);
        }
      }
      audio.refreshAllMutes(project.tracks);
      await Promise.all(ready);
      const master = audio.getMasterContextInput();
      const probe = new AudioWorkletNode(context, "bus-processing-probe", {
        channelCount: 2, channelCountMode: "explicit", outputChannelCount: [2],
      });
      const length = Math.ceil(context.sampleRate * duration);
      const samples = [new Float32Array(length), new Float32Array(length)];
      let cursor = 0;
      master.connect(probe);
      probe.connect(context.destination);
      audio.seekToBeat(beat);
      try {
        const captured = new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error(`Timed out capturing soloed aux at beat ${beat} after ${cursor} frames.`)), 12_000);
          probe.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
            const left = data.subarray(0, 2048);
            const right = data.subarray(2048);
            const start = cursor === 0 ? left.findIndex((value, index) => Math.max(Math.abs(value), Math.abs(right[index])) > 0.001) : 0;
            if (start < 0) return;
            const end = Math.min(left.length, start + length - cursor);
            samples[0].set(left.subarray(start, end), cursor);
            samples[1].set(right.subarray(start, end), cursor);
            cursor += end - start;
            if (cursor === length) {
              window.clearTimeout(timer);
              resolve();
            }
          };
        });
        if (!audio.play()) throw new Error("Unable to start live bus automation.");
        await captured;
        return samples;
      } finally {
        audio.stop();
        master.disconnect(probe);
        probe.disconnect();
        probe.port.close();
      }
    };

    function measure(samples: Float32Array[], rate: number, starts: number[]) {
      const frames = Math.round(0.075 * rate);
      return starts.map((start) => frequencies.map((hz) => samples.map((channel) => {
        const offset = Math.round(start * rate);
        let real = 0;
        let imaginary = 0;
        for (let i = 0; i < frames; i++) {
          const phase = 2 * Math.PI * hz * i / rate;
          real += channel[offset + i] * Math.cos(phase);
          imaginary += channel[offset + i] * Math.sin(phase);
        }
        return 2 * Math.hypot(real, imaginary) / frames;
      })));
    }
    const windows = [0.3, 0.91, 1.72];
    const decoder = new OfflineAudioContext(2, 1, 44_100);
    const measureExport = async (blob: Blob, starts: number[]) => {
      const pcm = await decoder.decodeAudioData(await blob.arrayBuffer());
      return measure([pcm.getChannelData(0), pcm.getChannelData(1)], pcm.sampleRate, starts);
    };
    const full = { customStartBeat: 0, customEndBeat: 4 };
    const range = { customStartBeat: 2.7, customEndBeat: 3.6 };
    const mix = await measureExport((await renderProject(current, "wav", undefined, full)).blob, windows);
    const live = measure(await capture(0, 1.9), context.sampleRate, windows);
    // Live timeline clips trigger at their starts. Give the sought transport
    // its own trigger while the ranged export slices the original long clip.
    resetStore({ ...current, tracks: current.tracks.map((track) => ({
      ...track, audioClips: track.audioClips.map((clip) => ({ ...clip, start: range.customStartBeat })),
    })) });
    const ranged = await measureExport((await renderProject(current, "wav", undefined, range)).blob, [0.08, 0.29]);
    const seek = measure(await capture(2.7, 0.45), context.sampleRate, [0.08, 0.29]);
    const soloStem = await measureExport(await renderStemForBus(current, "solo-aux", full), windows);
    const uncompressed = { ...current, mixerBuses: current.mixerBuses?.map((bus) => ({
      ...bus, inserts: bus.inserts?.map((insert) => insert.kind === "compressor" ? { ...insert, enabled: false } : insert),
    })) };
    const baseline = await measureExport((await renderProject(uncompressed, "wav", undefined, full)).blob, windows);
    const mp3 = await measureExport((await renderProject(current, "mp3", undefined, full)).blob, [0.3, 1.72]);
    const targets = await renderStems(current, range);
    const step = (param: "frequency" | "threshold" | "ratio" | "send", targetId: string, beat: number,
      before: number, after: number): MixerBusAutomationLane => ({
      param, targetId, interpolation: "step", breakpoints: [{ beat: 0, value: before }, { beat, value: after }],
    });
    const automated = {
      ...current, mixerBuses: current.mixerBuses?.map((bus) => bus.id === "source" ? {
        ...bus, auxSends: undefined, automationLanes: [
          step("threshold", "compressor", 1, -30, -18),
          step("ratio", "compressor", 2, 8, 1),
          step("frequency", "hpf", 3, 720, 25),
          step("send", "first-aux", 3, 0.2, 0.65),
        ],
      } : { ...bus, automationLanes: undefined }),
    };
    resetStore(automated);
    const authored = getStore().state.project;
    const parameterWindows = [0.36, 0.85, 1.32, 1.72];
    const parameterWav = await measureExport((await renderProject(authored, "wav", undefined, full)).blob, parameterWindows);
    const parameterLive = measure(await capture(0, 1.9), context.sampleRate, parameterWindows);
    return { live, seek, mix, ranged, soloStem, baseline, mp3, parameterLive, parameterWav, stems: targets.map(({ name }) => name) };
  });

  await testInfo.attach("bus-insert-solo-automation-wav-values", { body: JSON.stringify(result, null, 2), contentType: "application/json" });
  for (const measured of [result.live, result.mix, result.soloStem]) {
    const [[lowEarly, highEarly, bypassEarly], [, highMiddle], [, highLate, bypassLate]] = measured;
    expect(highEarly[0]).toBeGreaterThan(0.004);
    expect(lowEarly[0] / highEarly[0]).toBeLessThan(0.12);
    expect(highEarly[1]).toBeLessThan(0.001);
    expect(highMiddle[0] / highMiddle[1]).toBeGreaterThan(1);
    expect(highMiddle[0] / highMiddle[1]).toBeLessThan(1.55);
    expect(highLate[0]).toBeLessThan(0.001);
    expect(highLate[1] / highEarly[0]).toBeCloseTo(0.7 / 0.3, 1);
    expect(Math.max(...bypassEarly, ...bypassLate)).toBeLessThan(0.001);
  }
  for (const measured of [result.seek, result.ranged]) {
    const [[, first], [, second]] = measured;
    expect(first[1]).toBeGreaterThan(0.009);
    expect(first[0] / first[1]).toBeGreaterThan(0.015);
    expect(first[0] / first[1]).toBeLessThan(0.14);
    expect(second[0]).toBeLessThan(0.001);
  }
  // Compare intra-signal ratios because the live tap is before master DSP.
  const lowHigh = (levels: typeof result.live) => levels[0][0][0] / levels[0][1][0];
  expect(lowHigh(result.live)).toBeCloseTo(lowHigh(result.mix), 2);
  expect(Math.abs(20 * Math.log10(result.mix[0][1][0] / result.baseline[0][1][0]))).toBeGreaterThan(0.6);
  const [[, mp3Early, mp3DryEarly], [, mp3Late, mp3DryLate]] = result.mp3;
  expect(mp3Early[0]).toBeGreaterThan(0.004);
  expect(mp3Late[1] / mp3Early[0]).toBeCloseTo(0.7 / 0.3, 0);
  expect(Math.max(mp3Early[1], mp3Late[0], ...mp3DryEarly, ...mp3DryLate)).toBeLessThan(0.002);
  for (const signal of [result.parameterLive, result.parameterWav]) {
    const [early, threshold, ratio, sent] = signal;
    expect(early[1][0]).toBeGreaterThan(0.001);
    expect(threshold[1][0] / early[1][0]).toBeGreaterThan(1.3);
    // Changing to 1:1 also removes the native compressor's makeup gain.
    expect(ratio[1][0] / threshold[1][0]).toBeLessThan(0.75);
    expect(sent[1][0] / ratio[1][0]).toBeGreaterThan(2.5);
    expect(sent[0][0] / sent[1][0]).toBeGreaterThan(0.7);
  }
  for (let i = 1; i < result.parameterLive.length; i++) {
    // Compare the automation's within-signal gain changes across a live
    // pre-master tap and a post-master WAV.
    const liveChange = result.parameterLive[i][1][0] / result.parameterLive[i - 1][1][0];
    const wavChange = result.parameterWav[i][1][0] / result.parameterWav[i - 1][1][0];
    expect(Math.abs(20 * Math.log10(liveChange / wavChange))).toBeLessThan(2.5);
  }
  expect(result.stems).toEqual(["Tone 120", "Tone 1440", "Solo return (Aux)"]);
});
