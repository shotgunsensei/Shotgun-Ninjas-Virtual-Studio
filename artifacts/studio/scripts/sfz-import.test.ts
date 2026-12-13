import assert from "node:assert/strict";
import test from "node:test";
import { importSfz } from "../src/lib/audio/instrumentImport";
import { normalizeSfzPath, parseSfz } from "../src/lib/audio/sfz";
import { instrumentSampleKeys } from "../src/lib/audio/multisampleDefinition";
import { instrumentWave } from "../tests/helpers/instrumentWaveFixture";
import { inspectInstrumentWave } from "../src/lib/audio/instrumentWave";

test("an odd final mono PCM chunk may omit padding but never a frame byte", async () => {
  const bytes = Buffer.alloc(47);
  bytes.write("RIFF");
  bytes.writeUInt32LE(39, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(48000, 24);
  bytes.writeUInt32LE(144000, 28);
  bytes.writeUInt16LE(3, 32);
  bytes.writeUInt16LE(24, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(3, 40);
  const inspect = (data: Uint8Array) => inspectInstrumentWave(new Blob([Uint8Array.from(data)]), "mono.wav");
  assert.equal((await inspect(bytes)).frames, 1);
  await assert.rejects(inspect(bytes.subarray(0, 46)), /complete mono/);
  bytes.writeUInt32LE(2, 40);
  bytes.writeUInt32LE(38, 4);
  await assert.rejects(inspect(bytes.subarray(0, 46)), /complete mono/);
  bytes.writeUInt32LE(3, 40);
  bytes.writeUInt32LE(40, 4);
  assert.equal((await inspect(Buffer.concat([bytes, Buffer.alloc(1)]))).frames, 1);
});

test("SFZ inheritance applies note names, velocity layers, gains, envelopes and round-robin position", () => {
  const zones = parseSfz(`
    <control> default_path=.\\layers/
    <global> lokey=C4 hikey=D4 pitch_keycenter=C4
    <master> volume=-4
    <group> lovel=1 hivel=62 seq_length=2
    <region> sample=soft one.wav seq_position=1 ampeg_attack=0.007
    <region> sample=soft two.wav seq_position=2 tune=-10
    <group> lovel=63 hivel=127
    <region> sample=hard.wav key=C#4 ampeg_sustain=65 // region replaces inherited keys
  `);
  assert.deepEqual(zones.map((zone) => [zone.sampleId, zone.lowKey, zone.highKey, zone.rootNote]),
    [["layers/soft one.wav", 60, 62, 60], ["layers/soft two.wav", 60, 62, 60], ["layers/hard.wav", 61, 61, 61]]);
  assert.deepEqual(zones.map((zone) => zone.sequence?.position), [1, 2, undefined]);
  assert.deepEqual(zones.map((zone) => [zone.lowVelocity, zone.highVelocity]), [[1, 62], [1, 62], [63, 127]]);
  assert.equal(zones[0].envelope?.attack, 0.007);
  assert.equal(zones[1].tuneCents, -10);
  assert.equal(zones[2].gainDb, -4);
  assert.equal(zones[2].envelope?.sustain, 0.65);
});

test("unsupported SFZ controls, mode and escaped paths fail explicitly", () => {
  for (const [text, pattern] of [
    ["#include sample-map.sfz", /preprocessor/],
    ["<region> sample=layer.wav cutoff=100", /Unsupported SFZ opcode "cutoff"/],
    ["<region> sample=layer.wav loop_mode=loop_sustain", /Unsupported SFZ loop_mode/],
    ["<region> sample=../layer.wav", /Unsupported SFZ sample path/],
    ["<region> sample=layer.wav sw_last=C1", /require sw_lokey/],
    ["<region> sample=layer.wav lovel=100 hivel=10", /hivel/],
  ] as const) assert.throws(() => parseSfz(text), pattern);
  assert.throws(() => normalizeSfzPath("https://invalid.example/pad.wav"), /Unsupported/);
});

test("import checks WAV headers, inclusive loop endpoints and every referenced sample", async () => {
  const file = new File([[
    "<global> sw_lokey=C1 sw_hikey=C#1 sw_default=C1",
    "<region> key=60 sw_last=C1 sample=a.wav loop_mode=loop_continuous loop_start=480 loop_end=2879",
    "<region> key=60 sw_last=C#1 sample=b.wav",
  ].join("\n")], "Two articulations.sfz");
  const a = instrumentWave("a.wav", 0.1, [200, 400]);
  const b = instrumentWave("b.wav", 0.05);
  await assert.rejects(importSfz(file, [a]), /Missing SFZ sample "b.wav"/);
  await assert.rejects(importSfz(file, [a, new File(["bad"], "b.wav")]), /complete mono or stereo PCM WAV/);
  const imported = await importSfz(file, [a, b]);
  assert.deepEqual(imported.instrument.definition?.keyswitch, { low: 24, high: 25, initial: 24 });
  assert.deepEqual(imported.instrument.definition?.zones[0].loop, { start: 0.01, end: 0.06 });
  assert.equal(imported.instrument.definition?.zones[1].switchNote, 25);
  assert.deepEqual(instrumentSampleKeys(imported.instrument), imported.samples.map((sample) => sample.blobKey));
  assert.deepEqual(new Uint8Array(await imported.samples[0].blob!.arrayBuffer()), new Uint8Array(await a.arrayBuffer()));
});

test("SFZ cancellation aborts before committing any assembled package", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(importSfz(new File(["<region> sample=a.wav"], "test.sfz"),
    [instrumentWave("a.wav", 0.01)], controller.signal), { name: "AbortError" });
});
