import { peakTailFrames, sourceRadius, TruePeakEstimator } from "../audio/truePeakDetector";

export interface CeilingSettings {
  frames: number;
  sampleRate: number;
  ceilingDbtp: number;
}

export interface CeilingReport {
  ceilingDbtp: number;
  inputDbtp: number | null;
  outputDbtp: number | null;
  maxReductionDb: number;
  safetyTrimDb: number;
}

export interface CeilingCurve {
  gains: Float64Array;
  hop: number;
}

// Allow room for the gap between 8x phases and integer quantization.
const RESERVE_DB = 0.25;
const db = (peak: number) => peak > 0 ? 20 * Math.log10(peak) : null;
const releaseSeconds = 0.08;

/** Gain interpolation for a block of private PCM. Use the same arithmetic
 * when remeasuring in the worker and when feeding the integer encoders. */
export function applyCeiling(curve: CeilingCurve, offset: number, left: Float32Array, right: Float32Array) {
  const { gains, hop } = curve;
  for (let i = 0; i < left.length; i++) {
    const frame = offset + i;
    const k = Math.floor(frame / hop);
    const gain = gains[k] + (gains[k + 1] - gains[k]) * ((frame - k * hop) / hop);
    left[i] *= gain;
    right[i] *= gain;
  }
}

/** First pass finds the louder channel's reconstructed peak per ~1 ms.
 * The second pass rechecks interpolation after changing the gain. FFT-sized
 * or oversampled PCM buffers are never materialized. */
export class CeilingAnalysis {
  private left = new TruePeakEstimator();
  private right = new TruePeakEstimator();
  private cursor = 0;
  private peak = 0;
  private readonly target: number;
  private readonly curve: CeilingCurve;
  private input?: number;

  constructor(private readonly settings: CeilingSettings) {
    const { frames, sampleRate, ceilingDbtp } = settings;
    if (![44100, 48000, 88200, 96000].includes(sampleRate) ||
        !Number.isSafeInteger(frames) || frames < 1 || frames > 180 * sampleRate ||
        !Number.isFinite(ceilingDbtp) || ceilingDbtp < -12 || ceilingDbtp > 0)
      throw Error("Invalid true-peak range or ceiling.");
    this.target = 10 ** ((ceilingDbtp - RESERVE_DB) / 20);
    const hop = Math.round(sampleRate / 1000);
    this.curve = { hop, gains: new Float64Array(Math.ceil(frames / hop) + 1).fill(1) };
  }

  // Fold FIR leading and trailing support into the first and last bins.
  // The fractional phases differ in delay by up to three source frames.
  private capture(bin: number) {
    const peak = Math.max(this.left.takePeak(), this.right.takePeak());
    this.peak = Math.max(this.peak, peak);
    if (peak <= this.target || this.input !== undefined) return;
    const gains = this.curve.gains;
    bin = Math.max(0, Math.min(gains.length - 2, bin));
    const gain = this.target / peak;
    // Hold a full bin either side of both interpolation endpoints.
    for (let i = Math.max(0, bin - 1); i <= Math.min(bin + 2, gains.length - 1); i++)
      gains[i] = Math.min(gain, gains[i]);
  }

  add(left: Float32Array, right: Float32Array) {
    if (!left.length || left.length !== right.length || this.cursor + left.length > this.settings.frames)
      throw Error("Incomplete true-peak block.");
    if (this.input !== undefined) applyCeiling(this.curve, this.cursor, left, right);
    const hop = this.curve.hop;
    for (let i = 0; i < left.length; i++) {
      if (!Number.isFinite(left[i]) || !Number.isFinite(right[i])) throw Error("Invalid audio in the master mix.");
      this.left.add(left[i]);
      this.right.add(right[i]);
      const aligned = ++this.cursor - sourceRadius;
      if (this.input === undefined && aligned > 0 && aligned % hop === 0)
        this.capture(aligned / hop - 1);
    }
  }

  private flush() {
    if (this.cursor !== this.settings.frames) throw Error("Incomplete true-peak render.");
    const { hop } = this.curve;
    for (let i = 0; i < peakTailFrames; i++) {
      this.left.add(0);
      this.right.add(0);
      const aligned = this.cursor + i + 1 - sourceRadius;
      if (this.input === undefined && aligned > 0 && aligned % hop === 0)
        this.capture(aligned / hop - 1);
    }
    this.capture(this.curve.gains.length - 2);
  }

  prepareVerification() {
    if (this.input !== undefined) throw Error("Duplicate true-peak analysis.");
    this.flush();
    this.input = this.peak;
    const { gains, hop } = this.curve;
    // Inspect unmodified future minima. Raised-cosine attack reaches each
    // required gain before the peak. Release can only lower the gain further.
    const attack = Array.from({ length: 5 }, (_, i) => (1 + Math.cos(Math.PI * i / 5)) / 2);
    const recovery = Math.exp(-hop / (this.settings.sampleRate * releaseSeconds));
    for (let i = 0; i < gains.length; i++) {
      for (let j = 1; j < attack.length && i + j < gains.length; j++)
        gains[i] = Math.min(gains[i], 1 - (1 - gains[i + j]) * attack[j]);
      if (i) gains[i] = Math.min(gains[i], 1 - (1 - gains[i - 1]) * recovery);
    }
    this.cursor = this.peak = 0;
    this.left = new TruePeakEstimator();
    this.right = new TruePeakEstimator();
  }

  finish() {
    if (this.input === undefined) throw Error("Missing true-peak analysis.");
    this.flush();
    // If gain modulation caused new intersample peaks, a final linked scalar
    // keeps the remeasured estimate inside the same headroom reserve.
    const trim = this.peak > this.target ? this.target / this.peak : 1;
    const { gains } = this.curve;
    let minimum = 1;
    for (let i = 0; i < gains.length; i++) {
      gains[i] *= trim;
      minimum = Math.min(minimum, gains[i]);
    }
    const report: CeilingReport = {
      ceilingDbtp: this.settings.ceilingDbtp, inputDbtp: db(this.input), outputDbtp: db(this.peak * trim),
      maxReductionDb: -20 * Math.log10(minimum), safetyTrimDb: -20 * Math.log10(trim),
    };
    return { curve: this.curve, report };
  }
}
