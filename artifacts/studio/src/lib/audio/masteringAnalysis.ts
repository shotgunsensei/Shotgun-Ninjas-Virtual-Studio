import { MasteringSpectrum, type SpectrumBand } from "./masteringSpectrum";

export interface MasteringAnalysis {
  sampleRate: number;
  channelCount: number;
  durationSeconds: number;
  integratedLufs: number | null;
  maxShortTermLufs: number | null;
  loudnessRangeLu: number | null;
  samplePeakDbfs: number | null;
  truePeakDbtp: number | null;
  crestFactorDb: number | null;
  stereoCorrelation: number | null;
  spectrum: SpectrumBand[];
}

type Coefficients = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

class Biquad {
  private delay1 = 0;
  private delay2 = 0;

  constructor(private readonly coefficients: Coefficients) {}

  sample(input: number): number {
    const [b0, b1, b2, a1, a2] = this.coefficients;
    const output = b0 * input + this.delay1;
    this.delay1 = b1 * input - a1 * output + this.delay2;
    this.delay2 = b2 * input - a2 * output;
    return output;
  }
}

// Reconstruct the BS.1770 K-filter response at the actual PCM sample rate
// using the shelf and RLB analog models fitted by De Man (AES 137, 2014).
function kWeighting(sampleRate: number): [Coefficients, Coefficients] {
  const shelfK = Math.tan(Math.PI * 1681.974450955533 / sampleRate);
  const shelfQ = 0.7071752369554196;
  const highGain = 10 ** (3.999843853973347 / 20);
  const midpointGain = highGain ** 0.4996667741545416;
  const shelfScale = 1 + shelfK / shelfQ + shelfK ** 2;
  const shelf: Coefficients = [
    (highGain + midpointGain * shelfK / shelfQ + shelfK ** 2) / shelfScale,
    2 * (shelfK ** 2 - highGain) / shelfScale,
    (highGain - midpointGain * shelfK / shelfQ + shelfK ** 2) / shelfScale,
    2 * (shelfK ** 2 - 1) / shelfScale,
    (1 - shelfK / shelfQ + shelfK ** 2) / shelfScale,
  ];
  const highPassK = Math.tan(Math.PI * 38.13547087602444 / sampleRate);
  const highPassQ = 0.5003270373238773;
  const highPassScale = 1 + highPassK / highPassQ + highPassK ** 2;
  return [shelf, [1, -2, 1,
    2 * (highPassK ** 2 - 1) / highPassScale,
    (1 - highPassK / highPassQ + highPassK ** 2) / highPassScale,
  ]];
}

// The two phases of a 2× half-band interpolator are the original sample and a
// symmetric windowed sinc evaluated halfway between samples. Store half of the
// sinc taps and normalize their mirrored sum to unity so DC is preserved.
function midpointTaps(radius: number, window: (angle: number) => number): Float64Array {
  const taps = Float64Array.from({ length: radius }, (_, tap) => {
    const distance = tap - radius + 0.5;
    const angle = Math.PI * distance;
    return window(angle / radius) * Math.sin(angle) / angle;
  });
  const sum = 2 * taps.reduce((total, tap) => total + tap, 0);
  return taps.map((tap) => tap / sum);
}

// A wide cosine-tapered first stage preserves the source high band. After
// doubling, the signal occupies half the normalized bandwidth, so a short
// Blackman-windowed filter can supply the remaining fractional phases.
const sourceRadius = 48;
const sourceLength = sourceRadius * 2;
const sourceTaps = midpointTaps(sourceRadius, (angle) => Math.cos(angle / 2));
const phaseLength = 12;
const phaseRadius = phaseLength / 2;
const [quarter, half, threeQuarters] = [0.25, 0.5, 0.75].map((phase) => {
  const taps = Float64Array.from({ length: phaseLength }, (_, tap) => {
    const distance = tap - phaseRadius + phase;
    const angle = Math.PI * distance;
    const windowAngle = angle / phaseRadius;
    const window = 0.42 + 0.5 * Math.cos(windowAngle) + 0.08 * Math.cos(2 * windowAngle);
    return window * Math.sin(angle) / angle;
  });
  const sum = taps.reduce((total, tap) => total + tap, 0);
  return taps.map((tap) => tap / sum);
});
const peakTailFrames = sourceLength - 1 + Math.ceil((phaseLength - 1) / 2);

/** Stream a 2× then 4× reconstruction using only the filters' history. */
class TruePeakEstimator {
  private readonly sourceHistory = new Float64Array(sourceLength * 2);
  private readonly doubledHistory = new Float64Array(phaseLength * 2);
  private sourceCursor = 0;
  private doubledCursor = 0;
  private peak = 0;

  add(sample: number): void {
    if (--this.sourceCursor < 0) this.sourceCursor = sourceLength - 1;
    const cursor = this.sourceCursor;
    const history = this.sourceHistory;
    history[cursor] = history[cursor + sourceLength] = sample;
    let midpoint = 0;
    for (let tap = 0; tap < sourceRadius; tap++) {
      midpoint += (history[cursor + tap] + history[cursor + sourceLength - 1 - tap]) * sourceTaps[tap];
    }
    // The midpoint precedes its aligned integer sample by half a source frame.
    this.addDoubled(midpoint);
    this.addDoubled(history[cursor + sourceRadius - 1]);
  }

  private addDoubled(sample: number): void {
    if (--this.doubledCursor < 0) this.doubledCursor = phaseLength - 1;
    const cursor = this.doubledCursor;
    const history = this.doubledHistory;
    history[cursor] = history[cursor + phaseLength] = sample;
    let first = 0;
    let second = 0;
    let third = 0;
    for (let tap = 0; tap < phaseLength; tap++) {
      const value = history[cursor + tap];
      first += value * quarter[tap];
      second += value * half[tap];
      third += value * threeQuarters[tap];
    }
    this.peak = Math.max(this.peak, Math.abs(sample), Math.abs(first), Math.abs(second), Math.abs(third));
  }

  finish(): number {
    for (let frame = 0; frame < peakTailFrames; frame++) this.add(0);
    return this.peak;
  }
}

const calibration = -0.691;
const absoluteGate = 10 ** ((-70 - calibration) / 10);
const loudness = (power: number) => power > 0 ? calibration + 10 * Math.log10(power) : null;
const amplitudeDb = (peak: number) => peak > 0 ? 20 * Math.log10(peak) : null;

function gatedPowers(powers: number[], relativeLu: number): number[] {
  const aboveAbsolute = powers.filter((power) => power >= absoluteGate);
  if (aboveAbsolute.length === 0) return [];
  const average = aboveAbsolute.reduce((sum, power) => sum + power, 0) / aboveAbsolute.length;
  const threshold = average * 10 ** (relativeLu / 10);
  return aboveAbsolute.filter((power) => power >= threshold);
}

function loudnessRange(powers: number[]): number | null {
  const rangePowers = gatedPowers(powers, -20).sort((a, b) => a - b);
  if (rangePowers.length < 2) return null;
  const last = rangePowers.length - 1;
  return 10 * Math.log10(rangePowers[Math.round(last * 0.95)] / rangePowers[Math.round(last * 0.1)]);
}

/** Streaming analyzer for a complete mono or stereo PCM interval. */
export class MasteringAnalyzer {
  private readonly spectrum: MasteringSpectrum;
  private readonly weightedSums: Float64Array;
  private readonly leftFilter: [Biquad, Biquad];
  private readonly rightFilter: [Biquad, Biquad] | null;
  private readonly leftPeak = new TruePeakEstimator();
  private readonly rightPeak = new TruePeakEstimator();
  private framesSeen = 0;
  private blocks = 0;
  private nextBoundary: number;
  private weightedEnergy = 0;
  private leftEnergy = 0;
  private rightEnergy = 0;
  private crossEnergy = 0;
  private samplePeak = 0;

  constructor(readonly sampleRate: number, readonly channelCount: number, readonly totalFrames: number) {
    if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000 ||
      (channelCount !== 1 && channelCount !== 2) || !Number.isSafeInteger(totalFrames) || totalFrames < 1) {
      throw new Error("Mastering analysis requires mono or stereo PCM at 8–192 kHz.");
    }
    const [shelf, highPass] = kWeighting(sampleRate);
    this.leftFilter = [new Biquad(shelf), new Biquad(highPass)];
    this.rightFilter = channelCount === 2 ? [new Biquad(shelf), new Biquad(highPass)] : null;
    this.nextBoundary = Math.round(sampleRate / 10);
    this.weightedSums = new Float64Array(Math.ceil(totalFrames * 10 / sampleRate) + 1);
    this.spectrum = new MasteringSpectrum(sampleRate, channelCount, totalFrames);
  }

  add(channels: readonly Float32Array[]): void {
    const [left, right] = channels;
    if (channels.length !== this.channelCount || !left?.length ||
      (right && right.length !== left.length) || this.framesSeen + left.length > this.totalFrames) {
      throw new Error("Received an invalid mastering PCM block.");
    }
    this.spectrum.add(channels, this.framesSeen);
    const [leftShelf, leftHighPass] = this.leftFilter;
    const rightFilter = this.rightFilter;
    for (let index = 0; index < left.length; index++) {
      const l = left[index];
      const r = right ? right[index] : 0;
      if (!Number.isFinite(l) || !Number.isFinite(r)) throw new Error("The render contains invalid audio samples.");
      this.samplePeak = Math.max(this.samplePeak, Math.abs(l), Math.abs(r));
      this.leftEnergy += l * l;
      this.leftPeak.add(l);
      const weightedLeft = leftHighPass.sample(leftShelf.sample(l));
      this.weightedEnergy += weightedLeft ** 2;
      if (rightFilter) {
        this.rightEnergy += r * r;
        this.crossEnergy += l * r;
        this.rightPeak.add(r);
        const weightedRight = rightFilter[1].sample(rightFilter[0].sample(r));
        this.weightedEnergy += weightedRight ** 2;
      }
      if (++this.framesSeen === this.nextBoundary) {
        this.weightedSums[++this.blocks] = this.weightedEnergy;
        this.nextBoundary = Math.round((this.blocks + 1) * this.sampleRate / 10);
      }
    }
  }

  private windows(deciseconds: number): number[] {
    const powers: number[] = [];
    for (let end = deciseconds; end <= this.blocks; end++) {
      const start = end - deciseconds;
      const frames = Math.round(end * this.sampleRate / 10) - Math.round(start * this.sampleRate / 10);
      powers.push((this.weightedSums[end] - this.weightedSums[start]) / frames);
    }
    return powers;
  }

  finish(): MasteringAnalysis {
    if (this.framesSeen !== this.totalFrames) throw new Error("Mastering analysis did not receive the complete render.");
    const integrated = gatedPowers(this.windows(4), -10);
    const shortTerm = this.windows(30);
    const peak = Math.max(this.samplePeak, this.leftPeak.finish(), this.rightPeak.finish());
    const rms = Math.sqrt((this.leftEnergy + this.rightEnergy) / (this.totalFrames * this.channelCount));
    const correlation = Math.sqrt(this.leftEnergy * this.rightEnergy);
    return {
      sampleRate: this.sampleRate,
      channelCount: this.channelCount,
      durationSeconds: this.totalFrames / this.sampleRate,
      integratedLufs: integrated.length ? loudness(integrated.reduce((sum, power) => sum + power, 0) / integrated.length) : null,
      maxShortTermLufs: loudness(shortTerm.reduce((maximum, power) => Math.max(maximum, power), 0)),
      loudnessRangeLu: loudnessRange(shortTerm),
      samplePeakDbfs: amplitudeDb(this.samplePeak),
      truePeakDbtp: amplitudeDb(peak),
      crestFactorDb: rms > 0 ? amplitudeDb(this.samplePeak / rms) : null,
      stereoCorrelation: correlation > 0 ? Math.max(-1, Math.min(1, this.crossEnergy / correlation)) : null,
      spectrum: this.spectrum.bands(),
    };
  }
}
