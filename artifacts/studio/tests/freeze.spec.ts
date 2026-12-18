import { writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("freeze drops the pitched voice, survives compact restore and thaws with edited media intact", async ({
  page,
}) => {
  test.setTimeout(60000);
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
  const result = await page.evaluate(async () => {
    const { getStore, makeTrack } = await import("/src/store.ts");
    const { audio } = await import("/src/lib/audio/engine.ts");
    const { saveProject, loadProject, projectToJson, parseProjectJson } =
      await import("/src/lib/storage/db.ts");
    const { renderProjectToWav } = await import("/src/lib/audio/export.ts");
    const store = getStore();
    const t = makeTrack("bass", "Bend", "finger");
    t.fx = { reverb: 0, delay: 0, filter: 1 };
    t.noteClips = [
      {
        id: "line",
        start: 0,
        length: 4,
        notes: [
          { note: "C3", time: 0, duration: 0.75, velocity: 0.7 },
          { note: "G2", time: 2, duration: 1, velocity: 0.5 },
        ],
      },
    ];
    store.patchProject({ tracks: [t], bars: 1, bpm: 120, loopEnabled: false });
    await audio.unlock();
    audio.ensureTrack(t);
    const snapshot = () =>
      audio.getVoiceSoundSelectorSnapshot().find((v) => v.trackId === t.id)
        ?.hasMelodicVoice;
    const start = snapshot();
    const stale = store.freezeInstrument(t.id);
    store.patchProject({ name: "Edited while rendering" });
    if (await stale) throw Error("Lost concurrent edits");
    const cancel = new AbortController();
    cancel.abort();
    if (await store.freezeInstrument(t.id, cancel.signal))
      throw Error("Cancelled");
    if (!(await store.freezeInstrument(t.id)))
      throw Error(JSON.stringify(store.state.status));
    const project = store.state.project;
    const frozen = snapshot();
    const rendered = project.tracks[0].audioClips[0];
    if (!rendered?.blob || project.tracks[0].noteClips.length)
      throw Error("No frozen print");
    await saveProject(project);
    const data = await projectToJson(
      (await loadProject(project.id))!,
      "project-compact",
    );
    const bad = JSON.parse(data);
    if (bad.project.schemaVersion !== 14) throw Error("Dormant notes need the v14 reader");
    bad.project.tracks[0].frozenMidi.notes[0].notes[0].duration = -2;
    let rejected = false;
    try { parseProjectJson(JSON.stringify(bad)); } catch { rejected = true; }
    if (!rejected) throw Error("Unvalidated dormant note");
    const disk = parseProjectJson(data);
    const copy = disk.tracks[0];
    const master = await renderProjectToWav(disk);
    const native = new OfflineAudioContext(2, 1, 48000);
    const decoded = await native.decodeAudioData(await master.arrayBuffer());
    let peak = 0;
    for (const v of decoded.getChannelData(0))
      peak = Math.max(peak, Math.abs(v));
    store.patchProject({ tracks: disk.tracks });
    store.editTrack(
      t.id,
      { audioClips: [{ ...copy.audioClips[0], start: 0.25 }] },
      "Move print",
    );
    if (!store.thawInstrument(t.id)) throw Error("Thaw");
    const thaw = snapshot();
    const [original, backup] = store.state.project.tracks;
    const undo =
      store.replayTrackHistory("undo") &&
      !!store.state.project.tracks[0].frozenMidi;
    const redo =
      store.replayTrackHistory("redo") &&
      !store.state.project.tracks[0].frozenMidi;
    return {
      start,
      frozen,
      thaw,
      undo,
      redo,
      peak,
      restored:
        JSON.stringify(t.noteClips) === JSON.stringify(original.noteClips),
      muted: backup.muted,
      edited: backup.audioClips[0].start,
      bytes: backup.audioClips[0].blob?.size,
      saved: copy.frozenMidi?.bpm,
    };
  });
  expect(result).toMatchObject({ start: true, frozen: false, thaw: true });
  expect(result).toMatchObject({
    undo: true,
    redo: true,
    restored: true,
    muted: true,
    edited: 0.25,
    saved: 120,
  });
  expect(result.bytes).toBeGreaterThan(100000);
  expect(result.peak).toBeGreaterThan(0.001);
  if (process.env.STUDIO_FREEZE_REPORT)
    await writeFile(
      process.env.STUDIO_FREEZE_REPORT,
      JSON.stringify(result, null, 2) + "\n",
    );
});

test("a frozen instrument plays through the existing mixer without a melodic voice", async ({
  page,
}) => {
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
  await page.evaluate(async () => {
    const { getStore, makeTrack } = await import("/src/store.ts");
    const t = makeTrack("bass", "Bend", "finger");
    t.noteClips = [
      {
        id: "line",
        start: 0,
        length: 4,
        notes: [0, 1, 2, 3].map((time) => ({
          note: "C3",
          time,
          duration: 0.72,
          velocity: 0.8,
        })),
      },
    ];
    const s = getStore();
    s.patchProject({ tracks: [t], bars: 1, bpm: 120, loopEnabled: false });
    s.set({ selectedTrackId: t.id });
  });
  const options = page.getByRole("button", { name: "Options for Bend" });
  await options.click();
  await page.getByRole("menuitem", { name: /^Freeze instrument/ }).click();
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          !!(await import("/src/store.ts")).getStore().state.project.tracks[0]
            .frozenMidi,
      ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { audio } = await import("/src/lib/audio/engine.ts");
        const { getStore } = await import("/src/store.ts");
        const track = getStore().state.project.tracks[0];
        return (
          audio
            .getVoiceSoundSelectorSnapshot()
            .find((t) => t.trackId === track.id)?.hasMelodicVoice === false &&
          Math.max(...audio.getMasterLevels().peakDb) > -65
        );
      }),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  await options.click();
  await page.getByRole("menuitem", { name: /^Thaw instrument/ }).click();
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await import("/src/store.ts")).getStore().state.project.tracks[0]
            .noteClips.length,
      ),
    )
    .toBe(1);
});
