import { expect, test } from "@playwright/test";

test("windowed synthesis matches eager WAV samples across sustained notes, retriggers and effect tails", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/studio?disableAudio=1");
  const data = await page.evaluate(async () => {
    const [{ defaultProject }, { renderProjectPcm }] = await Promise.all([
      import("/src/store.ts"),
      import("/src/lib/audio/export.ts"),
    ]);
    const base = defaultProject();
    const track = base.tracks.find((t) => t.kind === "piano")!;
    const song = {
      ...base,
      bpm: 120,
      bars: 16,
      tracks: [
        {
          ...track,
          volume: 0.5,
          muted: false,
          solo: false,
          presetId: "keys.electric",
          sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0.2, darkSlapback: 0 },
          noteClips: [
            {
              id: "spanning",
              name: "Spanning",
              start: 0,
              length: 64,
              notes: [
                { note: "C4", time: 0, duration: 53, velocity: 0.6 },
                { note: "D4", time: 23.9, duration: 1.2, velocity: 0.4, retrigger: 3 },
                { note: "G4", time: 24, duration: 1, velocity: 0.75 },
                { note: "C5", time: 48.017, duration: 3, velocity: 0.8 },
                { note: "A3", time: 58, duration: 4, velocity: 0.6 },
              ],
            },
          ],
        },
      ],
    };
    const prototype = OfflineAudioContext.prototype;
    const suspend = prototype.suspend;
    const pauses: number[] = [];
    const progress: number[] = [];
    const render = async (signal?: AbortSignal) =>
      (
        await renderProjectPcm(
          song,
          { tailSeconds: 0, wav: { bitDepth: 16, sampleRate: 44100 }, signal },
          (step) => {
            if (step.phase === "rendering" && step.progress !== null) progress.push(step.progress);
          },
        )
      ).buffer;
    try {
      Object.defineProperty(prototype, "suspend", { configurable: true, writable: true, value: undefined });
      const reference = await render();
      prototype.suspend = function (at) {
        pauses.push(at);
        return suspend.call(this, at);
      };
      const actual = await render();
      let maxError = 0;
      const peaks = [0, 0, 0];
      for (const channel of [0, 1]) {
        const x = reference.getChannelData(channel),
          y = actual.getChannelData(channel);
        for (let i = 0; i < x.length; i++) {
          maxError = Math.max(maxError, Math.abs(x[i]! - y[i]!));
          const part = Math.min(2, Math.floor(i / (12 * 44100)));
          peaks[part] = Math.max(peaks[part]!, Math.abs(y[i]!));
        }
      }
      const stop = new AbortController();
      prototype.suspend = async function (at) {
        await suspend.call(this, at);
        stop.abort();
      };
      const aborted = await render(stop.signal).then(
        () => "",
        (e: Error) => e.name,
      );
      return { pauses, progress, aborted, maxError, peaks, frames: actual.length };
    } finally {
      prototype.suspend = suspend;
    }
  });
  expect(data.aborted).toBe("AbortError");
  expect(data.pauses).toEqual([11, 23]);
  expect(data.progress).toHaveLength(2);
  expect(data.progress[0]).toBeCloseTo(11 / 32, 3);
  expect(data.progress[1]).toBeCloseTo(23 / 32, 3);
  expect(data.peaks.every((peak) => peak > 0.01)).toBe(true);
  expect(data.frames).toBe(44100 * 32);
  expect(data.maxError).toBeLessThan(1 / 32768);
});
