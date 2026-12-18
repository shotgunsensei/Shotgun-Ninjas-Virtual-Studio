import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
test.beforeEach(async ({ page }) => {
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
  await page.goto("/studio");
  await page.getByTestId("project-name-input").waitFor();
});
test("a stereo track key controls gain, automation, bypass, depth and disposal", async ({
  page,
}) => {
  const results = await page.evaluate(async () => {
    const { createMixerBusProcessing } =
      await import("/src/lib/audio/mixerBusProcessing.ts");
    const rows = [];
    for (const [key, enabled, mix, threshold, auto] of [
      [0.5, true, 1, -24, false],
      [0.5, false, 1, -24, false],
      [0.5, true, 0, -24, false],
      [0.5, true, 0.5, -24, false],
      [0.5, true, 1, -12, false],
      [0, true, 1, -24, false],
      [0.5, true, 1, -24, true],
    ] as const) {
      const sr = 48000;
      const ctx = new OfflineAudioContext(2, sr, sr);
      const bus = {
        id: "duck",
        name: "Duck",
        kind: "group" as const,
        volume: 1,
        pan: 0,
        muted: false,
        inserts: [
          {
            id: "insert",
            kind: "sidechain" as const,
            keyTrackId: "control",
            threshold,
            enabled,
            mix,
          },
        ],
        automationLanes: auto
          ? [
              {
                param: "threshold" as const,
                targetId: "insert",
                interpolation: "step" as const,
                breakpoints: [
                  { beat: 0, value: -24 },
                  { beat: 1, value: -12 },
                ],
              },
            ]
          : [],
      };
      const processor = createMixerBusProcessing(ctx, bus);
      const carrier = ctx.createConstantSource();
      carrier.offset.value = 0.2;
      carrier.connect(processor.input);
      carrier.start(0);
      const stereo = ctx.createChannelMerger(2);
      for (const channel of [0, 1]) {
        const side = ctx.createConstantSource();
        side.offset.value = (channel === 0 ? 1 : -1) * key;
        side.connect(stereo, 0, channel);
        side.start(0.1);
        side.stop(0.72);
      }
      processor.bindKey("control", stereo, true);
      processor.bindKey("control", stereo, true);
      processor.output.connect(ctx.destination);
      processor.schedule(0, 2, 0, 0.5);
      const out = await ctx.startRendering();
      const x = out.getChannelData(0);
      // The bus stereo panner centers this mono carrier at equal power.
      const norm = (s: number) => x[Math.round(s * sr)] / (0.2 * Math.SQRT1_2);
      rows.push({
        key,
        enabled,
        mix,
        threshold,
        auto,
        first: x.findIndex((n) => n > 0.01),
        before: norm(0.08),
        active: norm(0.45),
        later: norm(0.68),
        released: norm(0.98),
      });
      processor.bindKey("control", stereo, false);
      processor.dispose();
    }
    return rows;
  });
  for (const row of results) {
    const expected = (t: number) => {
      const ratio = row.key / 10 ** (t / 20);
      return row.enabled && ratio > 1
        ? 1 - row.mix + row.mix * ratio ** -0.75
        : 1;
    };
    expect(row.first).toBe(0);
    expect(row.before).toBeCloseTo(1, 4);
    expect(row.active).toBeCloseTo(expected(row.threshold), 3);
    expect(row.later).toBeCloseTo(expected(row.auto ? -12 : row.threshold), 3);
    expect(row.released).toBeCloseTo(1, 3);
  }
  if (process.env.STUDIO_KEY_REPORT)
    await writeFile(
      process.env.STUDIO_KEY_REPORT,
      JSON.stringify(results, null, 2),
    );
});

test("Mix Chamber key selection, actual live gain reduction and compact reopen", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page
    .getByRole("button", { name: "Tap to Enable Audio", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Add group bus" }).click();
  const strip = page.locator("[data-mixer-bus-id]").first();
  await strip.getByRole("button", { name: /Settings for/ }).click();
  await strip.getByText("Inserts", { exact: true }).click();
  await strip
    .getByRole("combobox", { name: /Insert type for/ })
    .selectOption("sidechain");
  await strip.getByRole("button", { name: "Add insert" }).click();
  await strip
    .getByRole("combobox", { name: /Sidechain compressor insert 1 key track/ })
    .selectOption({ label: "Drums" });
  const res = await page.evaluate(async () => {
    const db = await import("/src/lib/storage/db.ts");
    const { getStore } = await import("/src/store.ts");
    const { LiveMixerRouting } =
      await import("/src/lib/audio/liveMixerRouting.ts");
    const { resolveNativeAudioContext } =
      await import("/src/lib/audio/toneConnection.ts");
    const current = getStore().state.project;
    await db.saveProject(current);
    const p = db.parseProjectJson(
      await db.projectToJson(
        (await db.loadProject(current.id))!,
        "project-compact",
      ),
    );
    const bus = p.mixerBuses![0],
      insert = bus.inserts![0];
    const drum = p.tracks.find((t) => t.kind === "drums")!;
    const music = { ...p.tracks[0], outputBusId: bus.id };
    const ctx = resolveNativeAudioContext(),
      silent = ctx.createGain();
    silent.gain.value = 0;
    silent.connect(ctx.destination);
    const router = new LiveMixerRouting(() => silent);
    router.configure([bus], [music, drum]);
    const key = ctx.createConstantSource(),
      target = ctx.createConstantSource();
    key.offset.value = 0.5;
    target.offset.value = 0.2;
    const detachKey = router.attach(drum, key);
    const detachMusic = router.attach(music, target);
    key.start();
    target.start();
    router.keyReduction(bus.id, insert.id);
    await new Promise((r) => setTimeout(r, 400));
    const reduction = router.keyReduction(bus.id, insert.id);
    detachKey();
    key.stop();
    await new Promise((r) => setTimeout(r, 350));
    const release = router.keyReduction(bus.id, insert.id);
    detachMusic();
    target.stop();
    router.dispose();
    silent.disconnect();
    return {
      reduction,
      release,
      restored: insert.kind === "sidechain" && insert.keyTrackId === drum.id,
      disposed: router.keyReduction(bus.id, insert.id) === undefined,
    };
  });
  expect(res.restored).toBe(true);
  expect(res.disposed).toBe(true);
  expect(res.reduction).toBeCloseTo((24 + 20 * Math.log10(0.5)) * 0.75, 1);
  expect(res.release).toBeCloseTo(0, 1);
});
test("processed track and bus stems keep key detection without the key audio", async ({
  page,
}) => {
  test.setTimeout(60000);
  const result = await page.evaluate(async () => {
    const { getStore, makeTrack } = await import("/src/store.ts");
    const { renderStemForTrack, renderStemForBus } =
      await import("/src/lib/audio/export.ts");
    const { encodeWav } = await import("/src/lib/export/wav.ts");
    const { resolveNativeAudioContext } =
      await import("/src/lib/audio/toneConnection.ts");
    const rate = 44100;
    const p = getStore().state.project;
    async function track(name: string, hz: number, amplitude: number) {
      const t = makeTrack("vocals", name, "clean");
      const data = new AudioBuffer({
        length: rate,
        sampleRate: rate,
        numberOfChannels: 1,
      });
      for (let i = 0; i < rate; i++)
        data.getChannelData(0)[i] =
          amplitude * Math.sin((2 * Math.PI * hz * i) / rate);
      t.fx = { reverb: 0, delay: 0, filter: 1 };
      t.audioClips = [
        {
          id: name,
          blob: (await encodeWav(data, 0)).blob,
          blobKey: p.id + ":" + name,
          durationSec: 1,
          start: 0,
        },
      ];
      return t;
    }
    const drum = await track("Pulse", 900, 0.42);
    const bass = await track("Bed", 300, 0.15);
    bass.outputBusId = "group";
    const bus = {
      id: "group",
      name: "Music",
      kind: "group" as const,
      pan: 0,
      volume: 1,
      muted: false,
      inserts: [
        {
          id: "sc",
          kind: "sidechain" as const,
          enabled: true,
          keyTrackId: drum.id,
          threshold: -36,
        },
      ],
    };
    const song = {
      ...p,
      tracks: [drum, bass],
      mixerBuses: [bus],
      bars: 1,
      bpm: 120,
      loopEnabled: false,
      modulationSources: [],
      modulationRoutings: [],
    };
    const measure = async (blob: Blob) => {
      const b = await resolveNativeAudioContext().decodeAudioData(
        await blob.arrayBuffer(),
      );
      const sr = b.sampleRate,
        x = b.getChannelData(0);
      return [300, 900].map((hz) => {
        let re = 0,
          im = 0;
        const size = Math.round(0.4 * sr);
        for (let i = 0; i < size; i++) {
          const angle = (2 * Math.PI * hz * i) / sr,
            v = x[Math.round(0.4 * sr) + i];
          re += v * Math.cos(angle);
          im += v * Math.sin(angle);
        }
        return (Math.hypot(re, im) / size) * 2;
      });
    };
    const trackWet = await measure(
      await renderStemForTrack(song, bass.id, { tailSeconds: 0 }),
    );
    const busWet = await measure(
      await renderStemForBus(song, bus.id, { tailSeconds: 0 }),
    );
    drum.muted = true;
    const quiet = await measure(
      await renderStemForTrack(song, bass.id, { tailSeconds: 0 }),
    );
    return { trackWet, busWet, quiet };
  });
  expect(result.quiet[0]).toBeGreaterThan(0.02);
  for (const [signal, leak] of [result.trackWet, result.busWet]) {
    expect(signal).toBeGreaterThan(0.001);
    expect(signal).toBeLessThan(0.5 * result.quiet[0]);
    expect(leak).toBeLessThan(0.0003);
  }
});
test("Two Blocks house comparison exports", async ({ page }) => {
  const folder = process.env.STUDIO_KEY_DEMOS;
  test.skip(!folder, "Optional owner listening fixtures");
  test.setTimeout(90000);
  const examples = await page.evaluate(async () => {
    const { buildScore, scores } =
      await import("/src/lib/creative/genreScores.ts");
    const { renderProject } = await import("/src/lib/audio/export.ts");
    const { projectToJson } = await import("/src/lib/storage/db.ts");
    const p = buildScore(scores.find((s) => s[0] === "House")!);
    const gate = {
      kind: "sidechain" as const,
      id: "house-key",
      threshold: -36,
      enabled: false,
      keyTrackId: p.tracks[0].id,
      mix: 0.87,
    };
    const group = {
      kind: "group" as const,
      id: "band",
      name: "Music",
      volume: 1,
      muted: false,
      pan: 0,
      inserts: [gate],
    };
    p.mixerBuses = [group];
    for (const t of p.tracks.slice(1)) t.outputBusId = group.id;
    const wavs = [];
    for (const enabled of [false, true]) {
      gate.enabled = enabled;
      const wav = await renderProject(p, "wav", undefined, {
        customStartBeat: 24,
        customEndBeat: 32,
        tailSeconds: 0.5,
      });
      const bytes = new Uint8Array(await wav.blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      wavs.push(btoa(binary));
    }
    return { wavs, json: await projectToJson(p, "project-compact") };
  });
  expect(examples.wavs[0] === examples.wavs[1]).toBe(false);
  for (const [i, name] of ["bypass", "keyed"].entries())
    await writeFile(
      folder + "/two-blocks-" + name + ".wav",
      Buffer.from(examples.wavs[i], "base64"),
    );
  await writeFile(folder + "/two-blocks.snproj.json", examples.json);
});
