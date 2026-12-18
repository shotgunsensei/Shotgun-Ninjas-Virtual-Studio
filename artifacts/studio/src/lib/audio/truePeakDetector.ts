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
export const sourceRadius = 48;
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
export const peakTailFrames = sourceLength - 1 + Math.ceil((phaseLength - 1) / 2);

/** Stream a 2× then 4× reconstruction using only the filters' history. */
export class TruePeakEstimator {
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

  /** Read the maximum since the last bin boundary without clearing FIR history. */
  takePeak(): number {
    const peak = this.peak;
    this.peak = 0;
    return peak;
  }

  finish(): number {
    for (let frame = 0; frame < peakTailFrames; frame++) this.add(0);
    return this.peak;
  }
}
