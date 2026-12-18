import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test("Shogun Grand verifies, resumes, plays and exports after offline cache removal", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".flac")) requests.push(r.url());
  });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        autosaveEnabled: false,
        tutorEnabled: false,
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
  await page.locator("summary").filter({ hasText: "Shogun Grand" }).click();
  const region = page
    .locator("details")
    .filter({ has: page.getByLabel("Resource profile") })
    .last();
  expect(requests).toEqual([]);
  // Corrupt exactly the third manifest entry. Network arrival order is
  // deliberately independent of commit order during bounded read-ahead.
  const third = await page.evaluate(async () => {
    const { default: entries } = await import("/src/lib/creative/shogun.json");
    return entries.filter(r => ((r.key - 21) % 12 === 0 || r.key === 108) && r.layer !== 9)[2].sha256;
  });
  await page.route("**/" + third + ".flac", async route => {
    await expect(region.getByRole("progressbar")).toHaveAttribute("value", "2");
    await route.fulfill({ body: "bad" });
  }, { times: 1 });
  await btn("Keep offline").click();
  await expect(region).toContainText("2 / 27 files stored");
  const interrupted = requests.length;
  expect(interrupted).toBeGreaterThanOrEqual(3);
  expect(interrupted).toBeLessThanOrEqual(6);
  await btn("Resume download").click();
  await expect(region).toContainText("Available offline", { timeout: 30000 });
  expect(requests.length).toBe(interrupted + 25);
  expect(new Set(requests).size).toBe(27);
  expect(requests.filter(url => url.endsWith(third + ".flac"))).toHaveLength(2);
  await page.getByLabel("Resource profile").selectOption("Studio");
  await expect(region).toContainText("27 / 64 files stored");
  const start = Date.now();
  await btn("Resume download").click();
  await expect(region).toContainText("Available offline", { timeout: 30000 });
  expect(requests.length).toBe(interrupted + 25 + 37);
  const coldMs = Date.now() - start;
  const begin = Date.now();
  await btn("Verify download").click();
  await expect(btn("Verify download")).toBeVisible({ timeout: 15000 });
  expect(requests.length).toBe(interrupted + 25 + 37);
  const warmMs = Date.now() - begin;
  const output = process.env.STUDIO_PIANO_EVIDENCE;
  if (output) {
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: join(output, "piano.png") });
  }
  await page.evaluate(async () =>
    Promise.all([
      import("/src/lib/audio/export.ts"),
      import("/src/lib/storage/db.ts"),
    ]).then(() => true),
  );
  await context.setOffline(true);
  await btn("Add with Glass Steps MIDI").click();
  await expect(
    page.getByRole("dialog", { name: "Sound Vault catalog" }),
  ).toBeHidden({ timeout: 45000 });
  const result = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { audio } = await import("/src/lib/audio/engine.ts");
    const db = await import("/src/lib/storage/db.ts");
    const { removeShogun, installed } =
      await import("/src/lib/creative/shogun.ts");
    const { renderProjectToWav } = await import("/src/lib/audio/export.ts");
    const current = getStore().state.project;
    const t = current.tracks.at(-1)!;
    const p = {
      ...current,
      id: current.id,
      name: "Piano review",
      bpm: 98,
      bars: 4,
      tracks: [{ ...t, pan: -0.08 }],
    };
    await db.saveProject(p);
    await removeShogun();
    const restored = db.parseProjectJson(
      await db.projectToJson((await db.loadProject(p.id))!, "project-compact"),
    );
    const track = restored.tracks[0];
    audio.setProjectSampleLibrary(restored.samples);
    audio.ensureTrack(track, { reason: "custom-instrument-selected" });
    audio.startNote(track.id, "A3");
    await audio.whenMappedInstrumentReady(track.id);
    audio.startNote(track.id, "A3");
    let peak = -Infinity;
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 20));
      peak = Math.max(
        peak,
        Number(audio.getTrackMeter(track.id)?.getValue() ?? -Infinity),
      );
    }
    audio.stop();
    const start = performance.now();
    const wav = await renderProjectToWav(restored);
    const blob = await wav.arrayBuffer();
    const pcm = new Int16Array(blob, 44);
    const max = pcm.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
    (window as any).pianoRender = wav;
    (window as any).pianoSong = restored;
    return {
      peak,
      max,
      bytes: wav.size,
      exportMs: Math.round(performance.now() - start),
      cache: await installed("Studio"),
      files: restored.samples?.length,
      zones: track.sampleInstrument?.definition?.zones.length,
      pan: track.pan,
      notes: track.noteClips[0].notes.length,
    };
  });
  expect(result).toMatchObject({
    cache: 0,
    files: 64,
    zones: 64,
    pan: -0.08,
    notes: 32,
  });
  expect(result.peak).toBeGreaterThan(-55);
  expect(result.max).toBeGreaterThan(300);
  expect(requests.length).toBe(interrupted + 25 + 37);
  if (output) {
    await context.setOffline(false);
    for (const name of ["shogun", "steinway"]) {
      const wav = await page.evaluate(async (name) => {
        const p = (window as any).pianoSong;
        const { renderProjectToWav } = await import("/src/lib/audio/export.ts");
        const file =
          name === "shogun"
            ? (window as any).pianoRender
            : await renderProjectToWav({
                ...p,
                samples: [],
                tracks: [
                  {
                    ...p.tracks[0],
                    sampleInstrument: undefined,
                    presetId: "keys.vcsl-steinway-grand",
                  },
                ],
              });
        const reader = new FileReader();
        return new Promise<string>((resolve) => {
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.readAsDataURL(file);
        });
      }, name);
      await writeFile(join(output, name + ".wav"), Buffer.from(wav, "base64"));
    }
    await writeFile(
      join(output, "piano.json"),
      JSON.stringify({ ...result, coldMs, warmMs }, null, 2),
    );
  }
});
