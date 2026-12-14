import { expect, test } from "@playwright/test";

test("Ninja Producer linear faders, pan and kick ducking reach offline excerpts, exports and drum sends", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("/studio?disableAudio=1");
  const result = await page.evaluate(async () => {
    const [{ defaultProject }, { renderProjectPcm, renderProject }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"),
      import("/src/lib/audio/export.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const original = defaultProject();
    const stem = {
      ...original.tracks.find((t) => t.kind === "vocals")!,
      volume: 0.1,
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
          durationSec: 4,
          blob: instrumentWave("flat.wav", 4, [440, 440], 3800),
        },
      ],
    };
    const project = {
      ...original,
      tracks: [stem],
      bpm: 120,
      bars: 2,
      masterVolume: 1,
      masterBus: {
        ...original.masterBus,
        glueEnabled: false,
        limiterThresholdDb: 0,
        limiterGainDb: 0,
        softClip: false,
        oversample: false,
        width: 1,
      },
      mixerBuses: [],
    };
    const lane = (param: string, points: number[][]) => ({
      id: param,
      interpolation: "linear",
      param,
      breakpoints: points.map(([beat, value]) => ({ beat, value })),
    });
    // One continuous ramp, a narrow duck and recovery, then hard-right pan.
    const volume = lane("volume", [
      [0, 0.2],
      [4, 1],
      [4.05, 0.15],
      [4.25, 0.15],
      [4.4, 1],
    ]);
    const pan = lane("pan", [
      [0, 0.5],
      [5, 0.5],
      [6, 1],
    ]);
    const section = (automationLanes: ReturnType<typeof lane>[]) => ({
      ...project,
      tracks: [{ ...stem, automationLanes }],
    });
    const song = section([volume, pan]);
    const opts = { tailSeconds: 0, wav: { bitDepth: 32, sampleRate: 48_000, normalize: false } };
    const render = (p: typeof song, start = 0, end = 8) =>
      renderProjectPcm(p, { ...opts, customStartBeat: start, customEndBeat: end });
    const level = (b: AudioBuffer, sec: number, channel = 0) => {
      const x = b.getChannelData(channel);
      const first = Math.round(sec * b.sampleRate),
        count = Math.round(0.03 * b.sampleRate);
      let power = 0;
      for (let i = 0; i < count; i++) power += x[first + i] ** 2;
      return Math.sqrt(power / count);
    };
    const full = await render(song);
    const range = await render(song, 2, 3.9);
    const wav = await renderProject(song, "wav", undefined, opts);
    const decoder = new OfflineAudioContext(2, 1, 48_000);
    const downloaded = await decoder.decodeAudioData(await wav.blob.arrayBuffer());
    const unsupported = await render(
      section([volume, { ...pan, interpolation: "smooth" }, lane("pitch", [[0, 0.9]])]),
    );
    const modulated = await render({
      ...song,
      modulationRoutings: [{ id: "routing", sourceId: "lfo", param: "volume", trackId: stem.id, depth: 0.5 }],
    });
    const excess = await render(
      section([
        lane(
          "volume",
          Array.from({ length: 4097 }, (_, i) => [i * 0.001, 0.8]),
        ),
      ]),
    );
    const drum = {
      ...stem,
      kind: "drums",
      volume: 1,
      preset: "trap",
      audioClips: [],
      noteClips: [
        { id: "notes", start: 0, length: 4, notes: [{ note: "kick", time: 0, duration: 0.3, velocity: 1 }] },
      ],
      pieceSettings: { kick: { delaySend: 1, reverbSend: 1 } },
      automationLanes: [
        lane("volume", [
          [0, 0],
          [4, 0],
        ]),
      ],
    };
    const muted = await render({ ...song, tracks: [drum] }, 0, 4);
    const audible = await render({ ...song, tracks: [{ ...drum, automationLanes: [] }] }, 0, 4);
    const hat = {
      ...song,
      tracks: [
        {
          ...drum,
          automationLanes: [],
          pieceSettings: {},
          noteClips: [
            {
              id: "noise",
              start: 0,
              length: 2,
              notes: [0, 1].map((time) => ({ note: "hat", time, duration: 0.1, velocity: 1 })),
            },
          ],
        },
      ],
    };
    const a = (await render(hat, 0, 2)).buffer;
    const b = (await render(hat, 0, 2)).buffer;
    const first = a.getChannelData(0),
      second = b.getChannelData(0);
    let dot = 0,
      x = 0,
      y = 0;
    for (let i = 0; i < first.length / 2; i++) {
      const sample = first[i + first.length / 2]!;
      dot += first[i]! * sample;
      x += first[i]! ** 2;
      y += sample ** 2;
    }
    const peak = (b: AudioBuffer) => b.getChannelData(0).reduce((p, v) => Math.max(p, Math.abs(v)), 0);
    return {
      modulated: modulated.warnings,
      warnings: full.warnings,
      unsupported: unsupported.warnings,
      excess: excess.warnings,
      during: level(full.buffer, 2.06),
      after: level(full.buffer, 2.4),
      // Compare both ends of an interior ramp after the compressors warm up.
      start: level(full.buffer, 0.1),
      mid: level(full.buffer, 1.4),
      custom: level(range.buffer, 0.4),
      late: level(full.buffer, 1.8),
      customLate: level(range.buffer, 0.8),
      left: level(full.buffer, 3.4),
      right: level(full.buffer, 3.4, 1),
      wavDuring: level(downloaded, 2.06),
      wavAfter: level(downloaded, 2.4),
      partialDuring: level(unsupported.buffer, 2.06),
      partialAfter: level(unsupported.buffer, 2.4),
      static: level(excess.buffer, 1),
      muted: peak(muted.buffer),
      audible: peak(audible.buffer),
      hat: peak(a),
      repeatable: first.every((v, i) => v === second[i]),
      similarity: Math.abs(dot / Math.sqrt(x * y)),
    };
  });
  expect(result.warnings.join(" ")).not.toMatch(/automation/i);
  expect(result.unsupported.join(" ")).toMatch(/automation/i);
  expect(result.excess.join(" ")).toMatch(/automation/i);
  expect(result.modulated.join(" ")).toMatch(/modulation/i);
  expect(result.mid).toBeGreaterThan(result.start * 2);
  expect(result.custom).toBeCloseTo(result.mid, 4);
  expect(result.customLate).toBeCloseTo(result.late, 4);
  expect(result.after).toBeGreaterThan(result.during * 5);
  expect(result.partialAfter).toBeGreaterThan(result.partialDuring * 5);
  expect(result.static).toBeCloseTo(result.after * 0.1, 3);
  expect(result.wavDuring).toBeCloseTo(result.during, 4);
  expect(result.wavAfter).toBeCloseTo(result.after, 4);
  expect(result.right).toBeGreaterThan(0.02);
  expect(result.left).toBeLessThan(result.right * 0.01);
  expect(result.audible).toBeGreaterThan(0.001);
  expect(result.muted).toBeLessThan(0.000001);
  expect(result.hat).toBeGreaterThan(0.001);
  expect(result.repeatable).toBe(true);
  expect(result.similarity).toBeLessThan(0.5);
});
