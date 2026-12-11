import { quantizeToScale, type ScaleId } from "../performance/scaleUtils";

export interface VocalPitchFrame {
  sample: number;
  midi: number | null;
}

export interface VocalPitchAnalysis {
  frames: VocalPitchFrame[];
  hop: number;
  medianMidi: number | null;
  voicedFraction: number;
}

export interface VocalPitchSettings {
  root: number;
  scale: ScaleId;
  amount: number;
  speedMs: number;
  mode: "natural" | "hard";
  transpose: number;
  region?: { startSec: number; endSec: number };
}

const LOWEST_HZ = 65;
const HIGHEST_HZ = 1000;
const HOP_SECONDS = 0.01;
const SILENCE_RMS = 0.002;

const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function strongestChannel(channels: Float32Array[]): Float32Array {
  let strongest = channels[0];
  let bestEnergy = -1;
  for (const data of channels) {
    let energy = 0;
    const step = Math.max(1, Math.floor(data.length / 8192));
    for (let i = 0; i < data.length; i += step) energy += data[i] ** 2;
    if (energy > bestEnergy) {
      strongest = data;
      bestEnergy = energy;
    }
  }
  return strongest;
}

/** YIN's first periodicity minimum on a box-filtered, decimated reference (doi:10.1121/1.1458024). */
function analyzeReference(reference: Float32Array, sampleRate: number, lowestHz = LOWEST_HZ, singleFrame = false): VocalPitchAnalysis {
  const stride = Math.max(1, Math.floor(sampleRate / 8000));
  const rate = sampleRate / stride;
  const decimated = new Float32Array(Math.floor(reference.length / stride));
  for (let i = 0; i < decimated.length; i++) {
    let sum = 0;
    for (let j = 0; j < stride; j++) sum += reference[i * stride + j];
    decimated[i] = sum / stride;
  }

  const hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS));
  const window = Math.max(32, Math.round(rate * (singleFrame ? 0.06 : 0.026)));
  const minLag = Math.max(2, Math.floor(rate / HIGHEST_HZ));
  const maxLag = Math.ceil(rate / lowestHz);
  const differences = new Float32Array(maxLag + 2);
  const frames: VocalPitchFrame[] = [];
  const detected: number[] = [];
  if (decimated.length < window + maxLag + 1) {
    return { frames, hop, medianMidi: null, voicedFraction: 0 };
  }

  const firstSample = singleFrame ? Math.floor(reference.length / 2) : 0;
  const limit = singleFrame ? firstSample + 1 : reference.length;
  for (let sample = firstSample; sample < limit; sample += hop) {
    const offset = Math.max(0, Math.min(decimated.length - window - maxLag - 1,
      Math.round(sample / stride) - Math.floor((window + maxLag) / 2)));
    let energy = 0;
    for (let i = 0; i < window; i++) energy += decimated[offset + i] ** 2;
    let midi = null;
    if (energy >= window * SILENCE_RMS ** 2) {
      let sumDifferences = 0;
      differences[0] = 1;
      for (let lag = 1; lag <= maxLag + 1; lag++) {
        let difference = 0;
        for (let i = offset; i < offset + window; i++) {
          difference += (decimated[i] - decimated[i + lag]) ** 2;
        }
        sumDifferences += difference;
        differences[lag] = sumDifferences > 0 ? difference * lag / sumDifferences : 1;
      }
      for (let lag = minLag; lag <= maxLag; lag++) {
        if (differences[lag] >= 0.19 || differences[lag] > differences[lag + 1]) continue;
        const left = differences[lag - 1];
        const center = differences[lag];
        const right = differences[lag + 1];
        const curvature = left + right - 2 * center;
        const refinement = curvature > 0 ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * curvature))) : 0;
        midi = 69 + 12 * Math.log2(rate / ((lag + refinement) * 440));
        detected.push(midi);
        break;
      }
    }
    frames.push({ sample, midi });
  }
  detected.sort((a, b) => a - b);
  return {
    frames,
    hop,
    medianMidi: detected[Math.floor(detected.length / 2)] ?? null,
    voicedFraction: detected.length / frames.length,
  };
}

function validatePcm(channels: Float32Array[], sampleRate: number) {
  if (!channels.length || !channels[0].length || !Number.isFinite(sampleRate) || sampleRate < 8000 ||
      channels.some((channel) => channel.length !== channels[0].length)) {
    throw new Error("The take does not contain valid decoded audio.");
  }
}

export function analyzeVocalPitch(channels: Float32Array[], sampleRate: number): VocalPitchAnalysis {
  validatePcm(channels, sampleRate);
  return analyzeReference(strongestChannel(channels), sampleRate);
}

/** A longer single window covers low B on a five-string bass. */
export function detectInstrumentPitch(pcm: Float32Array, sampleRate: number) {
  const { medianMidi } = analyzeReference(pcm, sampleRate, 29, true);
  if (medianMidi === null) return null;
  const note = Math.round(medianMidi);
  return { frequency: midiToHz(medianMidi), note, cents: Math.round((medianMidi - note) * 100) };
}

/** A gap resets the retune envelope so one phrase cannot steer the next. */
export function planVocalPitch(analysis: VocalPitchAnalysis, sampleRate: number, settings: VocalPitchSettings): Float32Array {
  const shift = new Float32Array(analysis.frames.length);
  const speed = Math.max(0.001, settings.speedMs / 1000);
  const alpha = 1 - Math.exp(-analysis.hop / (sampleRate * speed));
  let correction = 0;
  for (let i = 0; i < analysis.frames.length; i++) {
    const { midi, sample } = analysis.frames[i];
    const seconds = sample / sampleRate;
    if (midi === null || (settings.region && (seconds < settings.region.startSec || seconds >= settings.region.endSec))) {
      correction = 0;
      continue;
    }
    const target = settings.scale === "chromatic" ? Math.round(midi) : quantizeToScale(midi, settings.root, settings.scale);
    const detune = target - midi;
    // Keep small intentional bends in Natural mode. Hard mode always aims at the center.
    const deadband = settings.mode === "natural" ? 0.08 : 0;
    const desired = Math.sign(detune) * Math.max(0, Math.abs(detune) - deadband) * settings.amount;
    correction += (desired - correction) * alpha;
    shift[i] = correction + settings.transpose;
  }
  return shift;
}

function alignedMark(reference: Float32Array, previous: number, expected: number, period: number): number {
  const search = Math.round(period * 0.18);
  const radius = Math.round(period * 0.23);
  const step = Math.max(1, Math.round(period / 60));
  let best = Math.round(expected);
  let bestError = Infinity;
  function cost(candidate: number) {
    if (candidate < radius || candidate + radius >= reference.length) return Infinity;
    let error = 0;
    let energy = 0;
    const previousFrame = Math.floor(previous);
    const previousFraction = previous - previousFrame;
    for (let j = -radius; j <= radius; j += step) {
      const current = reference[candidate + j];
      const last = reference[previousFrame + j] ?? 0;
      const prior = last + ((reference[previousFrame + j + 1] ?? last) - last) * previousFraction;
      error += (current - prior) ** 2;
      energy += current ** 2 + prior ** 2;
    }
    return error / Math.max(1e-10, energy) + 0.0002 * Math.abs(candidate - expected) / Math.max(1, search);
  }
  for (let candidate = best - search; candidate <= Math.round(expected) + search; candidate += step) {
    const score = cost(candidate);
    if (score < bestError) {
      best = candidate;
      bestError = score;
    }
  }
  if (!Number.isFinite(bestError)) return expected;
  for (let candidate = best - step + 1, end = best + step; candidate < end; candidate++) {
    const score = cost(candidate);
    if (score < bestError) {
      best = candidate;
      bestError = score;
    }
  }
  const left = cost(best - 1);
  const right = cost(best + 1);
  const curvature = left + right - 2 * bestError;
  const fraction = Number.isFinite(curvature) && curvature > 0
    ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * curvature))) : 0;
  return best + fraction;
}

/**
 * Time-domain pitch-synchronous overlap-add (doi:10.1016/0167-6393(90)90021-Z). Select source grains near each
 * synthesis mark and change their spacing. Samples inside each grain retain
 * their original rate. All channels share marks and unvoiced audio stays dry.
 */
export function renderVocalPitch(
  channels: Float32Array[],
  sampleRate: number,
  analysis: VocalPitchAnalysis,
  settings: VocalPitchSettings,
): Float32Array[] {
  validatePcm(channels, sampleRate);
  const { frames, hop } = analysis;
  const shift = planVocalPitch(analysis, sampleRate, settings);
  if (!shift.some((value) => Math.abs(value) > 0.015)) return channels;
  const reference = strongestChannel(channels);
  const result = channels.map((channel) => channel.slice());
  const regionStart = Math.max(0, Math.round((settings.region?.startSec ?? 0) * sampleRate));
  const regionEnd = settings.region ? Math.round(settings.region.endSec * sampleRate) : reference.length;
  let rendered = false;

  for (let first = 0; first < frames.length;) {
    if (frames[first].midi === null) {
      first++;
      continue;
    }
    let last = first;
    while (last + 1 < frames.length && frames[last + 1].midi !== null) last++;
    const start = Math.max(regionStart, frames[first].sample - Math.floor(hop / 2));
    const end = Math.min(regionEnd, reference.length, frames[last].sample + Math.ceil(hop / 2));
    if (end - start >= 2 * hop && shift.subarray(first, last + 1).some((value) => Math.abs(value) > 0.015)) {
      rendered = true;
      const position = (sample: number) => Math.max(first, Math.min(last, sample / hop));
      const periodAt = (sample: number) => {
        const frame = position(sample);
        const left = Math.floor(frame);
        const right = Math.min(last, left + 1);
        const midi = frames[left].midi! + (frames[right].midi! - frames[left].midi!) * (frame - left);
        return sampleRate / midiToHz(midi);
      };
      const shiftAt = (sample: number) => {
        const frame = position(sample);
        const left = Math.floor(frame);
        return shift[left] + (shift[Math.min(last, left + 1)] - shift[left]) * (frame - left);
      };
      const marks = [start];
      for (let mark = start; mark < end;) {
        const period = periodAt(mark);
        const expected = mark + period;
        const next = alignedMark(reference, mark, expected, period);
        if (next <= mark) break;
        marks.push(next);
        mark = next;
      }

      const weights = new Float32Array(end - start);
      for (const channel of result) channel.fill(0, start, end);
      let nearest = 0;
      for (let center = start; center < end + periodAt(end);) {
        while (nearest + 1 < marks.length && Math.abs(marks[nearest + 1] - center) <= Math.abs(marks[nearest] - center)) nearest++;
        const sourceCenter = marks[nearest];
        const sourcePeriod = periodAt(sourceCenter);
        const semitones = shiftAt(center);
        const outputPeriod = periodAt(center) / 2 ** (semitones / 12);
        // Keep the overlap shift modest for large intervals. Resampling each
        // grain by the remaining shift avoids cancellation near an octave.
        const grainShift = semitones - Math.max(-4, Math.min(4, semitones));
        const grainRate = 2 ** (grainShift / 12);
        const radius = Math.max(sourcePeriod / grainRate, 0.66 * outputPeriod);
        const from = Math.max(start, Math.ceil(center - radius), Math.ceil(center - sourceCenter / grainRate));
        const to = Math.min(end, Math.ceil(center + radius), Math.floor(center + (reference.length - sourceCenter) / grainRate));
        for (let i = from; i < to; i++) {
          const source = sourceCenter + (i - center) * grainRate;
          const left = Math.floor(source);
          const weight = 0.5 + 0.5 * Math.cos(Math.PI * (i - center) / radius);
          weights[i - start] += weight;
          for (let channel = 0; channel < channels.length; channel++) {
            const dry = channels[channel];
            const interpolated = dry[left] + ((dry[left + 1] ?? dry[left]) - dry[left]) * (source - left);
            result[channel][i] += weight * interpolated;
          }
        }
        center += outputPeriod;
      }

      const fade = Math.min(hop * 1.5, (end - start) / 2);
      for (let i = start; i < end; i++) {
        const weight = weights[i - start];
        const mix = weight > 0.0001 ? Math.min(1, (i - start) / fade, (end - i - 1) / fade) : 0;
        for (let channel = 0; channel < channels.length; channel++) {
          const dry = channels[channel][i];
          result[channel][i] = mix > 0 ? dry * (1 - mix) + result[channel][i] * mix / weight : dry;
        }
      }
    }
    first = last + 1;
  }
  return rendered ? result : channels;
}
