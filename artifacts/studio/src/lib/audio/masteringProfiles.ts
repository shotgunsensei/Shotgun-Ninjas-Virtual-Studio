import type { MasteringAnalysis } from "./masteringAnalysis";

export const MASTERING_PROFILES = [
  { id: "streaming", label: "General streaming", lufs: -14, peak: -1 },
  { id: "hip-hop", label: "Hip-hop", lufs: -11, peak: -1 },
  { id: "edm", label: "EDM", lufs: -10, peak: -1 },
  { id: "rock", label: "Rock", lufs: -12, peak: -1 },
  { id: "acoustic", label: "Acoustic", lufs: -16, peak: -1 },
  { id: "cinematic", label: "Cinematic", lufs: -18, peak: -2 },
  { id: "podcast", label: "Podcast (stereo)", lufs: -16, peak: -1 },
  { id: "custom", label: "User-defined", lufs: -14, peak: -1 },
] as const;

export function masteringGainAdvice(analysis: MasteringAnalysis, targetLufs: number, ceilingDbtp: number) {
  const { integratedLufs, truePeakDbtp } = analysis;
  if (integratedLufs === null || truePeakDbtp === null || !Number.isFinite(targetLufs) || !Number.isFinite(ceilingDbtp)) {
    return null;
  }
  const targetGainDb = targetLufs - integratedLufs;
  const headroomDb = ceilingDbtp - truePeakDbtp;
  return {
    targetGainDb,
    headroomDb,
    linearGainDb: Math.min(targetGainDb, headroomDb),
    peakLimited: targetGainDb > headroomDb + 0.05,
  };
}
