import { encodeWav } from "../export/wav";
import type { MasteringAnalysis } from "./masteringAnalysis";
import { masteringGainAdvice } from "./masteringProfiles";

/** Applies linear gain to a caller-owned offline render and encodes 24-bit PCM. */
export async function encodeMasteringTargetWav(
  buffer: AudioBuffer,
  startFrame: number,
  analysis: MasteringAnalysis,
  targetLufs: number,
  ceilingDbtp: number,
  signal: AbortSignal,
  onProgress: (phase: "gain" | "encoding", fraction: number) => void,
) {
  signal.throwIfAborted();
  const advice = masteringGainAdvice(analysis, targetLufs, ceilingDbtp);
  if (!advice) throw new Error("The rendered master has no measurable integrated loudness.");
  const gain = 10 ** (advice.linearGainDb / 20);
  if (gain !== 1) {
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
    const framesPerChunk = 262_144;
    for (let start = startFrame; start < buffer.length; start += framesPerChunk) {
      signal.throwIfAborted();
      const end = Math.min(start + framesPerChunk, buffer.length);
      for (const channel of channels) {
        for (let frame = start; frame < end; frame++) channel[frame] *= gain;
      }
      onProgress("gain", (end - startFrame) / (buffer.length - startFrame));
      if (end < buffer.length) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  const { blob } = await encodeWav(buffer, startFrame, { bitDepth: 24 }, (fraction) => onProgress("encoding", fraction), signal);
  return { blob, gainDb: advice.linearGainDb, peakLimited: advice.peakLimited };
}
