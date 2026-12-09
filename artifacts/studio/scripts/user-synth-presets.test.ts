import assert from "node:assert/strict";
import test from "node:test";
import type { Track } from "../src/types";
import { DEFAULT_SOUND_PARAMS } from "../src/lib/audio/sounds/soundParamsDefaults";
import {
  USER_SYNTH_PRESET_FORMAT,
  USER_SYNTH_PRESET_MAX_BYTES,
  USER_SYNTH_PRESET_STORAGE_PREFIX,
  captureUserSynthPreset,
  findModeledPreset,
  parseUserSynthPreset,
  readLocalUserSynthPresets,
  serializeUserSynthPreset,
  validateUserSynthPreset,
  writeLocalUserSynthPreset,
} from "../src/lib/audio/sounds/userSynthPresets";

const track = {
  kind: "piano",
  presetId: "keys.synth",
  sound: { attack: 0, cutoff: 0.31, release: 0.93, glide: 0.4 },
} satisfies Pick<Track, "kind" | "presetId" | "sound">;

test("captures the displayed edited controls and round-trips portable version 1", () => {
  const preset = captureUserSynthPreset(" Echo Dye ♫ ", track);
  assert.deepEqual(preset, {
    format: USER_SYNTH_PRESET_FORMAT,
    version: 1,
    name: "Echo Dye ♫",
    presetId: "keys.synth",
    sound: { ...DEFAULT_SOUND_PARAMS, ...track.sound },
  });
  assert.deepEqual(parseUserSynthPreset(serializeUserSynthPreset(preset)), preset);
  assert.notEqual(preset.sound, track.sound);
});

test("only captures supported factory models compatible with the selected track", () => {
  assert.equal(findModeledPreset("keys.grand-piano"), null);
  assert.equal(findModeledPreset("keys.vcsl-tx81z-piano"), null);
  assert.ok(findModeledPreset("keys.synth"));
  for (const presetId of [undefined, "keys.grand-piano", "keys.vcsl-tx81z-piano", "external.fm"]) {
    assert.throws(() => captureUserSynthPreset("Test", { ...track, presetId }), /modeled factory preset/);
  }
  assert.throws(() => captureUserSynthPreset("Test", { ...track, kind: "bass" }), /modeled factory preset/);
  assert.throws(() => captureUserSynthPreset("Test", {
    ...track,
    sampleInstrument: { blobKey: "existing-sample", rootNote: 60 },
  }), /uses an imported sample instrument/);
});

test("rejects nonportable fields, unavailable models, and bad version or name", () => {
  const preset = captureUserSynthPreset("Clean waveform", track);
  assert.throws(() => validateUserSynthPreset({ ...preset, format: "unrelated" }), /Shotgun Ninjas synth preset JSON/);
  assert.throws(() => validateUserSynthPreset({ ...preset, version: 2 }), /version is unsupported/);
  assert.throws(() => validateUserSynthPreset({ ...preset, samples: ["cached asset"] }), /unsupported fields/);
  assert.throws(() => validateUserSynthPreset({ ...preset, presetId: "keys.grand-piano" }), /modeled factory preset/);
  for (const invalidName of ["  ", "Long\nTitle", "x".repeat(81), "a\u202eb"]) {
    assert.throws(() => validateUserSynthPreset({ ...preset, name: invalidName }), /single-line preset name/);
  }
});

test("requires all known controls with bounded finite numeric values", () => {
  const preset = captureUserSynthPreset("Clean waveform", track);
  const { glide: _glide, ...missing } = preset.sound;
  assert.throws(() => validateUserSynthPreset({ ...preset, sound: missing }), /missing or unsupported sound controls/);
  assert.throws(() => validateUserSynthPreset({ ...preset, sound: { ...preset.sound, pitch: 5 } }), /missing or unsupported sound controls/);
  for (const cutoff of [-0.01, 1.01, NaN, Infinity, "0.30", null]) {
    assert.throws(() => validateUserSynthPreset({ ...preset, sound: { ...preset.sound, cutoff } }), /cutoff control/);
  }
  assert.throws(() => validateUserSynthPreset({ ...preset, sound: { ...preset.sound, glide: 0.401 } }), /glide control/);
  assert.throws(() => captureUserSynthPreset("Invalid", { ...track, sound: { cutoff: Number.NaN } }), /cutoff control/);
});

test("enforces the actual UTF-8 import size before parsing", () => {
  assert.throws(() => parseUserSynthPreset("{"), /not valid JSON/);
  assert.throws(() => parseUserSynthPreset("x".repeat(USER_SYNTH_PRESET_MAX_BYTES + 1)), /16 KB or smaller/);
  assert.throws(() => parseUserSynthPreset("♫".repeat(USER_SYNTH_PRESET_MAX_BYTES / 2)), /16 KB or smaller/);
});

test("local persistence keeps independent valid records and reports corrupt entries", () => {
  const entries = new Map<string, string>([["unrelated", "not JSON"]]);
  const storage = {
    get length() { return entries.size; },
    key(index: number) { return Array.from(entries.keys())[index] ?? null; },
    getItem(key: string) { return entries.get(key) ?? null; },
    setItem(key: string, contents: string) { entries.set(key, contents); },
  };
  const first = captureUserSynthPreset("Amber", track);
  const second = captureUserSynthPreset("Yellow", track);
  writeLocalUserSynthPreset(storage, second);
  writeLocalUserSynthPreset(storage, first);
  storage.setItem(`${USER_SYNTH_PRESET_STORAGE_PREFIX}invalid`, "broken entry");
  const { presets, invalidCount } = readLocalUserSynthPresets(storage);
  assert.deepEqual(presets.map(({ preset }) => preset), [first, second]);
  assert.notEqual(presets[0]?.id, presets[1]?.id);
  assert.equal(invalidCount, 1);

  const unavailable = {
    ...storage,
    setItem() { throw new DOMException("No space left.", "QuotaExceededError"); },
  };
  assert.throws(() => writeLocalUserSynthPreset(unavailable, first), { name: "QuotaExceededError" });
  assert.deepEqual(readLocalUserSynthPresets(storage).presets, presets);
});
