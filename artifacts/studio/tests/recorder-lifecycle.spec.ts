import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false,
    }));
  });
  await page.goto("/studio?snDisableProjectSchedules=1", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Record", exact: true }).first().waitFor({ state: "visible", timeout: 20_000 });
});

test("Stop silences an active vocal take immediately and commits it only once", async ({ page }) => {
  const takeOwner = await page.evaluate(async () => {
    const [{ getStore }, { sampleRecording }, { resolveNativeAudioContext }] = await Promise.all([
      import("/src/store.ts"),
      import("/tests/helpers/sample-recording.ts"),
      import("/src/lib/audio/toneConnection.ts"),
    ]);
    const store = getStore();
    store.patchProject({ countIn: false });
    const track = store.state.project.tracks.find((item) => item.kind === "vocals");
    if (!track) throw new Error("The test project must have a vocal track.");
    store.patchTrack(track.id, { armed: true });

    const context = resolveNativeAudioContext();
    const probe = {
      stoppedTracks: 0,
      stopCalls: 0,
      startedAt: 0,
      stoppedAt: 0,
      timeSinceStop: () => context.currentTime - probe.stoppedAt,
      finish: null as (() => void) | null,
    };
    Object.assign(window, { studioVocalStopProbe: probe });
    const stream = { getTracks: () => [{ stop: () => { probe.stoppedTracks += 1; } }] };
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true, value: async () => stream,
    });
    class DeferredMediaRecorder {
      static isTypeSupported() { return false; }
      state: RecordingState = "inactive";
      mimeType = "audio/wav";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        probe.startedAt = context.currentTime;
        this.state = "recording";
      }
      stop() {
        probe.stopCalls += 1;
        probe.stoppedAt = context.currentTime;
        this.state = "inactive";
        probe.finish = () => {
          this.ondataavailable?.({ data: sampleRecording(44_100, 0.1, 233) });
          this.onstop?.();
        };
      }
    }
    Object.defineProperty(window, "MediaRecorder", { configurable: true, value: DeferredMediaRecorder });
    return { id: track.id, initialClips: track.audioClips.length };
  });

  const state = () => page.evaluate(async (id) => {
    const [{ audio }, { getStore }, { vocalRecorder }] = await Promise.all([
      import("/src/lib/audio/engine.ts"),
      import("/src/store.ts"),
      import("/src/lib/audio/recorder.ts"),
    ]);
    const store = getStore();
    const { studioVocalStopProbe: probe } = window as typeof window & {
      studioVocalStopProbe: { stoppedTracks: number; stopCalls: number };
    };
    return {
      playback: audio.getPlaybackState(),
      transport: audio.state,
      isRecording: store.state.isRecording,
      isPlaying: store.state.isPlaying,
      recorderBusy: vocalRecorder.isBusy(),
      clips: store.state.project.tracks.find((track) => track.id === id)?.audioClips.length,
      previewOwner: store.state.pendingSample?.recordedTrackId,
      stoppedTracks: probe.stoppedTracks,
      stopCalls: probe.stopCalls,
    };
  }, takeOwner.id);

  await page.getByRole("button", { name: "Record", exact: true }).first().click();
  await expect.poll(state).toMatchObject({ playback: "playing", isRecording: true });

  const stop = page.getByRole("button", { name: "Stop", exact: true }).first();
  await stop.click();
  await stop.click();
  await expect.poll(state, { timeout: 2_000 }).toMatchObject({
    playback: "stopped", transport: "stopped", isRecording: false,
    isPlaying: false, recorderBusy: true, clips: takeOwner.initialClips, stopCalls: 1,
  });

  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await expect.poll(state).toMatchObject({ playback: "playing", transport: "started" });
  await expect.poll(() => page.evaluate(() => (
    window as typeof window & { studioVocalStopProbe: { timeSinceStop: () => number } }
  ).studioVocalStopProbe.timeSinceStop())).toBeGreaterThan(0.3);
  await page.evaluate(() => {
    const { studioVocalStopProbe: probe } = window as typeof window & {
      studioVocalStopProbe: { finish: () => void };
    };
    probe.finish();
  });
  await expect.poll(state).toEqual({
    playback: "playing", transport: "started", isRecording: false,
    isPlaying: true, recorderBusy: false, clips: takeOwner.initialClips + 1,
    previewOwner: takeOwner.id, stoppedTracks: 1, stopCalls: 1,
  });

  const duration = await page.evaluate(async (id) => {
    const { getStore } = await import("/src/store.ts");
    const clip = getStore().state.project.tracks.find((track) => track.id === id)?.audioClips.at(-1);
    const { studioVocalStopProbe: probe } = window as typeof window & {
      studioVocalStopProbe: { startedAt: number; stoppedAt: number };
    };
    if (!clip) throw new Error("The finalized microphone clip is missing.");
    return { actual: clip.durationSec, expected: Math.max(0.1, probe.stoppedAt - probe.startedAt) };
  }, takeOwner.id);
  expect(duration.actual).toBeCloseTo(duration.expected, 1);
});

test("Stop cancels an active count-in and restores the saved metronome setting", async ({ page }) => {
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const store = getStore();
    const track = store.state.project.tracks.find((item) => item.kind === "piano");
    if (!track) throw new Error("The test project must have a piano track.");
    store.patchTrack(track.id, { armed: true });
    store.patchProject({ bpm: 40, countIn: true, countInBars: 2, metronome: false });
  });

  const state = () => page.evaluate(async () => {
    const [{ audio }, { getStore }, { noteRecorder }] = await Promise.all([
      import("/src/lib/audio/engine.ts"),
      import("/src/store.ts"),
      import("/src/lib/audio/recorder.ts"),
    ]);
    return {
      countingIn: getStore().state.countingIn,
      timers: getStore().state.countInTimers,
      playback: audio.getPlaybackState(),
      metronome: audio.isMetronomeOn(),
      recording: noteRecorder.isActive(),
    };
  });
  await page.getByRole("button", { name: "Record", exact: true }).first().click();
  await expect.poll(state).toMatchObject({ countingIn: true, metronome: true });
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  await expect.poll(state).toEqual({
    countingIn: false, timers: { interval: null, timeout: null },
    playback: "stopped", metronome: false, recording: false,
  });
});

test("count-in waits for the audio clock and starts capture after it resumes", async ({ page }) => {
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const store = getStore();
    const track = store.state.project.tracks.find((item) => item.kind === "piano");
    if (!track) throw new Error("The test project must have a piano track.");
    store.patchTrack(track.id, { armed: true });
    store.patchProject({ bpm: 240, countIn: true, countInBars: 1, metronome: false });
  });

  const read = () => page.evaluate(async () => {
    const [{ getStore }, { noteRecorder }, { resolveNativeAudioContext }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/audio/recorder.ts"), import("/src/lib/audio/toneConnection.ts"),
    ]);
    return {
      countingIn: getStore().state.countingIn,
      recording: noteRecorder.isActive(),
      audioTime: resolveNativeAudioContext().currentTime,
    };
  });
  await page.getByRole("button", { name: "Record", exact: true }).first().click();
  await expect.poll(read).toMatchObject({ countingIn: true, recording: false });
  const frozenTime = await page.evaluate(async () => {
    const { resolveNativeAudioContext } = await import("/src/lib/audio/toneConnection.ts");
    const context = resolveNativeAudioContext();
    await context.suspend();
    return context.currentTime;
  });
  await page.waitForTimeout(1_250);
  expect(await read()).toEqual({ countingIn: true, recording: false, audioTime: frozenTime });

  await page.evaluate(async () => {
    const { resolveNativeAudioContext } = await import("/src/lib/audio/toneConnection.ts");
    await resolveNativeAudioContext().resume();
  });
  await expect.poll(read).toMatchObject({ countingIn: false, recording: true });
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  await expect.poll(read).toMatchObject({ countingIn: false, recording: false });
});

test("concurrent vocal Stop calls share one MediaRecorder finalization", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { vocalRecorder } = await import("/src/lib/audio/recorder.ts");
    let stoppedTracks = 0;
    let recorderStops = 0;
    const fakeTrack = { stop: () => { stoppedTracks += 1; } };
    const fakeStream = { getTracks: () => [fakeTrack] } as unknown as MediaStream;

    class FakeMediaRecorder {
      static isTypeSupported() { return true; }
      state: RecordingState = "inactive";
      mimeType = "audio/webm;codecs=opus";
      ondataavailable: ((event: BlobEvent) => void) | null = null;
      onstop: (() => void) | null = null;
      constructor(_stream: MediaStream, _options?: MediaRecorderOptions) {}
      start() { this.state = "recording"; }
      stop() {
        recorderStops += 1;
        if (this.state !== "recording") throw new DOMException("inactive", "InvalidStateError");
        this.state = "inactive";
        queueMicrotask(() => {
          this.ondataavailable?.({ data: new Blob(["take"]) } as BlobEvent);
          this.onstop?.();
        });
      }
    }

    const originalGetUserMedia = navigator.mediaDevices.getUserMedia;
    const OriginalMediaRecorder = window.MediaRecorder;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => fakeStream,
    });
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: FakeMediaRecorder,
    });

    try {
      await vocalRecorder.start("vocal-owner", undefined, () => 12);
      const [first, second] = await Promise.all([
        vocalRecorder.stop(),
        vocalRecorder.stop(),
      ]);
      return {
        recorderStops,
        stoppedTracks,
        firstStart: first?.startBeat,
        secondStart: second?.startBeat,
        firstSize: first?.blob.size,
        secondSize: second?.blob.size,
        busy: vocalRecorder.isBusy(),
        owner: vocalRecorder.getTrackId(),
      };
    } finally {
      vocalRecorder.cancel();
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: originalGetUserMedia,
      });
      Object.defineProperty(window, "MediaRecorder", {
        configurable: true,
        value: OriginalMediaRecorder,
      });
    }
  });

  expect(result).toEqual({
    recorderStops: 1,
    stoppedTracks: 1,
    firstStart: 12,
    secondStart: 12,
    firstSize: 4,
    secondSize: 4,
    busy: false,
    owner: null,
  });
});

test("Panic cancellation invalidates pending microphone permission", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { vocalRecorder, cancelAllRecorders } = await import("/src/lib/audio/recorder.ts");
    let releasePermission!: (stream: MediaStream) => void;
    let stoppedTracks = 0;
    const fakeStream = {
      getTracks: () => [{ stop: () => { stoppedTracks += 1; } }],
    } as unknown as MediaStream;
    const originalGetUserMedia = navigator.mediaDevices.getUserMedia;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: () => new Promise<MediaStream>((resolve) => { releasePermission = resolve; }),
    });

    try {
      const starting = vocalRecorder.start("pending-owner", undefined, () => 4);
      await Promise.resolve();
      cancelAllRecorders();
      releasePermission(fakeStream);
      let errorName = "";
      try {
        await starting;
      } catch (error) {
        errorName = error instanceof DOMException ? error.name : "unknown";
      }
      return {
        errorName,
        stoppedTracks,
        busy: vocalRecorder.isBusy(),
        owner: vocalRecorder.getTrackId(),
      };
    } finally {
      vocalRecorder.cancel();
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: originalGetUserMedia,
      });
    }
  });

  expect(result).toEqual({
    errorName: "AbortError",
    stoppedTracks: 1,
    busy: false,
    owner: null,
  });
});

test("a microphone stream granted after leaving Studio is released without starting a take", async ({ page }) => {
  type PermissionProbe = {
    pending: (() => void) | null;
    stoppedTracks: number;
    recorderCreations: number;
  };
  const trackId = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const store = getStore();
    const track = store.state.project.tracks.find((item) => item.kind === "vocals");
    if (!track) throw new Error("The test project must have a vocal track.");
    store.patchProject({ countIn: false });
    store.patchTrack(track.id, { armed: true });

    const probe: PermissionProbe = { pending: null, stoppedTracks: 0, recorderCreations: 0 };
    Object.assign(window, { studioVocalPermissionProbe: probe });
    const stream = {
      getTracks: () => [{ stop: () => { probe.stoppedTracks += 1; } }],
    } as unknown as MediaStream;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: () => new Promise<MediaStream>((resolve) => {
        probe.pending = () => {
          probe.pending = null;
          resolve(stream);
        };
      }),
    });
    class UnexpectedMediaRecorder {
      static isTypeSupported() { return false; }
      constructor() {
        probe.recorderCreations += 1;
        throw new Error("A stale microphone request constructed a recorder.");
      }
    }
    Object.defineProperty(window, "MediaRecorder", { configurable: true, value: UnexpectedMediaRecorder });
    return track.id;
  });

  const state = () => page.evaluate(async (id) => {
    const [{ audio }, { vocalRecorder }, { getStore }] = await Promise.all([
      import("/src/lib/audio/engine.ts"),
      import("/src/lib/audio/recorder.ts"),
      import("/src/store.ts"),
    ]);
    const { studioVocalPermissionProbe: probe } = window as typeof window & {
      studioVocalPermissionProbe: PermissionProbe;
    };
    const store = getStore().state;
    return {
      permissionPending: Boolean(probe.pending),
      stoppedTracks: probe.stoppedTracks,
      recorderCreations: probe.recorderCreations,
      recorderBusy: vocalRecorder.isBusy(),
      recorderOwner: vocalRecorder.getTrackId(),
      playback: audio.getPlaybackState(),
      transport: audio.state,
      isPlaying: store.isPlaying,
      isRecording: store.isRecording,
      clips: store.project.tracks.find((track) => track.id === id)?.audioClips.length,
      status: store.statusMessage,
    };
  }, trackId);

  await page.getByRole("button", { name: "Record", exact: true }).first().click();
  await expect.poll(state).toMatchObject({
    permissionPending: true, recorderBusy: true, recorderOwner: trackId,
    playback: "playing", transport: "started", isPlaying: true, isRecording: false,
  });
  const before = await state();

  await page.getByRole("button", { name: "Back to home", exact: true }).click();
  await expect(page.getByRole("button", { name: "Launch Studio", exact: true }).first()).toBeVisible();
  await expect.poll(state).toMatchObject({
    permissionPending: true, recorderBusy: false, recorderOwner: null,
    playback: "stopped", transport: "stopped", isPlaying: false, isRecording: false,
  });
  await page.evaluate(async () => {
    const { studioVocalPermissionProbe: probe } = window as typeof window & {
      studioVocalPermissionProbe: PermissionProbe;
    };
    if (!probe.pending) throw new Error("Expected a pending microphone permission request.");
    probe.pending();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  });

  await expect.poll(state).toEqual({
    permissionPending: false, stoppedTracks: 1, recorderCreations: 0,
    recorderBusy: false, recorderOwner: null, playback: "stopped", transport: "stopped",
    isPlaying: false, isRecording: false, clips: before.clips, status: before.status,
  });
});
test("the capture meter reads a real stream and releases its graph at Stop", async ({ page }) => {
  const enable = page.getByRole("button", { name: "Tap to Enable Audio" }).first();
  if (await enable.isVisible()) await enable.click();
  const result = await page.evaluate(async () => {
    const [{ audio }, { vocalRecorder }, { resolveNativeAudioContext }] = await Promise.all([
      import("/src/lib/audio/engine.ts"), import("/src/lib/audio/recorder.ts"),
      import("/src/lib/audio/toneConnection.ts"),
    ]);
    await audio.unlock();
    const context = resolveNativeAudioContext();
    const input = context.createMediaStreamDestination();
    const oscillator = context.createOscillator();
    oscillator.connect(input);
    oscillator.start();
    const devices = navigator.mediaDevices;
    const previous = Object.getOwnPropertyDescriptor(devices, "getUserMedia");
    let constraints: MediaStreamConstraints | undefined;
    Object.defineProperty(devices, "getUserMedia", {
      configurable: true,
      value: async (requested: MediaStreamConstraints) => {
        constraints = requested;
        return input.stream;
      },
    });
    try {
      await vocalRecorder.start("meter-test", undefined, () => 0, "stereo");
      const meter = vocalRecorder.getInputMeter("meter-test");
      const data = new Float32Array(meter?.fftSize ?? 1024);
      let peak = 0;
      for (let attempt = 0; attempt < 20 && peak < 0.1; attempt++) {
        await new Promise((resolve) => window.setTimeout(resolve, 25));
        meter?.getFloatTimeDomainData(data);
        for (const value of data) peak = Math.max(peak, Math.abs(value));
      }
      const take = await vocalRecorder.stop();
      return {
        constraints, peak, detached: !vocalRecorder.getInputMeter("meter-test"),
        mimeType: take?.recording.mimeType,
        source: take?.recording.inputChannels,
        blobSize: take?.blob.size ?? 0,
      };
    } finally {
      vocalRecorder.cancel();
      oscillator.stop();
      oscillator.disconnect();
      if (previous) Object.defineProperty(devices, "getUserMedia", previous);
      else Reflect.deleteProperty(devices, "getUserMedia");
    }
  });
  expect(result.constraints).toEqual({ audio: { channelCount: { ideal: 2 } } });
  expect(result.peak).toBeGreaterThan(0.1);
  expect(result.detached).toBe(true);
  expect(result.mimeType).toMatch(/^audio\//);
  expect(result.blobSize).toBeGreaterThan(0);
});
