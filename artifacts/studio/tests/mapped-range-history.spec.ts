import { expect, test, type Page } from "@playwright/test";
import type { NoteEvent } from "../src/types";

test.use({ serviceWorkers: "block" });
test.setTimeout(90_000);

test("custom and loop WAV ranges preserve full-render round-robin selection without scheduling earlier audio", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("spinbutton", { name: "BPM — project tempo" }).first().waitFor();

  const result = await page.evaluate(async () => {
    const [{ getStore }, { renderProject }, { importSfz }, { instrumentWave }, { normalizeInstrumentDefinition }, { DEFAULT_MASTER_BUS }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/audio/export.ts"), import("/src/lib/audio/instrumentImport.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"), import("/src/lib/audio/multisampleDefinition.ts"),
      import("/src/lib/audio/master-defaults.ts"),
    ]);
    const carriers = [
      { name: "a-soft-1.wav", hz: 220, region: "key=60 sw_last=24 hivel=63 seq_length=4 seq_position=1" },
      { name: "a-soft-2.wav", hz: 310, region: "key=60 sw_last=24 hivel=63 seq_length=4 seq_position=2" },
      { name: "a-soft-3.wav", hz: 390, region: "key=60 sw_last=24 hivel=63 seq_length=4 seq_position=3" },
      { name: "a-soft-4.wav", hz: 450, region: "key=60 sw_last=24 hivel=63 seq_length=4 seq_position=4" },
      { name: "a-hard-1.wav", hz: 510, region: "key=60 sw_last=24 lovel=64 seq_length=2 seq_position=1" },
      { name: "a-hard-2.wav", hz: 570, region: "key=60 sw_last=24 lovel=64 seq_length=2 seq_position=2" },
      { name: "b-soft-1.wav", hz: 620, region: "key=60 sw_last=25 hivel=63 seq_length=2 seq_position=1" },
      { name: "b-soft-2.wav", hz: 680, region: "key=60 sw_last=25 hivel=63 seq_length=2 seq_position=2" },
      { name: "b-other-key-1.wav", hz: 760, region: "key=62 sw_last=25 hivel=63 seq_length=2 seq_position=1" },
      { name: "b-other-key-2.wav", hz: 820, region: "key=62 sw_last=25 hivel=63 seq_length=2 seq_position=2" },
      { name: "b-release-1.wav", hz: 910, region: "key=60 sw_last=25 hivel=63 trigger=release" },
      { name: "b-release-2.wav", hz: 980, region: "key=60 sw_last=25 hivel=63 trigger=release" },
    ];
    const installed = await importSfz(new File([[
      "<global> sw_lokey=24 sw_hikey=25 sw_default=24 ampeg_release=0.008",
      ...carriers.map(({ name, region }) => `<region> sample=${name} ${region}`),
    ].join("\n")], "Round robin history.sfz"), carriers.map(({ name, hz }) => instrumentWave(name, 0.16, [hz])));

    // The current persisted schema allows sequence selection for release
    // regions. The SFZ text importer deliberately limits sequence opcodes to attacks.
    const original = installed.instrument.definition!;
    const definition = normalizeInstrumentDefinition({
      ...original,
      zones: original.zones.map((zone) => zone.trigger === "release" ? {
        ...zone, sequence: { length: 2, position: zone.sampleId === "b-release-1.wav" ? 1 : 2 },
      } : zone),
    });
    const project = getStore().state.project;
    const piano = project.tracks.find((track) => track.kind === "piano");
    if (!piano) throw new Error("Piano fixture track is unavailable.");
    const fixture = {
      ...project, id: "range-round-robin", name: "Round robin range PCM", bpm: 120, bars: 4,
      loopEnabled: true, loopStartBeat: 8, loopEndBeat: 14, metronome: false,
      globalGroove: undefined, masterVolume: 1, masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false },
      modulationSources: [], modulationRoutings: [], samples: installed.samples,
      tracks: [{
        ...piano, id: "mapped-range-track", armed: false, muted: false, solo: false, volume: 0.85, pan: 0,
        presetId: undefined, sampleInstrument: { ...installed.instrument, definition }, sound: undefined,
        groove: undefined, automationLanes: [], audioClips: [], fx: { reverb: 0, delay: 0, filter: 1 },
        fxRack: {}, sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
        noteClips: [{ id: "history", start: 0, length: 6, notes: [
          { note: "C4", time: 0.5, duration: 0.5, velocity: 0.35, retrigger: 2 },
          // Stable export event keys skip the first event and accept the second.
          { note: "C4", time: 1.25, duration: 0.5, velocity: 0.35, probability: 0.45 },
          { note: "C4", time: 1.5, duration: 0.5, velocity: 0.35, probability: 0.15 },
          { note: "C4", time: 2, duration: 0.5, velocity: 0.9 },
          { note: "C4", time: 2.95, duration: 0.5, velocity: 0.35, microTiming: 0.15 },
          { note: "C#1", time: 3, duration: 0.1, velocity: 1 },
          // Release keeps the articulation chosen at its attack.
          { note: "C1", time: 3.35, duration: 0.1, velocity: 1 },
          { note: "C#1", time: 4, duration: 0.1, velocity: 1 },
          { note: "D4", time: 4.5, duration: 0.5, velocity: 0.35 },
        ] }, { id: "range", start: 8, length: 6, notes: [
          { note: "C4", time: 0.5, duration: 0.5, velocity: 0.35 },
          { note: "D4", time: 1.5, duration: 0.5, velocity: 0.35 },
          { note: "C1", time: 2, duration: 0.1, velocity: 1 },
          { note: "C4", time: 2.5, duration: 0.5, velocity: 0.35 },
          { note: "C4", time: 3.25, duration: 0.5, velocity: 0.9 },
          { note: "C4", time: 4, duration: 0.5, velocity: 0.35 },
        ] }],
      }],
    };

    const proto = OfflineAudioContext.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "createBufferSource");
    const createBufferSource = proto.createBufferSource;
    let created = 0;
    proto.createBufferSource = function () {
      created++;
      return createBufferSource.call(this);
    };
    async function render(options = {}) {
      created = 0;
      const exported = await renderProject(fixture, "wav", undefined, options);
      const sourceCount = created;
      const decoded = new OfflineAudioContext(1, 1, 44_100);
      const buffer = await decoded.decodeAudioData(await exported.blob.arrayBuffer());
      return { pcm: buffer.getChannelData(0), sourceCount };
    }
    try {
      const full = await render();
      const custom = await render({ customStartBeat: 8, customEndBeat: 14 });
      const loop = await render({ loopOnly: true });
      const rate = 44_100;
      const windows = [
        { name: "b articulation", from: 0.29, to: 0.37, expectedHz: 680 },
        { name: "b release sequence", from: 0.54, to: 0.62, expectedHz: 980 },
        { name: "separate key", from: 0.79, to: 0.87, expectedHz: 820 },
        { name: "soft retrigger and probability history", from: 1.29, to: 1.37, expectedHz: 450 },
        { name: "independent hard layer", from: 1.665, to: 1.745, expectedHz: 570 },
        { name: "soft cycle wraps", from: 2.04, to: 2.12, expectedHz: 220 },
      ];
      const windowPcm = (pcm: Float32Array, from: number, to: number) =>
        pcm.subarray(Math.round(from * rate), Math.round(to * rate));
      const rms = (pcm: Float32Array) => Math.sqrt(pcm.reduce((sum, sample) => sum + sample ** 2, 0) / pcm.length);
      const frequency = (pcm: Float32Array) => {
        const crossings: number[] = [];
        for (let i = 1; i < pcm.length; i++) {
          if (pcm[i - 1] < 0 && pcm[i] >= 0) crossings.push(i - pcm[i] / (pcm[i] - pcm[i - 1]));
        }
        const periods = crossings.length - 1;
        return periods > 0 ? periods * rate / (crossings[periods] - crossings[0]) : 0;
      };
      const report = (slice: typeof full) => ({
        sourceCount: slice.sourceCount,
        beforeFirstNote: rms(windowPcm(slice.pcm, 0.04, 0.19)),
        arrangementDeltaRms: rms(windowPcm(slice.pcm, 0, 3).map((sample, i) => sample - full.pcm[4 * rate + i])),
        regions: windows.map(({ name, from, to, expectedHz }) => {
          const reference = windowPcm(full.pcm, from + 4, to + 4);
          const actual = windowPcm(slice.pcm, from, to);
          return {
            name, expectedHz, fullHz: frequency(reference), rangeHz: frequency(actual),
            level: rms(actual), deltaRms: rms(actual.map((sample, i) => sample - reference[i])),
          };
        }),
      });
      return { fullSourceCount: full.sourceCount, custom: report(custom), loop: report(loop) };
    } finally {
      if (descriptor) Object.defineProperty(proto, "createBufferSource", descriptor);
      else Reflect.deleteProperty(proto, "createBufferSource");
    }
  });

  await testInfo.attach("range-versus-full-wav", { body: JSON.stringify(result, null, 2), contentType: "application/json" });
  expect(result.fullSourceCount).toBe(13);
  for (const [mode, comparison] of Object.entries({ custom: result.custom, loop: result.loop })) {
    expect(comparison.sourceCount, `${mode} has only the six audible range sources`).toBe(6);
    expect(comparison.beforeFirstNote, `${mode} emits no historical audio`).toBeLessThan(.0005);
    expect.soft(comparison.arrangementDeltaRms, `${mode} matches the entire full-render range`).toBeLessThan(.001);
    for (const region of comparison.regions) {
      expect.soft(Math.abs(region.fullHz - region.expectedHz), `${mode} ${region.name} full selection`).toBeLessThan(5);
      expect.soft(Math.abs(region.rangeHz - region.expectedHz), `${mode} ${region.name} range selection`).toBeLessThan(5);
      expect.soft(region.level, `${mode} ${region.name} audible`).toBeGreaterThan(.003);
      expect.soft(region.deltaRms, `${mode} ${region.name} matches the full-render PCM slice`).toBeLessThan(.001);
    }
  }
});

test("dense unsorted history preserves event order and can be cancelled during replay", async ({ page }) => {
  await verifyDenseRangeReplay(page);
});

test("dense range replay preserves event order and cancellation with the timer fallback", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "scheduler", { configurable: true, value: undefined });
  });
  await verifyDenseRangeReplay(page);
});

async function verifyDenseRangeReplay(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ restoreLastProjectOnLaunch: false }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByTestId("open-export").waitFor();

  const result = await page.evaluate(async () => {
    const [{ getStore }, { renderProject, isExportInProgress }, { importSfz }, { instrumentWave },
      { normalizeInstrumentDefinition }, { MultisamplePlayback }, { DEFAULT_MASTER_BUS }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/audio/export.ts"), import("/src/lib/audio/instrumentImport.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"), import("/src/lib/audio/multisampleDefinition.ts"),
      import("/src/lib/audio/multisamplePlayback.ts"), import("/src/lib/audio/master-defaults.ts"),
    ]);
    const carriers = [
      { name: "a-1.wav", hz: 220, region: "sw_last=24 seq_length=2 seq_position=1" },
      { name: "a-2.wav", hz: 330, region: "sw_last=24 seq_length=2 seq_position=2" },
      { name: "b-1.wav", hz: 440, region: "sw_last=25 seq_length=2 seq_position=1" },
      { name: "b-2.wav", hz: 550, region: "sw_last=25 seq_length=2 seq_position=2" },
      { name: "release-1.wav", hz: 660, region: "trigger=release" },
      { name: "release-2.wav", hz: 770, region: "trigger=release" },
    ];
    const installed = await importSfz(new File([[
      "<global> sw_lokey=24 sw_hikey=25 sw_default=24 key=60 ampeg_release=0.008",
      ...carriers.map(({ name, region }) => `<region> sample=${name} ${region}`),
    ].join("\n")], "Dense.sfz"), carriers.map(({ name, hz }) => instrumentWave(name, 0.06, [hz])));
    const original = installed.instrument.definition!;
    const definition = normalizeInstrumentDefinition({
      ...original,
      zones: original.zones.map((zone) => zone.trigger === "release" ? {
        ...zone, sequence: { length: 2, position: zone.sampleId === "release-1.wav" ? 1 : 2 },
      } : zone),
    });

    const historyClips = Array.from({ length: 2 }, (_, clipIndex) => ({
      id: `dense-${clipIndex}`, start: 0, length: 16,
      notes: Array.from({ length: 1_281 }, (_, noteIndex): NoteEvent => {
        // One authored permutation per clip, with shared timestamps across clips.
        const slot = (noteIndex * 73 + clipIndex * 11) % 1_281;
        return {
          note: slot % 31 === 0 ? "C1" : slot % 31 === 1 ? "C#1" : "C4",
          time: 0.25 + slot / 128,
          duration: (slot % 7 + 2) / 8,
          velocity: 0.4 + (slot % 19) / 64 + clipIndex / 64,
          retrigger: slot % 41 === 0 ? 2.5 : slot % 5 + 1,
        };
      }),
    }));
    historyClips[0].notes.push({ note: "C4", time: 15.25, duration: 0.5, velocity: 0.55 });
    historyClips[1].notes.push({ note: "C4", time: 15.75, microTiming: -2e-10, duration: 0.125, velocity: 0.65 });
    historyClips[0].notes.push({ note: "C4", time: 15.875, duration: 1.75, velocity: 0.75, retrigger: 4 });
    historyClips[1].notes.push({ note: "C#1", time: 15.875, duration: 0.25, velocity: 1 });
    const noteClips = [...historyClips, {
      id: "audible", start: 16, length: 2, notes: [
        { note: "C4", time: 0.25, duration: 0.5, velocity: 0.7 },
        { note: "C4", time: 1.25, duration: 0.5, velocity: 0.8 },
      ],
    }];
    const project = getStore().state.project;
    const piano = project.tracks.find((track) => track.kind === "piano")!;
    const fixture = {
      ...project, bpm: 120, bars: 5, globalGroove: undefined, masterVolume: 1,
      masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false }, modulationSources: [], modulationRoutings: [],
      samples: installed.samples,
      tracks: [{
        ...piano, muted: false, solo: false, volume: 0.85, pan: 0, sound: undefined,
        sampleInstrument: { ...installed.instrument, definition }, groove: undefined,
        audioClips: [], automationLanes: [], fx: { reverb: 0, delay: 0, filter: 1 },
        fxRack: {}, sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 }, noteClips,
      }],
    };
    const options = { customStartBeat: 16, customEndBeat: 18 };

    // Compare dispatch to an eager, independently sorted reference. In-range
    // calls use local audio time while state-only calls keep project time.
    type Call = [end: boolean, midi: number, time: number, velocity: number, stateOnly: boolean];
    const nanoseconds = (seconds: number) => Math.round(seconds * 1e9);
    const expected = noteClips.flatMap((clip, clipIndex) => clip.notes.flatMap((ev, noteIndex) => {
      const midi = ev.note === "C4" ? 60 : ev.note === "C#1" ? 25 : 24;
      const stateOnly = clip.start < 16;
      const count = Math.max(1, Math.min(8, ev.retrigger ?? 1));
      const spacing = ev.duration / 2 / count;
      const duration = count === 1 ? Math.max(0.05, spacing) : Math.max(0.04, spacing * 0.9);
      const start = (clip.start + ev.time) / 2 + (ev.microTiming ?? 0) / 2;
      return Array.from({ length: Math.ceil(count) }, (_, hitIndex) => {
        const velocity = count === 1 ? ev.velocity : Math.max(0.1, ev.velocity * (1 - hitIndex / 10));
        const attack = start + spacing * hitIndex;
        function entry(end: boolean) {
          const absolute = attack + (end ? duration : 0);
          const time = nanoseconds(absolute - (stateOnly ? 0 : 8));
          const call: Call = [end, midi, time, Math.round(velocity * 1e6), stateOnly];
          return { absolute: nanoseconds(absolute), call, clipIndex, noteIndex, hitIndex };
        }
        return midi === 60 ? [entry(false), entry(true)] : [entry(false)];
      }).flat();
    })).sort((a, b) => a.absolute - b.absolute || Number(b.call[0]) - Number(a.call[0]) ||
      a.clipIndex - b.clipIndex || a.noteIndex - b.noteIndex || a.hitIndex - b.hitIndex);

    const sampler = MultisamplePlayback.prototype;
    const noteOn = sampler.noteOn;
    const noteOff = sampler.noteOff;
    const ctx = OfflineAudioContext.prototype;
    const startRendering = ctx.startRendering;
    const createBufferSource = ctx.createBufferSource;
    const sourceDescriptor = Object.getOwnPropertyDescriptor(ctx, "createBufferSource");
    const now = performance.now.bind(performance);
    const nowDescriptor = Object.getOwnPropertyDescriptor(performance, "now");
    let replayClockOffset = 0;
    Object.defineProperty(performance, "now", { configurable: true, value: () => now() + replayClockOffset });
    const calls: Call[] = [];
    const controller = new AbortController();
    const reason = new DOMException("Cancel dense history", "AbortError");
    let cancelOnReplay = true;
    let renderCount = 0;
    let sourceCount = 0;
    sampler.noteOn = function (midi, velocity, time, stateOnly = false) {
      if (cancelOnReplay && calls.length === 0) {
        // Exhaust the work budget independent of host speed. The real timer
        // still has to run between replay tasks, as it does for the dialog.
        replayClockOffset = 1_000;
        window.setTimeout(() => controller.abort(reason), 0);
      }
      calls.push([false, midi, nanoseconds(time), Math.round(velocity * 1e6), stateOnly]);
      return noteOn.call(this, midi, velocity, time, stateOnly);
    };
    sampler.noteOff = function (note, time) {
      calls.push([true, note.midi, nanoseconds(time), Math.round(note.velocity * 1e6), note.stateOnly]);
      return noteOff.call(this, note, time);
    };
    ctx.startRendering = function () {
      renderCount++;
      return startRendering.call(this);
    };
    ctx.createBufferSource = function () {
      sourceCount++;
      return createBufferSource.call(this);
    };
    try {
      const aborted = await renderProject(fixture, "wav", undefined, { ...options, signal: controller.signal }).then(
        () => false, (error: unknown) => error === reason,
      );
      const cancellation = { aborted, calls: calls.length, renderCount, sourceCount, busy: isExportInProgress() };
      calls.length = 0;
      cancelOnReplay = false;
      await renderProject(fixture, "wav", undefined, options);
      const mismatch = expected.findIndex(({ call }, index) =>
        !call.every((value, field) => value === calls[index]?.[field]),
      );
      return {
        cancellation, expectedCount: expected.length, actualCount: calls.length,
        mismatch: mismatch < 0 ? null : { index: mismatch, expected: expected[mismatch].call, actual: calls[mismatch] },
        renderCount, sourceCount,
      };
    } finally {
      if (nowDescriptor) Object.defineProperty(performance, "now", nowDescriptor);
      else Reflect.deleteProperty(performance, "now");
      sampler.noteOn = noteOn;
      sampler.noteOff = noteOff;
      ctx.startRendering = startRendering;
      if (sourceDescriptor) Object.defineProperty(ctx, "createBufferSource", sourceDescriptor);
      else Reflect.deleteProperty(ctx, "createBufferSource");
    }
  });

  expect(result.cancellation).toMatchObject({ aborted: true, busy: false, renderCount: 0, sourceCount: 0 });
  expect(result.cancellation.calls).toBeGreaterThan(0);
  expect(result.cancellation.calls).toBeLessThan(result.expectedCount);
  expect(result.actualCount).toBe(result.expectedCount);
  expect(result.mismatch).toBeNull();
  expect(result.renderCount).toBe(1);
  expect(result.sourceCount).toBe(4);
}
