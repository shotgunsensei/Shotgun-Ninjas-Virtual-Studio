import assert from "node:assert/strict";
import test from "node:test";
import { encodeWav, WAV_METADATA_MAX_LENGTH, wavFileSize, type WavBitDepth } from "../src/lib/export/wav";

function pcm(samples: number[][], sampleRate = 48000) {
  const channels = samples.map((channel) => Float32Array.from(channel));
  return {
    sampleRate,
    numberOfChannels: channels.length,
    length: channels[0].length,
    getChannelData: (channel: number) => channels[channel],
  };
}

test("WAV packing preserves the PCM16 compatibility bytes, interleaves channels, and crops preroll", async () => {
  const source = pcm([[1, -1, -0.5, 1.5], [1, 0.5, 0, -2]], 44100);
  const { blob, sourcePeak } = await encodeWav(source, 1);
  const data = new DataView(await blob.arrayBuffer());
  assert.equal(blob.type, "audio/wav");
  assert.equal(Buffer.from(data.buffer, 0, 12).toString("hex"), "524946463000000057415645");
  assert.equal(data.getUint16(20, true), 1);
  assert.equal(data.getUint16(22, true), 2);
  assert.equal(data.getUint32(24, true), 44100);
  assert.equal(data.getUint32(28, true), 44100 * 4);
  assert.equal(data.getUint16(32, true), 4);
  assert.equal(data.getUint16(34, true), 16);
  assert.equal(data.getUint32(40, true), 12);
  assert.deepEqual(Array.from({ length: 6 }, (_, index) => data.getInt16(44 + index * 2, true)),
    [-32768, 16383, -16384, 0, 32767, -32768]);
  assert.equal(sourcePeak, 2);
});

test("PCM24 writes three-byte signed words and pads a mono data chunk to the RIFF boundary", async () => {
  const { blob } = await encodeWav(pcm([[-1, -0.5, 1]]), 0, { bitDepth: 24 });
  const data = new DataView(await blob.arrayBuffer());
  assert.equal(data.getUint16(20, true), 1);
  assert.equal(data.getUint16(34, true), 24);
  assert.equal(data.getUint16(32, true), 3);
  assert.equal(data.getUint32(4, true), blob.size - 8);
  assert.equal(data.getUint32(40, true), 9);
  assert.equal(blob.size, wavFileSize(3, 1, 24));
  assert.equal(Buffer.from(data.buffer, 44).toString("hex"), "0000800000c0ffff7f00");
});

test("opt-in title and creator form LIST/INFO with bounded null-terminated size-aligned subchunks", async () => {
  const source = pcm([[1]]);
  const empty = await encodeWav(source, 0, { bitDepth: 24 });
  const blank = await encodeWav(source, 0, { bitDepth: 24, metadata: { title: "\u0000\t", creator: " " } });
  assert.deepEqual(await blank.blob.arrayBuffer(), await empty.blob.arrayBuffer());

  const metadata = { title: "AB", creator: "C" };
  const tagged = await encodeWav(source, 0, { bitDepth: 24, metadata });
  const data = Buffer.from(await tagged.blob.arrayBuffer());
  assert.equal(data.readUInt32LE(4), data.length - 8);
  assert.equal(data.length, wavFileSize(1, 1, 24, metadata));
  assert.equal(data.toString("ascii", 36, 40), "LIST");
  assert.equal(data.readUInt32LE(40), 26);
  assert.equal(data.toString("ascii", 44, 52), "INFOINAM");
  assert.equal(data.readUInt32LE(52), 3);
  assert.equal(data.subarray(56, 60).toString("hex"), "41420000");
  assert.equal(data.toString("ascii", 60, 64), "IART");
  assert.equal(data.readUInt32LE(64), 2);
  assert.equal(data.subarray(68, 70).toString("hex"), "4300");
  assert.equal(data.toString("ascii", 70, 74), "data");
  assert.equal(data.readUInt32LE(74), 3);
  assert.deepEqual(data.subarray(78), Buffer.from(await empty.blob.arrayBuffer()).subarray(44));
});

test("Unicode metadata declares UTF-8, strips control bytes and keeps oversized fields within the limit", async () => {
  const title = "創作者\u0000\nFirst";
  const creator = "É".repeat(WAV_METADATA_MAX_LENGTH + 10);
  const { blob } = await encodeWav(pcm([[0.5]]), 0, { bitDepth: 32, metadata: { title, creator } });
  const data = Buffer.from(await blob.arrayBuffer());
  assert.equal(data.toString("ascii", 50, 54), "CSET");
  assert.equal(data.readUInt32LE(54), 8);
  assert.equal(data.readUInt16LE(58), 65001);
  assert.equal(data.toString("ascii", 66, 70), "LIST");
  assert.equal(data.toString("ascii", 74, 82), "INFOINAM");
  const firstSize = data.readUInt32LE(82);
  assert.equal(data.toString("utf8", 86, 86 + firstSize - 1), "創作者 First");
  assert.equal(data[86 + firstSize - 1], 0);
  const second = 86 + firstSize + firstSize % 2;
  assert.equal(data.toString("ascii", second, second + 4), "IART");
  assert.equal(data.readUInt32LE(second + 4), WAV_METADATA_MAX_LENGTH * 2 + 1);
  assert.equal(data.toString("utf8", second + 8, second + 8 + WAV_METADATA_MAX_LENGTH * 2), creator.slice(0, WAV_METADATA_MAX_LENGTH));
});

test("float WAV carries extension and frame counts; normalization scales both channels equally", async () => {
  const source = pcm([[2, -0.25, NaN], [0.25, 1, Infinity]], 96000);
  const original = await encodeWav(source, 0, { bitDepth: 32 });
  const raw = new DataView(await original.blob.arrayBuffer());
  assert.equal(raw.getUint32(16, true), 18);
  assert.equal(raw.getUint16(20, true), 3);
  assert.equal(raw.getUint32(24, true), 96000);
  assert.equal(raw.getUint16(36, true), 0);
  assert.equal(Buffer.from(raw.buffer, 38, 4).toString("ascii"), "fact");
  assert.equal(raw.getUint32(46, true), 3);
  assert.equal(raw.getUint32(54, true), 24);
  assert.equal(raw.getFloat32(58, true), 2);
  assert.equal(raw.getFloat32(74, true), 0);
  assert.equal(original.nonFiniteSamples, 2);

  const normalized = await encodeWav(source, 1, { bitDepth: 32, normalize: true });
  const data = new DataView(await normalized.blob.arrayBuffer());
  const gain = 10 ** (-1 / 20);
  assert.equal(normalized.sourcePeak, 1);
  assert.equal(data.getFloat32(58, true), Math.fround(-0.25 * gain));
  assert.equal(data.getFloat32(62, true), Math.fround(gain));
  assert.equal(data.getFloat32(66, true), 0);
});

test("optional integer dither has bounded, zero-centered variation and cancellation stops before file completion", async () => {
  const source = pcm([new Array(65_537).fill(0)]);
  for (const bitDepth of [16, 24] satisfies WavBitDepth[]) {
    const original = await encodeWav(source, 0, { bitDepth });
    const withoutDither = new Uint8Array(await original.blob.arrayBuffer(), 44);
    assert(withoutDither.every((byte) => byte === 0));
    const dithered = await encodeWav(source, 0, { bitDepth, dither: true });
    const samples = new DataView(await dithered.blob.arrayBuffer());
    const counts = [0, 0, 0];
    for (let frame = 0; frame < source.length; frame++) {
      const offset = 44 + frame * (bitDepth / 8);
      const code = samples.getInt8(offset);
      assert([-1, 0, 1].includes(code));
      counts[code + 1]++;
    }
    assert(counts[0] > source.length * 0.11 && counts[0] < source.length * 0.14);
    assert(counts[2] > source.length * 0.11 && counts[2] < source.length * 0.14);
  }
  const controller = new AbortController();
  const progress: number[] = [];
  await assert.rejects(encodeWav(source, 0, { normalize: true }, (amount) => {
    progress.push(amount);
    controller.abort();
  }, controller.signal), { name: "AbortError" });
  assert.equal(progress.length, 1);
  assert(progress[0] > 0 && progress[0] < 0.5);
  await assert.rejects(encodeWav(source, 0, { bitDepth: 32, dither: true }), /Dither is available/);
});
