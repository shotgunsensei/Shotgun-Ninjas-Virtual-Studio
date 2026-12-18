import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";

test("native mapped voice and offline planner agree, cache is shared and CC11 is per instrument", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("studio.onboardingShown", "1"),
  );
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page
    .getByRole("spinbutton", { name: "BPM — project tempo" })
    .first()
    .waitFor();
  const result = await page.evaluate(async () => {
    const [
      { SampleInstrumentVoice },
      { instrumentPcm },
      { importSfz },
      { instrumentWave },
      port,
    ] = await Promise.all([
      import("/src/lib/audio/sampleInstrumentVoice.ts"),
      import("/src/lib/audio/instrumentPcm.ts"),
      import("/src/lib/audio/instrumentImport.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
      import("/src/lib/audio/instrumentBackend.ts"),
    ]);
    const source = new File(
      [
        [
          "<group> key=60 ampeg_release=0.04",
          "<region> sample=a.wav seq_length=2 seq_position=1",
          "<region> sample=b.wav seq_length=2 seq_position=2",
          "<region> sample=up.wav trigger=release",
        ].join("\n"),
      ],
      "Shared.sfz",
    );
    const imported = await importSfz(source, [
      instrumentWave("a.wav", 0.25, [220, 330]),
      instrumentWave("b.wav", 0.22, [440, 550]),
      instrumentWave("up.wav", 0.07, [730, 880]),
    ]);
    const definition = imported.instrument.definition!;
    const files = imported.samples.map((s) => s.blob!);
    const ctx = new OfflineAudioContext(2, 28800, 48000);
    const pool = instrumentPcm(ctx);
    const voice = () =>
      new SampleInstrumentVoice(60, files[0], ctx, { definition, files });
    const start = performance.now();
    const live = voice();
    await live.ready;
    const cold = performance.now() - start;
    const before = pool.snapshot();
    const t = performance.now();
    const duplicate = voice();
    await duplicate.ready;
    const warm = performance.now() - t;
    const shared = pool.snapshot();
    duplicate.dispose();
    pool.clearIdle();
    const pinned = pool.snapshot();
    live.connect(ctx.destination);
    for (const at of [0.02, 0.28]) {
      const token = live.beginMappedArrangementNote("C4", at, 0.95)!;
      live.endMappedArrangementNote(token, at + 0.11);
    }
    const direct = await ctx.startRendering();
    live.dispose();
    const released = pool.snapshot();
    const render = async (expression?: number) => {
      const c = new OfflineAudioContext(2, 28800, 48000);
      if (expression !== undefined) {
        const v = new SampleInstrumentVoice(60, files[0], c, {
          definition,
          files,
        });
        await v.ready;
        v.connect(c.destination);
        port.performControl(v, "expression", expression);
        for (const at of [0.02, 0.28]) {
          const token = v.beginMappedArrangementNote("C4", at, 0.95)!;
          v.endMappedArrangementNote(token, at + 0.11);
        }
        const out = await c.startRendering();
        v.dispose();
        return out;
      }
      const buffers = new Map<string, AudioBuffer>();
      for (const [i, asset] of definition.assets.entries())
        buffers.set(
          asset.id,
          await c.decodeAudioData(await files[i].arrayBuffer()),
        );
      const mapped = port.openMappedInstrument(
        c,
        c.destination,
        { definition, buffers },
        "offline",
      );
      for (const at of [0.02, 0.28])
        mapped.noteOff(mapped.noteOn(60, 0.95, at)!, at + 0.11);
      return await c.startRendering();
    };
    const plan = await render(),
      quarter = await render(0.25);
    let delta = 0,
      energy = 0,
      quiet = 0,
      first = -1;
    for (let ch = 0; ch < 2; ch++) {
      const a = direct.getChannelData(ch),
        b = plan.getChannelData(ch),
        q = quarter.getChannelData(ch);
      for (let i = 0; i < a.length; i++) {
        if (first === -1 && Math.abs(a[i]) > 1e-7) first = i;
        delta = Math.max(delta, Math.abs(a[i] - b[i]));
        if (i > 12000) {
          energy += a[i] * a[i];
          quiet += q[i] * q[i];
        }
      }
    }
    pool.clearIdle();
    return {
      browser: navigator.userAgent,
      cold,
      warm,
      before,
      shared,
      pinned,
      released,
      cleared: pool.snapshot(),
      delta,
      energy,
      ratio: Math.sqrt(quiet / energy),
      first,
    };
  });
  expect(result.first).toBeGreaterThanOrEqual(960);
  expect(result.first).toBeLessThan(965);
  expect(result.delta).toBeLessThan(1e-6);
  expect(result.energy).toBeGreaterThan(1);
  expect(result.ratio).toBeCloseTo(0.25, 4);
  expect(result.before.pinnedFiles).toBe(3);
  expect(result.shared.hits).toBe(3);
  expect(result.pinned.pinnedBytes).toEqual(result.before.pinnedBytes);
  expect(result.released.pinnedBytes).toBe(0);
  expect(result.released.idleBytes).toBe(result.before.pinnedBytes);
  expect(result.cleared.idleBytes).toBe(0);
  if (process.env.STUDIO_ENGINE_EVIDENCE)
    await writeFile(
      process.env.STUDIO_ENGINE_EVIDENCE,
      JSON.stringify(result, null, 2) + "\n",
    );
});
