import type { NoteEvent } from "../../types";

export interface AudioSpan {
  start: number;
  end: number;
}

// Stereo power preserves hits even when left and right cancel in a downmix.
// Adjacent low-pass powers approximate the share in each band. Use these as
// broad screening measurements only, never as isolated stems.
export const bandEdges = [20, 150, 450, 2200, 5000, 10000] as const;
export const step = 0.01;
export const powerDb = (power: number) => 10 * Math.log10(Math.max(1e-12, power));

export function measureBlocks(channels: Float32Array[], rate: number) {
  const count = channels[0].length;
  const blocks = Math.ceil(count / (rate * step));
  const energy = new Float64Array(blocks);
  const bands = bandEdges.map(() => new Float64Array(blocks));
  const sums = [0, 0];
  let peak = 0,
    cross = 0,
    clips = 0;
  for (const [c, samples] of channels.entries()) {
    let frame = 0;
    for (let i = 0; i < blocks; i++) {
      const end = Math.min(count, Math.round((i + 1) * rate * step));
      const length = end - frame;
      let total = 0;
      for (; frame < end; frame++) {
        const value = samples[frame];
        if (!Number.isFinite(value)) throw new Error("Invalid audio sample in the analysis range.");
        total += value * value;
        if (c === 1) cross += value * channels[0][frame];
        peak = Math.max(peak, Math.abs(value));
        if (Math.abs(value) >= 1) clips++;
      }
      sums[c] += total;
      if (length) energy[i] += total / (length * channels.length);
    }
    for (let b = 0; b < bandEdges.length; b++) {
      const freq = bandEdges[b];
      const k = Math.tan(Math.PI * Math.min(0.49, freq / rate));
      const scale = 1 / (1 + Math.SQRT2 * k + k * k);
      const b0 = k * k * scale;
      const a1 = 2 * (k * k - 1) * scale;
      const a2 = (1 - Math.SQRT2 * k + k * k) * scale;
      let z1 = 0,
        z2 = 0;
      frame = 0;
      for (let i = 0; i < blocks; i++) {
        const end = Math.min(count, Math.round((i + 1) * rate * step));
        const length = end - frame;
        let total = 0;
        for (; frame < end; frame++) {
          const input = b0 * samples[frame];
          const y = input + z1;
          z1 = 2 * input - a1 * y + z2;
          z2 = input - a2 * y;
          total += y * y;
        }
        if (length) bands[b][i] += total / (length * channels.length);
      }
    }
  }
  for (let b = 0; b < bands.length; b++) {
    const upper = bands[b + 1] ?? energy;
    for (let i = 0; i < blocks; i++) {
      bands[b][i] = Math.max(0, upper[i] - bands[b][i]);
    }
  }
  return { energy, bands, sums, peak, cross, clips };
}

// Gate 10 ms windows, bridging short gaps within a phrase. Return both sides
// of each cut so clients can audition suggestions without trimming a source.
function segment(energy: Float64Array, gate: number, duration: number) {
  const regions: AudioSpan[] = [],
    silences: AudioSpan[] = [];
  let cursor = 0;
  for (let i = 0; i < energy.length; i++) {
    if (energy[i] >= gate) continue;
    const first = i;
    while (i + 1 < energy.length && energy[i + 1] < gate) i++;
    if (i - first < 7 && first && i + 1 !== energy.length) continue;
    const start = Math.min(duration, first * step);
    const end = Math.min(duration, (i + 1) * step);
    if (cursor < start) regions.push({ start: cursor, end: start });
    if (start < end) silences.push({ start, end });
    cursor = end;
  }
  if (cursor < duration) regions.push({ start: cursor, end: duration });
  return { regions, silences };
}

/** Score repeated pulse intervals. Abstain on isolated attacks or a loose grid. */
function tempoFromHits(hits: number[]) {
  if (hits.length < 4 || hits[hits.length - 1] - hits[0] < 1.1) return null;
  const gaps = hits.slice(1).map((t, i) => t - hits[i]);
  let score = 0,
    tempo = 0;
  for (let bpm = 55; bpm <= 200; bpm++) {
    const beat = 60 / bpm;
    let matches = 0;
    for (const interval of gaps) {
      // Prefer a directly observed beat to a possible half/double tempo.
      let best = 0;
      for (const ratio of [1, 0.5, 2, 0.25, 1.5]) {
        const distance = Math.abs(interval - ratio * beat);
        const weight = ratio === 1 ? 1 : ratio === 0.5 ? 0.84 : 0.67;
        best = Math.max(best, weight * Math.exp(-((distance / 0.035) ** 2)));
      }
      matches += best;
    }
    if (matches > score) {
      score = matches;
      tempo = bpm;
    }
  }
  return score / gaps.length >= 0.63 ? tempo : null;
}

// Sparse drum transcription on isolated percussion is a starting point.
// Simultaneous hits share one event, classified by the dominant attack band.
export function analyzeRhythm(energy: Float64Array, bands: Float64Array[], bpm: number, duration: number) {
  const loudest = Math.max(...energy);
  const gate = Math.max(1e-6, loudest * 1e-5);
  const transients: number[] = [];
  const drums: NoteEvent[] = [];
  const shifts = Array.from({ length: 16 }, () => [] as number[]);
  let last = -6;
  for (let i = 0; i < energy.length; i++) {
    const value = energy[i];
    if (i - last < 5 || value < Math.max(gate, loudest * 0.001)) continue;
    const history = Math.max(energy[i - 1] ?? 0, energy[i - 2] ?? 0, energy[i - 3] ?? 0);
    if (value < history * 3.5) continue;
    last = i;
    const onset = i * step;
    transients.push(onset);
    const time = (onset * bpm) / 60;
    const grid = Math.round(time * 4);
    const offset = time - grid / 4;
    if (Math.abs(offset) <= 0.1) shifts[grid % 16].push(offset);
    let low = 0,
      high = 0,
      total = 0,
      attack = 0;
    for (let j = i; j < i + 5 && j < energy.length; j++) {
      low += bands[0][j];
      high += bands[4][j] + bands[5][j];
      total += energy[j];
      attack = Math.max(attack, energy[j]);
    }
    drums.push({
      time,
      note: low > total * 0.56 ? "kick" : high > total * 0.5 ? "hat" : "snare",
      velocity: Math.max(0.1, Math.sqrt(attack / loudest)),
      duration: Math.min(0.125, (duration * bpm) / 60 - time),
    });
  }
  const groove = shifts.map((values) => (values.length ? values.reduce((a, b) => a + b) / values.length : 0));
  return { transients, drums, groove, tempo: tempoFromHits(transients), ...segment(energy, gate, duration) };
}

/** Return the strongest late decay measured on an isolated attack. A synth
 * release or a played fade can produce this too. Do not infer a wet/dry ratio. */
export function tailDb(energy: Float64Array, onsets: number[]): number | null {
  let strongest: number | null = null;
  for (let n = 0; n < onsets.length; n++) {
    const first = Math.round(onsets[n] / step);
    if (first + 60 > energy.length || onsets[n + 1] - onsets[n] < 0.6) continue;
    const powers = Array.from({ length: 6 }, (_, j) => {
      let sum = 0;
      for (let k = 0; k < 10; k++) sum += energy[first + j * 10 + k];
      return powerDb(sum / 10);
    });
    if (powers[0] < -40 || powers[5] < -55) continue;
    const drop = powers[5] - powers[0];
    if (drop > -5 || drop < -24) continue;
    if (powers.slice(1).some((p, i) => p > powers[i] + 1)) continue;
    if (powers[5] - powers[2] > -2) continue;
    strongest = Math.max(strongest ?? -Infinity, drop);
  }
  return strongest;
}
