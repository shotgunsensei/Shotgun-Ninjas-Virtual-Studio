import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("vocal tuning renders real PCM and preserves both takes through undo and save", async ({ page }) => {
  test.setTimeout(45_000);
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false, autosaveEnabled: false }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("spinbutton", { name: "BPM — project tempo" }).first().waitFor();
  await page.evaluate(async () => {
    const [{ getStore, makeTrack }, { sampleRecording }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/sample-recording.ts"),
    ]);
    const studio = getStore();
    const vocals = makeTrack("vocals", "Vocal test", "clean");
    const take = {
      id: "test-vocal-take", name: "Detuned vocal fixture", blob: sampleRecording(48000, 1.2, 429),
      start: 2, durationSec: 1, offsetSec: 0.1, sourceDurationSec: 1.2,
      blobKey: `${studio.state.project.id}:${vocals.id}:test-vocal-take`,
      recording: { inputSampleRate: 48000, inputChannels: 1, mimeType: "audio/wav" },
    };
    studio.patchProject({ tracks: [{
      ...vocals,
      fxRack: { ...vocals.fxRack, eq: { enabled: false, amount: 0.5, preset: "custom" } },
      audioClips: [take],
    }] });
    studio.set({ selectedTrackId: vocals.id, selectedClipId: take.id });
  });
  await page.getByRole("combobox", { name: "Vocal mix preset" }).selectOption("Podcast");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Podcast vocal mix applied" })).toBeVisible();
  await page.getByText("Vocal pitch", { exact: true }).click();
  await page.getByRole("button", { name: "Analyze pitch", exact: true }).click();
  await expect(page.getByTestId("vocal-pitch-analysis")).toHaveText(/Median pitch A4 \(-4\d cents\).*100% voiced/);
  await page.getByLabel("Correction mode", { exact: true }).selectOption("hard");
  await page.getByRole("button", { name: "Render preview", exact: true }).click();
  await expect(page.getByLabel("Corrected take preview", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add muted take track", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Take added on a muted track" })).toBeVisible();

  const evidence = await page.evaluate(async () => {
    const [{ getStore }, { loadProject, saveProject }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"),
    ]);
    const studio = getStore();
    const original = studio.state.project.tracks[0].audioClips[0];
    const undo = studio.replayTrackHistory("undo");
    const keptSource = studio.state.project.tracks.length === 1 && studio.state.project.tracks[0].audioClips[0] === original;
    const redo = studio.replayTrackHistory("redo");
    await saveProject(studio.state.project);
    const reloaded = await loadProject(studio.state.project.id);
    if (!reloaded) throw new Error("Project reload failed");
    const [source, rendered] = reloaded.tracks.map((track) => track.audioClips[0]);
    async function inspect(blob: Blob) {
      const wav = new DataView(await blob.arrayBuffer());
      const format = wav.getUint16(20, true);
      const rate = wav.getUint32(24, true);
      const channels = wav.getUint16(22, true);
      const frameCount = (wav.byteLength - 44) / (channels * 2);
      const crossings: number[] = [];
      for (let frame = Math.round(rate * 0.3); frame < rate; frame++) {
        if (wav.getInt16(44 + (frame - 1) * channels * 2, true) <= 0 && wav.getInt16(44 + frame * channels * 2, true) > 0) {
          crossings.push(frame);
        }
      }
      return { format, channels, seconds: frameCount / rate, pitch: (crossings.length - 1) * rate / (crossings.at(-1)! - crossings[0]) };
    }
    return {
      undo, keptSource, redo, newMuted: reloaded.tracks[1].muted, differentKeys: source.blobKey !== rendered.blobKey,
      compressor: reloaded.tracks[1].fxRack?.compressor,
      eqEnabled: reloaded.tracks[1].fxRack?.eq?.enabled, eq: reloaded.tracks[1].eq,
      preservedTiming: source.start === rendered.start && source.offsetSec === rendered.offsetSec && source.durationSec === rendered.durationSec,
      dry: await inspect(source.blob!), wet: await inspect(rendered.blob!),
    };
  });
  expect(evidence).toMatchObject({ undo: true, keptSource: true, redo: true, newMuted: true, differentKeys: true, preservedTiming: true });
  expect(evidence.compressor).toMatchObject({ enabled: true, amount: 0.67 });
  expect(evidence.eqEnabled).toBe(true);
  expect(evidence.eq).toMatchObject({ hpfOn: true, hpfHz: 95, mid: 1.5 });
  expect(evidence.dry).toMatchObject({ channels: 1, format: 1 });
  expect(evidence.wet).toMatchObject({ channels: 1, format: 1 });
  expect(evidence.dry.seconds).toBeCloseTo(1.2, 3);
  expect(evidence.wet.seconds).toBeCloseTo(evidence.dry.seconds, 3);
  expect(evidence.dry.pitch).toBeCloseTo(429, 0);
  expect(evidence.wet.pitch).toBeCloseTo(440, 0);

  const mode = page.getByRole("combobox", { name: "Vocal take mode" });
  const render = page.getByRole("button", { name: "Render preview", exact: true });
  const add = page.getByRole("button", { name: "Add muted take track", exact: true });
  await mode.selectOption("harmony");
  await page.getByRole("combobox", { name: "Harmony interval" }).selectOption("-12");
  await render.click();
  await expect(page.getByLabel("Harmony take preview", { exact: true })).toBeVisible();
  await add.click();
  await expect(page.getByRole("status").filter({ hasText: "Take added on a muted track" })).toBeVisible();

  await mode.selectOption("double");
  await page.getByRole("slider", { name: "Double delay" }).press("End");
  await page.getByRole("slider", { name: "Double detune" }).press("End");
  await expect(page.getByRole("slider", { name: "Double delay" })).toHaveValue("60");
  await expect(page.getByRole("slider", { name: "Double detune" })).toHaveValue("25");
  await render.click();
  await expect(page.getByLabel("Double take preview", { exact: true })).toBeVisible();
  await add.click();
  await expect(page.getByRole("status").filter({ hasText: "Take added on a muted track" })).toBeVisible();

  const layers = await page.evaluate(async () => {
    const [{ getStore }, { loadProject, saveProject }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"),
    ]);
    const project = getStore().state.project;
    await saveProject(project);
    const tracks = (await loadProject(project.id))!.tracks;
    const source = tracks[0].audioClips[0];
    async function probe(label: string) {
      const track = tracks.find(({ name }) => name.endsWith(label))!;
      const clip = track.audioClips[0];
      const wave = new DataView(await clip.blob!.arrayBuffer());
      const sampleRate = wave.getUint32(24, true);
      const pcm = new Int16Array(wave.buffer, 44);
      const crossings: number[] = [];
      for (let frame = Math.round(sampleRate * 0.25); frame < sampleRate; frame++) {
        if (pcm[frame - 1] <= 0 && pcm[frame] > 0) crossings.push(frame);
      }
      return {
        muted: track.muted, distinctBlob: clip.blobKey !== source.blobKey,
        alignedToSource: clip.start === source.start && clip.offsetSec === source.offsetSec,
        seconds: pcm.length / sampleRate,
        onset: pcm.findIndex((sample) => sample !== 0) / sampleRate,
        pitch: (crossings.length - 1) * sampleRate / (crossings.at(-1)! - crossings[0]),
      };
    }
    return { harmony: await probe("Harmony -12"), double: await probe("Double") };
  });
  for (const layer of [layers.harmony, layers.double]) {
    expect(layer).toMatchObject({ muted: true, distinctBlob: true, alignedToSource: true });
    expect(layer.seconds).toBeCloseTo(1.2, 3);
  }
  expect(layers.harmony.pitch).toBeCloseTo(214.5, 0);
  expect(layers.double.onset).toBeGreaterThanOrEqual(0.06);
  expect(layers.double.onset).toBeLessThan(0.064);
  expect(layers.double.pitch).toBeCloseTo(429 * 2 ** (25 / 1200), 0);
});
