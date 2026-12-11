import type { Track } from "../../types";

export const TRACK_TRIM_LIMIT_DB = 24;

export function normalizeTrackTrim(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value === 0) return undefined;
  return Math.max(-TRACK_TRIM_LIMIT_DB, Math.min(TRACK_TRIM_LIMIT_DB, value));
}

export function trackTrimGain(track: Pick<Track, "trimDb" | "polarityInverted">): number {
  return (track.polarityInverted === true ? -1 : 1) * 10 ** ((normalizeTrackTrim(track.trimDb) ?? 0) / 20);
}
