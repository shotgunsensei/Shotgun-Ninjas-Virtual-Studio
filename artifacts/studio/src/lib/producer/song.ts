import type { Project } from "../../types";
import type { MasteringAnalysis } from "../audio/masteringAnalysis";
import { DEFAULT_EXPORT_SAMPLE_RATE } from "../export/wav";
import type { MixFinding, SignalReport } from "./analysis";

export type Passage = {
  start: number;
  end: number;
  truePeakDb: number | null;
  lufs: number | null;
  clipped: number;
  findings: number;
  kinds: MixFinding["kind"][];
  lead?: string;
};

export interface SongReport {
  passages: Passage[];
  master: MasteringAnalysis;
  warnings: string[];
  channels: number;
}

// Always round absolute positions. Rounding each slice length independently
// drifts by several frames across a song at a fractional samples-per-beat rate.
export const songFrame = (beat: number, bpm: number) =>
  Math.round(((beat * 60) / bpm) * DEFAULT_EXPORT_SAMPLE_RATE);

export function planSong({ bars, bpm }: Pick<Project, "bars" | "bpm">) {
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 400 || !Number.isFinite(bars) || bars <= 0)
    throw new Error("Check the project length and tempo before measuring the song.");
  const totalFrames = songFrame(bars * 4, bpm);
  // Protect the worker against malformed project metadata before allocating
  // the mastering meter's 10 Hz Float64 history and its gating scratch space.
  if (
    !Number.isSafeInteger(totalFrames) ||
    totalFrames < 1 ||
    Math.ceil((totalFrames * 10) / DEFAULT_EXPORT_SAMPLE_RATE) + 1 > 262144
  )
    throw new Error(
      "This timeline exceeds the 2 MiB meter history budget. Analyze individual passages instead.",
    );
  const width = Math.floor(bpm / 20); // whole four-beat bars in twelve seconds
  const count = Math.ceil(bars / width);
  const range = (i: number) => ({ start: i * width * 4, end: Math.min((i + 1) * width, bars) * 4 });
  return { totalFrames, count, range };
}

// Keep the song map independent of track count. Re-render only the requested
// passage to recover track readings, detailed pitch estimates and editable fixes.
export function summarize(master: SignalReport, findings: MixFinding[]): Omit<Passage, "start" | "end"> {
  const first = findings[0];
  return {
    truePeakDb: master.truePeakDb,
    lufs: master.lufs,
    clipped: master.fullScaleSamples,
    findings: findings.length,
    kinds: [...new Set(findings.map((f) => f.kind))],
    lead: first && (first.title + " · " + first.evidence).slice(0, 300),
  };
}
