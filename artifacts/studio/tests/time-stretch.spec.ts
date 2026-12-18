import { test, expect } from "@playwright/test";
import { timeStretch } from "../src/lib/audio/timeStretch";

test("linked WSOLA keeps pitch, silence and side polarity at native rates", () => {
  const results = [];
  for (const rate of [44100, 48000]) {
    const ch = Float32Array.from(
      { length: rate },
      (_, i) => 0.4 * Math.sin((2 * Math.PI * 220 * i) / rate),
    );
    const clicks = Float32Array.from({ length: rate * 2 }, (_, i) =>
      i % (rate / 4) < 360
        ? Math.exp(-(i % (rate / 4)) / 120) *
          Math.sin((2 * Math.PI * 1000 * i) / rate)
        : 0,
    );
    const stereo = [ch, ch.map((v) => -v)];
    const bypass = timeStretch(stereo, rate, rate);
    expect(bypass[0] !== ch && bypass[0].every((v, i) => v === ch[i])).toBe(
      true,
    );
    for (const ratio of [0.5, 0.8, 1.25, 2]) {
      const [left, right] = timeStretch(stereo, rate, Math.round(rate * ratio));
      expect(left.length).toBe(Math.round(rate * ratio));
      expect(left.every((v, i) => Math.abs(v + right[i]) < 1e-6)).toBe(true);
      const hz =
        left.reduce((n, v, i) => n + Number(v > 0 && left[i - 1] <= 0), 0) /
        ratio;
      const rms = Math.sqrt(left.reduce((n, v) => n + v * v, 0) / left.length);
      const [hits] = timeStretch([clicks], rate, rate * ratio * 2);
      const errors = [];
      let gap = 0;
      for (let i = 0; i < hits.length; i++)
        if (Math.abs(hits[i]) > 0.12) {
          if (i >= gap)
            errors.push(
              Math.abs((1000 * i) / rate - 250 * ratio * errors.length),
            );
          gap = i + rate / 15;
        }
      expect(errors).toHaveLength(8);
      expect(Math.max(...errors)).toBeLessThan(1.1);
      expect(left[0]).toBe(ch[0]);
      expect(left.at(-1)).toBe(ch.at(-1));
      results.push({
        rate,
        ratio,
        hz,
        rms,
        attackErrorMs: Math.max(...errors),
      });
      expect(Math.abs(hz - 220)).toBeLessThanOrEqual(2);
      expect(rms).toBeGreaterThan(0.26);
    }
  }
  expect(
    timeStretch([new Float32Array(16000)], 16000, 23001)[0].every(
      (v) => v === 0,
    ),
  ).toBe(true);
  expect(() => timeStretch([new Float32Array(48000)], 48000, 96001)).toThrow();
  console.log("Stretch signals", JSON.stringify(results));
});

test("stretched preview of reversed trim is undoable, saved, portable and rendered at pitch", async ({
  page,
}, info) => {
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
  await page.evaluate(async () => {
    const { getStore, makeTrack } = await import("/src/store.ts");
    const { audioBufferToWavBlob } =
      await import("/src/lib/audio/sampleEdits.ts");
    const { stretchRegion } = await import("/src/lib/audio/stretchJob.ts");
    const s = getStore(),
      p = s.state.project,
      t = makeTrack("vocals", "Bass", "clean");
    const rate = 48000;
    const input = new AudioBuffer({
      sampleRate: rate,
      length: 3 * rate,
      numberOfChannels: 1,
    });
    for (let i = 0; i < rate * 3; i++) {
      const f = i < rate ? 220 : 660;
      input.getChannelData(0)[i] =
        0.25 * Math.sin((2 * Math.PI * f * i) / rate);
    }
    const clip = {
      id: "reverse",
      start: 0,
      durationSec: 1,
      sourceDurationSec: 3,
      offsetSec: 2,
      reversed: true,
      blob: audioBufferToWavBlob(input),
      blobKey: p.id + ":reverse",
    };
    const abort = new AbortController();
    abort.abort();
    if (
      !(await stretchRegion(clip, 1.5, abort.signal).then(
        () => false,
        (e) => e.name === "AbortError",
      ))
    )
      throw Error("job was not canceled");
    t.audioClips = [clip];
    s.set({
      project: {
        ...p,
        bpm: 120,
        bars: 1,
        loopEnabled: false,
        tracks: [t],
        modulationSources: [],
        modulationRoutings: [],
      },
      selectedTrackId: t.id,
    });
  });
  await page.getByTestId("audio-clip").first().press("Shift+F10");
  await page.getByRole("menuitem", { name: /Time stretch/ }).click();
  const field = page.getByLabel("Target beats");
  await field.fill("6");
  await expect(
    page.getByRole("button", { name: "Render preview" }),
  ).toBeDisabled();
  await field.fill("3");
  await page.getByRole("button", { name: "Render preview" }).click();
  await expect(page.getByLabel("Stretched preview")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  await page
    .getByRole("dialog")
    .screenshot({ path: info.outputPath("stretch.png") });
  await page.getByRole("button", { name: "Add muted take" }).click();
  const result = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { saveProject, loadProject, projectToJson, parseProjectJson } =
      await import("/src/lib/storage/db.ts");
    const { renderProjectPcm } = await import("/src/lib/audio/export.ts");
    const s = getStore();
    const p = s.state.project,
      source = p.tracks[0].audioClips[0];
    const muted = p.tracks[1].muted;
    s.replayTrackHistory("undo");
    const restored =
      s.state.project.tracks.length === 1 &&
      s.state.project.tracks[0].audioClips[0].blob === source.blob;
    s.replayTrackHistory("redo");
    await saveProject(s.state.project);
    const song = parseProjectJson(
      await projectToJson((await loadProject(p.id))!, "project-compact"),
    );
    const [dry, take] = song.tracks;
    const clip = take.audioClips[0];
    dry.muted = true;
    take.muted = false;
    const { buffer, startFrame } = await renderProjectPcm(song, {
      tailSeconds: 0,
    });
    const rate = buffer.sampleRate;
    const data = buffer
      .getChannelData(0)
      .slice(
        startFrame + Math.round(0.25 * rate),
        startFrame + Math.round(1.25 * rate),
      );
    const hz = data.reduce(
      (count, v, i) => count + Number(v > 0 && data[i - 1] <= 0),
      0,
    );
    return {
      hz,
      muted,
      restored,
      seconds: clip.durationSec,
      dry: dry.audioClips[0].blob?.size,
      wet: clip.blob?.size,
    };
  });
  expect(result).toMatchObject({
    muted: true,
    restored: true,
    seconds: 1.5,
    dry: 288044,
    wet: 144044,
  });
  expect(Math.abs(result.hz - 220)).toBeLessThanOrEqual(2);
});
