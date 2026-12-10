import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSoundFont, SoundFontImportError, type SoundFontErrorCode } from "../src/lib/audio/soundFont";
import { defaultInstruments, defaultSamples, keys, makeBank, samplePcm, velocity, zone } from "../tests/helpers/soundFontFixture";

const encoder = new TextEncoder();

function rejects(action: () => unknown, code: SoundFontErrorCode, message: RegExp) {
  assert.throws(action, (error) => {
    assert.ok(error instanceof SoundFontImportError);
    assert.equal(error.code, code);
    assert.match(error.message, message);
    return true;
  });
}

function chunkOffset(buffer: ArrayBuffer, name: string): number {
  const data = new Uint8Array(buffer);
  const target = encoder.encode(name);
  const offset = data.findIndex((_, index) => target.every((byte, step) => data[index + step] === byte));
  assert.ok(offset >= 0, `Missing ${name} in test bank`);
  return offset + 8;
}

test("SoundFont maps preset and instrument globals, ranges, signed tuning and gain", () => {
  const bank = parseSoundFont(makeBank());
  assert.equal(bank.name, "Test");
  assert.deepEqual(bank.presets, [
    { name: "Layer Test", bank: 0, program: 12 },
    { name: "Percussion Test", bank: 128, program: 0 },
  ]);
  assert.deepEqual(bank.getPreset(0, 12), {
    name: "Layer Test", bank: 0, program: 12,
    zones: [
      { sampleId: "sf2:0", lowKey: 60, highKey: 75, lowVelocity: 1, highVelocity: 64, rootNote: 57, tuneCents: -12, gainDb: -4 },
      { sampleId: "sf2:1", lowKey: 50, highKey: 66, lowVelocity: 65, highVelocity: 100, rootNote: 65, tuneCents: 107, gainDb: -4 },
    ],
  });
  assert.deepEqual(bank.getPreset(128, 0).zones, [
    { sampleId: "sf2:2", lowKey: 0, highKey: 127, lowVelocity: 1, highVelocity: 127, rootNote: 60 },
  ]);
  rejects(() => bank.getPreset(0, 0), "preset-not-found", /bank 0, program 0/);
  rejects(() => bank.getPreset(1, -116), "preset-not-found", /program -116/);
});

test("SoundFont keeps overlapping valid layers on one key and velocity", () => {
  const instruments = [{ name: "Layer", zones: [
    zone(keys(36, 70), velocity(1, 80), [53, 0]),
    zone(keys(60, 88), velocity(64, 127), [53, 1]),
  ] }];
  const presets = [{ name: "Layer", bank: 0, program: 0, zones: [zone([41, 0])] }];
  const { zones } = parseSoundFont(makeBank({ presets, instruments })).getPreset(0, 0);
  const layers = zones.filter((layer) => layer.lowKey <= 65 && layer.highKey >= 65 && layer.lowVelocity <= 76 && layer.highVelocity >= 76);
  assert.deepEqual(layers.map((layer) => layer.sampleId), ["sf2:0", "sf2:1"]);
});

test("SoundFont extracts exact signed PCM and authored sample rate as a mono WAV", async () => {
  const bank = parseSoundFont(makeBank());
  const sample = bank.getSample(bank.getPreset(0, 12).zones[1].sampleId);
  assert.equal(sample.id, "sf2:1");
  assert.equal(sample.name, "Hard test carrier");
  assert.equal(sample.frames, samplePcm.length);
  assert.equal(sample.sampleRate, 32_000);
  assert.equal(sample.durationSec, samplePcm.length / 32_000);
  assert.equal(sample.wav.type, "audio/wav");
  const wav = await sample.wav.arrayBuffer();
  const view = new DataView(wav);
  const reader = new TextDecoder();
  assert.equal(reader.decode(wav.slice(0, 4)), "RIFF");
  assert.equal(reader.decode(wav.slice(8, 12)), "WAVE");
  assert.equal(reader.decode(wav.slice(36, 40)), "data");
  assert.equal(view.getUint32(4, true) + 8, sample.wav.size);
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 32_000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), samplePcm.length * 2);
  const pcm = samplePcm.map((_, index) => view.getInt16(44 + index * 2, true));
  assert.deepEqual(pcm, samplePcm.map((value) => -value || 0));
});

test("SoundFont refuses unsupported articulation, encoding and samples with actionable errors", () => {
  const presets = [{ name: "One", bank: 0, program: 0, zones: [zone([41, 0])] }];
  const resolve = (options: Parameters<typeof makeBank>[0]) => parseSoundFont(makeBank({ presets, ...options })).getPreset(0, 0);
  const withZone = (instrumentZone: Zone) => ({ instruments: [{ name: "One", zones: [instrumentZone] }] });
  rejects(() => resolve(withZone(zone([54, 1], [53, 0]))), "unsupported-feature", /loop/);
  rejects(() => resolve(withZone(zone([34, -7_200], [53, 0]))), "unsupported-feature", /generator 34/);
  rejects(() => resolve(withZone(zone([56, 50], [53, 0]))), "unsupported-feature", /scale tuning/);
  rejects(() => resolve(withZone(zone([51, 25], [53, 0]))), "unsupported-feature", /two-octave/);
  rejects(() => resolve(withZone({ generators: [[53, 0]], modulator: true })), "unsupported-feature", /modulators/);
  rejects(() => resolve({ samples: [{ ...defaultSamples[0], type: 4 }] }), "unsupported-feature", /type 4/);
  rejects(() => resolve({ samples: [{ ...defaultSamples[0], type: 32_769 }] }), "unsupported-feature", /type 32769/);
  rejects(() => resolve({ sm24: true }), "unsupported-feature", /24-bit/);
  rejects(() => resolve({ version: [3, 1] }), "unsupported-feature", /version 3.1/);
});

test("SoundFont inspects unsupported instruments only when a preset references them", () => {
  const bank = parseSoundFont(makeBank({ instruments: [
    defaultInstruments[0],
    { name: "Looping test", zones: [zone([54, 3], [53, 2])] },
  ] }));
  assert.equal(bank.getPreset(0, 12).zones.length, 2);
  rejects(() => bank.getPreset(128, 0), "unsupported-feature", /Looping test.*loop/);
});

test("SoundFont rejects truncated chunks, inconsistent tables and zone/sample references", () => {
  const riff = makeBank();
  rejects(() => parseSoundFont(riff.slice(0, -1)), "invalid-file", /RIFF size/);
  rejects(() => parseSoundFont(new ArrayBuffer(3)), "invalid-file", /RIFF SoundFont/);

  const brokenSampleChunk = makeBank();
  new DataView(brokenSampleChunk).setUint32(chunkOffset(brokenSampleChunk, "smpl") - 4, 0xfffffff0, true);
  rejects(() => parseSoundFont(brokenSampleChunk), "invalid-file", /smpl exceeds/);
  const brokenBag = makeBank();
  new DataView(brokenBag).setUint16(chunkOffset(brokenBag, "pbag") + 4, 0xffff, true);
  rejects(() => parseSoundFont(brokenBag), "invalid-file", /zone indices/);
  const brokenPcm = makeBank();
  new DataView(brokenPcm).setUint32(chunkOffset(brokenPcm, "shdr") + 24, 0xffffffff, true);
  rejects(() => parseSoundFont(brokenPcm).getPreset(0, 12), "invalid-file", /outside its PCM data/);
  const brokenReference = makeBank({ instruments: [{ name: "Broken", zones: [zone([53, 500])] }] });
  rejects(() => parseSoundFont(brokenReference).getPreset(0, 12), "invalid-file", /sample 500 is missing/);

  const brokenRange = makeBank({ instruments: [{ name: "Broken", zones: [zone(keys(70, 25), [53, 0])] }] });
  rejects(() => parseSoundFont(brokenRange).getPreset(0, 12), "invalid-file", /invalid MIDI range/);
  const duplicateGenerator = makeBank({ instruments: [{ name: "Broken", zones: [zone([52, 1], [52, 3], [53, 0])] }] });
  rejects(() => parseSoundFont(duplicateGenerator).getPreset(0, 12), "invalid-file", /repeats SoundFont generator/);
  const misplacedReference = makeBank({ instruments: [{ name: "Broken", zones: [zone([53, 0], [51, 1])] }] });
  rejects(() => parseSoundFont(misplacedReference).getPreset(0, 12), "invalid-file", /misplaced SoundFont reference/);
});

test("SoundFont caps zone expansion before building an oversized region map", () => {
  const presets = [{ name: "Dense", bank: 0, program: 0, zones: Array.from({ length: 100 }, () => zone(keys(1, 12), [41, 0])) }];
  const instruments = [{ name: "Dense", zones: Array.from({ length: 90 }, () => zone(keys(60, 88), [53, 0])) }];
  const bank = parseSoundFont(makeBank({ presets, instruments }));
  rejects(() => bank.getPreset(0, 0), "resource-limit", /region expansion budget/);
});

test("SoundFont shares Studio's zone budget and skips velocity-zero-only layers", () => {
  const presets = [{ name: "Dense", bank: 0, program: 0, zones: [zone([41, 0])] }];
  const zeroVelocity = zone(velocity(0, 0), [53, 0]);
  const attack = zone([53, 1]);
  const instrument = { name: "Dense", zones: [zeroVelocity, attack] };
  const bank = parseSoundFont(makeBank({ presets, instruments: [instrument] }));
  assert.deepEqual(bank.getPreset(0, 0).zones.map((region) => region.sampleId), ["sf2:1"]);
  const dense = parseSoundFont(makeBank({ presets, instruments: [
    { ...instrument, zones: Array.from({ length: 513 }, () => attack) },
  ] }));
  rejects(() => dense.getPreset(0, 0), "resource-limit", /512-zone budget/);
});
