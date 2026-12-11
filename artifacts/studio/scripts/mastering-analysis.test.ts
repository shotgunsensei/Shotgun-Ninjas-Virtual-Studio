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

test("reconstruction catches intersample overload beyond a non-clipping sample peak", () => {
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

const wavRates = [44_100, 48_000, 88_200, 96_000];

function taper(frame: number, length: number, fadeFrames: number) {
  return 0.5 - 0.5 * Math.cos(Math.PI * Math.min(frame / fadeFrames, (length - 1 - frame) / fadeFrames, 1));
}

function checkEbuPeak(value: number | null, expected: number, reference: string) {
  assert.ok(value !== null && value >= expected - 0.4 && value <= expected + 0.2,
    `${reference}: expected ${expected} dBTP +0.2/−0.4 dB, measured ${value}`);
}

test("original EBU Tech 3341-style tone cases 15–19 meet true-peak tolerances at every WAV rate", () => {
  // https://tech.ebu.ch/docs/tech/tech3341.pdf#page=9
  const tones = [
    [4, 0.5, 0, -6], [4, 0.5, 45, -6], [6, 0.5, 60, -6],
    [8, 0.5, 67.5, -6], [4, 1.41, 45, 3],
  ];
  for (const sampleRate of wavRates) {
    for (const [index, [divisor, amplitude, phaseDegrees, expected]] of tones.entries()) {
      const wave = tone(0.1, amplitude, sampleRate / divisor, phaseDegrees * Math.PI / 180, sampleRate);
      const tapered = wave.map((sample, frame) => sample * taper(frame, wave.length, sampleRate / 100));
      const result = measure([tapered, tapered], sampleRate, 397);
      checkEbuPeak(result.truePeakDbtp, expected, `case ${15 + index} at ${sampleRate} Hz`);
      if (index === 4) assert.ok(result.samplePeakDbfs! < 0 && result.truePeakDbtp! > 0);
    }
  }
});

test("original EBU Tech 3341-style transient cases 20–23 meet true-peak tolerances at every WAV rate", () => {
  // Construct a phase-continuous one-cycle burst at 16×, then use an
  // independently windowed 0.475 Fs antialiasing filter before decimation.
  const factor = 16;
  const frames = 4_800 * factor;
  const burstStart = 2_400 * factor;
  const burstEnd = burstStart + 4 * factor;
  const source = Float64Array.from({ length: frames }, (_, frame) => {
    const fade = taper(frame, frames, 480 * factor);
    if (frame >= burstStart && frame < burstEnd) {
      return fade * Math.sin(2 * Math.PI * (frame - burstStart) / (4 * factor));
    }
    const phase = frame < burstStart ? frame - burstStart : frame - burstEnd;
    return fade * 0.5 * Math.sin(2 * Math.PI * phase / (6 * factor));
  });
  const radius = 512;
  const cutoff = 0.475 / factor;
  const kernel = Float64Array.from({ length: radius * 2 + 1 }, (_, tap) => {
    const position = tap - radius;
    const sinc = position === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * position) / (Math.PI * position);
    return sinc * (0.5 + 0.5 * Math.cos(Math.PI * position / radius));
  });
  const unity = kernel.reduce((sum, tap) => sum + tap, 0);
  const reference = source.map((_, frame) => {
    let filtered = 0;
    for (let tap = 0; tap < kernel.length; tap++) filtered += (source[frame + tap - radius] ?? 0) * kernel[tap];
    return filtered / unity;
  });
  const densePeak = 20 * Math.log10(reference.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0));
  for (const offset of [0, 1, 2, 3]) {
    const wave = Float32Array.from({ length: frames / factor }, (_, frame) => reference[frame * factor + offset * factor / 4]);
    for (const sampleRate of wavRates) {
      const { truePeakDbtp } = measure([wave, wave], sampleRate, 701);
      checkEbuPeak(truePeakDbtp, 0, `case ${20 + offset} at ${sampleRate} Hz`);
      near(truePeakDbtp, densePeak, 0.15);
    }
  }
});

test("band-limited bursts retain intersample peaks through a worker boundary and near Nyquist", () => {
  for (const sampleRate of wavRates) {
    for (const [frequency, bandwidth, offset, tolerance] of [
      [0.4, 0.015, 0.375, 0.15],
      [0.45, 0.018, 0.4375, 0.2],
      [0.487, 0.005, 0.5, 0.4],
    ]) {
      // The sinc² envelope is unity at the carrier's fractional-sample peak,
      // and the highest occupied frequency is frequency + 2 * bandwidth.
      const burst = Float32Array.from({ length: 2048 }, (_, frame) => {
        const distance = frame - 1024 - offset;
        const angle = 2 * Math.PI * bandwidth * distance;
        const envelope = Math.sin(angle) / angle;
        return -Math.cos(2 * Math.PI * frequency * distance) * envelope ** 2;
      });
      const quiet = burst.map((sample) => sample * 0.2);
      near(measure([quiet, burst], sampleRate, 1025).truePeakDbtp, 0, tolerance);
    }
  }
});

test("true-peak reconstruction includes both zero-padded source boundaries", () => {
  // The midpoint of two adjacent equal samples in isolation is 4/π times
  // their amplitude under ideal sinc interpolation.
  const peakDb = 20 * Math.log10(0.8 * 4 / Math.PI);
  for (const sampleRate of wavRates) {
    for (const wave of [Float32Array.of(0.8, 0.8, 0), Float32Array.of(0, -0.8, -0.8)]) {
      near(measure([wave], sampleRate, 1).truePeakDbtp, peakDb, 0.02);
    }
  }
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
