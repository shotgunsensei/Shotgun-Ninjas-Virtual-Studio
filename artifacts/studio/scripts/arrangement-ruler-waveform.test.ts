import assert from "node:assert/strict";
import { test } from "node:test";
import { timeRulerTicks } from "../src/lib/project/arrangementRuler";
import { calculateWaveformPeaks, waveformLevelForView } from "../src/lib/audio/waveformPeaks";

test("elapsed-time ruler positions stay on project beats as zoom changes", () => {
  const dense = timeRulerTicks(16, 120, 48);
  assert.deepEqual(dense.slice(0, 3), [
    { beat: 0, label: "0:00" },
    { beat: 2, label: "0:01" },
    { beat: 4, label: "0:02" },
  ]);
  assert.deepEqual(timeRulerTicks(16, 120, 16), [
    { beat: 0, label: "0:00" },
    { beat: 4, label: "0:02" },
    { beat: 8, label: "0:04" },
    { beat: 12, label: "0:06" },
    { beat: 16, label: "0:08" },
  ]);
  assert.deepEqual(timeRulerTicks(16, 0, 16), []);
  assert.deepEqual(timeRulerTicks(90, 90, 64).at(-1), { beat: 90, label: "1:00" });
});

test("waveform levels keep tail transients and bound clip trim and zoom detail", async () => {
  const pcm = new Float32Array(25_003);
  pcm[0] = -1;
  pcm[pcm.length - 1] = 0.75;
  const peaks = await calculateWaveformPeaks(pcm, 1.5);
  assert.equal(peaks.durationSec, 1.5);
  assert.deepEqual(peaks.levels.map(({ mins }) => mins.length), [128, 256, 512, 1024, 2048, 4096, 8192]);
  for (const level of peaks.levels) {
    assert.equal(level.mins[0], -1);
    assert.equal(level.maxes.at(-1), 0.75);
  }
  assert.equal(waveformLevelForView(peaks, 1, 400).mins.length, 512);
  assert.equal(waveformLevelForView(peaks, 0.25, 400).mins.length, 2048);
  assert.equal(waveformLevelForView(peaks, 0.01, 400).mins.length, 8192);
  const short = await calculateWaveformPeaks(Float32Array.of(0.5), 0.001);
  assert.equal(waveformLevelForView(short, 1, 100).maxes[0], 0.5);
});
