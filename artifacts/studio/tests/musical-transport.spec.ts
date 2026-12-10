import { expect, test, type Page } from "@playwright/test";
import type { NoteEvent } from "../src/types";

async function openStudio(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false }));
  });
  await page.goto("/studio?snFirstPlayTrace=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#studio-main-content")).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    try {
      return Boolean(getStore().state.project);
    } catch {
      return false;
    }
  })).toBe(true);
}

test("arrangement notes and audio clips retain sub-tick offsets on the same clock", async ({ page }) => {
  await openStudio(page);
  const stoppedBeat = await page.evaluate(async () => {
    const [{ audio }, { getStore, resetStore }, { sampleRecording }] = await Promise.all([
      import("/src/lib/audio/engine.ts"),
      import("/src/store.ts"),
      import("/tests/helpers/sample-recording.ts"),
    ]);
    const project = getStore().state.project;
    const drums = project.tracks.find((track) => track.kind === "drums");
    const vocals = project.tracks.find((track) => track.kind === "vocals");
    if (!drums || !vocals) throw new Error("Expected drum and vocal tracks in Studio.");
    resetStore({
      ...project,
      bpm: 120,
      loopEnabled: false,
      metronome: false,
      globalGroove: undefined,
      tracks: [
        {
          ...drums,
          audioClips: [],
          noteClips: [{ id: "fractional-notes", start: 0.25, length: 1, notes: [
            { time: 0, note: "kick", duration: 0.25, velocity: 0.9 },
            { time: 2 / 1024, note: "kick", duration: 0.25, velocity: 0.9 },
          ] }],
        },
        {
          ...vocals,
          noteClips: [],
          audioClips: [{
            id: "fractional-audio", start: 0.25 + 1 / 1024, durationSec: 0.1,
            blob: sampleRecording(44_100, 0.1, 233),
          }],
        },
      ],
    });
    audio.seekToBeat(0.125 + 1 / 1024);
    const stoppedBeat = audio.positionBeats();
    audio.seekToBeat(0);
    return stoppedBeat;
  });
  expect(stoppedBeat).toBeCloseTo(0.125 + 1 / 1024, 10);

  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  const callbackTimes = () => page.evaluate(() => {
    const events = window.__SN_FIRST_PLAY_TRACE__?.dump() ?? [];
    function times(phase: string, clipId: string) {
      return events.filter((event) => event.phase === phase && event.detail?.clipId === clipId)
        .map((event) => Number(event.detail?.audioTime));
    }
    return {
      notes: times("transport-callback:note-clip", "fractional-notes"),
      audio: times("transport-callback:audio-clip", "fractional-audio"),
    };
  });
  await expect.poll(callbackTimes).toMatchObject({ notes: [expect.any(Number), expect.any(Number)], audio: [expect.any(Number)] });
  const { notes, audio } = await callbackTimes();
  expect(audio[0] - notes[0]).toBeCloseTo(1 / 2048, 6);
  expect(notes[1] - notes[0]).toBeCloseTo(1 / 1024, 6);
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
});

test("mapped note release crosses a loop wrap and pending releases cancel on Stop", async ({ page }) => {
  await openStudio(page);
  type Event = { kind: "attack" | "release" | "cancel"; started: number; audioTime?: number; observed: number };
  await page.evaluate(async () => {
    const [{ audio }, { SampleInstrumentVoice }, { getStore, resetStore }, { sampleRecording }, { resolveNativeAudioContext }] = await Promise.all([
      import("/src/lib/audio/engine.ts"),
      import("/src/lib/audio/sampleInstrumentVoice.ts"),
      import("/src/store.ts"),
      import("/tests/helpers/sample-recording.ts"),
      import("/src/lib/audio/toneConnection.ts"),
    ]);
    const project = getStore().state.project;
    const piano = project.tracks.find((track) => track.kind === "piano");
    if (!piano) throw new Error("Expected a piano track.");
    const blob = sampleRecording(44_100, 0.1, 440);
    const samples = ["attack", "release"].map((id) => ({
      id, name: id, blobKey: `mapped-test:${id}`, durationSec: 0.1, createdAt: Date.now(), blob,
    }));
    const region = { lowKey: 0, highKey: 127, lowVelocity: 1, highVelocity: 127, rootNote: 69 };
    const track = {
      ...piano,
      presetId: undefined,
      automationLanes: [],
      audioClips: [],
      noteClips: [{ id: "mapped-release", start: 0, length: 1, notes: [
        { time: 0.25, note: "A4", duration: 2.5, velocity: 0.85 },
      ] }],
      sampleInstrument: {
        rootNote: 69, blobKey: samples[0].blobKey,
        definition: {
          id: "mapped-release-test", name: "Mapped loop test", family: "imported" as const,
          version: 1 as const, source: "sfz" as const, license: "user-provided" as const, polyphony: 8,
          assets: samples.map((sample) => ({ id: sample.id, blobKey: sample.blobKey, path: `${sample.name}.wav`, bytes: blob.size })),
          zones: [
            { ...region, sampleId: "attack", trigger: "attack" as const, loop: { start: 0.02, end: 0.08 } },
            { ...region, sampleId: "release", trigger: "release" as const },
          ],
        },
      },
    };
    resetStore({
      ...project, bpm: 120, loopEnabled: true, loopStartBeat: 0, loopEndBeat: 1,
      metronome: false, globalGroove: undefined, samples, modulationSources: [], modulationRoutings: [], tracks: [track],
    });
    audio.ensureTrack(track, { mode: "tone", reason: "mapped-release-test", allowHeavy: true });

    const events: Event[] = [];
    const ctx = resolveNativeAudioContext();
    Object.assign(window, { studioMappedReleaseEvents: events, studioMappedReleaseTime: () => ctx.currentTime });
    const proto = SampleInstrumentVoice.prototype;
    const begin = proto.beginMappedArrangementNote;
    const end = proto.endMappedArrangementNote;
    const cancel = proto.cancelMappedArrangementNote;
    const attacks = new WeakMap<object, number>();
    proto.beginMappedArrangementNote = function (...args) {
      const token = begin.apply(this, args);
      if (token) {
        attacks.set(token, args[1]);
        events.push({ kind: "attack", started: args[1], observed: ctx.currentTime });
      }
      return token;
    };
    proto.endMappedArrangementNote = function (token, time) {
      events.push({ kind: "release", started: attacks.get(token)!, audioTime: time, observed: ctx.currentTime });
      return end.call(this, token, time);
    };
    proto.cancelMappedArrangementNote = function (token) {
      events.push({ kind: "cancel", started: attacks.get(token)!, observed: ctx.currentTime });
      return cancel.call(this, token);
    };
  });

  await expect.poll(() => page.evaluate(() => window.__SN_AUDIO_ENGINE_STATUS__?.sampledInstruments()[0]?.status)).toBe("ready");
  const observedEvents = () => page.evaluate(() => (
    window as typeof window & { studioMappedReleaseEvents: Event[] }
  ).studioMappedReleaseEvents);
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await expect.poll(async () => (await observedEvents()).some((event) => event.kind === "release")).toBe(true);
  const events = await observedEvents();
  const attack = events.find((event) => event.kind === "attack")!;
  const release = events.find((event) => event.kind === "release")!;
  expect(events.filter((event) => event.kind === "attack").length).toBeGreaterThan(1);
  expect(release.started).toBe(attack.started);
  expect(release.audioTime! - attack.started).toBeCloseTo(1.25, 3);
  expect(release.observed - attack.observed).toBeGreaterThan(0.5);

  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  const stoppedEvents = await observedEvents();
  const cancelled = stoppedEvents.filter((event) => event.kind === "cancel");
  expect(cancelled.length).toBeGreaterThan(0);
  const lastCancelledAt = Math.max(...cancelled.map((event) => event.started));
  await expect.poll(() => page.evaluate(() => (
    window as typeof window & { studioMappedReleaseTime: () => number }
  ).studioMappedReleaseTime())).toBeGreaterThan(lastCancelledAt + 1.3);
  expect(await observedEvents()).toEqual(stoppedEvents);
  await expect.poll(() => page.evaluate(() => window.__SN_AUDIO_ENGINE_STATUS__?.sampledInstruments()[0]?.activeSources)).toBe(0);
});

async function playMappedRetriggerFixture(page: Page, notes: NoteEvent[], action: "seek" | "pause") {
  await openStudio(page);
  await page.evaluate(async ({ notes, action }) => {
    const [
      { audio },
      { SampleInstrumentVoice },
      { importSfz },
      { getStore, resetStore },
      { instrumentWave },
      { resolveNativeAudioContext },
    ] = await Promise.all([
      import("/src/lib/audio/engine.ts"),
      import("/src/lib/audio/sampleInstrumentVoice.ts"),
      import("/src/lib/audio/instrumentImport.ts"),
      import("/src/store.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
      import("/src/lib/audio/toneConnection.ts"),
    ]);
    const imported = await importSfz(
      new File(["<region> sample=hit.wav pitch_keycenter=A4"], "Seek test.sfz"),
      [instrumentWave("hit.wav", 0.2)],
    );
    const project = getStore().state.project;
    const piano = project.tracks.find((track) => track.kind === "piano")!;
    const track = {
      ...piano,
      presetId: undefined,
      automationLanes: [],
      audioClips: [],
      noteClips: [{
        id: "retrigger-transport",
        start: 0,
        length: 8,
        notes,
      }],
      sampleInstrument: imported.instrument,
    };
    resetStore({
      ...project,
      bpm: 120,
      loopEnabled: false,
      metronome: false,
      globalGroove: undefined,
      samples: imported.samples,
      tracks: [track],
    });
    audio.ensureTrack(track, { mode: "tone", reason: "mapped-seek-test" });

    const trace: { attacks: { note: string; time: number }[]; pausedBeat?: number } = { attacks: [] };
    const context = resolveNativeAudioContext();
    Object.assign(window, {
      studioMappedControlTrace: trace,
      studioMappedControlNow: () => context.currentTime,
    });
    const originalBegin = SampleInstrumentVoice.prototype.beginMappedArrangementNote;
    SampleInstrumentVoice.prototype.beginMappedArrangementNote = function (...args) {
      const token = originalBegin.apply(this, args);
      if (token) {
        trace.attacks.push({ note: String(args[0]), time: args[1] });
        if (trace.attacks.length === 1) queueMicrotask(() => {
          if (action === "seek") {
            audio.seekToBeat(6);
          } else {
            audio.pause();
            trace.pausedBeat = audio.positionBeats();
          }
        });
      }
      return token;
    };
  }, { notes, action });

  await expect.poll(() => page.evaluate(() => window.__SN_AUDIO_ENGINE_STATUS__?.sampledInstruments()[0]?.status)).toBe("ready");
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  return () => page.evaluate(() => {
    const instrument = window as typeof window & {
      studioMappedControlTrace: { attacks: { note: string; time: number }[]; pausedBeat?: number };
      studioMappedControlNow: () => number;
    };
    return { ...instrument.studioMappedControlTrace, now: instrument.studioMappedControlNow() };
  });
}

test("seeking during a mapped retrigger cancels the remaining hits from the old position", async ({ page }) => {
  const state = await playMappedRetriggerFixture(page, [
    { time: 0.25, note: "A4", duration: 4, velocity: 0.8, retrigger: 4 },
    { time: 6.25, note: "A5", duration: 0.25, velocity: 0.8 },
  ], "seek");
  await expect.poll(async () => (await state()).attacks.some(({ note }) => note === "A5")).toBe(true);
  const first = (await state()).attacks[0];
  await expect.poll(async () => (await state()).now - first.time).toBeGreaterThan(1.7);
  expect((await state()).attacks.map(({ note }) => note)).toEqual(["A4", "A5"]);
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
});

test("mapped retriggers before the effective pause position still play", async ({ page }) => {
  const start = 0.25;
  const spacing = 0.07;
  const hits = 8;
  const state = await playMappedRetriggerFixture(page, [
    { time: start, note: "A4", duration: spacing * hits, velocity: 0.8, retrigger: hits },
  ], "pause");
  await expect.poll(async () => (await state()).pausedBeat).toBeGreaterThan(start);
  const initial = await state();
  const dueHits = Array.from({ length: hits }, (_, index) => start + spacing * index)
    .filter((beat) => beat < initial.pausedBeat! - 1e-6).length;
  expect(dueHits).toBeGreaterThan(1);
  expect(dueHits).toBeLessThan(hits);
  await expect.poll(async () => (await state()).now - initial.attacks[0].time).toBeGreaterThan(0.5);
  expect((await state()).attacks).toHaveLength(dueHits);
});
