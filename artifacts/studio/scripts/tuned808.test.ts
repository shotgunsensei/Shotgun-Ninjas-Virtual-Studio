import { strict as assert } from "node:assert";
import { test } from "node:test";
import { bassPitch, shapeBassGates, soundingPitch } from "../src/lib/audio/tuned808";

test("808 connected pitches slide at constant cents per second and retarget the current glide", () => {
  const a = bassPitch(undefined, 110, 0, 1, .2, 6, 48000);
  assert.equal(a.slides, false);
  assert.ok(Math.abs(a.from - 110 * Math.SQRT2) < 1e-6);
  const b = bassPitch(a, 220, 1, 2, .2, 6, 48000);
  assert.equal(b.slides, true);
  assert.equal(b.from, 110);
  assert.ok(Math.abs(soundingPitch(b, 1.1) - 110 * Math.SQRT2) < 1e-6);
  assert.equal(soundingPitch(b, 1.3), 220);
  const c = bassPitch(b, 55, 1.1, 1.3, .1, 6, 48000);
  assert.equal(c.from, soundingPitch(b, 1.1));
  assert.ok(Math.abs(soundingPitch(c, 1.2) - 55) < 1e-6);
});

test("808 rests, repeated hits and disabled glide retain the preset dive", () => {
  const a = bassPitch(undefined, 110, 0, 1, .2, 6, 44100);
  for (const [pitch, onset, glide] of [[110, .8, .2], [220, .6, 0], [220, 1.0001, .2]]) {
    const b = bassPitch(a, pitch, onset, 2, glide, 6, 44100);
    assert.equal(b.slides, false);
    assert.equal(b.ramp, .09);
    assert.ok(b.from > pitch);
  }
  assert.ok(bassPitch(a, 220, 1 + 1 / 44100, 2, .2, 6, 44100).slides);
});

test("808 link and separate preserve note order, rolls, chords, velocity and microtiming", () => {
  const notes = ["A3", "A2", "B3", "A3", "C3", "F2"].map((note, i) => ({
    note, time: [1, 0, 2, 3, 3, 4][i], duration: .5, velocity: .8,
    retrigger: i === 2 ? 2 : 1, microTiming: i === 0 ? .1 : 0,
  }));
  const clip = { id: "bass", notes, start: 0, length: 8 };
  const linked = shapeBassGates(clip, true, 120);
  assert.equal(notes[1].duration, .5);
  assert.deepEqual(linked.notes, notes.map((event, i) => i === 1 ? { ...event, duration: 1.1 } : event));
  assert.equal(shapeBassGates(linked, true, 120), linked);
  assert.ok(shapeBassGates(linked, false, 120).notes[1].duration < 1.1);
});
