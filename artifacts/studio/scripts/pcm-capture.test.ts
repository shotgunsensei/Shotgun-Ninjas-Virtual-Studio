import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { compTake, sliceTake } from "../src/lib/audio/takeComp";
import type { AudioClip } from "../src/types";

const program = readFileSync(
  new URL("../src/lib/audio/pcmCaptureProcessor.js", import.meta.url),
  "utf8",
);

function capture(
  first: number,
  last: number,
  poolSize = 4,
  maximumFrames = 1024,
) {
  type Message = {
    type: string;
    reason?: string;
    frames?: number;
    bytes?: number;
    block?: Uint8Array;
  };
  type Node = {
    port: { onmessage: (e: { data: object }) => void };
    process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
  };
  let node!: Node;
  const sent: Message[] = [];
  const globals = {
    currentFrame: 0,
    AudioWorkletProcessor: class {
      port = {
        postMessage(msg: Message, transfer: ArrayBuffer[] = []) {
          sent.push(structuredClone(msg, { transfer }));
        },
        close() {},
      };
    },
    registerProcessor(name: string, Processor: new (params: object) => Node) {
      assert.equal(name, "sn-pcm-capture");
      node = new Processor({
        processorOptions: {
          channels: 2,
          blocks: Array.from({ length: poolSize }, () => new Uint8Array(24)),
          maximumFrames,
        },
      });
    },
  };
  runInNewContext(program, globals);
  const send = (data: object) => node.port.onmessage({ data });
  send({ type: "arm", first, last });
  return {
    sent,
    send,
    run(at: number, size: number) {
      globals.currentFrame = at;
      const out = new Float32Array(size);
      const left = Float32Array.from(out, (_, i) => (at + i) / 8388607);
      const right = Float32Array.from(out, (_, i) => -(at + i) / 8388608);
      const active = node.process([[left, right]], [[out]]);
      assert.ok(
        out.every((value) => value === 0),
        "the processor must never monitor the microphone",
      );
      return active;
    },
  };
}

test("actual PCM worklet crops both boundaries inside variable-sized quanta and interleaves signed PCM24", () => {
  const probe = capture(5, 16);
  assert.equal(probe.run(0, 3), true);
  assert.equal(probe.run(3, 8), true);
  assert.equal(probe.run(11, 3), true);
  assert.equal(probe.run(14, 8), false);
  const bytes = Buffer.concat(
    probe.sent.flatMap((m) => (m.block ? [m.block.subarray(0, m.bytes)] : [])),
  );
  assert.equal(bytes.length, 11 * 6);
  for (let sample = 0; sample < 11; sample++) {
    assert.equal(bytes.readIntLE(sample * 6, 3), 5 + sample);
    assert.equal(bytes.readIntLE(sample * 6 + 3, 3), -5 - sample);
  }
  assert.equal(probe.sent.at(-1)?.frames, 11);
  assert.equal(probe.sent.at(-1)?.reason, undefined);
  probe.send({ type: "stop" });
  assert.equal(probe.sent.filter((m) => m.type === "done").length, 1);
});

test("capture stops at exhaustion without joining unrelated audio or extending its pool", () => {
  for (const [reason, pool, limit, begin, frames] of [
    ["backpressure", 1, 64, 0, 4],
    ["capacity", 2, 5, 0, 5],
    ["clock", 1, 64, 5, 0],
  ] as const) {
    const probe = capture(0, Infinity, pool, limit);
    assert.equal(probe.run(begin, 16), false);
    assert.equal(probe.sent.at(-1)?.reason, reason);
    assert.equal(probe.sent.at(-1)?.frames, frames);
  }
  const recycled = capture(0, Infinity, 1);
  assert.equal(recycled.run(0, 4), true);
  recycled.send({ type: "return", block: recycled.sent[0].block });
  assert.equal(recycled.run(4, 3), true);
  recycled.send({ type: "stop" });
  assert.equal(recycled.sent.at(-1)?.frames, 7);
  assert.equal(recycled.sent.at(-1)?.reason, undefined);
  const cancelled = capture(0, Infinity);
  cancelled.run(0, 2);
  cancelled.send({ type: "cancel" });
  assert.equal(cancelled.run(2, 2), false);
  assert.equal(cancelled.sent.length, 0);
});

test("multi-clip comp preserves reverse offsets and gain envelopes and rejects out-of-source ranges", () => {
  const old: AudioClip = {
    id: "voice",
    start: 1,
    durationSec: 2,
    sourceDurationSec: 3,
    blob: new Blob(["keep"]),
    blobKey: "key",
    reversed: true,
    offsetSec: 1,
    envelope: { spanSec: 3, inSec: 0.2, outSec: 0.2, skipSec: 1, gainDb: -3 },
  };
  const later: AudioClip = { id: "later", start: 5, durationSec: 1 };
  let index = 0;
  const take = { id: "new", start: 2, durationSec: 1 };
  const { audible, displaced } = compTake(
    [old, later],
    take,
    120,
    () => "id" + index++,
  );
  assert.equal(audible.length, 4);
  assert.equal(displaced.length, 1);
  assert.equal(displaced[0].blob, old.blob);
  assert.equal(displaced[0].durationSec, 2);
  assert.equal(audible[0].durationSec, 0.5);
  assert.equal(audible[1].start, 4);
  assert.equal(audible[1].offsetSec, 2.5);
  assert.equal(audible[1].envelope?.skipSec, 2.5);
  assert.equal(audible[1].reversed, true);
  assert.equal(audible[1].blobKey, "key");
  assert.equal(audible[2], later);
  assert.equal(audible[3], take);
  for (const [startBeat, endBeat] of [
    [0, 2],
    [1, 6],
    [4, 4],
    [NaN, 1],
  ]) {
    assert.equal(sliceTake(old, { startBeat, endBeat }, 120, "bad"), null);
  }
});
