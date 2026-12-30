import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import {
  SAMPLE_PROCESSOR_CODE,
  SAMPLE_QUEUE_SIZE,
  SAMPLE_VOICES,
  type SamplePlayerStats,
} from "../src/lib/audio/worklet-sample-processor";

function samplePlayer(...samples: number[][]) {
  return timedPlayer(undefined, ...samples);
}

function timedPlayer(timer: { now(): number } | undefined, ...samples: number[][]) {
  let snapshot: SamplePlayerStats;
  let processor: {
    port: { onmessage: null | ((e: { data: object }) => void) };
    process(input: never[], output: Float32Array[][]): boolean;
  };
  let closed = false;
  const env = {
    performance: timer,
    sampleRate: 48000,
    currentFrame: 0,
    Float32Array,
    AudioWorkletProcessor: class {
      port = {
        close: () => {
          closed = true;
        },
        postMessage: (data: SamplePlayerStats) => {
          snapshot = data;
        },
      };
    },
    registerProcessor: (id: string, Type: new () => typeof processor) => {
      assert.equal(id, "sn-sample-player");
      processor = new Type();
    },
  };
  runInNewContext(SAMPLE_PROCESSOR_CODE, env);
  const send = (data: object) => processor.port.onmessage?.({ data });
  send({ type: "load", channels: samples.map((s) => Float32Array.from(s)) });
  return {
    send,
    hit(frame: number, amplitude = 1, playbackRate = 1) {
      send({
        type: "play",
        audioTime: frame / env.sampleRate,
        amplitude,
        playbackRate,
      });
    },
    run(size: number, skip = 0) {
      const left = new Float32Array(size).fill(NaN);
      const right = new Float32Array(size).fill(NaN);
      env.currentFrame += skip;
      assert.equal(processor.process([], [[left, right]]), true);
      env.currentFrame += size;
      return { left, right };
    },
    stats() {
      send({ type: "stats" });
      return snapshot;
    },
    dispose() {
      send({ type: "dispose" });
      assert.equal(closed, true);
      assert.equal(processor.port.onmessage, null);
      assert.equal(processor.process([], [[new Float32Array(1)]]), false);
    },
  };
}

test("block timing needs an independent timer and follows the actual frame budget", () => {
  const unavailable = samplePlayer([1]);
  unavailable.run(128);
  assert.equal(unavailable.stats().overBudget, null);
  const times = [0, 3, 4, 7];
  const p = timedPlayer({ now: () => times.shift()! }, [1], [-1]);
  p.hit(0);
  p.run(128);
  p.run(768);
  assert.equal(p.stats().pcmBytes, 8);
  assert.equal(p.stats().overBudget, 1);
  assert.equal(p.stats().measuredBlocks, 2);
  assert.equal(p.stats().maxBlockMs, 3);
  assert.equal(p.stats().peakPending, 1);
});

test("worklet plays at the exact frame in nonuniform blocks and preserves channel polarity", () => {
  const p = samplePlayer([1, 0.5, 0.25], [-1, -0.5, -0.25]);
  p.hit(128, 0.5);
  p.hit(31, 0);
  p.hit(91, 0.25);
  p.hit(127);
  const first = p.run(128);
  assert.equal(p.stats().pending, 1);
  assert.equal(
    first.left.findIndex((x) => x !== 0),
    91,
  );
  assert.equal(first.left[91], 0.25);
  assert.equal(first.right[91], -0.25);
  assert.equal(first.left[127], 1);
  const second = p.run(37);
  assert.deepEqual([...second.left.slice(0, 4)], [1, 0.5, 0.125, 0]);
  assert.deepEqual([...second.right.slice(0, 4)], [-1, -0.5, -0.125, 0]);
  assert.equal(p.stats().active, 0);
  assert.equal(p.stats().starts, 3);
  assert.equal(p.stats().late, 0);
  assert.equal(p.stats().renderedFrames, 165);
  assert.equal(p.stats().lastQuantum, 37);
  assert.equal(p.stats().discontinuities, 0);
});

test("worklet interpolates fractional positions, counts missed frames and cancels pending hits", () => {
  const p = samplePlayer([1, 0, -1]);
  p.run(64);
  p.hit(44, 0.5, 0.5);
  p.hit(500);
  const result = p.run(5, 2);
  assert.deepEqual([...result.left], [0.5, 0.25, 0, -0.25, -0.5]);
  assert.deepEqual(result.right, result.left);
  assert.equal(p.stats().discontinuities, 1);
  assert.equal(p.stats().late, 1);
  assert.equal(p.stats().maxLateFrames, 22);
  p.send({ type: "stop" });
  assert.equal(p.stats().active, 0);
  assert.equal(p.stats().pending, 0);
  assert.ok(p.run(512).left.every((x) => x === 0));
  p.hit(583);
  assert.equal(p.run(5).right[0], 1);
  p.dispose();
});

test("worklet refuses malformed requests and drops excess queue entries without losing accepted frames", () => {
  const p = samplePlayer([1]);
  p.hit(NaN);
  p.hit(-10);
  p.hit(0, Infinity);
  p.hit(23, 0.1, 0);
  p.send({
    type: "load",
    channels: [new Float32Array(3), new Float32Array(4)],
  });
  p.send({ type: "load", channels: [new Float32Array(48000 * 5 + 1)] });
  assert.equal(p.stats().rejected, 6);
  for (let i = 0; i < SAMPLE_QUEUE_SIZE; i++)
    p.hit((i * 37) % SAMPLE_QUEUE_SIZE);
  for (let i = 0; i < 1000; i++) p.hit(12);
  assert.equal(p.stats().pending, SAMPLE_QUEUE_SIZE);
  assert.equal(p.stats().overflows, 1000);
  assert.ok(p.run(SAMPLE_QUEUE_SIZE).left.every((x) => x === 1));
  assert.equal(p.stats().starts, SAMPLE_QUEUE_SIZE);
  assert.equal(p.stats().active, 0);
  assert.equal(p.stats().peakVoices, 1);
  assert.equal(p.stats().stolen, 0);
});

test("worklet steals the oldest sounding voice only, then reuses all slots", () => {
  const p = samplePlayer([1, 1, 1]);
  p.hit(0, 2);
  for (let i = 0; i < SAMPLE_VOICES - 1; i++) p.hit(0, 1);
  p.hit(1, 0.5);
  const { left } = p.run(4);
  assert.deepEqual(
    [...left],
    [SAMPLE_VOICES + 1, SAMPLE_VOICES - 0.5, SAMPLE_VOICES - 0.5, 0.5],
  );
  assert.equal(p.stats().stolen, 1);
  assert.equal(p.stats().peakVoices, SAMPLE_VOICES);
  p.hit(4, 0.25, 2);
  p.hit(4, 0.5);
  p.hit(4, 0.125, 2);
  p.hit(4, 1);
  p.run(2);
  assert.equal(p.stats().active, 2);
  for (let i = 0; i < SAMPLE_VOICES - 2; i++) p.hit(6, 0.25);
  assert.equal(p.run(1).left[0], 1.5 + (SAMPLE_VOICES - 2) * 0.25);
  assert.equal(p.stats().stolen, 1);
  p.send({ type: "load", channels: [Float32Array.of(0.5)] });
  assert.equal(p.stats().active, 0);
  p.hit(7);
  assert.equal(p.run(1).left[0], 0.5);
  p.dispose();
});
