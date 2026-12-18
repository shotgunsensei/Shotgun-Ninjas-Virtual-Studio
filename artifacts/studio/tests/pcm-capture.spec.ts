import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1480, height: 940 }, serviceWorkers: "block" });

async function open(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        tutorEnabled: false,
        autosaveEnabled: false,
        restoreLastProjectOnLaunch: false,
        inputLatencyCompensationMs: 60,
      }),
    );
    // Never consult an actual microphone, even if setup fails halfway.
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: () => {
        throw new Error("Missing synthetic source");
      },
    });
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("navigation", { name: "Studio workspaces" }).waitFor();
  await page.evaluate(async () => {
    const { getStore, makeTrack } = await import("/src/store.ts");
    const { resolveNativeAudioContext } =
      await import("/src/lib/audio/toneConnection.ts");
    const { sampleRecording } =
      await import("/tests/helpers/sample-recording.ts");
    const store = getStore();
    const vocals = makeTrack("vocals", "Voice", "clean");
    vocals.armed = true;
    vocals.fx.reverb = 0;
    vocals.audioClips = [
      {
        id: "original",
        blobKey: store.state.project.id + ":original",
        blob: sampleRecording(48_000, 2, 220),
        start: 0,
        durationSec: 2,
      },
    ];
    store.set({
      project: {
        ...store.state.project,
        bpm: 120,
        countIn: false,
        loopEnabled: false,
        bars: 1,
        tracks: [vocals],
        modulationSources: [],
        modulationRoutings: [],
      },
      selectedTrackId: vocals.id,
    });
    const context = resolveNativeAudioContext();
    const probe = { started: 0, stopped: 0, rate: context.sampleRate };
    Object.assign(window, { probe });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        probe.started++;
        const dest = context.createMediaStreamDestination();
        const merge = context.createChannelMerger(2);
        const tones = [330, 440].map((hz, i) => {
          const osc = context.createOscillator();
          osc.frequency.value = hz;
          osc.connect(merge, 0, i);
          osc.start();
          return osc;
        });
        merge.connect(dest);
        const track = dest.stream.getAudioTracks()[0];
        Object.assign(window, {
          endInput: () => track.dispatchEvent(new Event("ended")),
        });
        const original = track.stop.bind(track);
        track.stop = () => {
          probe.stopped++;
          tones.forEach((osc) => {
            osc.stop();
            osc.disconnect();
          });
          merge.disconnect();
          original();
        };
        return dest.stream;
      },
    });
  });
  await page.getByRole("button", { name: "Vocal Lab", exact: true }).click();
  return page.getByRole("region", { name: "Bottom editor" });
}

async function state(page: Page) {
  return page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { vocalRecorder } = await import("/src/lib/audio/recorder.ts");
    const {
      isRecording,
      isPlaying,
      project,
      statusMessage,
      pendingSample,
      countingIn,
    } = getStore().state;
    return {
      isRecording,
      isPlaying,
      countingIn,
      statusMessage,
      busy: vocalRecorder.isBusy(),
      ...(window as any).probe,
      review: !!pendingSample,
      clips: project.tracks[0].audioClips.length,
    };
  });
}

test("PCM punch keeps both edges, archives the old take and survives comp, undo, portable restore and actual WAV export", async ({
  page,
}, info) => {
  test.setTimeout(65_000);
  const editor = await open(page);
  const mode = editor.getByLabel("Recording mode");
  await expect(mode).toHaveValue("browser");
  await mode.selectOption("punch");
  await editor.getByLabel("Punch In beat").fill("2");
  await editor.getByLabel("Punch Out beat").fill("4");
  await editor
    .getByLabel("Punch Out beat")
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: info.outputPath("punch.png") });
  await page
    .getByRole("button", { name: "Record", exact: true })
    .first()
    .click();
  await expect
    .poll(() => state(page))
    .toMatchObject({
      isRecording: false,
      isPlaying: false,
      clips: 3,
      review: true,
      busy: false,
      started: 1,
      stopped: 1,
    });
  await page
    .getByRole("dialog", { name: "Review recorded take" })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  const punch = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { resolveNativeAudioContext } =
      await import("/src/lib/audio/toneConnection.ts");
    const store = getStore();
    const [voice, lane] = store.state.project.tracks;
    const clip = voice.audioClips.find((c) => c.recording);
    const bytes = await clip.blob.arrayBuffer();
    const header = new DataView(bytes);
    const rate = header.getUint32(24, true);
    const bits = header.getUint16(34, true);
    const frames = header.getUint32(40, true) / 6;
    const decoded = await resolveNativeAudioContext().decodeAudioData(bytes);
    const frequencies = [0, 1].map((channel) => {
      const samples = decoded.getChannelData(channel);
      // Chromium can resample its generated MediaStream across callbacks.
      // Measure the median cycle length, with a separate active-cycle floor.
      const periods: number[] = [];
      let last = -1;
      for (let i = 1; i < samples.length; i++) {
        if (samples[i] > 0 && samples[i - 1] <= 0) {
          const crossing = i - samples[i] / (samples[i] - samples[i - 1]);
          if (last >= 0) periods.push(crossing - last);
          last = crossing;
        }
      }
      if (periods.length < 240) throw new Error("Missing PCM cycles");
      periods.sort((a, b) => a - b);
      return rate / periods[Math.floor(periods.length / 2)];
    });
    const undo = store.replayTrackHistory("undo");
    const restored =
      store.state.project.tracks.length === 1 &&
      store.state.project.tracks[0].audioClips[0].blob ===
        lane.audioClips[0].blob;
    const redo = store.replayTrackHistory("redo");
    return {
      rate,
      bits,
      frequencies,
      frames,
      start: clip.start,
      duration: clip.durationSec,
      undo,
      redo,
      restored,
      muted: lane.muted,
      archive: lane.audioClips[0].durationSec,
      timings: voice.audioClips.map((c) => [
        c.start,
        c.durationSec,
        c.offsetSec ?? 0,
      ]),
    };
  });
  expect(punch).toMatchObject({
    bits: 24,
    frames: punch.rate,
    start: 1,
    duration: 1,
    undo: true,
    redo: true,
    muted: true,
    archive: 2,
    restored: true,
    timings: [
      [0, 0.5, 0],
      [3, 0.5, 1.5],
      [1, 1, 0],
    ],
  });
  expect(Math.abs(punch.frequencies[0] - 330)).toBeLessThanOrEqual(3);
  expect(Math.abs(punch.frequencies[1] - 440)).toBeLessThanOrEqual(3);
  await editor.getByText("Comp from muted take", { exact: true }).click();
  await editor.getByLabel("Comp In beat").fill("3");
  await editor.getByLabel("Comp Out beat").fill("4");
  await editor.getByRole("button", { name: "Use selected range" }).click();
  const comp = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { saveProject, loadProject, projectToJson, parseProjectJson } =
      await import("/src/lib/storage/db.ts");
    const { renderProjectToWav } = await import("/src/lib/audio/export.ts");
    const { resolveNativeAudioContext } =
      await import("/src/lib/audio/toneConnection.ts");
    const store = getStore();
    const undo =
      store.replayTrackHistory("undo") &&
      store.state.project.tracks.length === 2;
    const redo = store.replayTrackHistory("redo");
    const p = store.state.project;
    await saveProject(p);
    const song = parseProjectJson(
      await projectToJson((await loadProject(p.id))!, "project-compact"),
    );
    const wav = await renderProjectToWav(song);
    const { resetStore } = await import("/src/store.ts");
    resetStore({
      ...song,
      loopEnabled: true,
      loopStartBeat: 0,
      loopEndBeat: 4,
    });
    const decoded = await resolveNativeAudioContext().decodeAudioData(
      await wav.arrayBuffer(),
    );
    const samples = decoded.getChannelData(0);
    const rate = decoded.sampleRate;
    const hz = [0.1, 0.6, 1.1, 1.6].map((start) => {
      const segment = samples.slice(
        Math.round(start * rate),
        Math.round((start + 0.3) * rate),
      );
      // Test each exported section over a short window. Drop
      // boundary intervals at the ends of the comp.
      const periods: number[] = [];
      let last = -1;
      for (let i = 1; i < segment.length; i++) {
        if (segment[i] > 0 && segment[i - 1] <= 0) {
          if (last >= 0) periods.push(i - last);
          last = i;
        }
      }
      if (periods.length < 40) throw new Error("Missing WAV cycles");
      periods.sort((a, b) => a - b);
      return rate / periods[Math.floor(periods.length / 2)];
    });
    return {
      hz,
      undo,
      redo,
      channels: song.tracks.map((t) => [t.muted, t.audioClips.length]),
      source: song.tracks[1].audioClips[0].recording?.pcmRate,
      wav: wav.size,
      allAudio: song.tracks.every((t) =>
        t.audioClips.every((c) => c.blob?.size),
      ),
    };
  });
  expect(comp).toMatchObject({
    undo: true,
    redo: true,
    channels: [
      [false, 4],
      [true, 1],
      [true, 1],
    ],
    source: punch.rate,
    allAudio: true,
  });
  expect(comp.wav).toBeGreaterThan(44100);
  for (const [i, hz] of [220, 330, 220, 220].entries())
    expect(Math.abs(comp.hz[i] - hz)).toBeLessThan(9);
  // Listen to the restored mix bus without copying the audio out of the
  // browser. Require both the replacement and the return to the old take.
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  const live = await page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    const input = audio.getMasterContextInput();
    const analyser = input.context.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0;
    const bins = new Float32Array(analyser.frequencyBinCount);
    const db = (hz: number) =>
      bins[Math.round((hz * analyser.fftSize) / input.context.sampleRate)];
    const deadline = performance.now() + 8000;
    const ordered: number[] = [];
    input.connect(analyser);
    try {
      while (performance.now() < deadline && ordered.length < 3) {
        await new Promise((resolve) => setTimeout(resolve, 30));
        analyser.getFloatFrequencyData(bins);
        const target = ordered.length === 1 ? 330 : 220;
        if (db(target) > -45 && db(target) > db(target === 220 ? 330 : 220) + 6)
          ordered.push(target);
      }
      return ordered;
    } finally {
      input.disconnect(analyser);
      analyser.disconnect();
    }
  });
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  expect(live).toEqual([220, 330, 220]);
  console.log(JSON.stringify({ punch, comp, live }));
});

test("stopping before punch and cancelling the count-in release the input without a new clip", async ({
  page,
}) => {
  const editor = await open(page);
  await editor.getByLabel("Recording mode").selectOption("punch");
  await editor.getByLabel("Punch In beat").fill("4");
  const record = page
    .getByRole("button", { name: "Record", exact: true })
    .first();
  const stop = page.getByRole("button", { name: "Stop", exact: true }).first();
  await record.click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ isRecording: true, busy: true });
  await stop.click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ stopped: 1, busy: false, clips: 1, review: false });
  await page.evaluate(async () =>
    (await import("/src/store.ts")).getStore().patchProject({ countIn: true }),
  );
  await record.click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ countingIn: true, busy: true });
  await stop.click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ stopped: 2, busy: false, clips: 1, review: false });
});

test("a blocked worklet never starts an unbounded punch and free PCM falls back to the browser encoder", async ({
  page,
}) => {
  const editor = await open(page);
  await page.evaluate(async () => {
    const { resolveNativeAudioContext } =
      await import("/src/lib/audio/toneConnection.ts");
    const context = resolveNativeAudioContext();
    context.audioWorklet.addModule = async () => {
      throw new Error("Blocked module");
    };
  });
  const mode = editor.getByLabel("Recording mode");
  await mode.selectOption("punch");
  const record = page
    .getByRole("button", { name: "Record", exact: true })
    .first();
  await record.click();
  await expect
    .poll(() => state(page))
    .toMatchObject({
      busy: false,
      started: 0,
      statusMessage: expect.stringContaining("Punch needs AudioWorklet"),
    });
  await mode.selectOption("pcm");
  await record.click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ isRecording: true, busy: true });
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ stopped: 1, busy: false, clips: 2, review: true });
  expect(
    await page.evaluate(async () => {
      const { getStore } = await import("/src/store.ts");
      return getStore().state.project.tracks[0].audioClips[1].recording
        ?.mimeType;
    }),
  ).toMatch(/webm|mp4|ogg/);
});
test("count-in to mono punch stops at a fractional beat, including WAV alignment", async ({
  page,
}) => {
  const editor = await open(page);
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { setSettings } = await import("/src/lib/settings.ts");
    setSettings({ recordingInputChannels: "mono" });
    getStore().patchProject({ countIn: true, countInBars: 1, bpm: 200 });
  });
  await editor.getByLabel("Recording mode").selectOption("punch");
  await editor.getByLabel("Punch Out beat").fill("2.25");
  await page
    .getByRole("button", { name: "Record", exact: true })
    .first()
    .click();
  await expect
    .poll(() => state(page))
    .toMatchObject({
      isPlaying: false,
      isRecording: false,
      countingIn: false,
      busy: false,
      review: true,
      stopped: 1,
    });
  const header = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const take = getStore().state.project.tracks[0].audioClips.at(-1)!;
    const view = new DataView(await take.blob!.arrayBuffer());
    return {
      start: take.start,
      rate: view.getUint32(24, true),
      total: view.byteLength,
      bytes: view.getUint32(40, true),
      channels: view.getUint16(22, true),
    };
  });
  expect(header.channels).toBe(1);
  expect(header.start).toBe(0);
  expect(header.bytes).toBe(Math.round(0.375 * header.rate) * 3);
  expect(header.total).toBe(44 + header.bytes + (header.bytes % 2));
});

test("Panic cancels PCM, and an input disconnect flushes a new take only once", async ({
  page,
}) => {
  const editor = await open(page);
  await editor.getByLabel("Recording mode").selectOption("pcm");
  const record = page
    .getByRole("button", { name: "Record", exact: true })
    .first();
  await record.click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ isRecording: true, busy: true });
  await page
    .getByRole("button", { name: /Panic .*stop all sound/ })
    .first()
    .click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ stopped: 1, busy: false, clips: 1, review: false });
  await record.click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ isRecording: true, busy: true });
  await page.waitForTimeout(900);
  await page.evaluate(() => (window as any).endInput());
  await expect
    .poll(() => state(page))
    .toMatchObject({ stopped: 2, busy: false, clips: 2, review: true });
  const final = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { vocalRecorder } = await import("/src/lib/audio/recorder.ts");
    const track = getStore().state.project.tracks[0];
    return {
      input: !!vocalRecorder.getInputMeter(track.id),
      rate: track.audioClips.at(-1)?.recording?.pcmRate,
      warning: track.audioClips.at(-1)?.recording?.pcmWarning,
    };
  });
  expect(final).toEqual({
    input: false,
    rate: (await state(page)).rate,
    warning: "Audio input disconnected.",
  });
});

test("phone can reach punch fields and edit both beats on a narrow recording panel", async ({
  page,
}, info) => {
  await open(page);
  for (const [width, height] of [
    [320, 568],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page
      .getByRole("navigation", { name: "Phone workspaces" })
      .getByRole("button", { name: "Recording" })
      .click();
    await page.getByLabel("Recording mode").selectOption("punch");
    const first = page.getByLabel("Punch In beat"),
      last = page.getByLabel("Punch Out beat");
    await first.fill("1.5");
    await last.fill("4");
    await last.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await expect(first).toBeInViewport();
    await expect(last).toBeInViewport();
    await expect(first).toHaveValue("1.5");
    await expect(last).toHaveValue("4");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({ path: info.outputPath("punch-" + width + ".png") });
  }
});

test("PCM waiting on permission cannot own a replacement project", async ({
  page,
}) => {
  const editor = await open(page);
  await editor.getByLabel("Recording mode").selectOption("pcm");
  await page.evaluate(() => {
    const get = navigator.mediaDevices.getUserMedia;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: () =>
        new Promise((resolve) => {
          Object.assign(window, { grant: () => resolve(get({ audio: true })) });
        }),
    });
  });
  await page
    .getByRole("button", { name: "Record", exact: true })
    .first()
    .click();
  await expect
    .poll(() => page.evaluate(() => !!(window as any).grant))
    .toBe(true);
  await page.evaluate(async () => {
    const { resetStore, getStore } = await import("/src/store.ts");
    resetStore({ ...getStore().state.project, id: "fresh" });
    (window as any).grant();
  });
  await expect
    .poll(() => state(page))
    .toMatchObject({
      started: 1,
      stopped: 1,
      busy: false,
      clips: 1,
      review: false,
      isRecording: false,
      isPlaying: false,
    });
  expect(
    await page.evaluate(
      async () => (await import("/src/store.ts")).getStore().state.pcmPlan,
    ),
  ).toBeNull();
});

test("two manual Stops finalize one free PCM take on the transport clock and detach the input", async ({
  page,
}) => {
  const editor = await open(page);
  await editor.getByLabel("Recording mode").selectOption("pcm");
  await page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    const { PcmCapture } = await import("/src/lib/audio/pcmCapture.ts");
    const original = PcmCapture.prototype.arm;
    const originalPlay = audio.play.bind(audio);
    PcmCapture.prototype.arm = function (time: number, seconds?: number) {
      Object.assign(window, { captureEdge: time });
      original.call(this, time, seconds);
    };
    audio.play = (callback) =>
      originalPlay((time) => {
        Object.assign(window, { transportEdge: time });
        callback?.(time);
      });
  });
  await page
    .getByRole("button", { name: "Record", exact: true })
    .first()
    .click();
  await expect
    .poll(() => state(page))
    .toMatchObject({ busy: true, isRecording: true });
  await page.waitForTimeout(710);
  await page
    .getByRole("button", { name: "Stop", exact: true })
    .first()
    .evaluate((button) => {
      (button as HTMLElement).click();
      (button as HTMLElement).click();
    });
  await expect
    .poll(() => state(page))
    .toMatchObject({ stopped: 1, clips: 2, busy: false, review: true });
  const result = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { vocalRecorder } = await import("/src/lib/audio/recorder.ts");
    const track = getStore().state.project.tracks[0];
    const clip = track.audioClips.at(-1)!;
    const view = new DataView(await clip.blob!.arrayBuffer());
    return {
      meter: !!vocalRecorder.getInputMeter(track.id),
      delta: (window as any).captureEdge - (window as any).transportEdge,
      frames: view.getUint32(40, true) / 6,
      expected: Math.round(clip.durationSec * view.getUint32(24, true)),
      bits: view.getUint16(34, true),
    };
  });
  expect(result.meter).toBe(false);
  expect(result.delta).toBeCloseTo(0.06, 7);
  expect(result.frames).toBeGreaterThan(8192);
  expect(result.frames).toBe(result.expected);
  expect(result.bits).toBe(24);
});
