import assert from "node:assert/strict";
import { test } from "node:test";
import {
  analyzeVocalPitch,
  detectInstrumentPitch,
  planVocalPitch,
  renderVocalPitch,
  type VocalPitchSettings,
} from "../src/lib/audio/vocalPitch";
import { vocalMixPresetPatch, VOCAL_MIX_PRESETS } from "../src/lib/audio/vocalMixPresets";
import { renderVocalTake } from "../src/lib/audio/vocalTakeRender";

const hard: VocalPitchSettings = { root: 0, scale: "chromatic", amount: 1, speedMs: 5, mode: "hard", transpose: 0 };

function sungTone(frequency: number, count: number, rate: number) {
  return Float32Array.from({ length: count }, (_, frame) => {
    const phase = frame * 2 * Math.PI * frequency / rate;
    return 0.34 * Math.sin(phase) + 0.11 * Math.sin(2 * phase + 0.3) + 0.08 * Math.sin(3 * phase);
  });
}

/** Independent check of the rendered fundamental across a steady region. */
function crossingFrequency(pcm: Float32Array, sampleRate: number, start: number, end: number) {
  const crossings = [];
  for (let frame = start + 1; frame < end; frame++) {
    if (pcm[frame - 1] <= 0 && pcm[frame] > 0) {
      crossings.push(frame - pcm[frame] / (pcm[frame] - pcm[frame - 1]));
    }
  }
  assert.ok(crossings.length > 10);
  return (crossings.length - 1) * sampleRate / (crossings.at(-1)! - crossings[0]);
}

function strongestFundamental(pcm: Float32Array, sampleRate: number, minimumHz: number, maximumHz: number) {
  let best = { frequency: 0, power: 0 };
  for (let frequency = minimumHz; frequency <= maximumHz; frequency++) {
    const coefficient = 2 * Math.cos(2 * Math.PI * frequency / sampleRate);
    let previous = 0;
    let prior = 0;
    for (let i = 9000; i < 41000; i++) {
      const current = pcm[i] + coefficient * previous - prior;
      prior = previous;
      previous = current;
    }
    const power = previous ** 2 + prior ** 2 - coefficient * previous * prior;
    if (power > best.power) best = { frequency, power };
  }
  return best.frequency;
}

test("YIN identifies the fundamental of harmonic mono and opposite-polarity stereo vocals", () => {
  for (const sampleRate of [16000, 44100, 48000]) {
    for (const frequency of [83, 222, 735]) {
      const voice = sungTone(frequency, sampleRate / 2, sampleRate);
      const analysis = analyzeVocalPitch([voice, voice.map((sample) => -sample)], sampleRate);
      assert.ok(analysis.medianMidi !== null);
      const estimate = 440 * 2 ** ((analysis.medianMidi - 69) / 12);
      assert.ok(Math.abs(estimate / frequency - 1) < 0.014, `${sampleRate} Hz; expected ${frequency} Hz, measured ${estimate}`);
      assert.ok(analysis.voicedFraction > 0.95);
    }
  }
});

test("hard correction resynthesizes the fundamental while retaining stereo alignment and duration", () => {
  const sampleRate = 44100;
  const original = sungTone(429, sampleRate * 1.5, sampleRate);
  const stereo = [original, original.map((sample) => -0.73 * sample)];
  const analysis = analyzeVocalPitch(stereo, sampleRate);
  const rendered = renderVocalPitch(stereo, sampleRate, analysis, hard);
  assert.equal(rendered[0].length, original.length);
  assert.equal(rendered[1].length, original.length);
  const start = Math.floor(sampleRate * 0.35);
  const end = Math.floor(sampleRate * 1.2);
  assert.ok(Math.abs(crossingFrequency(stereo[0], sampleRate, start, end) - 429) < 0.1);
  const shifted = crossingFrequency(rendered[0], sampleRate, start, end);
  assert.ok(Math.abs(shifted - 440) < 1.5, `expected tuned A4, measured ${shifted} Hz`);
  assert.ok(rendered[0].every((value, frame) => Math.abs(rendered[1][frame] + 0.73 * value) < 0.00001));
  assert.equal(rendered[0][0], original[0]);
  assert.equal(rendered[0].at(-1), original.at(-1));
});

test("key/scale, strength, speed, and manual semitones change the planned correction", () => {
  const sampleRate = 48000;
  const original = sungTone(451, sampleRate, sampleRate);
  const analysis = analyzeVocalPitch([original], sampleRate);
  const chromatic = planVocalPitch(analysis, sampleRate, hard);
  const natural = planVocalPitch(analysis, sampleRate, { ...hard, mode: "natural", amount: 0.5, speedMs: 150 });
  const scale = planVocalPitch(analysis, sampleRate, { ...hard, scale: "minor" });
  const shifted = planVocalPitch(analysis, sampleRate, { ...hard, transpose: 4 });
  assert.ok(chromatic[0] < -0.3 && Math.abs(natural[0]) < 0.05);
  assert.ok(Math.abs(natural[80]) < Math.abs(chromatic[80]) / 2);
  assert.ok(chromatic[80] < 0 && scale[80] > 0);
  assert.ok(Math.abs(shifted[80] - chromatic[80] - 4) < 0.00001);
  const harmony = renderVocalPitch([original], sampleRate, analysis, { ...hard, amount: 0, transpose: -4 })[0];
  const measured = strongestFundamental(harmony, sampleRate, 290, 500);
  const expected = 451 * 2 ** (-4 / 12);
  assert.ok(Math.abs(measured - expected) < 2, `expected ${expected} Hz, measured ${measured} Hz`);
});

test("unvoiced audio survives processing and a zero-strength preview leaves PCM unchanged", () => {
  const sampleRate = 24000;
  const original = sungTone(429, sampleRate, sampleRate);
  let seed = 81;
  for (let frame = 9000; frame < 15000; frame++) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    original[frame] = (seed / 0xffffffff - 0.5) * 0.15;
  }
  const voices = [original];
  const analysis = analyzeVocalPitch(voices, sampleRate);
  assert.ok(analysis.voicedFraction > 0.55 && analysis.voicedFraction < 0.85);
  const corrected = renderVocalPitch(voices, sampleRate, analysis, hard)[0];
  assert.deepEqual(corrected.subarray(10500, 13500), original.subarray(10500, 13500));
  assert.ok(corrected.every(Number.isFinite));
  assert.equal(renderVocalPitch(voices, sampleRate, analysis, { ...hard, amount: 0 }), voices);
  assert.equal(renderVocalPitch(voices, sampleRate, { ...analysis, frames: analysis.frames.slice(0, 2) }, hard), voices);
  assert.equal(analyzeVocalPitch([new Float32Array(sampleRate)], sampleRate).medianMidi, null);
});

test("a manual edit preserves the original waveform outside the selected source range", () => {
  const sampleRate = 48000;
  const source = sungTone(429, sampleRate, sampleRate);
  const analysis = analyzeVocalPitch([source], sampleRate);
  const tuned = renderVocalPitch([source], sampleRate, analysis, { ...hard, region: { startSec: 0.2, endSec: 0.8 } })[0];
  assert.deepEqual(tuned.subarray(0, 9600), source.subarray(0, 9600));
  assert.deepEqual(tuned.subarray(38400), source.subarray(38400));
  assert.ok(Math.abs(crossingFrequency(tuned, sampleRate, 14000, 32000) - 440) < 1.5);
});

test("chromatic input tuning measures bass B0 and E1 and guitar E2 and E4", () => {
  const sampleRate = 48000;
  for (const note of [23, 28, 40, 64]) {
    const frequency = 440 * 2 ** ((note - 69 + 0.17) / 12);
    const observed = detectInstrumentPitch(sungTone(frequency, 8192, sampleRate), sampleRate);
    assert.equal(observed?.note, note);
    assert.ok(Math.abs(observed.cents - 17) < 3, `expected 17 cents sharp, measured ${observed.cents}`);
  }
  assert.equal(detectInstrumentPitch(new Float32Array(8192), sampleRate), null);
});

test("all vocal mix presets apply distinct existing processor settings", () => {
  const track = { fxRack: { delay: { enabled: true, amount: 0.2 } } };
  const patches = VOCAL_MIX_PRESETS.map((preset) => vocalMixPresetPatch(track, preset));
  assert.equal(patches.length, 11);
  assert.equal(new Set(patches.map((patch) => JSON.stringify(patch))).size, patches.length);
  assert.ok(patches.every(({ eq, fxRack }) => eq?.hpfOn && fxRack?.compressor?.enabled && fxRack.delay === track.fxRack.delay));
});

test("harmony creates fixed intervals through both octaves with stereo channels aligned", () => {
  const sampleRate = 48000;
  const stereo = [sungTone(222, sampleRate, sampleRate)];
  stereo.push(stereo[0].map((sample) => -0.74 * sample));
  const analysis = analyzeVocalPitch(stereo, sampleRate);
  for (const semitones of [-12, -7, 7, 12]) {
    const layer = renderVocalTake(stereo, sampleRate, analysis, { kind: "harmony", semitones });
    const expected = 222 * 2 ** (semitones / 12);
    const measured = strongestFundamental(layer[0], sampleRate, Math.floor(expected - 15), Math.ceil(expected + 15));
    assert.ok(Math.abs(measured - expected) < 2, `${semitones} semitones: expected ${expected} Hz, measured ${measured} Hz`);
    assert.equal(layer[0].length, sampleRate);
    assert.ok(layer[0].every((sample, frame) => Math.abs(sample * 0.74 + layer[1][frame]) < 0.00001));
  }
});

test("double renders measured delay, detune and level in normal and reversed playback", () => {
  const sampleRate = 48000;
  const stereo = [sungTone(222, sampleRate, sampleRate)];
  stereo.push(stereo[0].map((sample) => -sample));
  const analysis = analyzeVocalPitch(stereo, sampleRate);
  const recipe = { kind: "double", delayMs: 28, detuneCents: 20, level: 0.42, reversed: false } as const;
  const wet = renderVocalTake(stereo, sampleRate, analysis, recipe);
  const full = renderVocalTake(stereo, sampleRate, analysis, { ...recipe, level: 1 });
  const reversed = renderVocalTake(stereo, sampleRate, analysis, { ...recipe, reversed: true });
  assert.equal(wet[0].length, sampleRate);
  assert.ok(wet[0].subarray(0, 1344).every((sample) => sample === 0));
  assert.ok(reversed[0].subarray(-1344).every((sample) => sample === 0));
  assert.ok(wet[0].every((sample, frame) => Math.abs(sample - full[0][frame] * 0.42) < 0.00001 && sample === -wet[1][frame]));
  const estimate = crossingFrequency(wet[0], sampleRate, 9000, 41000);
  assert.ok(Math.abs(estimate - 222 * 2 ** (20 / 1200)) < 0.6, `expected 20 cents sharp, measured ${estimate} Hz`);
});
