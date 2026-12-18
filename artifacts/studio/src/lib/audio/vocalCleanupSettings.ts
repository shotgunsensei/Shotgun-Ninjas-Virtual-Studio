export type VocalCleanupRecipe = { mix: number; depthDb: number } & (
  | { kind: "deess"; centerHz: number; thresholdDb: number }
  | { kind: "denoise"; startSec: number; durationSec: number }
);

export interface CleanupReport {
  maxCutDb: number;
  activeSec: number;
  peakTrimDb: number;
  profileDbfs?: number;
}

export const CLEANUP_SAMPLE_BUDGET = 6_000_000;
