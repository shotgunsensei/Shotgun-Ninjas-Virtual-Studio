import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio?snAudioNodeTrace=1", { waitUntil: "domcontentloaded" });
  const enable = page.getByRole("button", { name: /Tap to Enable Audio/i }).first();
  await enable.click();
  await expect(enable).toBeHidden();
});

test("project replacement retires playing and still-loading instrument previews", async ({ page }) => {
  const pending = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  await page.route("**/samples/factory/vcsl/ocarina/*.wav", async (route) => {
    pending.resolve();
    await resume.promise;
    await route.continue();
  });
  const active = await page.evaluate(async () => {
    const [{ audio }, { getStore, resetStore }] = await Promise.all([
      import("/src/lib/audio/engine.ts"), import("/src/store.ts"),
    ]);
    const started = await audio.previewPresetNote("keys.soft", "C4", 8);
    resetStore({ ...getStore().state.project });
    const state = audio as unknown as { activePresetPreview: unknown; presetPreviewTimeout: number | null };
    return { started, voice: Boolean(state.activePresetPreview), timer: state.presetPreviewTimeout !== null };
  });
  const late = page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    return audio.previewPresetNote("lead.vcsl-ocarina", "A4");
  });
  await pending.promise;
  try {
    await page.evaluate(async () => {
      const { getStore, resetStore } = await import("/src/store.ts");
      resetStore({ ...getStore().state.project, id: "preview-replacement" });
    });
  } finally {
    resume.resolve();
  }
  expect({ ...active, late: await late }).toEqual({ started: "modeled", voice: false, timer: false, late: null });
});

test("removing and reusing an ID cannot revive a pending microphone request", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    const unlock = audio.unlock;
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    const id = "retired-monitor";
    // No actual input device is requested. Both starts await our unlock gates.
    const start = () => audio.startVocalMonitor(id).catch((error) => error.name);
    try {
      audio.unlock = () => first.promise;
      const old = start();
      audio.removeTrack(id);
      audio.unlock = () => second.promise;
      const next = start();
      first.resolve();
      const prior = await old;
      audio.stopVocalMonitor(id);
      second.resolve();
      return [prior, await next];
    } finally {
      audio.unlock = unlock;
    }
  });
  expect(result).toEqual(["AbortError", "AbortError"]);
});

test("automation targets follow adding, undoing and restoring a track", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const [{ getStore }, { getAllAutomationAddresses }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/plugins/automation.ts"),
    ]);
    const store = getStore();
    const id = store.addArrangementTrack("piano");
    const addresses = () => getAllAutomationAddresses().filter((key) => key.startsWith(id + ":"));
    const added = addresses();
    store.replayTrackHistory("undo");
    const removed = addresses();
    store.replayTrackHistory("redo");
    return { count: added.length, removed, restored: JSON.stringify(added) === JSON.stringify(addresses()) };
  });
  expect(result.count).toBeGreaterThan(0);
  expect(result).toMatchObject({ removed: [], restored: true });
});

test("live kit and instrument changes and project replacements keep one transport schedule", async ({ page }, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.evaluate(() => {
    window.__SN_AUDIO_NODE_TRACE__!.start();
    // Disconnected outputs alone cannot release a node fed by a looping
    // constant. Count its edges without retaining any of the nodes.
    const edges = { added: 0, removed: 0 };
    Object.assign(window, { crossFadeEdges: edges });
    for (const method of ["connect", "disconnect"] as const) {
      AudioNode.prototype[method] = new Proxy(AudioNode.prototype[method], {
        apply(target, source, args) {
          const result = Reflect.apply(target, source, args);
          if (source instanceof AudioBufferSourceNode && source.loop && args[0] instanceof StereoPannerNode) {
            if (method === "connect") edges.added++;
            else edges.removed++;
          }
          return result;
        },
      });
    }
  });
  const profiler = process.env.STUDIO_PROFILE_AUDIO_HEAP === "1"
    ? await page.context().newCDPSession(page) : undefined;
  const samples = [];
  let previous: number[] = [];
  for (let cycle = 0; cycle < (profiler ? 36 : 12); cycle++) {
    await page.evaluate(async (cycle) => {
      const [{ getStore, resetStore }, { sampleRecording }] = await Promise.all([
        import("/src/store.ts"), import("/tests/helpers/sample-recording.ts"),
      ]);
      const { project } = getStore().state;
      const tracks = (["drums", "piano", "vocals"] as const).map((kind) => {
        const track = project.tracks.find((candidate) => candidate.kind === kind);
        if (!track) throw new Error("Missing " + kind);
        const id = kind + "-" + cycle;
        return {
          ...track, id, muted: false, solo: false, automationLanes: [],
          kitId: kind === "drums" ? "trap" : undefined,
          presetId: kind === "piano" ? "keys.soft" : undefined,
          noteClips: kind === "vocals" ? [] : [{
            id: "notes-" + id, start: 0, length: 4,
            notes: [{ note: kind === "drums" ? "kick" : "C4", time: 0, duration: 0.25, velocity: 0.8 }],
          }],
          audioClips: kind !== "vocals" ? [] : [{
            id: "audio-" + id, start: 0, durationSec: 0.1, blob: sampleRecording(44100, 0.1, 233),
          }],
        };
      });
      resetStore({
        ...project, id: "lifecycle-" + cycle, tracks, loopEnabled: false, metronome: true,
        modulationSources: [], modulationRoutings: [],
      });
    }, cycle);
    await page.getByRole("button", { name: "Play", exact: true }).first().click();
    await expect.poll(() => page.evaluate(() =>
      window.__SN_AUDIO_ENGINE_STATUS__?.playback().transportState)).toBe("started");
    const snapshot = await page.evaluate(async () => {
      const [{ audio }, { getStore }, { getPerfSnapshot }] = await Promise.all([
        import("/src/lib/audio/engine.ts"), import("/src/store.ts"), import("/src/utils/performanceDiagnostics.ts"),
      ]);
      const store = getStore();
      const [drums, keys] = store.state.project.tracks;
      const before = getPerfSnapshot().activeTransportEvents;
      for (const kit of ["lofi", "boombap", "cyberpunk", "trap"] as const) {
        const preset = kit === "lofi" || kit === "cyberpunk" ? "keys.synth" : "keys.soft";
        store.applyDrumKit(drums.id, kit);
        store.applyMelodicPreset(keys.id, preset);
        audio.triggerDrum(drums.id, "kick");
        audio.startNote(keys.id, "D4");
        await new Promise(requestAnimationFrame);
        audio.endNote(keys.id, "D4");
        const selectors = audio.getVoiceSoundSelectorSnapshot();
        if (selectors.find((v) => v.trackId === drums.id)?.kitId !== kit ||
            selectors.find((v) => v.trackId === keys.id)?.presetId !== preset) {
          throw new Error("Live selection did not reach its instrument. " + JSON.stringify({ kit, preset, selectors }));
        }
      }
      const trace = window.__SN_AUDIO_NODE_TRACE__!.snapshot();
      return {
        before, after: getPerfSnapshot().activeTransportEvents, voices: audio.getVoiceModeSnapshot().counts,
        players: trace.activeScheduledPlayers, drumVoices: trace.leanDrumVoicesActive,
        toneVoices: trace.activeTrackVoices, sources: trace.activeSourceNodes, hits: trace.leanOneShotSourcesActive,
      };
    });
    expect(snapshot.before).toHaveLength(4); // two notes, one recording, one metronome
    expect(snapshot.after).toEqual(snapshot.before);
    expect(snapshot.after.filter((id) => previous.includes(id))).toEqual([]);
    previous = snapshot.after;
    expect(snapshot).toMatchObject({ players: 1, drumVoices: 1, toneVoices: 2 });
    expect(snapshot.sources).toBeGreaterThan(0);

    const unloaded = await page.evaluate(async () => {
      const [{ audio }, { getStore, resetStore }, { getPerfSnapshot }, { getAllAutomationAddresses }] = await Promise.all([
        import("/src/lib/audio/engine.ts"), import("/src/store.ts"), import("/src/utils/performanceDiagnostics.ts"),
        import("/src/lib/plugins/automation.ts"),
      ]);
      const { project } = getStore().state;
      resetStore({
        ...project, metronome: false,
        tracks: project.tracks.map((track) => ({ ...track, noteClips: [], audioClips: [] })),
      });
      const trace = window.__SN_AUDIO_NODE_TRACE__!.snapshot();
      const ids = new Set(project.tracks.map((track) => track.id));
      const automation = getAllAutomationAddresses();
      return {
        events: getPerfSnapshot().activeTransportEvents, voices: audio.getVoiceModeSnapshot().counts,
        automation: automation.length, stale: automation.filter((key) => !ids.has(key.split(":")[0])).length,
        edges: (window as typeof window & { crossFadeEdges: { added: number; removed: number } }).crossFadeEdges,
        monitorIds: (audio as unknown as { vocalMonitorGeneration: Map<string, unknown> }).vocalMonitorGeneration.size,
        players: trace.activeScheduledPlayers, drumVoices: trace.leanDrumVoicesActive,
        toneVoices: trace.activeTrackVoices, sources: trace.activeSourceNodes, hits: trace.leanOneShotSourcesActive,
      };
    });
    expect(unloaded).toMatchObject({ events: [], players: 0, drumVoices: 0, toneVoices: 0, hits: 0, stale: 0 });
    expect(unloaded.automation).toBeGreaterThan(0);
    expect(unloaded.edges.added).toBeGreaterThan(0);
    expect(unloaded.edges.removed).toBe(unloaded.edges.added);
    // The final metronome click can finish just after the project detaches.
    await expect.poll(() => page.evaluate(() => window.__SN_AUDIO_NODE_TRACE__!.snapshot().activeSourceNodes)).toBe(0);
    if (profiler) await profiler.send("HeapProfiler.collectGarbage");
    const heap = await profiler?.send("Runtime.getHeapUsage");
    samples.push({ cycle, snapshot, unloaded, heap });
  }
  await profiler?.detach();
  await info.attach("audio-lifecycle.json", { body: JSON.stringify(samples, null, 2), contentType: "application/json" });
  expect(samples.map(({ unloaded }) => [unloaded.voices.disposed, unloaded.monitorIds])).toEqual(Array(samples.length).fill([0, 0]));
  expect(errors).toEqual([]);
});
