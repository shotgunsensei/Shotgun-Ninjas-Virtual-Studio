import assert from "node:assert/strict";
import test from "node:test";
import { MasteringAnalyzer } from "../src/lib/audio/masteringAnalysis";
import { masteringComparisonGains } from "../src/lib/audio/masteringAudition";
import { masteringGainAdvice } from "../src/lib/audio/masteringProfiles";

const rate = 48_000;
const tone = (seconds: number, amplitude: number, hz = 1000, phase = 0, sampleRate = rate) =>
  Float32Array.from({ length: seconds * sampleRate }, (_, index) => amplitude * Math.sin(2 * Math.PI * hz * index / sampleRate + phase));

function measure(channels: Float32Array[], sampleRate = rate, chunkFrames = channels[0].length) {
  const analyzer = new MasteringAnalyzer(sampleRate, channels.length, channels[0].length);
  for (let frame = 0; frame < channels[0].length; frame += chunkFrames) {
    analyzer.add(channels.map((channel) => channel.subarray(frame, frame + chunkFrames)));
  }
  return analyzer.finish();
}

function near(value: number | null, expected: number, tolerance: number) {
  assert.notEqual(value, null);
  assert.ok(Math.abs(value! - expected) <= tolerance, `expected ${value} within ${tolerance} of ${expected}`);
}

test("K-weighted stereo and mono loudness tracks an original 1 kHz calibration tone at 44.1 and 48 kHz", () => {
  for (const sampleRate of [44_100, rate]) {
    const signal = tone(3.2, 10 ** (-23 / 20), 1000, 0, sampleRate);
    const stereo = measure([signal, signal], sampleRate, 2107);
    const mono = measure([signal], sampleRate);
    near(stereo.integratedLufs, -23, 0.035);
    near(stereo.maxShortTermLufs, -23, 0.035);
    near(mono.integratedLufs, -26.0103, 0.035);
    near(stereo.stereoCorrelation, 1, 1e-8);
    near(stereo.crestFactorDb, 3.01, 0.025);
    assert.equal(mono.stereoCorrelation, null);
  }
});

test("loudness gates drop an inaudible bed, while three-second windows still describe musical range", () => {
  const quiet = tone(15, 0.025, 1000, 0, 16_000);
  const loud = tone(15, 0.25, 1000, 0, 16_000);
  const waveform = new Float32Array(quiet.length + loud.length);
  waveform.set(quiet);
  waveform.set(loud, quiet.length);
  const withQuiet = measure([waveform], 16_000);
  const alone = measure([loud], 16_000);
  near(withQuiet.integratedLufs, alone.integratedLufs!, 0.2);
  near(withQuiet.loudnessRangeLu, 20, 0.05);
  near(withQuiet.maxShortTermLufs, alone.maxShortTermLufs!, 0.05);
  const zeros = measure([new Float32Array(rate * 4)]);
  assert.equal(zeros.integratedLufs, null);
  assert.equal(zeros.maxShortTermLufs, null);
  assert.equal(zeros.loudnessRangeLu, null);
  assert.equal(zeros.truePeakDbtp, null);
  assert.equal(measure([tone(0.3, 0.5)]).integratedLufs, null);
  assert.equal(measure([tone(2.9, 0.5)]).maxShortTermLufs, null);
});

test("fourfold reconstruction catches intersample overload beyond a non-clipping sample peak", () => {
  const waveform = tone(1, 1.1, 12_000, Math.PI / 4);
  for (let index = 0; index < 1200; index++) {
    const fade = 0.5 - 0.5 * Math.cos(Math.PI * index / 1200);
    waveform[index] *= fade;
    waveform[waveform.length - index - 1] *= fade;
  }
  const analysis = measure([waveform]);
  near(analysis.samplePeakDbfs, 20 * Math.log10(1.1 / Math.SQRT2), 0.01);
  near(analysis.truePeakDbtp, 20 * Math.log10(1.1), 0.03);
  assert.ok(analysis.samplePeakDbfs! < 0 && analysis.truePeakDbtp! > 0);
});

test("anti-phase stereo remains visible in the spectrum and analysis is invariant to worker chunk size", () => {
  const left = tone(3.5, 0.3, 1800);
  const right = left.map((sample) => -sample);
  const whole = measure([left, right]);
  const chunked = measure([left, right], rate, 3583);
  assert.deepEqual(chunked, whole);
  near(whole.stereoCorrelation, -1, 1e-8);
  const band = whole.spectrum.find((item) => item.relativeDb === 0);
  assert.ok(band && band.lowHz < 1800 && band.highHz > 1800);
});

test("advice uses measured true-peak headroom and validates incomplete data", () => {
  const sound = measure([tone(0.5, 0.2)]);
  assert.deepEqual(masteringGainAdvice({ ...sound, integratedLufs: -18, truePeakDbtp: -2 }, -14, -1), {
    targetGainDb: 4, headroomDb: 1, linearGainDb: 1, peakLimited: true,
  });
  assert.deepEqual(masteringGainAdvice({ ...sound, integratedLufs: -12, truePeakDbtp: -3 }, -15, -1), {
    targetGainDb: -3, headroomDb: 2, linearGainDb: -3, peakLimited: false,
  });
  assert.equal(masteringGainAdvice({ ...sound, integratedLufs: null }, -14, -1), null);
  assert.throws(() => new MasteringAnalyzer(rate, 6, 100), /mono or stereo/);
  const incomplete = new MasteringAnalyzer(rate, 1, 100);
  assert.throws(() => incomplete.finish(), /complete render/);
  assert.throws(() => incomplete.add([Float32Array.of(NaN)]), /invalid audio samples/);
});

test("gain-matched audition only attenuates, matches both LUFS values, and preserves peak headroom", () => {
  const sound = measure([tone(0.5, 0.2)]);
  const mix = { ...sound, integratedLufs: -12, truePeakDbtp: 0, channelCount: 2 };
  const reference = { ...sound, integratedLufs: -16, truePeakDbtp: -1, channelCount: 2 };
  assert.deepEqual(masteringComparisonGains(mix, reference), { mix: -6, reference: -2 });
  const monoReference = masteringComparisonGains(mix, { ...reference, channelCount: 1 });
  near(monoReference?.mix ?? null, -4, 1e-8);
  near(monoReference?.reference ?? null, -3.0103, 1e-5);
  assert.equal(masteringComparisonGains(mix, { ...reference, integratedLufs: null }), null);
});
