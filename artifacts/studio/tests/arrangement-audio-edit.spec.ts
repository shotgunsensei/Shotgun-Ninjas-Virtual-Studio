import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function openArrangement(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("spinbutton", { name: "BPM — project tempo" }).first().waitFor();
}

test("splitting at the timeline playhead preserves source media, undo and WAV playback", async ({ page }) => {
  await openArrangement(page);
  await page.evaluate(async () => {
    const [{ getStore, makeTrack }, { instrumentWave }, { DEFAULT_MASTER_BUS }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
      import("/src/lib/audio/master-defaults.ts"),
    ]);
    const store = getStore();
    const track = makeTrack("vocals", "Take", "clean");
    const sample = instrumentWave("original.wav", 2);
    const raw = await sample.arrayBuffer();
    const pcm = new DataView(raw, 44);
    for (let i = 0; i < 48_000; i++) {
      pcm.setInt16((48_000 + i) * 2, Math.round(10_000 * Math.sin(i * 2 * Math.PI * 660 / 48_000)), true);
    }
    track.volume = 1;
    track.fx = { reverb: 0, delay: 0, filter: 1 };
    track.audioClips = [{
      id: "take", start: 1, durationSec: 1.5, offsetSec: 0.25, sourceDurationSec: 2,
      blob: new Blob([raw], { type: "audio/wav" }),
      blobKey: `${store.state.project.id}:${track.id}:take`,
    }];
    store.patchProject({
      tracks: [track], bars: 2, bpm: 120, loopEnabled: false, masterVolume: 0.85,
      masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false },
    });
  });

  const ruler = page.getByRole("slider", { name: "Timeline playhead" });
  const originalClip = page.getByTestId("audio-clip");
  await expect(originalClip).toHaveCount(1);
  await ruler.press("Home");
  await originalClip.getByRole("button", { name: "Clip actions" }).click();
  await page.getByRole("menuitem", { name: "Split at playhead" }).click();
  await expect(originalClip).toHaveCount(1);

  // Start the pixel-specific 150% edit at 100% regardless of the auto-fit scale.
  await page.getByRole("button", { name: "Reset timeline zoom" }).click();
  await page.getByRole("button", { name: "Zoom timeline in" }).click();
  await expect(page.getByRole("button", { name: "Reset timeline zoom" })).toHaveText("150%");
  await page.getByRole("combobox", { name: "Timeline ruler units" }).selectOption("time");
  await expect(page.getByTestId("timeline-ruler-labels").getByText("0:02", { exact: true })).toBeVisible();
  // Set the exact split at the zoomed scale, then move and restore it by keyboard.
  await ruler.click({ position: { x: 120, y: 12 } });
  await expect(ruler).toHaveAttribute("aria-valuenow", "2.5");
  await ruler.press("ArrowRight");
  await expect(ruler).toHaveAttribute("aria-valuenow", "2.75");
  await ruler.press("ArrowLeft");
  await originalClip.getByRole("button", { name: "Clip actions" }).click();
  await page.getByRole("menuitem", { name: "Split at playhead" }).click();
  await expect(originalClip).toHaveCount(2);

  const result = await page.evaluate(async () => {
    const [{ getStore }, { loadProject, saveProject }, { renderProject }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"), import("/src/lib/audio/export.ts"),
    ]);
    const store = getStore();
    const edited = store.state.project;
    const track = edited.tracks[0];
    const [left, right] = track.audioClips;
    const sharedSource = !!left.blob && left.blob === right.blob && left.blobKey === right.blobKey;
    const undo = store.replayTrackHistory("undo");
    const whole = store.state.project.tracks[0].audioClips[0];
    const undoRestoredOriginal = store.state.project.tracks[0].audioClips.length === 1 &&
      whole?.blob === left.blob && whole?.durationSec === 1.5;
    const redo = store.replayTrackHistory("redo");
    const redoRestoredSplit = store.state.project.tracks[0].audioClips[1]?.id === right.id;

    const withOrientation = (reversed: boolean) => ({
      ...edited, tracks: [{ ...track, audioClips: [left, right].map((clip) => ({ ...clip, reversed })) }],
    });
    const reversedProject = withOrientation(true);
    await saveProject(reversedProject);
    const reloaded = await loadProject(reversedProject.id);
    if (!reloaded) throw new Error("Missing saved split project");
    const [reloadedLeft, reloadedRight] = reloaded.tracks[0].audioClips;
    const reloadedSharedSource = !!reloadedLeft.blob && reloadedLeft.blob === reloadedRight.blob &&
      reloadedLeft.blobKey === reloadedRight.blobKey && reloadedLeft.reversed && reloadedRight.reversed &&
      reloadedRight.offsetSec === 1;

    const measure = async (project: typeof edited) => {
      const wav = await renderProject(project, "wav");
      return { pcm: new Int16Array(await wav.blob.arrayBuffer(), 44), warnings: wav.warnings };
    };
    const frequency = (pcm: Int16Array, start: number, end: number) => {
      let crossings = 0;
      for (let frame = Math.round(start * 44_100) + 1; frame < Math.round(end * 44_100); frame++) {
        if (pcm[(frame - 1) * 2] <= 0 && pcm[frame * 2] > 0) crossings++;
      }
      return crossings / (end - start);
    };
    const orientationResults = [];
    for (const reversed of [false, true]) {
      const unsplit = { ...edited, tracks: [{ ...track, audioClips: [{ ...whole, reversed }] }] };
      const expected = await measure(unsplit);
      const actual = await measure(reversed ? reloaded : withOrientation(false));
      let squares = 0;
      for (let i = 0; i < actual.pcm.length; i++) squares += ((actual.pcm[i] - expected.pcm[i]) / 32768) ** 2;
      orientationResults.push({
        expectedLength: expected.pcm.length, actualLength: actual.pcm.length,
        rmsError: Math.sqrt(squares / actual.pcm.length),
        first: frequency(actual.pcm, 0.7, 0.95),
        second: frequency(actual.pcm, 1.45, 1.7),
        warnings: actual.warnings,
      });
    }
    return {
      sharedSource, undo, undoRestoredOriginal, redo, redoRestoredSplit, reloadedSharedSource,
      left: { start: left.start, duration: left.durationSec, offset: left.offsetSec },
      right: { start: right.start, duration: right.durationSec, offset: right.offsetSec },
      orientationResults,
    };
  });
  expect(result).toMatchObject({
    sharedSource: true, undo: true, undoRestoredOriginal: true, redo: true, redoRestoredSplit: true,
    reloadedSharedSource: true,
    left: { start: 1, duration: 0.75, offset: 0.25 },
    right: { start: 2.5, duration: 0.75, offset: 1 },
  });
  for (const { actualLength, expectedLength, rmsError, warnings } of result.orientationResults) {
    expect(actualLength).toBe(expectedLength);
    expect(rmsError).toBeLessThan(0.003);
    expect(warnings.join(" ")).not.toContain("renders forward");
  }
  const [forward, reversed] = result.orientationResults;
  expect(forward.first).toBeCloseTo(220, -1);
  expect(forward.second).toBeCloseTo(660, -1);
  expect(reversed.first).toBeCloseTo(660, -1);
  expect(reversed.second).toBeCloseTo(220, -1);
});

test("live split clips share a decode and retired playback receives no late buffer", async ({ page }) => {
  await openArrangement(page);
  const result = await page.evaluate(async () => {
    const [{ audio }, { studioAudioContext }, { makeTrack }, { instrumentWave }] = await Promise.all([
      import("/src/lib/audio/engine.ts"), import("/src/lib/audio/toneContext.ts"),
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    if (!studioAudioContext) throw new Error("Native audio context unavailable");
    const track = makeTrack("vocals", "Shared recording", "clean");
    audio.ensureTrack(track, { mode: "tone", reason: "shared-clip-test" });
    const blob = instrumentWave("main.wav", 0.8);
    const blockedBlob = instrumentWave("retired.wav", 0.8);
    const originalDecode = studioAudioContext.decodeAudioData;
    let signalDecode!: () => void;
    let resumeDecode!: () => void;
    const startedDecode = new Promise<void>((resolve) => { signalDecode = resolve; });
    const pendingDecode = new Promise<void>((resolve) => { resumeDecode = resolve; });
    let hold = false;
    let decodes = 0;
    studioAudioContext.decodeAudioData = async (bytes) => {
      decodes++;
      if (hold) {
        signalDecode();
        await pendingDecode;
      }
      return originalDecode.call(studioAudioContext, bytes);
    };
    const schedule = (id: string, source: Blob, start: number, offsetSec: number, reversed = false) => {
      const item = audio.scheduleAudioClip(track, { id, blob: source, start, offsetSec, durationSec: 0.4, reversed });
      if (!item) throw new Error("Audio clip did not schedule");
      return item;
    };
    try {
      const first = schedule("left", blob, 0, 0);
      const second = schedule("right", blob, 1, 0.4);
      const reverse = schedule("reverse", blob, 2, 0, true);
      await Promise.all([first.ready, second.ready, reverse.ready]);
      const firstBuffer = first.player.buffer.get();
      const secondBuffer = second.player.buffer.get();
      const reverseBuffer = reverse.player.buffer.get();
      const initialDecodes = decodes;
      const shared = !!firstBuffer && firstBuffer === secondBuffer && first.player !== second.player;
      const distinctReverse = firstBuffer !== reverseBuffer &&
        reverseBuffer?.getChannelData(0)[0] === firstBuffer?.getChannelData(0).at(-1);
      audio.disposeScheduledAudioPlayers([first.player, second.player, reverse.player]);

      hold = true;
      const retired = schedule("retired", blockedBlob, 0, 0);
      await startedDecode;
      audio.disposeScheduledAudioPlayers([retired.player]);
      hold = false;
      resumeDecode();
      await retired.ready;
      const noLateBuffer = !retired.player.loaded;

      const replacement = schedule("replacement", blockedBlob, 0, 0);
      await replacement.ready;
      const replacementLoaded = replacement.player.loaded;
      audio.disposeScheduledAudioPlayers([replacement.player]);
      return { initialDecodes, shared, distinctReverse, noLateBuffer, replacementLoaded, decodes };
    } finally {
      resumeDecode();
      studioAudioContext.decodeAudioData = originalDecode;
      audio.removeTrack(track.id);
    }
  });
  expect(result).toEqual({
    initialDecodes: 1, shared: true, distinctReverse: true, noLateBuffer: true,
    replacementLoaded: true, decodes: 3,
  });
});
