import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test("Forge Room installs, plays and keeps the verified layered kit on offline restore", async ({
  page,
  context,
}, info) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  const requests: string[] = [];
  const out = process.env.STUDIO_KIT_REPORT;
  if (out) await mkdir(out, { recursive: true });
  page.on("request", (r) => {
    if (r.url().endsWith(".flac")) requests.push(r.url());
  });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        tutorEnabled: false,
        autosaveEnabled: false,
      }),
    );
  });
  await page.setViewportSize({ width: 1480, height: 940 });
  await page.goto("/studio");
  const btn = (name: string) =>
    page.getByRole("button", { name, exact: true }).first();
  await btn("Tap to Enable Audio").click();
  await btn("Sound Vault").click();
  await btn("Browse Sound Vault catalog").click();
  const summary = page.locator("summary").filter({ hasText: "Forge Room" });
  await summary.click();
  expect(requests).toHaveLength(0);
  const cold = Date.now();
  await btn("Keep kit offline").click();
  await expect(btn("Verify kit")).toBeVisible({ timeout: 30000 });
  expect(requests).toHaveLength(60);
  const coldMs = Date.now() - cold;
  const warm = Date.now();
  await btn("Verify kit").click();
  await expect(btn("Verify kit")).toBeVisible({ timeout: 30000 });
  const warmMs = Date.now() - warm;
  await page.evaluate(async () => {
    await Promise.all([
      import("/src/lib/audio/export.ts"),
      import("/src/lib/storage/db.ts"),
      import("/src/lib/audio/multisamplePlayback.ts"),
      import("/src/components/instruments/Keyboard.tsx"),
      import("/src/components/instruments/ForgeRoom.tsx"),
    ]);
  });
  await context.setOffline(true);
  await btn("Add with Iron Gate MIDI").click();
  await expect(
    page.getByRole("dialog", { name: "Sound Vault catalog" }),
  ).toBeHidden({ timeout: 45000 });
  const pad = page
    .getByRole("region", { name: "Forge Room acoustic drums" })
    .first();
  await expect(pad).toBeVisible();
  await pad.getByLabel("Hit velocity").press("Home");
  await pad.getByLabel("Hit velocity").press("End");
  await expect(pad.locator("output")).toHaveText("127");
  await pad.getByRole("button", { name: /Snare/ }).click();
  await pad.screenshot({
    path: out ? join(out, "kit.png") : info.outputPath("kit.png"),
  });
  const result = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { audio } = await import("/src/lib/audio/engine.ts");
    const { installed, removeShogun } =
      await import("/src/lib/creative/shogun.ts");
    const { saveProject, loadProject, projectToJson, parseProjectJson } =
      await import("/src/lib/storage/db.ts");
    const { renderProjectToWav } = await import("/src/lib/audio/export.ts");
    const { MultisamplePlayback } =
      await import("/src/lib/audio/multisamplePlayback.ts");
    const s = getStore();
    const p = s.state.project;
    const t = p.tracks.at(-1)!;
    const keep = {
      ...p,
      name: "Iron Gate",
      bpm: 108,
      bars: 4,
      loopEnabled: false,
      tracks: [{ ...t, pan: 0.06 }],
    };
    await saveProject(keep);
    await removeShogun("Forge");
    const restored = parseProjectJson(
      await projectToJson((await loadProject(p.id))!, "project-compact"),
    );
    const track = restored.tracks[0],
      def = track.sampleInstrument!.definition!;
    audio.setProjectSampleLibrary(restored.samples);
    audio.ensureTrack(track, { reason: "custom-instrument-selected" });
    audio.startNote(track.id, "D2");
    await audio.whenMappedInstrumentReady(track.id);
    audio.startNote(track.id, "D2", 0.95);
    let meter = -Infinity;
    for (let i = 0; i < 21; i++) {
      await new Promise((r) => setTimeout(r, 18));
      meter = Math.max(
        meter,
        Number(audio.getTrackMeter(track.id)?.getValue() ?? -Infinity),
      );
    }
    audio.stop();
    const start = performance.now();
    const wav = await renderProjectToWav(restored);
    const exportMs = Math.round(performance.now() - start);
    const pcm = new Int16Array(await wav.arrayBuffer(), 44);
    const max = pcm.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
    (window as any).kitWav = wav;
    const map = new Map();
    const rate = 48000,
      decode = new OfflineAudioContext(2, 1, rate);
    for (const a of def.assets) {
      const item = restored.samples!.find((x) => x.blobKey === a.blobKey)!;
      map.set(
        a.id,
        await decode.decodeAudioData(await item.blob!.arrayBuffer()),
      );
    }
    async function hit(
      key: number,
      velocity: number,
      repeat = 1,
      choke = false,
    ) {
      const ctx = new OfflineAudioContext(2, rate * repeat * 0.5, rate);
      const bank = new MultisamplePlayback(
        ctx,
        ctx.destination,
        def,
        map,
        true,
      );
      for (let i = 0; i < repeat; i++) bank.noteOn(key, velocity, i * 0.5);
      if (choke) bank.noteOn(42, 0.01, 0.11);
      const x = (await ctx.startRendering()).getChannelData(0);
      bank.stopAll();
      return x;
    }
    const rms = (x: Float32Array) =>
      Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
    const transitions = [];
    for (const key of [...new Set(def.zones.map((z) => z.rootNote))]) {
      // Measure mean stereo power across the two real takes at both edges.
      const energy = [];
      for (const v of [55, 56, 96, 97]) {
        const ctx = new OfflineAudioContext(2, rate * 3, rate);
        const bank = new MultisamplePlayback(
          ctx,
          ctx.destination,
          def,
          map,
          true,
        );
        bank.noteOn(key, v / 127, 0);
        bank.noteOn(key, v / 127, 2.5);
        const buffer = await ctx.startRendering();
        bank.stopAll();
        let power = 0;
        for (const c of [0, 1])
          for (const at of [0, 2.5]) {
            const data = buffer
              .getChannelData(c)
              .subarray(at * rate, (at + 0.5) * rate);
            power += rms(data) ** 2;
          }
        energy.push(power);
      }
      transitions.push({
        key,
        db: [
          10 * Math.log10(energy[1] / energy[0]),
          10 * Math.log10(energy[3] / energy[2]),
        ],
      });
    }
    const levels = [];
    for (const key of [...new Set(def.zones.map((z) => z.rootNote))]) {
      const values = [];
      for (const v of [0.35, 0.64, 0.94]) values.push(rms(await hit(key, v)));
      levels.push({ key, values });
    }
    const open = rms((await hit(46, 0.9)).slice(8000)),
      closed = rms((await hit(46, 0.9, 1, true)).slice(8000));
    // Individual onset windows exclude the tail of the preceding take by using
    // the exact region sequence in fresh voices and advancing history silently.
    async function onset(skip: number) {
      const ctx = new OfflineAudioContext(2, 6000, rate);
      const bank = new MultisamplePlayback(
        ctx,
        ctx.destination,
        def,
        map,
        true,
      );
      for (let i = 0; i < skip; i++) bank.noteOn(38, 0.86, 0, true);
      bank.noteOn(38, 0.86, 0);
      const x = (await ctx.startRendering()).getChannelData(0);
      bank.stopAll();
      return x;
    }
    const a = await onset(0),
      b = await onset(1),
      c = await onset(2);
    return {
      levels,
      transitions,
      open,
      closed,
      variation: rms(a.map((v, i) => v - b[i])),
      cycle: rms(a.map((v, i) => v - c[i])),
      pan: track.pan,
      meter,
      max,
      notes: track.noteClips[0].notes.length,
      files: def.assets.length,
      zones: def.zones.length,
      cache: await installed("Forge"),
      exportMs,
      bytes: wav.size,
    };
  });
  if (out) {
    await writeFile(
      join(out, "kit.json"),
      JSON.stringify({ ...result, coldMs, warmMs }, null, 2),
    );
    const data = await page.evaluate(async () => {
      const r = new FileReader();
      const result = new Promise<string>(
        (resolve) => (r.onload = () => resolve(String(r.result).split(",")[1])),
      );
      r.readAsDataURL((window as any).kitWav);
      return result;
    });
    await writeFile(join(out, "iron-gate.wav"), Buffer.from(data, "base64"));
  }
  expect(requests.length).toBe(60);
  expect(result).toMatchObject({
    files: 60,
    zones: 60,
    pan: 0.06,
    cache: 0,
    notes: 53,
  });
  for (const { key, db } of result.transitions)
    for (const jump of db) {
      expect(jump, "Rising velocity " + key).toBeGreaterThan(0);
      expect(jump, "Layer transition " + key).toBeLessThan(1.5);
    }
  expect(result.levels).toHaveLength(10);
  for (const {
    key,
    values: [soft, mid, hard],
  } of result.levels) {
    expect(soft).toBeGreaterThan(0);
    expect(mid, "medium " + key).toBeGreaterThan(soft);
    expect(hard, "hard " + key).toBeGreaterThan(mid);
  }
  expect(result.closed).toBeLessThan(result.open * 0.03);
  expect(result.variation).toBeGreaterThan(0.0002);
  expect(result.cycle).toBeLessThan(0.000001);
  expect(result.meter).toBeGreaterThan(-65);
  expect(result.max).toBeGreaterThan(400);
  expect(result.max).toBeLessThan(32767);
});
