import { expect, test } from "@playwright/test";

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
