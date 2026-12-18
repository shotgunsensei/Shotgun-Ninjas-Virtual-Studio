import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test.beforeEach(async ({ page }) => {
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
  for (const name of [
    "Tap to Enable Audio",
    "Sound Vault",
    "Browse Sound Vault catalog",
  ])
    await page.getByRole("button", { name, exact: true }).first().click();
  await page.locator("summary").filter({ hasText: "Palm Room" }).click();
});

test("Palm Room sends only the requested listening excerpts", async ({
  page,
}) => {
  const files: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".flac")) files.push(new URL(r.url()).pathname);
  });
  const sound = page.getByLabel("Palm Room track sound");
  await expect(sound).toHaveValue("dry");
  for (const [value, title] of [
    ["dry", "Harbor Steps"],
    ["mix", "High Tide"],
  ]) {
    await sound.selectOption(value);
    await page
      .getByRole("button", { name: new RegExp("Hear " + title) })
      .click();
    await page
      .getByRole("button", { name: new RegExp("Stop " + title) })
      .click();
  }
  expect(files).toEqual([
    "/demos/hand-hand-dry.flac",
    "/demos/hand-hand-mixed.flac",
  ]);
});

test("Harbor Steps keeps live pads, velocity pairs, chokes, edited notes and reversible mixes offline", async ({
  page,
  context,
}, info) => {
  test.setTimeout(120000);
  const out = process.env.STUDIO_HAND_REPORT;
  if (out) await mkdir(out, { recursive: true });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const files: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/hand/")) files.push(r.url());
  });
  expect(
    await page.evaluate(
      () =>
        performance
          .getEntriesByType("resource")
          .filter((r) => new URL(r.name).pathname.startsWith("/hand/")).length,
    ),
  ).toBe(0);
  await page.getByLabel("Palm Room track sound").selectOption("mix");
  const t0 = Date.now();
  await button("Keep instrument offline").click();
  await expect(button("Verify instrument")).toBeVisible({ timeout: 45000 });
  const coldMs = Date.now() - t0;
  expect(new Set(files).size).toBe(48);
  const t1 = Date.now();
  await button("Verify instrument").click();
  await expect(button("Verify instrument")).toBeVisible({ timeout: 45000 });
  const warmMs = Date.now() - t1;
  await page.evaluate(async () =>
    Promise.all([
      import("/src/lib/audio/export.ts"),
      import("/src/lib/storage/db.ts"),
      import("/src/lib/export/midi.ts"),
      import("/src/lib/audio/multisamplePlayback.ts"),
      import("/src/components/instruments/Keyboard.tsx"),
      import("/src/components/instruments/ForgeRoom.tsx"),
    ]).then(() => {}),
  );
  await context.setOffline(true);
  await button("Add with Harbor Steps MIDI").click();
  const region = page
    .getByRole("region", { name: "Palm Room hand percussion" })
    .first();
  await expect(region).toBeVisible({ timeout: 45000 });
  await expect(region.getByRole("button")).toHaveCount(8);
  await region.getByLabel("Hit velocity").press("End");
  await expect(region.getByLabel("Hit velocity")).toHaveValue("127");
  await region.getByRole("button", { name: /Quinto/ }).press("Space");
  const high = region.getByRole("button", { name: /MIDI 60$/ });
  await page.keyboard.down("t");
  await expect(high).toHaveAttribute("data-held", "true");
  await page.keyboard.up("t");
  await expect(high).toHaveAttribute("data-held", "false");
  await region.getByRole("button", { name: /MIDI 65$/ }).click();
  await region.screenshot({
    path: out ? join(out, "pads.png") : info.outputPath("pads.png"),
  });
  const result = await page.evaluate(async () => {
    const { getStore, resetStore } = await import("/src/store.ts");
    const { audio } = await import("/src/lib/audio/engine.ts");
    const { encodeMelodicClipMidi } = await import("/src/lib/export/midi.ts");
    const { installed, removeShogun } =
      await import("/src/lib/creative/shogun.ts");
    const { saveProject, loadProject, projectToJson, parseProjectJson } =
      await import("/src/lib/storage/db.ts");
    const { renderProjectToWav } = await import("/src/lib/audio/export.ts");
    const { MultisamplePlayback } =
      await import("/src/lib/audio/multisamplePlayback.ts");
    const p = getStore().state.project,
      t = p.tracks.at(-1)!;
    const original = t.noteClips[0];
    const edited = {
      ...original,
      notes: original.notes.map((n, i) => (i ? n : { ...n, velocity: 0.75 })),
    };
    await saveProject({
      ...p,
      bpm: 106,
      bars: 4,
      loopEnabled: false,
      tracks: [{ ...t, noteClips: [edited] }],
    });
    await removeShogun("hand");
    const restored = parseProjectJson(
      await projectToJson((await loadProject(p.id))!, "project-compact"),
    );
    const track = restored.tracks[0],
      clip = track.noteClips[0],
      def = track.sampleInstrument!.definition!;
    const bus = restored.mixerBuses!.find((g) => g.id === track.outputBusId)!;
    for (let key = 60; key <= 67; key++)
      for (let vel = 1; vel <= 127; vel++)
        for (const pos of [1, 2]) {
          const match = def.zones.filter(
            (z) =>
              z.lowKey <= key &&
              z.highKey >= key &&
              z.lowVelocity <= vel &&
              z.highVelocity >= vel &&
              z.sequence?.position === pos,
          );
          if (match.length !== 1)
            throw new Error(
              "Ambiguous percussion zone " + [key, vel, pos].join("/"),
            );
        }
    resetStore(restored);
    await new Promise<void>((r) =>
      requestAnimationFrame(() => requestAnimationFrame(() => r())),
    );
    audio.ensureTrack(track, { reason: "custom-instrument-selected" });
    await audio.whenMappedInstrumentReady(track.id);
    audio.startNote(track.id, "E4", 0.95);
    let meter = -Infinity;
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 18));
      meter = Math.max(
        meter,
        Number(audio.getTrackMeter(track.id)?.getValue() ?? -Infinity),
      );
    }
    audio.stop();
    const at = performance.now();
    const dry = await renderProjectToWav({
      ...restored,
      tracks: [{ ...track, outputBusId: undefined }],
      mixerBuses: [],
    });
    const mixed = await renderProjectToWav(restored);
    const bypass = await renderProjectToWav({
      ...restored,
      mixerBuses: [
        {
          ...bus,
          inserts: bus.inserts!.map((i) => ({ ...i, enabled: false })),
        },
      ],
    });
    const exportMs = Math.round(performance.now() - at);
    const midi = new Blob([
      new Uint8Array(encodeMelodicClipMidi(restored.bpm, clip.name, clip)),
    ]);
    Reflect.set(window, "handFiles", { dry, mixed, midi });
    const ints = async (blob: Blob) =>
      new Int16Array(await blob.arrayBuffer(), 44);
    const x = await ints(dry),
      y = await ints(mixed),
      z = await ints(bypass);
    const diff = (a: Int16Array, b: Int16Array) =>
      Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length);
    const peak = (a: Int16Array) =>
      a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const rate = 48000,
      decode = new OfflineAudioContext(2, 1, rate),
      map = new Map();
    for (const a of def.assets) {
      const file = restored.samples!.find((f) => f.blobKey === a.blobKey)!;
      map.set(
        a.id,
        await decode.decodeAudioData(await file.blob!.arrayBuffer()),
      );
    }
    async function hit(key: number, v: number, skip = 0, choke = 0) {
      const ctx = new OfflineAudioContext(2, rate * 0.32, rate);
      const bank = new MultisamplePlayback(
        ctx,
        ctx.destination,
        def,
        map,
        true,
      );
      for (let i = 0; i < skip; i++) bank.noteOn(key, v, 0, true);
      bank.noteOn(key, v, 0);
      if (choke) bank.noteOn(choke, 0.01, 0.05);
      const data = (await ctx.startRendering()).getChannelData(0);
      bank.stopAll();
      return data;
    }
    const rms = (a: Float32Array) =>
      Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
    const pads = [];
    for (let key = 60; key <= 67; key++) {
      const pairs = [];
      for (const v of [0.32, 0.64, 0.94]) {
        const a = await hit(key, v),
          b = await hit(key, v, 1),
          repeat = await hit(key, v, 2);
        pairs.push({
          rms: Math.hypot(rms(a), rms(b)) / Math.SQRT2,
          delta: rms(a.map((v, i) => v - b[i])),
          cycle: rms(a.map((v, i) => v - repeat[i])),
        });
      }
      pads.push({ key, pairs });
    }
    const choke = [];
    for (const k of [60, 61]) {
      const tail = async (mute: number) =>
        rms((await hit(k, 0.92, 0, mute)).slice(4800));
      choke.push({
        key: k,
        open: await tail(0),
        closed: await tail(k + 6),
        other: await tail(k === 60 ? 67 : 66),
      });
    }
    return {
      pads,
      choke,
      study: clip.name,
      notes: clip.notes.length,
      first: clip.notes[0].velocity,
      files: def.assets.length,
      zones: def.zones.length,
      cache: await installed("hand"),
      group: bus.name,
      meter,
      dry: peak(x),
      mixed: peak(y),
      delta: diff(x, y),
      bypass: diff(x, z),
      exportMs,
    };
  });
  if (out) {
    await writeFile(
      join(out, "hand.json"),
      JSON.stringify({ ...result, coldMs, warmMs }, null, 2) + "\n",
    );
    for (const key of ["dry", "mixed", "midi"]) {
      const data = await page.evaluate(
        async (k) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1]);
            reader.readAsDataURL(Reflect.get(window, "handFiles")[k]);
          }),
        key,
      );
      await writeFile(
        join(out, key === "midi" ? "harbor-steps.mid" : "hand-" + key + ".wav"),
        Buffer.from(data, "base64"),
      );
    }
  }
  expect(files).toHaveLength(48);
  expect(result).toMatchObject({
    study: "Harbor Steps",
    notes: 49,
    first: 0.75,
    files: 48,
    zones: 48,
    cache: 0,
    group: "High Tide v1",
  });
  expect(result.meter).toBeGreaterThan(-70);
  expect(Math.min(result.dry, result.mixed)).toBeGreaterThan(700);
  expect(Math.max(result.dry, result.mixed)).toBeLessThan(32767);
  expect(result.delta).toBeGreaterThan(1);
  expect(result.bypass).toBeLessThan(1);
  for (const { pairs } of result.pads) {
    for (const pair of pairs) {
      expect(pair.rms).toBeGreaterThan(0);
      expect(pair.delta).toBeGreaterThan(0.00001);
      expect(pair.cycle).toBeLessThan(0.00001);
    }
    expect(pairs[1].rms).toBeGreaterThan(pairs[0].rms);
    expect(pairs[2].rms).toBeGreaterThan(pairs[1].rms);
  }
  for (const c of result.choke) {
    expect(c.closed).toBeLessThan(c.open * 0.2);
    expect(c.other).toBeGreaterThan(c.open * 0.9);
  }
});
