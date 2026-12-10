import { expect, test } from "@playwright/test";

test("the track browser adds, renames, duplicates and reorders tracks with undo and shared media", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      restoreLastProjectOnLaunch: false, uiMode: "expert", tutorEnabled: false,
    }));
  });
  await page.goto("/studio");
  await page.getByRole("tab", { name: "Tracks", exact: true }).click();
  await page.getByRole("button", { name: "Add track" }).click();
  await page.getByRole("menuitem", { name: "Audio", exact: true }).click();

  await page.getByRole("button", { name: "Options for Audio", exact: true }).click();
  await page.getByRole("menuitem", { name: "Rename track" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename track" });
  await dialog.getByRole("textbox", { name: "Track name" }).fill("Vocal comp");
  await dialog.getByRole("button", { name: "Rename" }).click();

  await page.evaluate(async () => {
    const [{ getStore }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const store = getStore();
    store.addAudioClip(store.state.selectedTrackId, {
      id: "original-take", start: 0, durationSec: 0.25, blob: instrumentWave("vocal-take.wav", 0.25, [440]),
    });
  });
  await page.getByRole("button", { name: "Options for Vocal comp", exact: true }).click();
  await page.getByRole("menuitem", { name: "Duplicate track" }).click();
  await page.getByRole("button", { name: "Options for Vocal comp copy", exact: true }).click();
  await page.getByRole("menuitem", { name: "Move track up" }).click();

  await page.getByRole("button", { name: "Undo edit" }).click();
  await page.getByRole("button", { name: "Undo edit" }).click();
  await expect(page.getByRole("button", { name: "Options for Vocal comp copy", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Redo edit" }).click();
  await page.getByRole("button", { name: "Redo edit" }).click();
  await page.getByRole("button", { name: "Options for Vocal comp copy", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Export track WAV" }).click();
  expect((await download).suggestedFilename()).toBe("Vocal_comp_copy.wav");
  await page.getByRole("button", { name: "Add track" }).click();
  await page.getByRole("menuitem", { name: "Reference audio", exact: true }).click();

  const result = await page.evaluate(async () => {
    const [{ getStore }, { saveProject, loadProject }, { renderProject, renderStems }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"), import("/src/lib/audio/export.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const store = getStore();
    const referenceId = store.state.selectedTrackId;
    store.addAudioClip(referenceId, {
      id: "comparison", start: 0, durationSec: 0.25, blob: instrumentWave("reference.wav", 0.25, [880]),
    });
    store.patchTrack(referenceId, { solo: true });
    const { project } = store.state;
    const tracks = project.tracks.filter(({ name }) => name.startsWith("Vocal comp"));
    await saveProject(project);
    const loaded = await loadProject(project.id);
    const restoredTracks = loaded?.tracks.filter(({ name }) => name.startsWith("Vocal comp")) ?? [];
    const clips = restoredTracks.flatMap(({ audioClips }) => audioClips);
    const reference = loaded?.tracks.find((track) => track.id === referenceId);
    const options = { customStartBeat: 0, customEndBeat: 1 };
    const mixTracks = [...restoredTracks.map((track) => ({ ...track, muted: false, solo: false })), reference!];
    const wav = await renderProject({ ...loaded!, tracks: mixTracks }, "wav", undefined, options);
    const withoutReference = await renderProject({ ...loaded!, tracks: mixTracks.slice(0, -1) }, "wav", undefined, options);
    const stems = await renderStems({ ...loaded!, tracks: mixTracks }, options);
    const pcm = new Int16Array(await wav.blob.arrayBuffer(), 44);
    const comparison = new Int16Array(await withoutReference.blob.arrayBuffer(), 44);
    return {
      order: tracks.map(({ name }) => name),
      keys: clips.map(({ blobKey }) => blobKey),
      clipIds: clips.map(({ id }) => id),
      sourcesReady: clips.every(({ blob }) => (blob?.size ?? 0) > 44),
      audible: pcm.some((sample) => Math.abs(sample) > 50),
      referenceRestored: reference?.reference === true && !!reference.audioClips[0]?.blob,
      mixMatches: pcm.length === comparison.length && pcm.every((sample, index) => sample === comparison[index]),
      stems: stems.map(({ name }) => name),
    };
  });
  expect(result.order).toEqual(["Vocal comp copy", "Vocal comp"]);
  expect(result.clipIds).toHaveLength(2);
  expect(new Set(result.clipIds).size).toBe(2);
  expect(result.keys[0]).toBeTruthy();
  expect(result.keys[0]).toBe(result.keys[1]);
  expect(result.sourcesReady).toBe(true);
  expect(result.audible).toBe(true);
  expect(result.referenceRestored).toBe(true);
  expect(result.mixMatches).toBe(true);
  expect(result.stems).toEqual(result.order);
});
