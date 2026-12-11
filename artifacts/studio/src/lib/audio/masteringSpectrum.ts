export interface SpectrumBand {
  lowHz: number;
  highHz: number;
  relativeDb: number | null;
}

const fftSize = 4096;
const bandCount = 24;

/** A bounded, evenly spaced sample of channel-power spectra across the render. */
export class MasteringSpectrum {
  private readonly real = new Float64Array(fftSize);
  private readonly imaginary = new Float64Array(fftSize);
  private readonly bandPower = new Float64Array(bandCount);
  private readonly starts: number[];
  private readonly frames: Float32Array[];
  private readonly window: Float64Array;
  private readonly edges: number[];
  private readonly binBands: Int8Array;
  private current = 0;

  constructor(sampleRate: number, channels: number, totalFrames: number) {
    const windowFrames = Math.min(totalFrames, fftSize);
    const sampleCount = Math.min(96, Math.max(1, Math.floor(totalFrames / fftSize)));
    this.starts = Array.from({ length: sampleCount }, (_, index) =>
      Math.round(index * (totalFrames - windowFrames) / Math.max(1, sampleCount - 1)),
    );
    this.frames = Array.from({ length: channels }, () => new Float32Array(windowFrames));
    this.window = Float64Array.from({ length: windowFrames }, (_, index) =>
      0.5 - 0.5 * Math.cos(2 * Math.PI * (index + 0.5) / windowFrames),
    );
    const ceiling = 20_000;
    this.edges = Array.from({ length: bandCount + 1 }, (_, index) => 20 * (ceiling / 20) ** (index / bandCount));
    this.binBands = new Int8Array(fftSize / 2).fill(-1);
    let band = 0;
    for (let bin = 1; bin < this.binBands.length; bin++) {
      const hz = bin * sampleRate / fftSize;
      if (hz < this.edges[0] || hz >= ceiling) continue;
      while (hz >= this.edges[band + 1]) band++;
      this.binBands[bin] = band;
    }
  }

  add(channels: readonly Float32Array[], offset: number): void {
    const end = offset + channels[0].length;
    while (this.current < this.starts.length && this.starts[this.current] < end) {
      const start = this.starts[this.current];
      const windowEnd = start + this.window.length;
      const from = Math.max(start, offset);
      const to = Math.min(windowEnd, end);
      for (let channel = 0; channel < channels.length; channel++) {
        this.frames[channel].set(channels[channel].subarray(from - offset, to - offset), from - start);
      }
      if (to < windowEnd) break;
      for (const waveform of this.frames) this.sumSpectrum(waveform);
      this.current++;
    }
  }

  bands(): SpectrumBand[] {
    const maximum = Math.max(...this.bandPower);
    return Array.from(this.bandPower, (power, index) => ({
      lowHz: this.edges[index],
      highHz: this.edges[index + 1],
      relativeDb: power > 0 ? 10 * Math.log10(power / maximum) : null,
    }));
  }

  private sumSpectrum(waveform: Float32Array): void {
    this.real.fill(0);
    this.imaginary.fill(0);
    for (let frame = 0, reversed = 0; frame < fftSize; frame++) {
      if (frame < waveform.length) this.real[reversed] = waveform[frame] * this.window[frame];
      let bit = fftSize / 2;
      while (reversed & bit) {
        reversed ^= bit;
        bit >>= 1;
      }
      reversed ^= bit;
    }
    for (let size = 2; size <= fftSize; size *= 2) {
      const half = size / 2;
      const turn = -2 * Math.PI / size;
      for (let index = 0; index < half; index++) {
        const cosine = Math.cos(index * turn);
        const sine = Math.sin(index * turn);
        for (let pair = index; pair < fftSize; pair += size) {
          const other = pair + half;
          const real = this.real[other] * cosine - this.imaginary[other] * sine;
          const imaginary = this.real[other] * sine + this.imaginary[other] * cosine;
          this.real[other] = this.real[pair] - real;
          this.imaginary[other] = this.imaginary[pair] - imaginary;
          this.real[pair] += real;
          this.imaginary[pair] += imaginary;
        }
      }
    }
    for (let bin = 1; bin < this.binBands.length; bin++) {
      const band = this.binBands[bin];
      if (band >= 0) this.bandPower[band] += this.real[bin] ** 2 + this.imaginary[bin] ** 2;
    }
  }
}
