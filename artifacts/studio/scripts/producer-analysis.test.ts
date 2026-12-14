import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzePcm, mixFindings, type MeasuredTrack } from "../src/lib/producer/analysis";

// All audio here is synthesized by the test. No network, audio device, samples
// from the user's project or external model are involved.
const rate = 24000;
const pcm = (seconds: number, fn: (time: number) => number) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => fn(i / rate));
const wave = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);
const tone = (hz: number, gain = 0.2) => pcm(1, (t) => gain * wave(hz, t));
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const report = (...channels: Float32Array[]) => analyzePcm(channels, rate, 120, false);
function track(name: string, kind: string, ...channels: Float32Array[]): MeasuredTrack {
  return { name, id: name, kind, signal: report(...channels) };
}
const near = (actual: number | null, expected: number, delta: number) => {
  assert.ok(actual !== null && Math.abs(actual - expected) <= delta, String(actual) + " vs " + expected);
};

test("Ninja Producer rejects malformed or unbounded PCM and avoids guesses for silence", () => {
  const zero = new Float32Array(rate);
  const empty = analyzePcm([zero], rate, 120);
  assert.equal(empty.peakDb, null);
  assert.equal(empty.pitchHz, null);
  assert.equal(empty.correlation, null);
  assert.equal(empty.tempo, null);
  assert.equal(empty.key, null);
  assert.equal(empty.chord, null);
  assert.deepEqual(empty.notes, []);
  assert.deepEqual(empty.transients, []);
  assert.deepEqual(empty.regions, []);
  assert.deepEqual(empty.silences, [{ start: 0, end: 1 }]);
  assert.deepEqual(mixFindings(empty, []), []);
  for (const data of [
    [],
    [new Float32Array()],
    [zero, zero, zero],
    [zero, zero.subarray(1)],
    [new Float32Array(rate * 16)],
    [Float32Array.of(NaN)],
    [Float32Array.of(Infinity)],
  ]) {
    assert.throws(() => analyzePcm(data, rate, 120));
  }
  assert.throws(() => analyzePcm([zero], rate, Number.NaN));
  assert.throws(() => analyzePcm([zero], 7999, 120));
  assert.equal(report(Float32Array.of(0)).duration, 1 / rate);
});

test("Ninja Producer identifies A4, outputs editable MIDI in beats, and leaves PCM unchanged", () => {
  const a = tone(440);
  const original = a.slice();
  const result = analyzePcm([new Float32Array(a.length), a], rate, 90);
  assert.deepEqual(a, original);
  near(result.pitchHz, 440, 1.5);
  near(result.peakDb, 20 * Math.log10(0.2), 0.02);
  assert.equal(result.notes.length, 1);
  assert.equal(result.notes[0].note, "A4");
  assert.equal(result.notes[0].time, 0);
  near(result.notes[0].duration, 1.5, 0.01);
  assert.equal(result.key, null);
  assert.equal(result.chord, null);
  assert.equal(result.tempo, null);
  assert.ok(result.lufs !== null);
  assert.ok(result.truePeakDb! >= result.peakDb!);
  assert.deepEqual(result, analyzePcm([new Float32Array(a.length), a], rate, 90));
});

test("Ninja Producer distinguishes a simultaneous triad from a scale or a harmonically rich single note", () => {
  for (const [midi, label] of [
    [[60, 64, 67], "C major"],
    [[57, 60, 64], "A minor"],
  ] as const) {
    const harmony = pcm(1, (t) => midi.reduce((s, n) => s + 0.2 * wave(hz(n), t), 0));
    const result = analyzePcm([harmony], rate, 120);
    assert.equal(result.chord, label);
    assert.equal(result.key, null);
    assert.deepEqual(result.notes, []);
  }
  const scale = [60, 62, 64, 65, 67, 69, 71, 72];
  const ascending = analyzePcm([pcm(4, (t) => 0.3 * wave(hz(scale[Math.floor(t * 2)]), t))], rate, 120);
  assert.equal(ascending.chord, null);
  assert.equal(ascending.key, "C major");
  assert.deepEqual(
    ascending.notes.map((n) => n.note),
    ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5"],
  );
  const harmonics = pcm(1, (t) => 0.3 * wave(130.8, t) + 0.15 * wave(392.4, t) + 0.13 * wave(654, t));
  assert.equal(analyzePcm([harmonics], rate, 120).chord, null);
});

test("Ninja Producer segments gaps, extracts timing and transcribes isolated drum attacks", () => {
  const beats = pcm(3, (t) => {
    const strike = (t % 0.5) - 0.02;
    const f = [75, 800, 8500][Math.floor(t * 2) % 3];
    return strike >= 0 && strike < 0.09 ? 0.4 * wave(f, strike) : 0;
  });
  const result = report(beats);
  assert.equal(result.transients.length, 6);
  assert.equal(result.tempo, 120);
  assert.equal(result.regions.length, 6);
  assert.equal(result.silences.length, 7);
  near(result.regions[2].start, 1.02, 0.01);
  near(result.regions[2].end, 1.11, 0.01);
  assert.equal(result.groove.length, 16);
  near(result.groove[4], 0.04, 0.001);
  assert.deepEqual(
    result.drums.map((n) => n.note),
    ["kick", "snare", "hat", "kick", "snare", "hat"],
  );
  assert.ok(
    result.drums.every((n) => n.duration > 0 && n.time + n.duration <= 6 && n.velocity > 0 && n.velocity <= 1),
  );
  assert.equal(report(beats.slice(0, rate)).tempo, null);
});

test("Ninja Producer reports measured clipping, mastering risk, phase and stereo imbalance", () => {
  const left = tone(500, 1.2),
    right = tone(500, -0.35);
  const master = analyzePcm([left, right], rate, 120);
  near(master.correlation, -1, 0.001);
  near(master.balanceDb, 20 * Math.log10(0.35 / 1.2), 0.01);
  assert.ok(master.fullScaleSamples > 0);
  const findings = mixFindings(master, [track("Guitar", "guitar", left, right)]);
  for (const kind of ["clipping", "mastering", "phase", "balance"]) {
    assert.ok(
      findings.some((f) => f.kind === kind && f.evidence && f.advice),
      kind,
    );
  }
  assert.equal(findings.find((f) => f.action === "gain")?.trackId, "Guitar");
  assert.equal(findings.find((f) => f.action === "pan")?.trackId, "Guitar");
  assert.equal(findings.filter((f) => f.action === "master").length, 1);
  const headroom = mixFindings(analyzePcm([tone(400, 0.95)], rate, 120), []);
  assert.ok(headroom.some((f) => f.kind === "mastering" && f.action === "master"));
  assert.ok(!headroom.some((f) => f.kind === "clipping"));
});

test("Ninja Producer tests coincident spectral energy before naming a pair with masking risk", () => {
  const a = track("Kick", "drums", tone(70)),
    b = track("Bass", "bass", tone(70, 0.16));
  const alerts = mixFindings(report(tone(70, 0.36)), [a, b]);
  assert.ok(alerts.some((f) => f.kind === "low" && f.amount! < 0));
  assert.ok(alerts.some((f) => f.kind === "masking" && f.trackId === "Bass" && f.evidence.includes("Kick")));
  const first = track(
    "Lead",
    "guitar",
    pcm(1, (t) => (t < 0.5 ? wave(440, t) * 0.15 : 0)),
  );
  const next = track(
    "Response",
    "piano",
    pcm(1, (t) => (t < 0.5 ? 0 : wave(440, t) * 0.15)),
  );
  const high = track("Top", "piano", tone(1800));
  for (const pair of [
    [first, next],
    [a, high],
  ]) {
    assert.ok(!mixFindings(report(tone(440)), pair).some((f) => f.kind === "masking"));
  }
});

test("Ninja Producer distinguishes strong highs, levels, dynamics and sustained decay evidence", () => {
  const vocal = track(
    "Lead",
    "vocals",
    pcm(1, (t) => 0.08 * wave(400, t) + (t > 0.2 && t < 0.4 ? 0.4 * wave(7100, t) : 0)),
  );
  const decay = track(
    "Room",
    "piano",
    pcm(1, (t) => 0.3 * Math.exp(-t * 3.2) * wave(330, t)),
  );
  const variable = track(
    "Guitar",
    "guitar",
    pcm(1, (t) => (t < 0.5 ? 0.01 : 0.65) * wave(770, t)),
  );
  const soft = track("Faint", "bass", tone(320, 0.008));
  const findings = mixFindings(report(tone(440)), [vocal, decay, variable, soft]);
  assert.ok(findings.some((f) => f.kind === "sibilance" && f.trackId === "Lead" && f.action === "high"));
  assert.ok(findings.some((f) => f.kind === "levels" && f.trackId === "Guitar" && f.action === "gain"));
  assert.ok(findings.some((f) => f.kind === "dynamics" && f.trackId === "Guitar" && f.action === "compressor"));
  assert.ok(findings.some((f) => f.kind === "reverb" && f.trackId === "Room" && f.action === "reverb"));
  assert.deepEqual(mixFindings(report(tone(440)), []), []);
});
