import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PPQ,
  MusicalTimeMap,
  quarterNotesToSeconds,
  quarterNotesToTicks,
  ticksToQuarterNotes,
} from "../src/lib/audio/musicalTime";

function near(actual: number, expected: number, tolerance = 1e-9): void {
  assert.ok(Math.abs(actual - expected) < tolerance, `Expected ${actual} within ${tolerance} of ${expected}`);
}

test("quarter-note conversions keep fractions and support multiple PPQ values", () => {
  assert.equal(DEFAULT_PPQ, 192);
  for (const ppq of [75, 192, 480, 960]) {
    const position = 0.25 + 1 / 1024;
    const ticks = quarterNotesToTicks(position, ppq);
    near(ticks, ppq / 4 + ppq / 1024);
    near(ticksToQuarterNotes(ticks, ppq), position);
  }
  assert.equal(quarterNotesToSeconds(4, 120), 2);
  assert.equal(quarterNotesToSeconds(-0.125, 120), -0.0625);
  for (const ppq of [0, -1, 1.5, Infinity, NaN]) {
    assert.throws(() => quarterNotesToTicks(1, ppq), RangeError);
    assert.throws(() => ticksToQuarterNotes(1, ppq), RangeError);
  }
});

test("tempo segments integrate and invert at exact and fractional boundaries", () => {
  const time = new MusicalTimeMap({
    ppq: 480,
    tempo: [
      { tick: 0, bpm: 120 },
      { tick: 960, bpm: 90 },
      { tick: 1680, bpm: 240 },
    ],
  });
  assert.equal(time.bpmAtTick(959.9), 120);
  assert.equal(time.bpmAtTick(960), 90);
  assert.equal(time.bpmAtTick(1680), 240);
  assert.equal(time.secondsAtTick(960), 1);
  near(time.secondsAtTick(1440), 1 + 2 / 3);
  near(time.secondsAtTick(1680), 2);
  near(time.secondsAtTick(2160), 2.25);
  assert.equal(time.tickAtSeconds(1), 960);
  near(time.tickAtSeconds(2), 1680);
  for (const tick of [0, 0.125, 959.9, 960, 1680, 1777.54, 1920, 10_000]) {
    near(time.tickAtSeconds(time.secondsAtTick(tick)), tick);
  }
});

test("meter coordinates follow 4/4, 3/4 and 7/8 without resetting the bar count", () => {
  const time = new MusicalTimeMap({
    ppq: 480,
    meter: [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 3840, numerator: 3, denominator: 4 },
      { tick: 6720, numerator: 7, denominator: 8 },
    ],
  });
  assert.deepEqual(time.positionAtTick(3839.5), { bar: 1, beat: 3, tick: 479.5 });
  assert.deepEqual(time.positionAtTick(3840), { bar: 2, beat: 0, tick: 0 });
  assert.deepEqual(time.positionAtTick(6480), { bar: 3, beat: 2, tick: 240 });
  assert.deepEqual(time.positionAtTick(6960), { bar: 4, beat: 1, tick: 0 });
  assert.deepEqual(time.positionAtTick(8400), { bar: 5, beat: 0, tick: 0 });
  for (const tick of [0, 480, 3839.5, 3840, 6470, 6720, 6960, 8399.25, 8400, 10_000]) {
    assert.equal(time.tickAtPosition(time.positionAtTick(tick)), tick);
  }
  assert.throws(() => time.tickAtPosition({ bar: 2, beat: 3, tick: 0 }), RangeError);
  assert.throws(() => time.tickAtPosition({ bar: 4, beat: 1, tick: 240 }), RangeError);
});

test("odd PPQ can represent a fractional meter boundary", () => {
  const time = new MusicalTimeMap({
    ppq: 75,
    meter: [
      { tick: 0, numerator: 7, denominator: 8 },
      { tick: 262.5, numerator: 4, denominator: 4 },
    ],
  });
  assert.deepEqual(time.positionAtTick(262.25), { bar: 0, beat: 6, tick: 37.25 });
  assert.equal(time.tickAtPosition({ bar: 1, beat: 0, tick: 0 }), 262.5);
});

test("invalid and ambiguous timing maps are rejected", () => {
  const time = new MusicalTimeMap();
  assert.throws(() => time.positionAtTick(-1), RangeError);
  assert.throws(() => time.tickAtSeconds(Infinity), RangeError);
  assert.throws(() => new MusicalTimeMap({ tempo: [] }), /tick zero/);
  assert.throws(() => new MusicalTimeMap({ tempo: [{ tick: 0, bpm: 0 }] }), /positive BPM/);
  assert.throws(() => new MusicalTimeMap({ tempo: [{ tick: 0, bpm: 120 }, { tick: 0, bpm: 90 }] }), /strictly increasing/);
  assert.throws(() => new MusicalTimeMap({ meter: [{ tick: 0, numerator: 4, denominator: 3 }] }), /power-of-two/);
  assert.throws(() => new MusicalTimeMap({ meter: [
    { tick: 0, numerator: 4, denominator: 4 },
    { tick: 192, numerator: 3, denominator: 4 },
  ] }), /bar boundary/);
});
