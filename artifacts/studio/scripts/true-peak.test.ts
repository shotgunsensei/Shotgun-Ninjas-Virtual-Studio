import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CeilingAnalysis, applyCeiling } from "../src/lib/export/truePeak";

function run(left: Float32Array, right: Float32Array, sampleRate = 48000, ceilingDbtp = -1, batch = 733) {
  const analyzer = new CeilingAnalysis({ sampleRate, ceilingDbtp, frames: left.length });
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < left.length; i += batch)
      analyzer.add(left.slice(i, i + batch), right.slice(i, i + batch));
    if (!pass) analyzer.prepareVerification();
  }
  const result = analyzer.finish();
  const l = left.slice(), r = right.slice();
  applyCeiling(result.curve, 0, l, r);
  return { ...result, l, r };
}

test("phase-shifted tones, stereo linkage and independent validation files across integer rates", () => {
  const folder = process.env.TRUE_PEAK_EVIDENCE;
  if (folder) mkdirSync(folder, { recursive: true });
  const cases = [];
  for (const rate of [44100, 48000, 88200, 96000]) {
    for (const [ratio, degrees] of [[0.25, 45], [0.25, 39], [0.375, 11.25], [0.4375, 17], [0.45, 60]]) {
      const frames = Math.round(0.04 * rate);
      const input = Float32Array.from({ length: frames }, (_, i) => {
        const taper = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, i / 400, (frames - 1 - i) / 400));
        return 1.15 * Math.sin(i * 2 * Math.PI * ratio + degrees * Math.PI / 180) * taper;
      });
      const { l, r, report } = run(input, input.map(x => -x / 2), rate);
      assert.deepEqual(r, l.map(x => -x / 2));
      assert.ok(Math.abs(report.inputDbtp! - 20 * Math.log10(1.15)) < 0.2);
      assert.ok(report.outputDbtp! <= -1.249 && report.outputDbtp! > -1.3);
      if (ratio === 0.25 && degrees === 45) assert.ok(input.every(value => Math.abs(value) < 0.82));
      if (folder) {
        const name = [rate, ratio, degrees].join("-");
        writeFileSync(join(folder, name + ".f32"), Buffer.concat([Buffer.from(input.buffer), Buffer.from(l.buffer)]));
        cases.push({ name, rate, ratio, degrees, frames, ...report });
      }
    }
  }
  if (folder) writeFileSync(join(folder, "phase.json"), JSON.stringify(cases));
});

test("linked gain starts before a hot right impulse, holds through the peak and recovers without moving it", () => {
  const length = 48000, peak = 32768;
  const left = new Float32Array(length).fill(0.1), right = new Float32Array(length);
  right[peak] = 2;
  const { l, r, report, curve } = run(left, right);
  const ratio = (n: number) => l[peak + n] / left[peak + n];
  assert.equal(ratio(-500), 1);
  assert.ok(ratio(-150) < 0.97 && ratio(-150) > ratio(0));
  assert.ok(ratio(0) < 0.44 && ratio(0) > 0.42);
  assert.equal(r.indexOf(Math.max(...r)), peak);
  assert.ok(Math.abs(r[peak] / right[peak] - ratio(0)) < 1e-6);
  assert.ok(ratio(3840) > 0.77 && ratio(3840) < 0.81);
  assert.ok(ratio(14000) > 0.98);
  assert.ok(report.maxReductionDb > 7.2);
  assert.deepEqual(run(left, right, 48000, -1, 32768).curve.gains, curve.gains);
  assert.ok(run(left, right, 48000, -6).report.maxReductionDb > report.maxReductionDb + 4.99);
  assert.equal(left[peak], Math.fround(0.1));
  assert.equal(right[peak], 2);
  if (process.env.TRUE_PEAK_EVIDENCE) {
    const envelope = [-500, -150, 0, 3840, 14000].map(offset => ({ offset, linkedGain: ratio(offset) }));
    writeFileSync(join(process.env.TRUE_PEAK_EVIDENCE, "envelope.json"), JSON.stringify({ ...report, envelope }));
  }
});

test("flushes first and last samples, preserves quiet material and silence, rejects unsafe input", () => {
  for (const size of [1, 4, 47, 48, 49, 300, 32769]) {
    const silence = new Float32Array(size);
    const quiet = silence.map((_, i) => 0.12 * Math.sin(i / 3));
    const clean = run(quiet, silence);
    assert.deepEqual(clean.l, quiet);
    assert.deepEqual(clean.r, silence);
    assert.ok(clean.report.maxReductionDb === 0);
    assert.equal(run(silence, silence).report.outputDbtp, null);
    for (const i of [0, size - 1]) {
      const impulse = new Float32Array(size);
      impulse[i] = 1.5;
      const output = run(impulse, silence);
      assert.ok(output.l[i] <= 0.867 && output.l[i] > 0.85);
      assert.ok(output.report.outputDbtp! < -1.24);
    }
  }
  assert.throws(() => run(Float32Array.of(NaN), Float32Array.of(0)), /Invalid audio/);
  assert.throws(() => new CeilingAnalysis({ sampleRate: 96000, frames: 180 * 96000 + 1, ceilingDbtp: -1 }), /Invalid/);
  assert.throws(() => new CeilingAnalysis({ sampleRate: 48000, frames: 1, ceilingDbtp: Infinity }), /Invalid/);
});
