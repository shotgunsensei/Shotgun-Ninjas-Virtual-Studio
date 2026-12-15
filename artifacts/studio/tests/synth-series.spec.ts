import { expect, test } from "@playwright/test";

test("Shape presets produce six distinct live and offline signals without changing the score", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        tutorEnabled: false,
        autosaveEnabled: false,
        restoreLastProjectOnLaunch: false,
      }),
    );
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();

  const results = await page.evaluate(async () => {
    const [
      { getStore, resetStore },
      { audio },
      { resolveNativeAudioContext },
      { MELODIC_PRESETS, presetSoundParams },
      { renderProjectPcm },
      { MasteringSpectrum },
    ] = await Promise.all([
      import("/src/store.ts"),
      import("/src/lib/audio/engine.ts"),
      import("/src/lib/audio/toneConnection.ts"),
      import("/src/lib/audio/sounds/presets.ts"),
      import("/src/lib/audio/export.ts"),
      import("/src/lib/audio/masteringSpectrum.ts"),
    ]);
    const context = resolveNativeAudioContext();
    const initial = getStore().state.project;
    const piano = initial.tracks.find((t) => t.kind === "piano")!;
    const note = { note: "A3", time: 0, duration: 2, velocity: 0.8 };
    const score = [{ id: "test-clip", name: "Held A3", start: 0, length: 4, notes: [note] }];

    // The live path uses the shared context, tapping one second starting at
    // the first audible frame. The probe outputs silence and never records input devices.
    const url = URL.createObjectURL(
      new Blob(
        [
          `
      class SynthProbe extends AudioWorkletProcessor {
        samples = new Float32Array(sampleRate);
        offset = 0;
        process(inputs) {
          const data = inputs[0][0];
          if (!data) return true;
          for (const sample of data) {
            if (this.offset === 0 && Math.abs(sample) < 0.0001) continue;
            this.samples[this.offset++] = sample;
            if (this.offset === this.samples.length) {
              this.port.postMessage(this.samples, [this.samples.buffer]);
              return false;
            }
          }
          return true;
        }
      }
      registerProcessor("shape-synth-probe", SynthProbe);
    `,
        ],
        { type: "text/javascript" },
      ),
    );
    try {
      await context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }

    async function capture(track: string) {
      const bus = audio.getMasterContextInput();
      const probe = new AudioWorkletNode(context, "shape-synth-probe", {
        channelCount: 1,
        channelCountMode: "explicit",
        channelInterpretation: "discrete",
        outputChannelCount: [1],
      });
      let timer: number | undefined;
      try {
        const recorded = new Promise<Float32Array>((resolve, reject) => {
          timer = window.setTimeout(() => reject(new Error(track + " produced no full live note.")), 8000);
          probe.port.onmessage = (e) => resolve(e.data);
        });
        bus.connect(probe);
        probe.connect(context.destination);
        audio.triggerNote(track, note.note, 1, note.velocity);
        return await recorded;
      } finally {
        window.clearTimeout(timer);
        bus.disconnect(probe);
        probe.disconnect();
        probe.port.close();
      }
    }

    // Compare relative band energy and attack/decay shape. Pure level
    // changes, a renamed recipe or a new clip ID cannot pass by themselves.
    function measure(data: Float32Array, rate: number) {
      const spectrum = new MasteringSpectrum(rate, 1, data.length);
      spectrum.add([data], 0);
      const bands = spectrum.bands().map((b) => (b.relativeDb === null ? 0 : 10 ** (b.relativeDb / 10)));
      const envelope = Array<number>(10).fill(0);
      let peak = 0;
      for (let i = 0; i < data.length; i++) {
        if (!Number.isFinite(data[i])) throw new Error("Non-finite Shape PCM.");
        peak = Math.max(peak, Math.abs(data[i]));
        envelope[Math.floor((i * envelope.length) / data.length)] += data[i] ** 2;
      }
      const total = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0);
      const normalize = (xs: number[]) => xs.map((x) => x / (total(xs) || 1));
      return {
        peak,
        rms: Math.sqrt(total(envelope) / data.length),
        bands: normalize(bands),
        envelope: normalize(envelope),
      };
    }

    const rows = [];
    try {
      for (const preset of MELODIC_PRESETS.filter((p) => p.id.startsWith("shape."))) {
        // New project ownership clears each previous voice and its effect tails.
        const track = {
          ...piano,
          id: preset.id,
          volume: 0.7,
          pan: 0,
          muted: false,
          solo: false,
          armed: false,
          sound: undefined,
          groove: undefined,
          noteClips: structuredClone(score),
          audioClips: [],
          automationLanes: [],
          fxRack: {},
          fx: { reverb: 0, delay: 0, filter: 1 },
          sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
        };
        resetStore({
          ...initial,
          tracks: [track],
          bars: 1,
          bpm: 120,
          masterVolume: 1,
          mixerBuses: [],
          metronome: false,
          loopEnabled: false,
          globalGroove: undefined,
          modulationRoutings: [],
        });
        const store = getStore();
        audio.ensureTrack(track, { reason: "shape-pcm", allowHeavy: true });
        if (!store.applyMelodicPreset(track.id, preset.id)) throw new Error("Cannot load " + preset.id);
        const active = store.state.project;
        const before = JSON.stringify(active);
        const voice = audio.getVoiceSoundSelectorSnapshot().find((s) => s.trackId === track.id);
        const live = measure(await capture(track.id), context.sampleRate);
        const { buffer, startFrame } = await renderProjectPcm(active, { tailSeconds: 0 });
        const pcm = buffer.getChannelData(0).subarray(startFrame, startFrame + buffer.sampleRate);
        const offline = measure(pcm, buffer.sampleRate);
        const saved = store.state.project.tracks[0];
        rows.push({
          id: preset.id,
          active: voice?.presetId,
          sampled: voice?.isSampled,
          live,
          offline,
          preserved:
            before === JSON.stringify(store.state.project) &&
            saved.presetId === preset.id &&
            JSON.stringify(saved.noteClips) === JSON.stringify(score) &&
            Object.entries(presetSoundParams(preset)).every(([key, value]) => saved.sound?.[key] === value),
        });
      }
    } finally {
      resetStore(initial);
    }
    return rows;
  });
  await testInfo.attach("shape-signal-measurements", {
    body: JSON.stringify(results),
    contentType: "application/json",
  });
  expect(errors).toEqual([]);
  expect(results.map((row) => row.id).sort()).toEqual([
    "shape.arc",
    "shape.cinder",
    "shape.fog",
    "shape.mica",
    "shape.prism",
    "shape.reed",
  ]);
  const distance = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / 2;
  for (const [i, row] of results.entries()) {
    expect(row.active).toBe(row.id);
    expect(row.sampled).toBe(false);
    expect(row.preserved, row.id).toBe(true);
    for (const side of ["live", "offline"] as const) {
      expect(row[side].rms, row.id + " " + side).toBeGreaterThan(0.001);
      expect(row[side].peak, row.id + " " + side).toBeLessThan(1);
      for (const other of results.slice(0, i)) {
        const spectral = distance(row[side].bands, other[side].bands);
        const temporal = distance(row[side].envelope, other[side].envelope);
        expect(Math.max(spectral, temporal), side + " " + row.id + " vs " + other.id).toBeGreaterThan(0.05);
      }
    }
  }
});
