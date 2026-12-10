import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("native compressor latency matches the mixer frame plan at supported sample rates", async ({ page }, testInfo) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const latency = await page.evaluate(async () => {
    const { nativeCompressorLatencySamples } = await import("/src/lib/audio/mixerDelayCompensation.ts");
    return Promise.all([44_100, 48_000, 96_000, 192_000].map(async (sampleRate) => {
      const context = new OfflineAudioContext(2, 4_096, sampleRate);
      const impulseFrame = 64;
      const pulse = context.createBuffer(1, 512, sampleRate);
      pulse.getChannelData(0)[impulseFrame] = 0.5;
      const input = context.createBufferSource();
      input.buffer = pulse;
      const compressor = context.createDynamicsCompressor();
      compressor.ratio.value = 1;
      input.connect(compressor).connect(context.destination);
      input.start();
      const audio = await context.startRendering();
      const firstFrame = audio.getChannelData(0).findIndex((sample) => Math.abs(sample) > 0.0001);
      return { sampleRate, measured: firstFrame - impulseFrame, planned: nativeCompressorLatencySamples(sampleRate) };
    }));
  });
  await testInfo.attach("native-compressor-latency", { body: JSON.stringify(latency), contentType: "application/json" });
  for (const range of latency) expect(range.measured, `${range.sampleRate} Hz`).toBe(range.planned);
});

test("parallel bus inserts align in live playback and WAV export without moving the exported beat", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();

  const evidence = await page.evaluate(async () => {
    const [{ audio }, { getStore, resetStore }, { resolveNativeAudioContext },
      { renderProject }, { audioBufferToWavBlob }, { DEFAULT_MASTER_BUS },
      { nativeCompressorLatencySamples }] = await Promise.all([
      import("/src/lib/audio/engine.ts"), import("/src/store.ts"), import("/src/lib/audio/toneConnection.ts"),
      import("/src/lib/audio/export.ts"), import("/src/lib/audio/sampleEdits.ts"),
      import("/src/lib/audio/master-defaults.ts"), import("/src/lib/audio/mixerDelayCompensation.ts"),
    ]);
    const context = resolveNativeAudioContext();
    const project = getStore().state.project;
    const vocal = project.tracks.find((track) => track.kind === "vocals");
    if (!vocal) throw new Error("No fixture track.");
    const clipRate = 44_100;
    const clip = context.createBuffer(1, clipRate / 4, clipRate);
    clip.getChannelData(0)[4_410] = 0.65;
    const track = {
      ...vocal, id: "test-source", name: "Impulse", outputBusId: "compressed-group", volume: 0.8,
      pan: 0, muted: false, solo: false, armed: false, reference: false, fxRack: {},
      fx: { reverb: 0, delay: 0, filter: 1 }, automationLanes: [], noteClips: [],
      sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
      audioClips: [{ id: "impulse", blobKey: "pdc-impulse", start: 0, durationSec: 0.25, blob: audioBufferToWavBlob(clip) }],
    };
    const compressor = { id: "comp", kind: "compressor" as const, enabled: true, threshold: -3, ratio: 1 };
    const buses = [
      { id: "left", name: "Group master feed", kind: "group" as const, volume: 1, pan: -1, muted: false },
      { id: "parallel", name: "Parallel return", kind: "aux" as const, volume: 1, pan: 1, muted: false, inserts: [compressor] },
      { id: "compressed-group", name: "Group insert", kind: "group" as const, volume: 1, pan: 0, muted: false,
        outputBusId: "left", auxSends: { parallel: 0.5 }, inserts: [compressor],
      },
    ];
    resetStore({
      ...project, masterVolume: 1, masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false },
      mixerBuses: buses, tracks: [track], bpm: 120, bars: 1, metronome: false, loopEnabled: false,
    });

    const probeUrl = URL.createObjectURL(new Blob([`
      class PdcImpulseProbe extends AudioWorkletProcessor {
        frames = [-1, -1];
        peaks = [0, 0];
        process(inputs) {
          const stereo = inputs[0];
          for (let channel = 0; channel < 2; channel++) {
            const frames = stereo[channel];
            if (!frames) continue;
            for (let frame = 0; frame < frames.length; frame++) {
              const level = Math.abs(frames[frame]);
              this.peaks[channel] = Math.max(this.peaks[channel], level);
              if (level > 0.0001 && this.frames[channel] < 0) this.frames[channel] = currentFrame + frame;
            }
          }
          if (Math.min(...this.frames) < 0 || currentFrame < Math.max(...this.frames) + 256) return true;
          this.port.postMessage({ frames: this.frames, peaks: this.peaks });
          return false;
        }
      }
      registerProcessor("pdc-impulse-probe", PdcImpulseProbe);
    `], { type: "text/javascript" }));
    try { await context.audioWorklet.addModule(probeUrl); } finally { URL.revokeObjectURL(probeUrl); }

    const capture = async (includeFixedReturn: boolean) => {
      const impulse = context.createBuffer(1, 4_096, context.sampleRate);
      impulse.getChannelData(0)[0] = 0.55;
      const source = context.createBufferSource();
      source.buffer = impulse;
      const router = Reflect.get(audio, "liveMixer");
      const configured = Reflect.get(router, "routing").tracks.get(track.id);
      if (configured?.outputBusId !== track.outputBusId) {
        throw new Error(`Missing live impulse route for ${track.id}.`);
      }
      const detach = router.attach(track, source);
      const fixedPan = context.createStereoPanner();
      fixedPan.pan.value = 1;
      if (includeFixedReturn) {
        // Inject into the real built-in wet summing stage after FX so the
        // measured latency excludes each effect's deliberate time offset.
        const masterChain = Reflect.get(audio, "masterChain");
        source.connect(fixedPan).connect(Reflect.get(masterChain, "fixedReturn"));
      }
      const master = audio.getMasterContextInput();
      const probe = new AudioWorkletNode(context, "pdc-impulse-probe", { channelCount: 2, channelCountMode: "explicit" });
      master.connect(probe);
      probe.connect(context.destination);
      const startFrame = Math.ceil((context.currentTime + 0.16) * context.sampleRate / 128) * 128;
      try {
        const read = new Promise<{ frames: number[]; peaks: number[] }>((resolve, reject) => {
          const timeout = window.setTimeout(() => reject(new Error("No stereo impulse.")), 2_000);
          probe.port.onmessage = ({ data }) => { window.clearTimeout(timeout); resolve(data); };
        });
        source.start(startFrame / context.sampleRate);
        const { frames, peaks } = await read;
        return { frames: frames.map((frame) => frame - startFrame), peaks };
      } finally {
        detach();
        source.disconnect();
        fixedPan.disconnect();
        master.disconnect(probe);
        probe.disconnect();
        probe.port.close();
      }
    };
    const live = await capture(false);
    const withFixedReturn = await capture(true);

    const snapshot = getStore().state.project;
    const decoder = new OfflineAudioContext(2, 4_096, clipRate);
    const wav = async (value: typeof snapshot) => {
      const output = await renderProject(value, "wav");
      const pcm = await decoder.decodeAudioData(await output.blob.arrayBuffer());
      return {
        frames: [0, 1].map((channel) => pcm.getChannelData(channel).findIndex((level) => Math.abs(level) > 0.0001)),
        length: pcm.length,
      };
    };
    const rendered = await wav(snapshot);
    const bypassedProject = {
      ...snapshot,
      mixerBuses: buses.map((bus) => ({ ...bus, inserts: bus.inserts?.map((insert) => ({ ...insert, enabled: false })) })),
    };
    const bypassed = await wav(bypassedProject);
    resetStore(bypassedProject);
    const bypassedLive = await capture(true);
    return { live, withFixedReturn, rendered, bypassed, bypassedLive, liveExpected: 2 * nativeCompressorLatencySamples(context.sampleRate) };
  });

  await testInfo.attach("parallel-impulse-frames", { body: JSON.stringify(evidence), contentType: "application/json" });
  for (const result of [evidence.live, evidence.withFixedReturn]) {
    expect(Math.abs(result.frames[0] - result.frames[1]), "live summing alignment").toBeLessThanOrEqual(1);
    expect(Math.abs(result.frames[0] - evidence.liveExpected), "live fixed latency").toBeLessThanOrEqual(1);
  }
  expect(evidence.withFixedReturn.peaks[1]).toBeGreaterThan(evidence.live.peaks[1] + 0.2);
  for (const frame of evidence.bypassedLive.frames) expect(Math.abs(frame), "bypassed live graph has no lingering delay").toBeLessThanOrEqual(1);
  expect(Math.abs(evidence.rendered.frames[0] - evidence.rendered.frames[1]), "WAV summing alignment").toBeLessThanOrEqual(1);
  expect(Math.abs(evidence.rendered.frames[0] - evidence.bypassed.frames[0]), "WAV timeline after compensation").toBeLessThanOrEqual(1);
  expect(evidence.rendered.frames[0]).toBeGreaterThan(4_410);
  expect(evidence.rendered.length).toBe(evidence.bypassed.length);
});
