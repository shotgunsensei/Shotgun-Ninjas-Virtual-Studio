import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio?snExportTrace=1", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
});

test("a ranged mix and bus stem retain insert history while encoding only the selected output", async ({ page }, testInfo) => {
  const result = await page.evaluate(async () => {
    const [{ defaultProject }, { renderProject, renderStemForBus }, { DEFAULT_MASTER_BUS }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/audio/export.ts"),
      import("/src/lib/audio/master-defaults.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const base = defaultProject();
    const source = base.tracks.find((track) => track.kind === "vocals")!;
    const clips = [
      { start: 0.5, durationSec: 0.3, frequency: 780 },
      // Entirely before the export, but close enough to leave a low-frequency filter tail.
      { start: 1.89, durationSec: 0.108, frequency: 41 },
      { start: 2.25, durationSec: 0.35, frequency: 95 },
    ].map(({ start, durationSec, frequency }, index) => ({
      id: `warm-clip-${index}`, blobKey: `warm-blob-${index}`, start, durationSec,
      blob: instrumentWave(`tone-${frequency}.wav`, durationSec, [frequency], 20_000),
    }));
    const bus = {
      id: "warm", kind: "group" as const, name: "Warm", volume: 1, pan: 0, muted: false,
      inserts: [
        { id: "low", kind: "lowpass" as const, enabled: true, frequency: 42 },
        { id: "comp", kind: "compressor" as const, enabled: true, threshold: -25, ratio: 4 },
      ],
    };
    const project = {
      ...base, bpm: 60, bars: 3, loopEnabled: true, loopStartBeat: 2, loopEndBeat: 3,
      modulationSources: [], modulationRoutings: [],
      masterVolume: 1, masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false, softClip: false, limiterThresholdDb: 0 },
      tracks: [{
        ...source, id: "warm-input", muted: false, volume: 1, pan: 0, outputBusId: bus.id, audioClips: clips,
        noteClips: [], sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
        fx: { reverb: 0, delay: 0, filter: 1 }, fxRack: {},
      }],
      mixerBuses: [bus],
    };
    const rate = 44_100;
    const decode = async (blob: Blob) => {
      const context = new OfflineAudioContext(2, 1, rate);
      return context.decodeAudioData(await blob.arrayBuffer());
    };
    const full = (await decode((await renderProject(project, "wav")).blob)).getChannelData(0);
    const range = await decode((await renderProject(project, "wav", undefined, { loopOnly: true })).blob);
    const preflight = window.__SN_EXPORT_TRACE__!.snapshot().lastPreflight;
    const stemRange = await decode(await renderStemForBus(project, bus.id, { customStartBeat: 2, customEndBeat: 3 }));
    const mp3 = await decode((await renderProject(project, "mp3", undefined, { loopOnly: true })).blob);
    const direct = {
      ...project, mixerBuses: [{ ...bus, inserts: bus.inserts.map((insert) => ({ ...insert, enabled: false })) }],
    };
    const bypass = await decode((await renderProject(direct, "wav", undefined, { loopOnly: true })).blob);
    const bypassPreRoll = window.__SN_EXPORT_TRACE__!.snapshot().lastPreflight!.preRollSec;
    // A far-away range allocates at most six seconds of warm-up, even when
    // the original project is much longer than the export renderer's limit.
    await renderProject({ ...project, bars: 10_000 }, "wav", undefined, { customStartBeat: 30_000, customEndBeat: 30_001 });
    const farPreRoll = window.__SN_EXPORT_TRACE__!.snapshot().lastPreflight!.preRollSec;

    function peak(samples: Float32Array, from: number, to: number) {
      let value = 0;
      for (const sample of samples.subarray(Math.round(from * rate), Math.round(to * rate))) value = Math.max(value, Math.abs(sample));
      return value;
    }
    const firstOutput = range.getChannelData(0);
    const stemOutput = stemRange.getChannelData(0);
    let cropMaxDelta = 0;
    let stemMaxDelta = 0;
    for (let frame = 0; frame < firstOutput.length; frame++) {
      cropMaxDelta = Math.max(cropMaxDelta, Math.abs(firstOutput[frame] - full[2 * rate + frame]));
      stemMaxDelta = Math.max(stemMaxDelta, Math.abs(firstOutput[frame] - stemOutput[frame]));
    }
    return {
      frames: range.length, stemFrames: stemRange.length, mp3Duration: mp3.duration, preflight,
      cropMaxDelta, stemMaxDelta, bypassPreRoll, farPreRoll,
      tailPeak: peak(firstOutput, 0.025, 0.07), bypassStartPeak: peak(bypass.getChannelData(0), 0, 0.07),
      quietAfterTail: peak(firstOutput, 0.16, 0.24),
      mp3Audible: peak(mp3.getChannelData(0), 0.28, 0.6),
    };
  });

  await testInfo.attach("range-preroll-measurements", { body: JSON.stringify(result, null, 2), contentType: "application/json" });
  expect(result.frames).toBe(4 * 44_100);
  expect(result.stemFrames).toBe(result.frames);
  expect(result.mp3Duration).toBeGreaterThanOrEqual(4);
  expect(result.mp3Duration).toBeLessThan(4.1);
  expect(result.preflight?.preRollSec).toBe(2);
  expect(result.preflight?.mixerLatencyFrames).toBe(264);
  expect(result.tailPeak).toBeGreaterThan(0.003);
  expect(result.bypassStartPeak).toBeLessThan(1 / 32768);
  expect(result.bypassPreRoll).toBe(0);
  expect(result.quietAfterTail).toBeLessThan(0.0001);
  expect(result.mp3Audible).toBeGreaterThan(0.003);
  expect(result.cropMaxDelta).toBeLessThanOrEqual(1 / 32768);
  expect(result.stemMaxDelta).toBeLessThanOrEqual(1 / 32768);
  expect(result.farPreRoll).toBeGreaterThan(5.99);
  expect(result.farPreRoll).toBeLessThanOrEqual(6);
});

test("ranged inserts warm from a held note's attack and report a history limit", async ({ page }, testInfo) => {
  const measured = await page.evaluate(async () => {
    const [{ defaultProject }, { exportStemsZip, renderProject }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/audio/export.ts"),
    ]);
    const base = defaultProject();
    const source = base.tracks.find((track) => track.kind === "bass")!;
    const projectWithHold = (duration: number) => ({
      ...base, bpm: 60, bars: Math.ceil((duration + 2) / 4), loopEnabled: false,
      modulationSources: [], modulationRoutings: [],
      tracks: [{
        ...source, id: "held-input", muted: false, volume: 0.9, pan: 0, outputBusId: "warm",
        preset: "sub", presetId: "bass.sub", groove: undefined, audioClips: [],
        noteClips: [{
          id: "held-note", name: "Sustain", start: 0, length: duration + 2,
          notes: [{ time: 1, duration, note: "A2", velocity: 0.8 }],
        }],
        sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
        fx: { reverb: 0, delay: 0, filter: 1 }, fxRack: {},
      }],
      globalGroove: undefined,
      mixerBuses: [{
        id: "warm", kind: "group" as const, name: "Warm", volume: 1, pan: 0, muted: false,
        inserts: [{ id: "high", kind: "highpass" as const, enabled: true, frequency: 50 }],
      }],
    });
    const rate = 44_100;
    const samples = async (blob: Blob) => {
      const context = new OfflineAudioContext(2, 1, rate);
      return (await context.decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
    };
    const project = projectWithHold(11);
    const full = await samples((await renderProject(project, "wav")).blob);
    const range = await samples((await renderProject(project, "wav", undefined, { customStartBeat: 10, customEndBeat: 11 })).blob);
    const recoveredPreRoll = window.__SN_EXPORT_TRACE__!.snapshot().lastPreflight!.preRollSec;
    let cropMaxDelta = 0;
    let holdPeak = 0;
    for (let frame = 0; frame < range.length; frame++) {
      holdPeak = Math.max(holdPeak, Math.abs(range[frame]));
      cropMaxDelta = Math.max(cropMaxDelta, Math.abs(full[10 * rate + frame] - range[frame]));
    }
    const longProject = projectWithHold(37);
    const longRange = { customStartBeat: 35, customEndBeat: 36 };
    const overBudget = await renderProject(longProject, "wav", undefined, longRange);
    const cappedPreRoll = window.__SN_EXPORT_TRACE__!.snapshot().lastPreflight!.preRollSec;
    const stems = await exportStemsZip(longProject, longRange);
    const archiveText = new TextDecoder().decode(await stems.arrayBuffer());
    return { recoveredPreRoll, cappedPreRoll, cropMaxDelta, holdPeak, warnings: overBudget.warnings ?? [],
      stemWarning: archiveText.includes("render-warnings.txt") && archiveText.includes("sustained note or pad"),
    };
  });
  await testInfo.attach("range-held-note-measurements", { body: JSON.stringify(measured, null, 2), contentType: "application/json" });
  expect(measured.recoveredPreRoll).toBeGreaterThanOrEqual(9);
  expect(measured.recoveredPreRoll).toBeLessThan(9.003);
  expect(measured.holdPeak).toBeGreaterThan(0.005);
  expect(measured.cropMaxDelta).toBeLessThanOrEqual(1 / 32768);
  expect(measured.cappedPreRoll).toBeGreaterThan(29.99);
  expect(measured.cappedPreRoll).toBeLessThanOrEqual(30);
  expect(measured.warnings.some((warning) => warning.includes("sustained note or pad"))).toBe(true);
  expect(measured.stemWarning).toBe(true);
});
