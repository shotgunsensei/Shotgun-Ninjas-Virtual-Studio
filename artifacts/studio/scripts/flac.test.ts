import assert from "node:assert/strict";
import { test } from "node:test";
import { FlacEncoder, type FlacSettings } from "../src/lib/export/flac";
import { encodeWavWindows } from "../src/lib/export/wav";

const base: FlacSettings = {
  sampleRate: 48000, bitDepth: 16, channels: 2, frames: 4096, title: "", creator: "",
};

test("FLAC rejects bad settings, misaligned chunks, premature and oversized data and 32-bit float", async () => {
  for (const bad of [{ channels: 3 }, { sampleRate: 44500 }, { frames: 0 }, { frames: 2 ** 36 }]) {
    assert.throws(() => new FlacEncoder({ ...base, ...bad }), /Unsupported/);
  }
  const encoder = new FlacEncoder(base);
  for (const [size, final] of [[3, false], [4, true], [16384, false], [16388, true], [0, false]] as const) {
    assert.throws(() => encoder.push(new ArrayBuffer(size), final), /Incomplete/);
  }
  const big = new FlacEncoder({ ...base, frames: 32769 });
  assert.throws(() => big.push(new ArrayBuffer(32769 * 4), true), /oversized/);
  await assert.rejects(encodeWavWindows(2, 44100, 1, async function* () {
    throw new Error("should not render");
  }, { bitDepth: 32 }, undefined, undefined, "flac"), /16-bit or 24-bit/);
});

test("FLAC emits one identical stream across irregular render and PCM batch boundaries", async () => {
  const frames = 4096 * 129 + 1;
  const settings = { ...base, frames, title: "原音", creator: "Studio" };
  const pcm = Int16Array.from({ length: frames * 2 }, (_, i) =>
    Math.round((i % 2 ? 32767 : 18000) * Math.sin(i / (i % 2 ? 57 : 26))));
  const encode = async (step: number) => {
    const encoder = new FlacEncoder(settings);
    const parts: Blob[] = [];
    for (let i = 0; i < frames; i += step) {
      parts.push(encoder.push(pcm.buffer.slice(i * 4, (i + step) * 4), i + step >= frames));
    }
    return Buffer.from(await new Blob(parts).arrayBuffer());
  };
  const bytes = await encode(32768);
  assert.deepEqual(await encode(5093), bytes);
  assert.equal(bytes.subarray(0, 4).toString(), "fLaC");
  assert.equal(bytes.readUInt32BE(22), frames);
  assert.equal(bytes.readUInt32BE(18) >>> 12, settings.sampleRate);
  assert.ok(bytes.includes("TITLE=原音"));
  assert.ok(bytes.includes("ARTIST=Studio"));
  assert.ok(bytes.length < pcm.byteLength / 2);
});

test("constant, high entropy and ramp signals select distinct subframes with a bounded output", async () => {
  const settings = { ...base, channels: 1 };
  let state = 57;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16);
  for (const [sample, type] of [
    [() => -32768, 0], [random, 2], [(i: number) => i * 8 - 16384, 0x14],
  ] as const) {
    const pcm = Int16Array.from({ length: settings.frames }, (_, i) => sample(i));
    const bytes = Buffer.from(await new FlacEncoder(settings).push(pcm.buffer, true).arrayBuffer());
    assert.equal(bytes[50], type);
    assert.ok(bytes.length <= pcm.byteLength + 53);
    assert.equal(bytes[4], 0x80);
    let crc = 0;
    for (const byte of bytes.subarray(42)) {
      crc ^= byte << 8;
      for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x8005 : 0)) & 0xffff;
    }
    assert.equal(crc, 0);
  }
});
