import { test, expect } from "@playwright/test";

test("a cold Producer worker failure reports an error and a fresh scan can retry", async ({ page }) => {
  await page.goto("/studio?disableAudio=1");
  await page.route("**/producer.worker.ts*", (route) => route.abort(), { times: 1 });
  const result = await page.evaluate(async () => {
    const [{ defaultProject }, { measureSong }] = await Promise.all([
      import("/src/store.ts"),
      import("/src/lib/producer/render.ts"),
    ]);
    const original = defaultProject();
    const project = {
      ...original,
      bpm: 120,
      bars: 1,
      tracks: [{
        ...original.tracks.find((t) => t.kind === "piano")!,
        presetId: "keys.electric",
        muted: false,
        audioClips: [],
        noteClips: [{
          id: "tone", name: "Tone", start: 0, length: 4,
          notes: [{ note: "D4", time: 0, duration: 1, velocity: 0.8 }],
        }],
      }],
    };
    const scan = () => measureSong(project, false, AbortSignal.timeout(10000), () => {});
    const error = await scan().then(() => "", (e) => e.message);
    const retry = await scan();
    return { error, peak: retry.master.truePeakDbtp };
  });
  expect(result.error).toContain("Local analysis worker failed.");
  expect(result.peak).not.toBeNull();
});

test("Producer's incremental meter follows an uninterrupted render through an odd-tempo boundary", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/studio?disableAudio=1");
  const result = await page.evaluate(async () => {
    const [
      { defaultProject },
      { measureSong },
      { instrumentWave },
      { renderProjectPcm },
      { MasteringAnalyzer },
    ] = await Promise.all([
      import("/src/store.ts"),
      import("/src/lib/producer/render.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
      import("/src/lib/audio/export.ts"),
      import("/src/lib/audio/masteringAnalysis.ts"),
    ]);
    const original = defaultProject();
    const project = {
      ...original,
      bpm: 117,
      bars: 7,
      mixerBuses: [],
      tracks: [
        {
          ...original.tracks.find((t) => t.kind === "vocals")!,
          volume: 0.6,
          pan: 0,
          muted: false,
          solo: false,
          noteClips: [],
          fxRack: {},
          sends: {},
          sound: {},
          fx: { reverb: 0, delay: 0, filter: 1 },
          audioClips: [
            {
              id: "wave",
              blobKey: "wave",
              start: 0,
              durationSec: 15,
              blob: instrumentWave("tone.wav", 15, [440], 5000),
            },
          ],
        },
      ],
    };
    const progress: string[] = [];
    const report = await measureSong(project, false, new AbortController().signal, (s) => progress.push(s));
    const full = await renderProjectPcm(project, { tailSeconds: 0 });
    const { buffer, startFrame } = full;
    const length = Math.round(((project.bars * 240) / project.bpm) * buffer.sampleRate);
    const meter = new MasteringAnalyzer(buffer.sampleRate, buffer.numberOfChannels, length);
    meter.add(
      Array.from({ length: buffer.numberOfChannels }, (_, i) =>
        buffer.getChannelData(i).subarray(startFrame, startFrame + length),
      ),
    );
    // An attack before the ordinary six-second history can still sound
    // after a boundary. The scanner must restore it, then trim that history.
    const held = {
      ...project,
      tracks: [
        {
          ...original.tracks.find((t) => t.kind === "piano")!,
          volume: 0.7,
          muted: false,
          solo: false,
          presetId: "keys.electric",
          audioClips: [],
          noteClips: [
            {
              id: "sustained",
              name: "Sustained",
              start: 0,
              length: 28,
              notes: [{ note: "D4", time: 0, duration: 27, velocity: 0.8 }],
            },
          ],
        },
      ],
    };
    const last = await renderProjectPcm(held, {
      customStartBeat: 20,
      customEndBeat: 28,
      tailSeconds: 0,
      analysisWindow: true,
    });
    const latePeak = last.buffer
      .getChannelData(0)
      .subarray(last.startFrame)
      .reduce((peak, x) => Math.max(peak, Math.abs(x)), 0);
    return { report, full: meter.finish(), progress, latePeak, warmup: last.startFrame / last.buffer.sampleRate };
  });
  expect(result.report.channels).toBe(0);
  expect(result.report.passages.map((p) => [p.start, p.end])).toEqual([
    [0, 20],
    [20, 28],
  ]);
  expect(result.progress.length).toBe(2);
  expect(result.warmup).toBeGreaterThan(6);
  expect(result.latePeak).toBeGreaterThan(0.0001);
  expect(result.report.master.durationSeconds).toBe(result.full.durationSeconds);
  expect(result.report.master.integratedLufs).toBeCloseTo(result.full.integratedLufs!, 2);
  expect(result.report.master.truePeakDbtp).toBeCloseTo(result.full.truePeakDbtp!, 2);
  for (const p of result.report.passages) expect(p.lufs).toBeCloseTo(result.full.integratedLufs!, 1);
});

test("Producer scans through silence, isolates late mix evidence and safely reviews a fix", async ({
  page,
}) => {
  test.setTimeout(80000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({ uiMode: "expert", autosaveEnabled: false, tutorEnabled: false }),
    );
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/studio?disableAudio=1");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Ninja Producer", exact: true }).click();
  const panel = page.getByTestId("ninja-producer");
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const song = panel.getByTestId("producer-song");
  const review = panel.getByTestId("producer-review");
  await button("Mix & audio").click();
  await page.evaluate(async () => {
    const [{ getStore }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const p = getStore().state.project;
    const voice = p.tracks.find((t) => t.kind === "vocals")!;
    const tracks = [
      {
        ...voice,
        noteClips: [],
        muted: false,
        pan: -0.85,
        fxRack: {},
        sends: {},
        audioClips: [
          {
            id: "late",
            blobKey: "late",
            start: 24.2,
            durationSec: 1.5,
            blob: instrumentWave("late.wav", 1.5, [440], 5000),
          },
        ],
      },
    ];
    getStore().patchProject({ tracks, bars: 100, bpm: 120 });
  });
  await button("Analyze entire song").click();
  await expect(panel.getByRole("status")).toContainText("of 17");
  await button("Cancel").click();
  await expect(song).toHaveCount(0);
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    getStore().patchProject({ bars: 7 });
  });
  await button("Analyze entire song").click();
  await expect(song).toBeVisible({ timeout: 40000 });
  await expect(song).toContainText("Entire song · 14.0 s");
  await expect(song).toContainText("1 of 2 passages flagged");
  await expect(song).toContainText("balance");
  await expect(song).toContainText("Bar 7");
  await expect(song.getByRole("slider", { name: "Song passage" })).toBeVisible();
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect(await song.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await button("Previous").click();
  await expect(song).toContainText("Silent passage");
  await button("Next flagged passage").click();
  await button("Inspect passage").click();
  await expect(panel.getByTestId("producer-measurement")).toContainText("dBTP", { timeout: 30000 });
  await expect(panel.getByLabel("Start bar")).toHaveValue("7");
  await panel
    .locator("article")
    .filter({ hasText: "Uneven stereo balance" })
    .getByRole("button", { name: "Review this change" })
    .click();
  await expect(review.getByLabel("Preview from bar")).toHaveValue("7");
  await expect(button("Accept changes")).toBeDisabled();
  await review.getByRole("checkbox").check();
  await button("Accept changes").click();
  await expect(song).toHaveCount(0);
  await button("Revert last change").click();
  expect(
    await page.evaluate(async () => (await import("/src/store.ts")).getStore().state.project.tracks[0]?.pan),
  ).toBe(-0.85);
  expect(errors).toEqual([]);
});
