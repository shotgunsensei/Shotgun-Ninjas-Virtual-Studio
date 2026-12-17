import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeWav, encodeWavWindows } from "../src/lib/export/wav";

test("windows keep one file header, peak normalization, dither, metadata and odd padding", async () => {
  const frames = 32777;
  const data = Float32Array.from({ length: frames }, (_, i) => Math.sin(i / 32) * (i > 20000 ? .88 : .13));
  data[250] = NaN;
  for (const bitDepth of [16, 24, 32] as const) {
    const source = { length: frames, numberOfChannels: 1, sampleRate: 48000, getChannelData: () => data };
    const options = { bitDepth, normalize: true, dither: bitDepth !== 32, metadata: { title: "Test × 3" } };
    const whole = await encodeWav(source, 0, options);
    const progress: number[] = [];
    const joined = await encodeWavWindows(frames, 48000, 1, async function* () {
      yield [data.subarray(0, 503)];
      yield [data.subarray(503, 4096)];
      yield [data.subarray(4096)];
    }, options, value => progress.push(value));
    assert.equal(joined.nonFiniteSamples, 1);
    assert.equal(joined.sourcePeak, whole.sourcePeak);
    assert.deepEqual(await joined.blob.arrayBuffer(), await whole.blob.arrayBuffer());
    assert.equal(progress.at(-1), 1);
    assert.deepEqual(progress, [...progress].sort((a,b) => a - b));
  }
});

test("a missing window, incomplete channels, cancellation and RIFF overflow never return a partial download", async () => {
  let pulled = false;
  const channel = new Float32Array(2);
  async function* windows() { pulled = true; yield [channel]; }
  await assert.rejects(encodeWavWindows(2 ** 31, 48000, 1, windows), /RIFF/);
  assert.equal(pulled, false);
  await assert.rejects(encodeWavWindows(3, 48000, 1, windows), /incomplete/);
  await assert.rejects(encodeWavWindows(2, 48000, 2, windows), /incomplete/);
  const controller = new AbortController();
  await assert.rejects(encodeWavWindows(4, 48000, 1, async function* () {
    yield [channel];
    controller.abort();
    yield [channel];
  }, {}, undefined, controller.signal), { name: "AbortError" });
});
