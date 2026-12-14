import { analyzeVocalPitch } from "../audio/vocalPitch";
import { NOTE_NAMES } from "../performance/scaleUtils";
import type { NoteEvent } from "../../types";

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// Estimate pitch-class energy at equal-tempered centers in successive
// quarter-second windows. Work on a filtered, reduced-rate reference.
function pitchClasses(pcm: Float32Array, rate: number) {
  const stride = Math.max(1, Math.floor(rate / 6000));
  const sampleRate = rate / stride;
  const width = Math.round(sampleRate / 4);
  const taper = Float64Array.from({ length: width }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / width));
  const frequencies = Array.from({ length: 49 }, (_, i) => hz(i + 36));
  const factors = frequencies.map((f) => 2 * Math.cos((2 * Math.PI * f) / sampleRate));
  const window = new Float64Array(width);
  const chroma: number[][] = [];
  for (let start = 0; start + width * stride <= pcm.length; start += width * stride) {
    const profile = Array<number>(12).fill(0);
    chroma.push(profile);
    let energy = 0;
    for (let i = 0; i < width; i++) {
      let sum = 0;
      for (let j = 0; j < stride; j++) sum += pcm[start + i * stride + j];
      const value = sum / stride;
      window[i] = value * taper[i];
      energy += value * value;
    }
    if (energy / width < 1e-5) continue;
    const amplitudes = factors.map((factor) => {
      let last = 0,
        previous = 0;
      for (let j = 0; j < width; j++) {
        const next = window[j] + factor * last - previous;
        previous = last;
        last = next;
      }
      return (Math.sqrt(Math.max(0, last * last + previous * previous - factor * last * previous)) * 4) / width;
    });
    const peak = Math.max(...amplitudes);
    if (peak ** 2 < (0.12 * energy) / width) continue;
    const accepted: number[] = [];
    for (let i = 0; i < amplitudes.length; i++) {
      const a = amplitudes[i];
      if (a < peak * 0.22 || a < amplitudes[i - 1] || a < amplitudes[i + 1]) continue;
      // A sustained single voice can have strong upper partials. Suppress
      // harmonics to avoid calling one bright note a major triad.
      if (
        accepted.some((index) => {
          const ratio = frequencies[i] / frequencies[index];
          return Math.abs(ratio - Math.round(ratio)) < ratio * 0.016 && amplitudes[index] >= a * 0.8;
        })
      )
        continue;
      accepted.push(i);
      profile[i % 12] = Math.max(profile[i % 12], a);
    }
  }
  return chroma;
}

function identifyTriad(profile: number[]) {
  const sum = profile.reduce((a, b) => a + b, 0);
  if (sum === 0) return null;
  for (let root = 0; root < 12; root++) {
    for (const third of [3, 4]) {
      const triad = [profile[root], profile[(root + third) % 12], profile[(root + 7) % 12]];
      if (Math.min(...triad) < 0.13 * sum || triad.reduce((a, b) => a + b, 0) < 0.91 * sum) continue;
      return NOTE_NAMES[root] + (third === 3 ? " minor" : " major");
    }
  }
  return null;
}

function estimateKey(profiles: number[][]) {
  const histogram = Array<number>(12).fill(0);
  const active = profiles.filter((row) => row.some((a) => a > 0));
  for (const profile of active) {
    const max = Math.max(...profile);
    profile.forEach((value, i) => {
      histogram[i] += value / max;
    });
  }
  const sum = histogram.reduce((a, b) => a + b, 0);
  if (active.length < 4 || histogram.filter((n) => n > 0.04 * sum).length < 5) return null;
  const scores: { key: string; weight: number }[] = [];
  for (let root = 0; root < 12; root++) {
    for (const minor of [false, true]) {
      const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
      const degrees = scale.map((d) => histogram[(root + d) % 12]);
      const coverage = degrees.reduce((a, b) => a + b, 0) / sum;
      if (coverage < 0.87 || Math.min(degrees[0], degrees[2], degrees[4]) === 0) continue;
      const tonic = degrees[0] + 0.25 * degrees[2] + 0.5 * degrees[4];
      const endpoints = Number(active[0][root] > 0) + Number(active[active.length - 1][root] > 0);
      scores.push({
        key: NOTE_NAMES[root] + (minor ? " minor" : " major"),
        weight: coverage + (0.4 * tonic) / sum + 0.03 * endpoints,
      });
    }
  }
  scores.sort((a, b) => b.weight - a.weight);
  return scores.length && (!scores[1] || scores[0].weight - scores[1].weight >= 0.045) ? scores[0].key : null;
}

/** Use the Studio's YIN estimator for monophonic passages. Drop short and
 * unstable frames, and avoid transcribing a clear triad as its subharmonic. */
export function analyzeHarmony(reference: Float32Array, rate: number, bpm: number) {
  const profiles = pitchClasses(reference, rate);
  const chords = profiles.map(identifyTriad);
  const candidates = chords.filter((c): c is string => c !== null);
  const active = profiles.filter((profile) => profile.some(Boolean)).length;
  const dominant = candidates[0] ?? null;
  const chord =
    dominant && candidates.length >= Math.max(2, active * 0.7) && candidates.every((c) => c === dominant)
      ? dominant
      : null;
  const { frames, hop } = analyzeVocalPitch([reference], rate);
  const notes: NoteEvent[] = [];
  const pitches: number[] = [];
  const rounded = frames.map((frame) => {
    if (frame.midi === null || chords[Math.floor((4 * frame.sample) / rate)]) return null;
    return Math.round(frame.midi);
  });
  for (let n = 0; n < rounded.length; n++) {
    const midi = rounded[n];
    if (midi === null) continue;
    const first = n;
    while (n + 1 < rounded.length && rounded[n + 1] === midi) n++;
    const start = frames[first].sample,
      end = Math.min(reference.length, frames[n].sample + hop);
    if (end - start < 0.065 * rate) continue;
    let energy = 0;
    for (let i = start; i < end; i++) energy += reference[i] ** 2;
    for (let i = first; i <= n; i++) pitches.push(frames[i].midi!);
    notes.push({
      time: ((start / rate) * bpm) / 60,
      duration: (((end - start) / rate) * bpm) / 60,
      note: NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1),
      velocity: Math.min(1, Math.max(0.1, 2 * Math.sqrt(energy / (end - start)))),
    });
  }
  pitches.sort((a, b) => a - b);
  const pitchHz = pitches.length ? hz(pitches[Math.floor(pitches.length / 2)]) : null;
  return { key: estimateKey(profiles), chord, pitchHz, notes };
}
