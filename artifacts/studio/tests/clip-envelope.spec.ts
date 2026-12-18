import { test, expect } from "@playwright/test";

test("clip automation agrees across the live player, partial bounce and compact recovery", async ({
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
    const { ClipPlayer } = await import("/src/lib/audio/clipPlayer.ts");
    const { renderProjectPcm } = await import("/src/lib/audio/export.ts");
    const { projectToJson, parseProjectJson, saveProject, loadProject } =
      await import("/src/lib/storage/db.ts");
    const { encodeWav } = await import("/src/lib/export/wav.ts");
    const store = getStore();
    const p = store.state.project;
    const t = makeTrack("vocals", "Signal", "clean");
    t.fx = { reverb: 0, delay: 0, filter: 1 };
    const rate = 44100;
    const pcm = new AudioBuffer({
      length: rate * 2,
      sampleRate: rate,
      numberOfChannels: 1,
    });
    for (let i = 0; i < pcm.length; i++)
      pcm.getChannelData(0)[i] =
        0.12 * Math.sin((2 * Math.PI * 440 * i) / rate);
    const { blob } = await encodeWav(pcm, 0);
    const clip = {
      id: "test-tone",
      start: 0,
      durationSec: 2,
      sourceDurationSec: 2,
      blob,
      blobKey: p.id + ":signal",
      envelope: {
        gainDb: -6.020599913,
        inSec: 0.5,
        outSec: 0.5,
        skipSec: 0,
        spanSec: 2,
      },
    };
    t.audioClips = [clip];
    const project = {
      ...p,
      name: "Fader test",
      tracks: [t],
      bpm: 120,
      bars: 1,
      loopEnabled: false,
      modulationSources: [],
      modulationRoutings: [],
    };
    await saveProject(project);
    const restored = parseProjectJson(
      await projectToJson((await loadProject(p.id))!, "project-compact"),
    );
    const audio = restored.tracks[0].audioClips[0];
    const trial = async (offset: number) => {
      const offline = new OfflineAudioContext(1, rate * 2, rate);
      const voice = new ClipPlayer(offline.destination, audio);
      voice.buffer.set(pcm);
      voice.start(0, offset, 2 - offset);
      const channel = (await offline.startRendering()).getChannelData(0);
      voice.dispose();
      let err = 0;
      for (let i = 0; i < channel.length; i++) {
        const time = i / rate + offset;
        const expected =
          0.06 *
          Math.sin(2 * Math.PI * 440 * time) *
          Math.max(0, Math.min(1, time / 0.5, (2 - time) / 0.5));
        err = Math.max(err, Math.abs(channel[i] - expected));
      }
      return err;
    };
    const full = await trial(0),
      seek = await trial(0.25);
    const wet = await renderProjectPcm(restored, { tailSeconds: 0 });
    const range = await renderProjectPcm(restored, {
      customStartBeat: 0.5,
      customEndBeat: 3.5,
      tailSeconds: 0,
    });
    const dry = await renderProjectPcm(
      {
        ...restored,
        tracks: [
          {
            ...restored.tracks[0],
            audioClips: [{ ...audio, envelope: undefined }],
          },
        ],
      },
      { tailSeconds: 0 },
    );
    function rms(out: typeof wet, at: number) {
      const ch = out.buffer.getChannelData(0);
      const first = out.startFrame + Math.round(at * out.buffer.sampleRate);
      let sum = 0;
      for (let i = 0; i < 441; i++) sum += ch[first + i] ** 2;
      return Math.sqrt(sum / 441);
    }
    const ratio = (at: number) => rms(wet, at) / rms(dry, at);
    store.set({ project: restored });
    const ok = store.splitAudioClip(restored.tracks[0].id, audio.id, 0.5);
    const cuts = store.state.project.tracks[0].audioClips;
    const split = await renderProjectPcm(store.state.project, {
      tailSeconds: 0,
    });
    const same = cuts[0].blob === cuts[1].blob;
    const skip = cuts[1].envelope?.skipSec;
    store.replayTrackHistory("undo");
    return {
      ok,
      same,
      skip,
      full,
      seek,
      ratios: [ratio(0.245), ratio(0.995), ratio(1.745)],
      range: rms(range, 0.745) / rms(wet, 0.995),
      split: rms(split, 0.395) / rms(wet, 0.395),
    };
  });
  expect(result.ok && result.same).toBe(true);
  expect(result.skip).toBe(0.25);
  expect(result.full).toBeLessThan(0.00005);
  expect(result.seek).toBeLessThan(0.00005);
  expect(result.range).toBeCloseTo(1, 1);
  expect(result.split).toBeCloseTo(1, 1);
  [0.25, 0.5, 0.25].forEach((amp, i) =>
    expect(result.ratios[i]).toBeCloseTo(amp, 1),
  );
  const clip = page.getByTestId("audio-clip").first();
  await clip.press("Shift+F10");
  await page.getByRole("menuitem", { name: /Gain and fades/ }).click();
  await page.getByLabel("Gain (dB)").fill("-3");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("overlap edits make a complementary crossfade, preserve dry stems and undo both sides", async ({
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
    const { encodeWav } = await import("/src/lib/export/wav.ts");
    const store = getStore(),
      p = store.state.project;
    const t = makeTrack("vocals", "Pair", "clean");
    const pcm = new AudioBuffer({
      length: 44100,
      sampleRate: 44100,
      numberOfChannels: 1,
    });
    for (let i = 0; i < pcm.length; i++)
      pcm.getChannelData(0)[i] =
        0.08 * Math.sin((2 * Math.PI * 400 * i) / 44100);
    const { blob } = await encodeWav(pcm, 0);
    t.audioClips = [0, 1.5].map((start, i) => ({
      id: "pair-" + i,
      name: "Audio " + i,
      start,
      durationSec: 1,
      sourceDurationSec: 1,
      blob,
      blobKey: p.id + ":pair",
    }));
    store.set({
      project: {
        ...p,
        tracks: [t],
        bpm: 120,
        bars: 1,
        loopEnabled: false,
        modulationSources: [],
        modulationRoutings: [],
      },
    });
  });
  await page.getByTestId("audio-clip").first().press("Shift+F10");
  await page.getByRole("menuitem", { name: /Gain and fades/ }).click();
  await page.getByLabel(/Crossfade next clip/).check();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  const result = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { renderStemForTrack } = await import("/src/lib/audio/export.ts");
    const { projectToJson, parseProjectJson } =
      await import("/src/lib/storage/db.ts");
    const { amplitude } = await import("/src/lib/audio/clipEnvelope.ts");
    const store = getStore();
    const p = store.state.project;
    const restored = parseProjectJson(
      await projectToJson(p, "project-compact"),
    );
    const [a, b] = restored.tracks[0].audioClips;
    let maxError = 0;
    for (let i = 0; i <= 100; i++) {
      const t = i * 0.0025;
      maxError = Math.max(
        maxError,
        Math.abs(
          1 - amplitude(a.envelope!, 0.75 + t) - amplitude(b.envelope!, t),
        ),
      );
    }
    const render = async (song: typeof p) => {
      const out = await renderStemForTrack(song, song.tracks[0].id, {
        stemMode: "dry-source",
        tailSeconds: 0,
      });
      return Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", await out.arrayBuffer()),
        ),
      );
    };
    const wet = await render(p);
    store.replayTrackHistory("undo");
    const original = store.state.project;
    const clean = await render(original);
    return {
      maxError,
      dry: wet.join() === clean.join(),
      same: a.blob === b.blob,
      cleared: original.tracks[0].audioClips.every((c) => !c.envelope),
    };
  });
  expect(result).toEqual({
    maxError: expect.any(Number),
    dry: true,
    same: true,
    cleared: true,
  });
  expect(result.maxError).toBeLessThan(0.000001);
});
