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

test("genre scores have distinct rhythms, valid voices and round-trip as editable arrangements", async ({
  page,
}) => {
  const results = await page.evaluate(async () => {
    const { scores, buildScore } =
      await import("/src/lib/creative/genreScores.ts");
    const { MELODIC_PRESETS } =
      await import("/src/lib/audio/sounds/presets.ts");
    const db = await import("/src/lib/storage/db.ts");
    const identities = new Set<string>();
    const kitScores = new Set<string>(),
      tunes = new Set<string>();
    const rows = [];
    for (const score of scores) {
      const p = buildScore(score);
      for (const track of p.tracks) {
        if (
          track.kind !== "drums" &&
          !MELODIC_PRESETS.some(
            (s) =>
              s.id === track.presetId &&
              s.compatibleWith.some((kind) => kind === track.kind),
          )
        )
          throw Error(p.name + " " + track.presetId);
        for (const clip of track.noteClips) {
          if (!clip.notes.length || identities.has(clip.id))
            throw Error("Empty or duplicate clip");
          identities.add(clip.id);
          for (const n of clip.notes) {
            if (
              !(
                n.duration > 0 &&
                n.time >= 0 &&
                n.time + n.duration <= clip.length + 0.0001 &&
                n.velocity > 0 &&
                n.velocity <= 1
              )
            )
              throw Error(p.name + " invalid event");
            if (track.kind !== "drums" && !/^[A-G]#?[1-7]$/.test(n.note))
              throw Error(p.name + " invalid note " + n.note);
          }
        }
      }
      const notes = (index: number) =>
        p.tracks[index].noteClips.map((c) => c.notes);
      kitScores.add(JSON.stringify(notes(0)));
      tunes.add(
        JSON.stringify(notes(3).map((a) => a.map((n) => [n.time, n.duration]))),
      );
      await db.saveLibraryProject(p);
      const opened = (await db.loadProject(p.id))!;
      const restored = db.parseProjectJson(
        await db.projectToJson(opened, "project-compact"),
      );
      rows.push([
        p.name,
        restored.tracks.length,
        restored.sections?.length,
        restored.tracks.flatMap((t) => t.noteClips).length,
      ]);
    }
    return { rows, kits: kitScores.size, tunes: tunes.size };
  });
  expect(results.rows).toHaveLength(25);
  expect(results.kits).toBe(25);
  expect(results.tunes).toBe(25);
  for (const row of results.rows) expect(row.slice(1)).toEqual([4, 8, 24]);
});

test("preview, save independently and insert editable parts as one undo", async ({
  page,
}) => {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" }).first();
  await button("Tap to Enable Audio").click();
  await button("Sound Vault").click();
  await button("Browse Sound Vault catalog").click();
  await page.locator("summary").filter({ hasText: "Genre projects" }).click();
  await page.getByLabel("Genre project", { exact: true }).selectOption("13");
  await button("Preview chorus").click();
  await expect(button("Stop chorus")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { audio } = await import("/src/lib/audio/engine.ts");
        return Math.max(...audio.getMasterLevels().peakDb);
      }),
    )
    .toBeGreaterThan(-80);
  await button("Stop chorus").click();
  await button("Save full project").click();
  await expect(page.getByText(/Saved Night Ferry separately/)).toBeVisible();
  await button(/Insert at bar 1/).click();
  const stats = await page.evaluate(async () => {
    const store = (await import("/src/store.ts")).getStore();
    const p = store.state.project;
    const names = p.tracks.slice(-4).map((t) => t.name);
    store.replayTrackHistory("undo");
    return [
      names,
      p.bars,
      store.state.project.tracks.length,
      store.state.project.bars,
    ];
  });
  expect(stats).toEqual([
    ["Drums", "Bass", "Harmony", "Melody"].map((s) => "Night Ferry · " + s),
    16,
    5,
    4,
  ]);
});

test("render every saved score to a non-silent WAV after reload", async ({
  page,
}) => {
  const path = process.env.STUDIO_SCORE_EVIDENCE;
  test.skip(!path, "Full collection render qualification");
  test.setTimeout(300000);
  const results = await page.evaluate(async () => {
    const { scores, buildScore } =
      await import("/src/lib/creative/genreScores.ts");
    const db = await import("/src/lib/storage/db.ts");
    const { renderProjectToWav } = await import("/src/lib/audio/export.ts");
    const rows = [];
    for (const score of scores) {
      const p = buildScore(score);
      await db.saveLibraryProject(p);
      const opened = (await db.loadProject(p.id))!;
      opened.tracks[1].pan = 0.06;
      const start = performance.now();
      const wav = await renderProjectToWav(opened);
      const raw = await wav.arrayBuffer();
      const pcm = new Int16Array(raw);
      let max = 0,
        sum = 0;
      for (let i = 1024; i < pcm.length; i++) {
        max = Math.max(max, Math.abs(pcm[i]));
        sum += pcm[i] ** 2;
      }
      if (max < 500 || sum / pcm.length < 1000) throw Error("Silent " + p.name);
      rows.push({
        genre: score[0],
        title: p.name,
        bpm: p.bpm,
        bytes: wav.size,
        peak: max,
        rms: Math.sqrt(sum / pcm.length) / 32768,
        ms: Math.round(performance.now() - start),
      });
    }
    return rows;
  });
  expect(results.length).toBe(25);
  await writeFile(path!, JSON.stringify(results, null, 2));
});
