import { MasteringAnalyzer } from "../audio/masteringAnalysis";
import { MasteringSpectrum } from "../audio/masteringSpectrum";
import type { NoteEvent } from "../../types";
import { analyzeHarmony } from "./analysisHarmony";
import { analyzeRhythm, bandEdges, measureBlocks, powerDb, tailDb, type AudioSpan } from "./analysisRhythm";

export interface SignalReport {
  duration: number;
  peakDb: number | null;
  rmsDb: number | null;
  truePeakDb: number | null;
  lufs: number | null;
  /** Positive values mean more power on the right. */
  balanceDb: number | null;
  correlation: number | null;
  tempo: number | null;
  pitchHz: number | null;
  key: string | null;
  chord: string | null;
  notes: NoteEvent[];
  drums: NoteEvent[];
  transients: number[];
  regions: AudioSpan[];
  silences: AudioSpan[];
  groove: number[];
  fullScaleSamples: number;
  lowShare: number;
  brightSeconds: number;
  decayDb: number | null;
  activeDb: number | null;
  spreadDb: number | null;
  /** Relative energy across the Studio's 24 spectral bands. */
  spectrum: number[];
  /** Average band powers on matching 100 ms windows. No raw audio retained. */
  windows: number[][];
}

export interface MixFinding {
  kind:
    | "clipping"
    | "low"
    | "masking"
    | "dynamics"
    | "balance"
    | "phase"
    | "sibilance"
    | "levels"
    | "reverb"
    | "mastering";
  title: string;
  evidence: string;
  advice: string;
  trackId?: string;
  action?: "gain" | "low" | "mid" | "high" | "pan" | "reverb" | "compressor" | "master";
  /** Gain and EQ use dB deltas. Pan and reverb use multipliers. Compression is a 0–1 mix. */
  amount?: number;
}

export interface MeasuredTrack {
  id: string;
  name: string;
  kind: string;
  signal: SignalReport;
}

function meanBlock(values: Float64Array, start: number) {
  const end = Math.min(start + 10, values.length);
  let sum = 0;
  for (let i = start; i < end; i++) sum += values[i];
  return sum / (end - start);
}

/** Run in a worker on one bounded mix or stem render. The detailed path
 * includes the Studio's true-peak, LUFS and single-voice pitch analyzers. */
export function analyzePcm(
  channels: Float32Array[],
  sampleRate: number,
  bpm: number,
  detail: boolean | "meter" = true,
): SignalReport {
  const count = channels[0]?.length;
  if (
    !Number.isInteger(sampleRate) ||
    sampleRate < 8000 ||
    sampleRate > 192000 ||
    !Number.isFinite(bpm) ||
    bpm <= 0 ||
    bpm > 400 ||
    !count ||
    count > 15 * sampleRate ||
    channels.length > 2 ||
    channels.some((c) => !(c instanceof Float32Array) || c.length !== count)
  ) {
    throw new Error("Use up to 15 seconds of matching mono or stereo PCM and a valid project tempo.");
  }
  const { energy, bands, sums, peak, cross, clips } = measureBlocks(channels, sampleRate);
  const duration = count / sampleRate;
  const total = sums[0] + sums[1];
  const correlationScale = Math.sqrt(sums[0] * sums[1]);
  const rhythm = analyzeRhythm(energy, bands, bpm, duration);
  const pitch =
    detail === true && peak > 0.002
      ? analyzeHarmony(channels[sums[1] > sums[0] ? 1 : 0], sampleRate, bpm)
      : { pitchHz: null, notes: [], key: null, chord: null };
  const meter = detail ? new MasteringAnalyzer(sampleRate, channels.length, count) : null;
  meter?.add(channels);
  const measured = meter?.finish();
  const spectralBands =
    measured?.spectrum ??
    (() => {
      const spectrum = new MasteringSpectrum(sampleRate, channels.length, count);
      spectrum.add(channels, 0);
      return spectrum.bands();
    })();
  const relative = spectralBands.map((band) => (band.relativeDb === null ? 0 : 10 ** (band.relativeDb / 10)));
  const denominator = relative.reduce((a, b) => a + b, 0);
  const spectrum = relative.map((power) => power / (denominator || 1));
  const windows: number[][] = [];
  const active: number[] = [];
  const gate = Math.max(1e-6, Math.max(...energy) * 1e-5);
  let brightSeconds = 0,
    low = 0,
    full = 0;
  for (let i = 0; i < energy.length; i += 10) {
    const mean = meanBlock(energy, i);
    windows.push(bands.map((band) => meanBlock(band, i)));
    if (mean > gate) active.push(mean);
  }
  for (let i = 0; i < energy.length; i++) {
    full += energy[i];
    low += Math.min(energy[i], bands[0][i]);
    if (sampleRate >= 22000 && bands[4][i] > Math.max(0.0001, energy[i] * 0.29)) brightSeconds += 0.01;
  }
  active.sort((a, b) => a - b);
  const quantile = (q: number) => powerDb(active[Math.round(q * (active.length - 1))]);
  return {
    duration,
    ...rhythm,
    ...pitch,
    fullScaleSamples: clips,
    spectrum,
    windows,
    peakDb: peak ? 20 * Math.log10(peak) : null,
    rmsDb: total ? powerDb(total / (channels.length * count)) : null,
    balanceDb: channels.length === 2 && total ? powerDb(sums[1] / count) - powerDb(sums[0] / count) : null,
    correlation: correlationScale ? Math.max(-1, Math.min(1, cross / correlationScale)) : null,
    truePeakDb: measured?.truePeakDbtp ?? null,
    lufs: measured?.integratedLufs ?? null,
    lowShare: full ? low / full : 0,
    brightSeconds,
    decayDb: tailDb(energy, rhythm.transients),
    activeDb: active.length ? powerDb(active.reduce((a, b) => a + b, 0) / active.length) : null,
    spreadDb: active.length >= 8 ? quantile(0.9) - quantile(0.1) : null,
  };
}

const db = (value: number) => value.toFixed(1);
const percent = (fraction: number) => Math.round(fraction * 100) + "%";

function overlap(a: SignalReport, b: SignalReport) {
  // First require similar spectra. A shared broad EQ band alone is weak
  // evidence, and two sounds playing at different times cannot mask each other.
  const similarity = a.spectrum.reduce((sum, p, i) => sum + Math.min(p, b.spectrum[i]), 0);
  if (similarity < 0.38) return null;
  const counts = bandEdges.map(() => 0);
  const length = Math.min(a.windows.length, b.windows.length);
  for (let i = 0; i < length; i++) {
    const left = a.windows[i],
      right = b.windows[i];
    const gate = Math.max(1e-5, Math.max(...left, ...right) * 0.15);
    for (let j = 0; j < counts.length; j++) {
      if (Math.min(left[j], right[j]) >= gate && Math.abs(powerDb(left[j]) - powerDb(right[j])) <= 7) counts[j]++;
    }
  }
  const hits = Math.max(...counts);
  if (hits < Math.max(2, 0.1 * length)) return null;
  return { band: counts.indexOf(hits), seconds: hits * 0.1, similarity };
}

function compareTracks(tracks: MeasuredTrack[], findings: MixFinding[]) {
  if (tracks.length < 2) return;
  const sorted = [...tracks].sort((a, b) => b.signal.activeDb! - a.signal.activeDb!);
  const loud = sorted[0],
    soft = sorted[sorted.length - 1];
  const gap = loud.signal.activeDb! - soft.signal.activeDb!;
  if (gap >= 12)
    findings.push({
      kind: "levels",
      title: "Large track level difference",
      evidence: loud.name + " averages " + db(gap) + " dB above " + soft.name + " in active 100 ms windows.",
      advice: "Try a small cut on " + loud.name + " if it hides the quieter part.",
      trackId: loud.id,
      action: "gain",
      amount: -2,
    });
  const pairs: (MixFinding & { score: number })[] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const left = sorted[i],
        right = sorted[j];
      const match = overlap(left.signal, right.signal);
      if (!match) continue;
      const { band, seconds, similarity } = match;
      const target = left.kind === "drums" && right.kind === "bass" ? right : left;
      const range = bandEdges[band] + (bandEdges[band + 1] ? "–" + bandEdges[band + 1] : "+");
      pairs.push({
        kind: "masking",
        title: "Possible frequency masking",
        evidence:
          left.name +
          " and " +
          right.name +
          " share " +
          percent(similarity) +
          " spectral energy and similar " +
          range +
          " Hz levels for about " +
          db(seconds) +
          " s.",
        advice: "Try a gentle EQ cut on " + target.name + " and compare the two parts together.",
        trackId: target.id,
        action: band < 2 ? "low" : band < 4 ? "mid" : "high",
        amount: -1.5,
        score: similarity * seconds,
      });
    }
  }
  for (const { score, ...finding } of pairs.sort((a, b) => b.score - a.score).slice(0, 3)) {
    findings.push(finding);
  }
}

/** Measurements are screening signals. Keep recommendations reversible and
 * avoid implying that a short excerpt proves the cause of a mix problem. */
export function mixFindings(master: SignalReport, tracks: MeasuredTrack[]): MixFinding[] {
  const findings: MixFinding[] = [];
  const audible = tracks.filter((t) => t.signal.activeDb !== null && t.signal.activeDb > -55);
  const loudest = (metric: (t: MeasuredTrack) => number) => [...audible].sort((a, b) => metric(b) - metric(a))[0];
  const hot = master.truePeakDb ?? master.peakDb;
  if (master.fullScaleSamples)
    findings.push({
      kind: "clipping",
      title: "Possible master clipping",
      evidence: master.fullScaleSamples + " samples reached full scale. Peak " + db(master.peakDb!) + " dBFS.",
      advice: "Reduce output and inspect overloaded sources. Lowering gain cannot repair clipped recordings.",
      action: "master",
      amount: -Math.min(12, Math.ceil((hot ?? 0) + 2)),
    });
  for (const t of audible) {
    if (!t.signal.fullScaleSamples) continue;
    findings.push({
      kind: "clipping",
      title: "Possible clipping on " + t.name,
      evidence: t.signal.fullScaleSamples + " samples reached full scale on the isolated render.",
      advice: "Lower this track and check the source before any processing.",
      trackId: t.id,
      action: "gain",
      amount: -Math.min(12, Math.ceil((t.signal.peakDb ?? 0) + 2)),
    });
  }
  if (master.activeDb === null) return findings;
  if (hot !== null && (hot > -1 || (master.lufs !== null && master.lufs > -9))) {
    const label = master.truePeakDb === null ? " dBFS sample peak" : " dBTP true peak";
    findings.push({
      kind: "mastering",
      title: "Check delivery headroom",
      evidence:
        db(hot) + label + (master.lufs === null ? "." : " and " + db(master.lufs) + " LUFS in this excerpt."),
      advice: "Check a full render in Mastering. Leave peak margin before encoding a compressed file.",
      ...(!master.fullScaleSamples
        ? { action: "master" as const, amount: -Math.min(12, Math.max(1, Math.ceil(hot + 2))) }
        : {}),
    });
  }
  if (master.lowShare > 0.48) {
    const low = loudest((t) => 10 ** (t.signal.rmsDb! / 10) * t.signal.lowShare);
    findings.push({
      kind: "low",
      title: "Check low-frequency buildup",
      evidence: "Approximately " + percent(master.lowShare) + " of mix power sits at 20–150 Hz.",
      advice:
        low && low.signal.lowShare > 0.3
          ? "Try a small low shelf cut on " + low.name + " and compare the low end."
          : "Compare the bass and drum balance on smaller speakers.",
      ...(low && low.signal.lowShare > 0.3 ? { trackId: low.id, action: "low" as const, amount: -2 } : {}),
    });
  }
  const spread = loudest((t) => t.signal.spreadDb ?? 0);
  const dynamicTrack = spread && (spread.signal.spreadDb ?? 0) > 18 ? spread : undefined;
  const range = dynamicTrack?.signal.spreadDb ?? master.spreadDb;
  if (range !== null && range > 18)
    findings.push({
      kind: "dynamics",
      title: "Wide dynamic range",
      evidence:
        (dynamicTrack?.name ?? "Mix") +
        " varies by " +
        db(range) +
        " dB between the 10th and 90th percentiles of active 100 ms windows.",
      advice: "If softer phrases disappear, compare light compression against the original.",
      ...(dynamicTrack ? { trackId: dynamicTrack.id, action: "compressor" as const, amount: 0.25 } : {}),
    });
  if (master.balanceDb !== null && Math.abs(master.balanceDb) > 4) {
    const sign = Math.sign(master.balanceDb);
    const side = loudest((t) => (t.signal.balanceDb ?? 0) * sign * 10 ** (t.signal.rmsDb! / 10));
    const target = side && sign * (side.signal.balanceDb ?? 0) > 3 ? side : undefined;
    findings.push({
      kind: "balance",
      title: "Uneven stereo balance",
      evidence: (sign > 0 ? "Right" : "Left") + " is " + db(Math.abs(master.balanceDb)) + " dB louder by RMS.",
      advice: target
        ? "Try bringing " + target.name + " closer to center."
        : "Check panning and left/right source levels.",
      ...(target ? { trackId: target.id, action: "pan" as const, amount: 0.5 } : {}),
    });
  }
  if (master.correlation !== null && master.correlation < -0.15)
    findings.push({
      kind: "phase",
      title: "Possible mono cancellation",
      evidence: "Left/right correlation is " + master.correlation.toFixed(2) + " over the excerpt.",
      advice:
        "Listen in mono and check stereo widening, microphone alignment and polarity before changing either channel.",
    });
  const vocal = audible.find((t) => t.kind === "vocals" && t.signal.brightSeconds >= 0.04);
  const bright = vocal?.signal ?? master;
  if (vocal || bright.brightSeconds >= 0.15)
    findings.push({
      kind: "sibilance",
      title: vocal ? "Possible vocal sibilance" : "Check bright transients",
      evidence:
        (vocal?.name ?? "Mix") + " has strong 5–10 kHz energy for " + bright.brightSeconds.toFixed(2) + " s.",
      advice: vocal
        ? "Try a subtle high cut and check consonants for lost clarity."
        : "Listen for harsh cymbals or sharp consonants before adjusting highs.",
      ...(vocal ? { trackId: vocal.id, action: "high" as const, amount: -1.5 } : {}),
    });
  const tail = audible.find((t) => t.signal.decayDb !== null);
  const decay = tail?.signal.decayDb ?? master.decayDb;
  if (decay !== null)
    findings.push({
      kind: "reverb",
      title: "Check long reverb tails",
      evidence: (tail?.name ?? "Mix") + " still measures " + db(-decay) + " dB below its attack after 0.5 s.",
      advice:
        "Compare a shorter or quieter reverb if notes blur. A sustained instrument release can also cause this.",
      ...(tail ? { trackId: tail.id, action: "reverb" as const, amount: 0.7 } : {}),
    });
  compareTracks(audible, findings);
  return findings;
}
