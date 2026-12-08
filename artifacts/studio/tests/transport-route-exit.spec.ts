import { expect, test, type Page } from "@playwright/test";

test.setTimeout(90_000);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false }));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
});

async function enterStudio(page: Page) {
  await page.getByRole("button", { name: "Launch Studio", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Back to home", exact: true })).toBeVisible({ timeout: 40_000 });
}

async function expectHome(page: Page) {
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "Make Beats in Your Browser" })).toBeVisible();
}

async function seedDrumProject(page: Page, metronome: boolean) {
  await page.evaluate(async (metronome) => {
    const { getStore, resetStore } = await import("/src/store.ts");
    const { project } = getStore().state;
    const drums = project.tracks.find((track) => track.kind === "drums");
    if (!drums) throw new Error("Default drums are missing.");
    resetStore({
      ...project,
      bpm: 40,
      countIn: true,
      countInBars: 2,
      loopEnabled: false,
      metronome,
      modulationSources: [],
      modulationRoutings: [],
      tracks: [{
        ...drums,
        armed: true,
        muted: false,
        solo: false,
        automationLanes: [],
        audioClips: [],
        noteClips: [{
          id: "route-exit-kick",
          start: 0,
          length: 4,
          notes: [{ note: "kick", time: 0, duration: 0.25, velocity: 0.85 }],
        }],
      }],
    });
  }, metronome);
}

function snapshot(page: Page) {
  return page.evaluate(async () => {
    const [{ audio }, { noteRecorder, vocalRecorder }, { getStore }, { getPerfSnapshot }] = await Promise.all([
      import("/src/lib/audio/engine.ts"),
      import("/src/lib/audio/recorder.ts"),
      import("/src/store.ts"),
      import("/src/utils/performanceDiagnostics.ts"),
    ]);
    const { isPlaying, isRecording, countingIn, countInTimers } = getStore().state;
    return {
      playbackState: audio.getPlaybackState(),
      toneState: audio.state,
      positionBeats: audio.positionBeats(),
      isPlaying,
      isRecording,
      countingIn,
      countInTimers,
      noteRecording: noteRecorder.isActive(),
      vocalRecording: vocalRecorder.isBusy(),
      activeEvents: getPerfSnapshot().activeTransportEvents,
    };
  });
}

const stopped = {
  playbackState: "stopped",
  toneState: "stopped",
  positionBeats: 0,
  isPlaying: false,
  isRecording: false,
  countingIn: false,
  countInTimers: { interval: null, timeout: null },
  noteRecording: false,
  vocalRecording: false,
};

test("Back to home stops Tone and re-entry schedules one note and one metronome", async ({ page }) => {
  await enterStudio(page);
  await seedDrumProject(page, true);

  async function play() {
    await page.getByRole("button", { name: "Play", exact: true }).first().click();
    await expect.poll(() => snapshot(page)).toMatchObject({
      isPlaying: true,
      playbackState: "playing",
      toneState: "started",
    });
    const { activeEvents } = await snapshot(page);
    expect(activeEvents).toHaveLength(2);
    return activeEvents;
  }

  const originalEvents = await play();
  await page.getByRole("button", { name: "Back to home", exact: true }).click();
  await expectHome(page);
  await expect.poll(() => snapshot(page)).toEqual({ ...stopped, activeEvents: [] });

  await enterStudio(page);
  await expect.poll(() => snapshot(page)).toMatchObject({
    ...stopped,
    activeEvents: [expect.any(Number)],
  });
  const projectClips = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    return getStore().state.project.tracks.flatMap((track) => track.noteClips.map((clip) => clip.id));
  });
  expect(projectClips).toEqual(["route-exit-kick"]);
  const restartedEvents = await play();
  expect(restartedEvents.filter((id) => originalEvents.includes(id))).toEqual([]);
});

interface UnlockGate {
  entered: boolean;
  finished: Promise<void>;
  release: () => void;
  playCalls: number;
}

test("browser Back revokes a Play action waiting to unlock audio", async ({ page }) => {
  await enterStudio(page);
  const enableAudio = page.getByRole("button", { name: /Tap to Enable Audio/i }).first();
  await enableAudio.click();
  await expect(enableAudio).toBeHidden();
  await seedDrumProject(page, false);

  await page.evaluate(async () => {
    const [{ audio }, { getStore }] = await Promise.all([
      import("/src/lib/audio/engine.ts"),
      import("/src/store.ts"),
    ]);
    // Force Play to go through its first-unlock state update while Tone has an
    // already-running native context. The test gates the await, leaving Chrome's
    // normal user-gesture policy in place.
    getStore().set({ audioUnlocked: false });
    const originalUnlock = audio.unlock.bind(audio);
    const originalPlay = audio.play.bind(audio);
    const permit = Promise.withResolvers<void>();
    const completion = Promise.withResolvers<void>();
    const gate: UnlockGate = {
      entered: false,
      finished: completion.promise,
      release: () => permit.resolve(),
      playCalls: 0,
    };
    (window as typeof window & { transportUnlockGate?: UnlockGate }).transportUnlockGate = gate;
    audio.unlock = async () => {
      gate.entered = true;
      await permit.promise;
      try {
        await originalUnlock();
      } finally {
        completion.resolve();
      }
    };
    audio.play = () => {
      gate.playCalls += 1;
      return originalPlay();
    };
  });

  await expect(enableAudio).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await expect.poll(() => page.evaluate(() => (
    window as typeof window & { transportUnlockGate?: UnlockGate }
  ).transportUnlockGate?.entered)).toBe(true);
  await page.goBack();
  await expectHome(page);

  const afterRelease = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const gate = (window as typeof window & { transportUnlockGate?: UnlockGate }).transportUnlockGate;
    if (!gate) throw new Error("Same-document navigation lost the pending unlock gate.");
    gate.release();
    await gate.finished;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return { playCalls: gate.playCalls, audioUnlocked: getStore().state.audioUnlocked };
  });
  expect(afterRelease).toEqual({ playCalls: 0, audioUnlocked: false });
  await expect.poll(() => snapshot(page)).toEqual({ ...stopped, activeEvents: [] });
});

test("browser Back clears the active Record count-in and leaves no recorder active", async ({ page }) => {
  await enterStudio(page);
  await seedDrumProject(page, false);
  await page.getByRole("button", { name: "Record", exact: true }).first().click();
  await expect.poll(() => snapshot(page)).toMatchObject({
    countingIn: true,
    countInTimers: { interval: expect.any(Number), timeout: expect.any(Number) },
    isRecording: false,
    toneState: "started",
  });
  await page.goBack();
  await expectHome(page);
  await expect.poll(() => snapshot(page)).toEqual({ ...stopped, activeEvents: [] });

  await enterStudio(page);
  await expect.poll(() => snapshot(page)).toEqual({ ...stopped, activeEvents: [] });
  expect(await page.getByRole("button", { name: "Play", exact: true }).first().isVisible()).toBe(true);
});

test("a clip load that rejects just after route exit stays handled", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await enterStudio(page);
  type ClipLoadGate = { reject: () => void; unhandledRejections: string[] };
  await page.evaluate(async () => {
    const [{ audio }, { getStore, resetStore }, { sampleRecording }] = await Promise.all([
      import("/src/lib/audio/engine.ts"),
      import("/src/store.ts"),
      import("/tests/helpers/sample-recording.ts"),
    ]);
    const { project } = getStore().state;
    const vocals = project.tracks.find((track) => track.kind === "vocals");
    if (!vocals) throw new Error("Default vocals are missing.");
    resetStore({
      ...project,
      metronome: false,
      tracks: [{ ...vocals, audioClips: [{
        id: "route-exit-delayed-clip", start: 0, durationSec: 0.1,
        blob: sampleRecording(44_100, 0.1, 233),
      }] }],
    });

    const scheduleClip = audio.scheduleAudioClip.bind(audio);
    const delayed = Promise.withResolvers<void>();
    const gate: ClipLoadGate = {
      reject: () => delayed.reject(new Error("Clip readiness failed after route exit")),
      unhandledRejections: [],
    };
    window.addEventListener("unhandledrejection", (event) => gate.unhandledRejections.push(String(event.reason)));
    audio.scheduleAudioClip = (...args) => {
      const scheduled = scheduleClip(...args);
      if (!scheduled) throw new Error("The fixture audio clip was not scheduled.");
      void scheduled.ready.catch(() => undefined);
      const back = document.querySelector<HTMLButtonElement>('button[aria-label="Back to home"]');
      if (!back) throw new Error("The route exit button is missing.");
      Object.assign(window, { studioRouteClipLoadGate: gate });
      // Leave before preparation reaches its first yield with a scheduled clip.
      back.click();
      return { ...scheduled, ready: delayed.promise };
    };
  });

  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await expectHome(page);
  const afterReject = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { studioRouteClipLoadGate: gate } = window as typeof window & { studioRouteClipLoadGate: ClipLoadGate };
    if (!gate) throw new Error("Expected preparation to schedule the fixture clip.");
    gate.reject();
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const clips = getStore().state.project.tracks.flatMap((track) => track.audioClips);
    return { clips: clips.map((clip) => ({ id: clip.id, hasBlob: Boolean(clip.blob) })), unhandled: gate.unhandledRejections };
  });
  expect(afterReject).toEqual({ clips: [{ id: "route-exit-delayed-clip", hasBlob: true }], unhandled: [] });
  await expect.poll(() => snapshot(page)).toEqual({ ...stopped, activeEvents: [] });
  expect(pageErrors).toEqual([]);
});
