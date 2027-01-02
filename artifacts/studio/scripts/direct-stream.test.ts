import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { usesDirectInstrument } from "../src/lib/audio/directTiming";
import { directStreamCode } from "../src/lib/audio/directStream";

test("new WASM sink starts on the running clock and still reports later gaps", () => {
  const env = {
    sampleRate: 48000,
    currentFrame: 0,
    AudioWorkletProcessor: class {
      port = { postMessage() {} };
    },
    registerProcessor(_name: string, processor: unknown) {
      return processor;
    },
  };
  const Sink = runInNewContext(directStreamCode, env);
  const sink = new Sink({
    processorOptions: { originFrame: 192000, bufferFrames: 480 },
  });
  const packets: { frame: number; pcm: Float32Array; epoch: number }[] = [];
  const channel = {
    postMessage(p: (typeof packets)[number]) {
      packets.push(p);
    },
    onmessage: (_e: unknown) => {},
    close() {},
  };
  sink.port.onmessage({ data: channel });
  const render = (frame: number) => {
    env.currentFrame = frame;
    const output = [new Float32Array(128), new Float32Array(128)];
    assert.equal(sink.process([], [output]), true);
    return output[0][0];
  };
  render(0);
  assert.equal(packets.length, 0);
  render(192128);
  assert.equal(sink.preOrigin, 1);
  assert.equal(sink.firstFrame, 192128);
  assert.equal(packets.length, 1);
  assert.equal(packets[0].frame, 192128 + 1024);
  const p = packets.shift()!;
  p.pcm.fill(0.25);
  channel.onmessage({ data: p });
  for (let i = 1; i < 8; i++) assert.equal(render(192128 + 128 * i), 0);
  assert.equal(render(192128 + 1024), 0.25);
  assert.equal(sink.missing, 0);
  assert.equal(sink.gaps, 0);
  // A real skipped callback after registration must remain detectable.
  assert.equal(render(192128 + 1280), 0);
  assert.equal(sink.gaps, 1);
  assert.equal(sink.missing, 128);
  sink.port.onmessage({ data: 1 });
  channel.onmessage({ data: packets.shift() });
  assert.equal(sink.queued, 0);
  sink.port.onmessage({ data: "close" });
  assert.equal(sink.process([], []), false);
});

test("a frozen direct program retains its mapping without reserving a live instrument", () => {
  const track = {
    sampleInstrument: { definition: { direct: { engine: "sfizz" } } },
    noteClips: [],
    frozenMidi: { printId: "print" },
  } as unknown as Parameters<typeof usesDirectInstrument>[0];
  assert.equal(usesDirectInstrument(track), false);
  assert.equal(usesDirectInstrument({ ...track, frozenMidi: undefined }), true);
  assert.equal(
    usesDirectInstrument({
      ...track,
      noteClips: [{ id: "playing", start: 0, length: 4, notes: [] }],
    }),
    true,
  );
  assert.equal(
    usesDirectInstrument({ ...track, sampleInstrument: undefined }),
    false,
  );
});
