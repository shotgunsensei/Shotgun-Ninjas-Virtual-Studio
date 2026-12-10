import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("studio.onboardingShown", "1"));
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("spinbutton", { name: "BPM — project tempo" }).first().waitFor();
});

test("SFZ velocity, round robin, stereo, key switch and release use actual PCM", async ({ page }, testInfo) => {
  const results = await page.evaluate(async () => {
    const [{ MultisamplePlayback }, { importSfz }, { instrumentWave }] = await Promise.all([
      import("/src/lib/audio/multisamplePlayback.ts"), import("/src/lib/audio/instrumentImport.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const source = new File([[
      "<global> sw_lokey=24 sw_hikey=25 sw_default=24 ampeg_release=0.008",
      "<group> key=60 sw_last=24",
      "<region> sample=soft1.wav hivel=64 seq_length=2 seq_position=1",
      "<region> sample=soft2.wav hivel=64 seq_length=2 seq_position=2",
      "<region> sample=hard.wav lovel=65",
      "<region> sample=key-up.wav trigger=release",
      "<group> key=60 sw_last=25",
      "<region> sample=alternate.wav",
    ].join("\n")], "Test instrument.sfz");
    const files = [
      instrumentWave("soft1.wav", .17, [220, 280]),
      instrumentWave("soft2.wav", .17, [330, 390]),
      instrumentWave("hard.wav", .17, [440, 480]),
      instrumentWave("key-up.wav", .09, [880, 900]),
      instrumentWave("alternate.wav", .17, [550, 600]),
    ];
    const installed = await importSfz(source, files);
    const ctx = new OfflineAudioContext(2, 48_000 * 2, 48_000);
    const definition = installed.instrument.definition!;
    const buffers = new Map<string, AudioBuffer>();
    for (const [index, asset] of definition.assets.entries()) {
      buffers.set(asset.id, await ctx.decodeAudioData(await installed.samples[index].blob!.arrayBuffer()));
    }
    const startedAt = performance.now();
    const engine = new MultisamplePlayback(ctx, ctx.destination, definition, buffers, true);
    engine.noteOff(engine.noteOn(60, .4, .04)!, .22);
    engine.noteOff(engine.noteOn(60, .4, .36)!, .54);
    engine.noteOff(engine.noteOn(60, .95, .7)!, .88);
    engine.noteOn(25, 1, 1.01);
    engine.noteOff(engine.noteOn(60, .6, 1.13)!, 1.31);
    const rendered = await ctx.startRendering();
    const renderMs = performance.now() - startedAt;
    function measure(channel: number, start: number, end: number) {
      const data = rendered.getChannelData(channel).subarray(start * 48_000, end * 48_000);
      let energy = 0, crossings = 0;
      for (let i = 1; i < data.length; i++) {
        energy += data[i] ** 2;
        if (data[i - 1] < 0 && data[i] >= 0) crossings++;
      }
      return { hz: crossings / (end - start), rms: Math.sqrt(energy / data.length) };
    }
    return {
      soft1: measure(0, .06, .16), stereo: measure(1, .06, .16),
      soft2: measure(0, .38, .48), hard: measure(0, .72, .82),
      keyUp: measure(0, .23, .29), switchSilence: measure(0, 1.02, 1.09), alternate: measure(0, 1.15, 1.25),
      tail: measure(0, 1.5, 1.55), renderMs,
      decodedBytes: [...buffers.values()].reduce((bytes, buffer) => bytes + buffer.length * buffer.numberOfChannels * 4, 0),
    };
  });
  expect(results.soft1.hz).toBeCloseTo(220, 0);
  expect(results.stereo.hz).toBeCloseTo(280, 0);
  expect(results.soft2.hz).toBeCloseTo(330, 0);
  expect(results.hard.hz).toBeCloseTo(440, 0);
  expect(results.hard.rms / results.soft1.rms).toBeGreaterThan(2.2);
  expect(results.keyUp.hz).toBeGreaterThan(850);
  expect(results.keyUp.hz).toBeLessThan(900);
  expect(results.alternate.hz).toBeCloseTo(550, 0);
  expect(results.switchSilence.rms).toBeLessThan(0.000001);
  expect(results.tail.rms).toBeLessThan(0.000001);
  const evidence = testInfo.outputPath("multisample-pcm-measurements.json");
  await writeFile(evidence, JSON.stringify(results, null, 2));
  await testInfo.attach("multisample-pcm-measurements", { path: evidence, contentType: "application/json" });
});

test("continuous loop, sustain, bend and choke follow the Web Audio clock", async ({ page }) => {
  const output = await page.evaluate(async () => {
    const [{ MultisamplePlayback }, { importSfz }, { instrumentWave }] = await Promise.all([
      import("/src/lib/audio/multisamplePlayback.ts"), import("/src/lib/audio/instrumentImport.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const source = new File([[
      "<global> ampeg_release=0.015",
      "<region> key=60 sample=loop.wav loop_mode=loop_continuous loop_start=960 loop_end=3359 off_by=3",
      "<region> key=62 sample=closed.wav group=3 loop_mode=one_shot",
    ].join("\n")], "Loop fixture.sfz");
    const installed = await importSfz(source, [
      instrumentWave("loop.wav", .12, [200]), instrumentWave("closed.wav", .05, [500]),
    ]);
    const ctx = new OfflineAudioContext(1, 48_000, 48_000);
    const definition = installed.instrument.definition!;
    const buffers = new Map<string, AudioBuffer>();
    for (const [index, asset] of definition.assets.entries()) {
      buffers.set(asset.id, await ctx.decodeAudioData(await installed.samples[index].blob!.arrayBuffer()));
    }
    const engine = new MultisamplePlayback(ctx, ctx.destination, definition, buffers, true);
    // Parameter automation and note gates are submitted before the audio clock starts.
    engine.keyDown(60, .9, .02);
    engine.setSustain(true, .03);
    engine.keyUp(60, .09);
    engine.setPitchBend(1, .2);
    engine.setSustain(false, .44);
    engine.setPitchBend(0, .5);
    engine.keyDown(60, .9, .55);
    engine.noteOn(62, .9, .7);
    const audio = (await ctx.startRendering()).getChannelData(0);
    const sample = (from: number, to: number) => {
      const segment = audio.subarray(from * 48_000, to * 48_000);
      let squared = 0;
      const crossings: number[] = [];
      for (let i = 1; i < segment.length; i++) {
        squared += segment[i] ** 2;
        if (segment[i - 1] < 0 && segment[i] >= 0) {
          crossings.push(i - segment[i] / (segment[i] - segment[i - 1]));
        }
      }
      const periods = crossings.length - 1;
      const frequency = periods > 0 ? periods * 48_000 / (crossings[periods] - crossings[0]) : 0;
      return { rms: Math.sqrt(squared / segment.length), frequency };
    };
    return {
      loop: sample(.125, .175), bent: sample(.28, .38), pedalUp: sample(.47, .49),
      second: sample(.63, .68), choke: sample(.78, .86),
    };
  });
  expect(output.loop.rms).toBeGreaterThan(.05);
  expect(output.loop.frequency).toBeCloseTo(200, 0);
  expect(output.bent.rms).toBeGreaterThan(.05);
  expect(output.bent.frequency).toBeGreaterThan(210);
  expect(output.bent.frequency).toBeLessThan(235);
  expect(output.pedalUp.rms).toBeLessThan(.000001);
  expect(output.second.rms).toBeGreaterThan(.05);
  expect(output.choke.rms).toBeLessThan(.000001);
});

test("live mapped retriggers enforce a source budget and Panic deletes every source", async ({ page }) => {
  await page.getByRole("button", { name: /Tap to Enable Audio/i }).first().click();
  const result = await page.evaluate(async () => {
    const [{ audio }, { getStore }, { importSfz }, { instrumentWave }] = await Promise.all([
      import("/src/lib/audio/engine.ts"), import("/src/store.ts"),
      import("/src/lib/audio/instrumentImport.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const installed = await importSfz(new File([
      "<region> sample=source.wav pitch_keycenter=60",
    ], "Voice budget.sfz"), [instrumentWave("source.wav", .3)]);
    installed.instrument.definition!.polyphony = 4;
    const store = getStore();
    const track = store.state.project.tracks.find((item) => item.kind === "piano")!;
    if (!store.applyImportedInstrument(store.state.project.id, track.id, installed.instrument, installed.samples)) {
      throw new Error("Fixture could not place instrument");
    }
    audio.ensureTrack(store.state.project.tracks.find((item) => item.id === track.id)!);
    await audio.whenMappedInstrumentReady(track.id);
    for (let n = 0; n < 400; n++) audio.startNote(track.id, ["C4", "D4", "E4", "F4", "G4", "A4"][n % 6]);
    const before = audio.getSampleInstrumentSnapshot().find((item) => item.trackId === track.id)!;
    audio.panicStopAll();
    const after = audio.getSampleInstrumentSnapshot().find((item) => item.trackId === track.id)!;
    return { before: before.activeSources, after: after.activeSources, status: before.status };
  });
  expect(result.status).toBe("ready");
  expect(result.before).toBeGreaterThan(0);
  expect(result.before).toBeLessThanOrEqual(8);
  expect(result.after).toBe(0);
});

test("SFZ key-up plays release-only layers and preserves the format's amp defaults", async ({ page }) => {
  const levels = await page.evaluate(async () => {
    const [{ MultisamplePlayback }, { importSfz }, { instrumentWave }] = await Promise.all([
      import("/src/lib/audio/multisamplePlayback.ts"), import("/src/lib/audio/instrumentImport.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const installed = await importSfz(new File([[
      "<region> key=60 sample=source.wav trigger=release",
      "<region> key=61 sample=source.wav",
      "<region> key=62 sample=source.wav ampeg_release=0.12",
    ].join("\n")], "Release tests.sfz"), [instrumentWave("source.wav", .32, [200])]);
    const ctx = new OfflineAudioContext(1, 48_000, 48_000);
    const definition = installed.instrument.definition!;
    const source = await ctx.decodeAudioData(await installed.samples[0].blob!.arrayBuffer());
    const player = new MultisamplePlayback(ctx, ctx.destination, definition,
      new Map([[definition.assets[0].id, source]]), true);
    player.keyDown(60, 1, .01);
    player.keyUp(60, .08);
    player.noteOff(player.noteOn(61, 64 / 127, .43)!, .49);
    player.noteOff(player.noteOn(61, 1, .59)!, .65);
    player.noteOff(player.noteOn(62, 1, .77)!, .83);
    const pcm = (await ctx.startRendering()).getChannelData(0);
    const rms = (from: number, to: number) => {
      const slice = pcm.subarray(from * 48_000, to * 48_000);
      return Math.sqrt(slice.reduce((sum, value) => sum + value ** 2, 0) / slice.length);
    };
    return {
      beforeKeyUp: rms(.03, .065), afterKeyUp: rms(.095, .125),
      halfVelocity: rms(.445, .475), fullVelocity: rms(.605, .635),
      defaultTail: rms(.66, .70), explicitTail: rms(.86, .90),
    };
  });
  expect(levels.beforeKeyUp).toBe(0);
  expect(levels.afterKeyUp).toBeGreaterThan(.05);
  expect(levels.halfVelocity / levels.fullVelocity).toBeCloseTo((64 / 127) ** 2, 2);
  expect(levels.defaultTail).toBe(0);
  expect(levels.explicitTail).toBeGreaterThan(.02);
});

test("range WAV export chases a prior keyswitch without rendering prior notes", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const [{ getStore }, { renderProject }, { importSfz }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/audio/export.ts"), import("/src/lib/audio/instrumentImport.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const project = getStore().state.project;
    const piano = project.tracks.find((track) => track.kind === "piano")!;
    const installed = await importSfz(new File([[
      "<global> sw_lokey=24 sw_hikey=25 sw_default=24",
      "<region> key=60 sw_last=24 sample=default.wav",
      "<region> key=60 sw_last=25 sample=alternate.wav",
    ].join("\n")], "Articulations.sfz"), [
      instrumentWave("default.wav", .3, [220]), instrumentWave("alternate.wav", .3, [440]),
    ]);
    const clip = { id: "articulation-range", start: 0, length: 4, notes: [
      { note: "C#1", time: .4, duration: .1, velocity: 1 },
      { note: "C4", time: .8, duration: .1, velocity: 1 },
      { note: "C4", time: 2.3, duration: .4, velocity: 1 },
    ] };
    const rendered = await renderProject({ ...project, bpm: 120, samples: installed.samples, tracks: [{
      ...piano, muted: false, solo: false, volume: .8, pan: 0, sound: undefined, presetId: undefined,
      sampleInstrument: installed.instrument, audioClips: [], noteClips: [clip],
    }] }, "wav", undefined, { customStartBeat: 2, customEndBeat: 3 });
    const ctx = new OfflineAudioContext(1, 1, 44_100);
    const pcm = (await ctx.decodeAudioData(await rendered.blob.arrayBuffer())).getChannelData(0);
    const before = pcm.subarray(0, .08 * 44_100);
    const hit = pcm.subarray(.18 * 44_100, .28 * 44_100);
    let crossings = 0;
    for (let index = 1; index < hit.length; index++) if (hit[index - 1] <= 0 && hit[index] > 0) crossings++;
    return { beforePeak: Math.max(...before.map(Math.abs)), hitPeak: Math.max(...hit.map(Math.abs)), frequency: crossings * 10 };
  });
  expect(result.beforePeak).toBeLessThan(.0001);
  expect(result.hitPeak).toBeGreaterThan(.01);
  expect(result.frequency).toBeGreaterThanOrEqual(430);
  expect(result.frequency).toBeLessThanOrEqual(450);
});

test("a pre-range retrigger advances later in-range state without allocating audio", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const [{ getStore }, { renderProject }, { importSfz }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"),
      import("/src/lib/audio/export.ts"),
      import("/src/lib/audio/instrumentImport.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const frequencies = [220, 330, 440, 550];
    const source = [
      "<group> key=60 seq_length=4",
      ...frequencies.map((_, index) =>
        `<region> sample=layer-${index + 1}.wav seq_position=${index + 1}`),
    ].join("\n");
    const instrument = await importSfz(
      new File([source], "Crossing range.sfz"),
      frequencies.map((hz, index) => instrumentWave(`layer-${index + 1}.wav`, 0.035, [hz])),
    );
    const project = getStore().state.project;
    const piano = project.tracks.find((track) => track.kind === "piano")!;
    const arranged = {
      ...project,
      bpm: 120,
      bars: 1,
      globalGroove: undefined,
      modulationSources: [],
      modulationRoutings: [],
      samples: instrument.samples,
      tracks: [{
        ...piano,
        muted: false,
        solo: false,
        volume: 0.8,
        pan: 0,
        sound: undefined,
        groove: undefined,
        presetId: undefined,
        automationLanes: [],
        fx: { reverb: 0, delay: 0, filter: 1 },
        sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
        fxRack: {},
        sampleInstrument: instrument.instrument,
        audioClips: [],
        noteClips: [{
          id: "crossing-round-robin",
          start: 0,
          length: 4,
          notes: [
            // Sub-hits at .25, .50, .75 and 1.00 seconds.
            { note: "C4", time: 0.5, duration: 2, velocity: 1, retrigger: 4 },
            { note: "C4", time: 1.6, duration: 0.12, velocity: 1 },
            { note: "C4", time: 2.4, duration: 0.12, velocity: 1 },
          ],
        }],
      }],
    };
    const full = await renderProject(arranged, "wav");
    const prototype = OfflineAudioContext.prototype;
    const originalDescriptor = Object.getOwnPropertyDescriptor(prototype, "createBufferSource");
    const createBufferSource = prototype.createBufferSource;
    let rangeSources = 0;
    Object.defineProperty(prototype, "createBufferSource", {
      configurable: true,
      value(this: OfflineAudioContext) {
        rangeSources++;
        return createBufferSource.call(this);
      },
    });
    const range = await (async () => {
      try {
        return await renderProject(arranged, "wav", undefined, {
          customStartBeat: 1.5,
          customEndBeat: 2.7,
        });
      } finally {
        if (originalDescriptor) Object.defineProperty(prototype, "createBufferSource", originalDescriptor);
        else Reflect.deleteProperty(prototype, "createBufferSource");
      }
    })();

    const decoder = new OfflineAudioContext(1, 1, 44_100);
    const pcm = (await decoder.decodeAudioData(await range.blob.arrayBuffer())).getChannelData(0);
    const fullPcm = (await decoder.decodeAudioData(await full.blob.arrayBuffer())).getChannelData(0);
    const section = (data: Float32Array, from: number, to: number) =>
      data.subarray(Math.round(from * 44_100), Math.round(to * 44_100));
    const frequency = (data: Float32Array) => {
      const crossings: number[] = [];
      for (let frame = 1; frame < data.length; frame++) {
        if (data[frame - 1] < 0 && data[frame] >= 0) {
          crossings.push(frame - data[frame] / (data[frame] - data[frame - 1]));
        }
      }
      const last = crossings.length - 1;
      return last > 0 ? last * 44_100 / (crossings[last] - crossings[0]) : 0;
    };
    return {
      rangeSources,
      boundaryPeak: Math.max(...section(pcm, 0, 0.04).map(Math.abs)),
      crossingPeak: Math.max(...section(pcm, 0.24, 0.29).map(Math.abs)),
      fullLayerHz: [frequency(section(fullPcm, 0.805, 0.83)), frequency(section(fullPcm, 1.205, 1.23))],
      rangeLayerHz: [frequency(section(pcm, 0.055, 0.08)), frequency(section(pcm, 0.455, 0.48))],
    };
  });
  expect(result.rangeSources).toBe(2);
  expect(result.boundaryPeak).toBeLessThan(0.0001);
  expect(result.crossingPeak).toBeLessThan(0.0001);
  expect(Math.abs(result.fullLayerHz[0] - 550)).toBeLessThan(12);
  expect(Math.abs(result.fullLayerHz[1] - 330)).toBeLessThan(12);
  expect(Math.abs(result.rangeLayerHz[0] - result.fullLayerHz[0])).toBeLessThan(12);
  expect(Math.abs(result.rangeLayerHz[1] - result.fullLayerHz[1])).toBeLessThan(12);
});
