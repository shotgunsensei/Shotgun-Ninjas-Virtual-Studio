import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeVocalPitch } from "../src/lib/audio/vocalPitch";
import { pitchTrace, planPitchTargets } from "../src/lib/audio/manualPitch";
import { renderVocalTake } from "../src/lib/audio/vocalTakeRender";
import { measurePitches, pitchFixture } from "../tests/helpers/pitch-recording";

const rate = 48000;
const left = pitchFixture(rate);
const dry = [left.slice(), left.map(x => x * -.5)];
const analysis = analyzeVocalPitch(dry, rate);
const trace = pitchTrace(analysis, left.length);
const edits = [
  { note: 0, first: 10, end: 48, target: 60 },
  { note: 1, first: 80, end: 120, target: 58 },
];

test("measured notes respect pauses, recognize a connected change, and skip silence", () => {
  assert.deepEqual(trace.notes.map(n => Math.round(n.midi)), [57, 60, 55]);
  assert.equal(trace.midi[65], null);
  assert.equal(trace.midi[135], null);
  const connected = Float32Array.from({ length: rate }, (_, i) =>
    .3 * Math.sin(2 * Math.PI * (i < rate / 2 ? 220 : 246) * i / rate));
  const notes = pitchTrace(analyzeVocalPitch([connected], rate), connected.length).notes;
  assert.deepEqual(notes.map(n => Math.round(n.midi)), [57, 59]);
  const silence = [new Float32Array(rate)];
  const empty = analyzeVocalPitch(silence, rate);
  assert.equal(pitchTrace(empty, rate).notes.length, 0);
  assert.equal(renderVocalTake(silence, rate, empty, { kind: "manual", edits: [] }), silence);
  assert.throws(() => renderVocalTake(silence, rate, empty, { kind: "manual", edits }));
});

test("two independent note targets preserve the unedited PCM, stereo phase and original", () => {
  const output = renderVocalTake(dry, rate, analysis, { kind: "manual", edits });
  assert.notEqual(output, dry);
  assert.deepEqual(dry[0], left);
  assert.deepEqual(dry[1], left.map(x => x * -.5));
  const hz = measurePitches(output[0], rate);
  for (const [i, expected] of [261.625565, 233.08188, 196].entries()) {
    assert.ok(Math.abs(hz[i] - expected) < .6, "actual " + hz + " Hz");
  }
  const plans = planPitchTargets(trace, edits);
  assert.equal(output[0].length, left.length);
  for (let i = 0; i < left.length; i++) {
    assert.ok(Math.abs(output[0][i] * -.5 - output[1][i]) < 1e-6);
    if (plans.some(p => i >= p.startSample && i < p.endSample)) continue;
    assert.equal(output[0][i], dry[0][i]);
    assert.equal(output[1][i], dry[1][i]);
  }
  assert.deepEqual(renderVocalTake(dry, rate, analysis, { kind: "manual", edits: [...edits].reverse() }), output);
  assert.equal(renderVocalTake(dry, rate, analysis, { kind: "manual", edits: [] }), dry);
});

test("reject edits that cross gaps, duplicate a note, exceed bounds or contain invalid numbers", () => {
  for (const patch of [{ first: -1 }, { first: 10.5 }, { end: 80 }, { end: 14 },
    { note: 2 }, { target: 90 }, { target: NaN }, { target: 60.5 }]) {
    assert.throws(() => planPitchTargets(trace, [{ ...edits[0], ...patch }]));
  }
  assert.throws(() => planPitchTargets(trace, [edits[0], edits[0]]));
});

test("a full-length edit cannot bleed into the digital silence between notes", () => {
  const output = renderVocalTake(dry, rate, analysis, {
    kind: "manual", edits: [{ ...trace.notes[1], note: 1, target: 58 }],
  });
  const start = Math.round(1.3 * rate);
  const end = Math.round(1.4 * rate);
  assert.equal(output[0].subarray(start, end).filter(Boolean).length, 0);
});

test("a partial final frame does not allow a shorter-than-60 ms edit", () => {
  const tone = Float32Array.from({ length: 2879 }, (_, i) => .3 * Math.sin(440 * Math.PI * i / rate));
  const measured = analyzeVocalPitch([tone], rate);
  assert.equal(measured.frames.length, 6);
  assert.ok(measured.frames.every(f => f.midi !== null));
  assert.equal(pitchTrace(measured, tone.length).notes.length, 0);
});
