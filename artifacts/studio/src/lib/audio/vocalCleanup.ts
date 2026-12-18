import { CLEANUP_SAMPLE_BUDGET, type VocalCleanupRecipe, type CleanupReport } from "./vocalCleanupSettings";

function validate(value: number, min: number, max: number, field: string) {
  if (!Number.isFinite(value) || value < min || value > max) throw new Error("Check " + field + " before rendering.");
}

/** One reusable radix-2 plan per job. Both directions use the same bit
 * permutation and twiddles. No arrays proportional to take length are kept
 * in the frequency domain. */
class Transform {
  readonly reverse: Uint16Array;
  private readonly sine: Float64Array;
  private readonly cosine: Float64Array;
  constructor(readonly size: number) {
    this.reverse = new Uint16Array(size);
    this.sine = new Float64Array(size / 2);
    this.cosine = new Float64Array(size / 2);
    for (let i = 1; i < size; i++) {
      this.reverse[i] = (this.reverse[i >> 1] >> 1) | ((i & 1) * (size / 2));
    }
    for (let i = 0; i < size / 2; i++) {
      this.sine[i] = Math.sin(2 * Math.PI * i / size);
      this.cosine[i] = Math.cos(2 * Math.PI * i / size);
    }
  }

  run(real: Float64Array, imag: Float64Array, inverse: boolean) {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      const j = this.reverse[i];
      if (j <= i) continue;
      const r = real[i], v = imag[i];
      real[i] = real[j]; imag[i] = imag[j];
      real[j] = r; imag[j] = v;
    }
    for (let span = 2; span <= n; span *= 2) {
      const half = span / 2, step = n / span;
      for (let offset = 0; offset < n; offset += span) {
        for (let a = offset, k = 0; a < offset + half; a++, k += step) {
          const b = a + half;
          const cos = this.cosine[k], sin = inverse ? this.sine[k] : -this.sine[k];
          const r = real[b] * cos - imag[b] * sin, v = real[b] * sin + imag[b] * cos;
          real[b] = real[a] - r; imag[b] = imag[a] - v;
          real[a] += r; imag[a] += v;
        }
      }
    }
  }
}

/** Offline, stereo-linked spectral processing. Positive and negative bins
 * get identical real gains. Add only the removed signal to the dry copy so
 * that a bypassed detector has exactly zero residual, even at the edges. */
export function renderVocalCleanup(input: Float32Array[], rate: number, recipe: VocalCleanupRecipe) {
  const frames = input[0]?.length ?? 0;
  if (!Number.isInteger(rate) || rate < 24000 || rate > 96000 ||
      frames < .05 * rate || input.length > 2 ||
      input.length * frames > CLEANUP_SAMPLE_BUDGET || input.some(c => c.length !== frames)) {
    throw new Error("Use mono or stereo audio of at least 50 ms within six million channel samples.");
  }
  validate(recipe.mix, 0, 1, "the wet mix");
  validate(recipe.depthDb, 0, 18, "the maximum cut");
  const report: CleanupReport = { maxCutDb: 0, activeSec: 0, peakTrimDb: 0 };
  if (!recipe.mix || !recipe.depthDb) return { output: input, report };
  for (const channel of input) {
    for (let i = 0; i < frames; i++) {
      if (!Number.isFinite(channel[i])) throw new Error("The recording has invalid PCM samples.");
    }
  }

  // Use narrower bins for steady low-frequency noise and shorter windows
  // on transient consonants. Both paths compensate the window overlap.
  const base = rate >= 72000 ? 2048 : rate >= 36000 ? 1024 : 512;
  const n = recipe.kind === "denoise" ? 2 * base : base;
  const hop = n / 4, bins = n / 2 + 1;
  const fft = new Transform(n);
  const window = Float64Array.from({ length: n }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / n));
  const spectra = input.map(() => ({ real: new Float64Array(n), imag: new Float64Array(n) }));
  const power = new Float64Array(bins);
  const gain = new Float64Array(bins).fill(1);
  const weights = new Float64Array(bins);
  const floor = 10 ** (-recipe.depthDb / 20);
  const energyScale = 2 / (input.length * n * n * .375);
  const analyze = (start: number) => {
    power.fill(0);
    for (let c = 0; c < input.length; c++) {
      const { real, imag } = spectra[c];
      imag.fill(0);
      for (let i = 0; i < n; i++) real[i] = (input[c][start + i] ?? 0) * window[i];
      fft.run(real, imag, false);
      for (let k = 0; k < bins; k++) power[k] += (real[k] ** 2 + imag[k] ** 2) * energyScale;
    }
    power[0] *= .5;
    power[bins - 1] *= .5;
  };

  if (recipe.kind === "deess") {
    validate(recipe.centerHz, 4500, 9000, "the sibilance frequency");
    validate(recipe.thresholdDb, -24, 6, "the sibilance threshold");
    // A flat central band with raised cosine shoulders, leaving the voice
    // body and the extreme top end alone.
    for (let k = 0; k < bins; k++) {
      const ratio = k * rate / (n * recipe.centerHz);
      const edge = Math.max(0, Math.min(1, (ratio - .5) / .24, (1.66 - ratio) / .36));
      weights[k] = .5 - .5 * Math.cos(Math.PI * edge);
    }
  } else {
    validate(recipe.startSec, 0, frames / rate, "the noise start");
    validate(recipe.durationSec, .2, 2, "the noise duration");
    const start = Math.round(recipe.startSec * rate);
    const end = start + Math.round(recipe.durationSec * rate);
    if (end > frames) throw new Error("Select a noise-only interval inside the full recording.");
    let blocks = 0, total = 0, loudest = 0, quietest = Infinity;
    for (let at = start; at + n <= end; at += hop) {
      analyze(at);
      let energy = 0;
      for (let k = 0; k < bins; k++) {
        weights[k] += power[k];
        energy += power[k];
      }
      blocks++;
      total += energy;
      loudest = Math.max(loudest, energy);
      quietest = Math.min(quietest, energy);
    }
    if (total / blocks < 1e-10) throw new Error("The noise interval is silent. Choose audible room tone.");
    if (loudest > quietest * 16) throw new Error("The noise level changes too much. Select steady room tone without speech.");
    report.profileDbfs = 10 * Math.log10(total / blocks);
    for (let k = 0; k < bins; k++) weights[k] /= blocks;
  }

  const output = input.map(c => c.slice());
  const attack = 1 - Math.exp(-hop / (rate * .003));
  const release = 1 - Math.exp(-hop / (rate * .046));
  let deessDb = 0;
  for (let at = hop - n; at < frames; at += hop) {
    analyze(at);
    let minimum = 1;
    if (recipe.kind === "deess") {
      let band = 0, body = 0;
      for (let k = 1; k < bins; k++) {
        band += power[k] * weights[k];
        const hz = k * rate / n;
        if (hz >= 150 && hz <= 3500) body += power[k];
      }
      const contrast = 10 * Math.log10((band + 1e-15) / (body + 1e-12));
      const aboveFloor = 10 * Math.log10(band + 1e-15) + 52;
      const targetDb = Math.max(0, Math.min(recipe.depthDb, aboveFloor, (contrast - recipe.thresholdDb) * .75));
      deessDb += (targetDb - deessDb) * (targetDb > deessDb ? attack : release);
      if (deessDb < .001) continue;
      const amount = 1 - 10 ** (-deessDb / 20);
      for (let k = 0; k < bins; k++) {
        gain[k] = 1 - amount * weights[k];
        minimum = Math.min(minimum, gain[k]);
      }
    } else {
      // Local power averaging and asymmetric gain smoothing reduce isolated
      // tonal artifacts. Open quickly for new speech, close more slowly.
      for (let k = 0; k < bins; k++) {
        const left = Math.max(0, k - 1), right = Math.min(bins - 1, k + 1);
        const signal = power[left] + 2 * power[k] + power[right];
        const noise = weights[left] + 2 * weights[k] + weights[right];
        const desired = Math.sqrt(Math.max(floor * floor, 1 - 1.8 * noise / (signal + 1e-18)));
        gain[k] += (desired - gain[k]) * (at < 0 ? 1 : desired > gain[k] ? attack : release);
        if (signal > 1e-13) minimum = Math.min(minimum, gain[k]);
      }
    }
    const cut = Math.min(recipe.depthDb, -20 * Math.log10(1 - recipe.mix * (1 - minimum)));
    if (at + n / 2 >= 0 && at + n / 2 < frames) {
      report.maxCutDb = Math.max(report.maxCutDb, cut);
      if (cut > .5) report.activeSec += Math.min(hop, frames - at - n / 2) / rate;
    }
    for (let c = 0; c < input.length; c++) {
      const { real, imag } = spectra[c];
      for (let k = 0; k < n; k++) {
        const delta = (gain[Math.min(k, n - k)] - 1) * recipe.mix;
        real[k] *= delta;
        imag[k] *= delta;
      }
      fft.run(real, imag, true);
      // Four shifted Hann windows squared sum to 1.5. Undo the inverse FFT scale.
      for (let i = Math.max(0, -at); i < Math.min(n, frames - at); i++) {
        output[c][at + i] += real[i] * window[i] / (1.5 * n);
      }
    }
  }
  if (report.maxCutDb < .001) return { output: input, report };
  let peak = 0;
  for (const channel of output) {
    for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(channel[i]));
  }
  if (!Number.isFinite(peak)) throw new Error("The recording has invalid PCM samples.");
  if (peak > 1) {
    report.peakTrimDb = 20 * Math.log10(peak);
    for (const channel of output) {
      for (let i = 0; i < frames; i++) channel[i] /= peak;
    }
  }
  return { output, report };
}
