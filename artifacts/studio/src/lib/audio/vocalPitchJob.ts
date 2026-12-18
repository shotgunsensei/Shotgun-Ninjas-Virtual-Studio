import type { PitchTrace } from "./manualPitch";
import { assertSampleImportAllowed } from "../storage/performanceGuards";
import { CLEANUP_SAMPLE_BUDGET, type CleanupReport, type VocalCleanupRecipe } from "./vocalCleanupSettings";
import type { VocalTakeRecipe } from "./vocalTakeRender";

export interface VocalPitchSummary {
  medianMidi: number | null;
  voicedFraction: number;
  sampleRate: number;
  channels: number;
  trace?: PitchTrace;
}

export type VocalJobRecipe = VocalTakeRecipe | VocalCleanupRecipe;
export interface VocalPitchResult {
  summary?: VocalPitchSummary;
  cleanup?: CleanupReport;
  blob?: Blob;
}

type WorkerMessage = VocalPitchResult | { phase: string } | { error: string };

export async function processVocalTake(
  source: Blob,
  signal: AbortSignal,
  onPhase: (phase: string) => void,
  recipe?: VocalJobRecipe,
  sourceDurationSec?: number,
): Promise<VocalPitchResult> {
  signal.throwIfAborted();
  const dynamics = recipe?.kind === "deess" || recipe?.kind === "denoise";
  const bounded = dynamics || recipe?.kind === "manual";
  const rate = 48000;
  assertSampleImportAllowed(source);
  const tooLong = recipe?.kind === "manual"
    ? "Manual pitch needs a mono or stereo source up to 125 seconds mono or 62.5 seconds stereo."
    : "Choose a shorter source take. Cleanup can process up to 125 seconds mono or 62.5 seconds stereo.";
  if (bounded && (sourceDurationSec ?? 0) * rate > CLEANUP_SAMPLE_BUDGET + 1) throw new Error(tooLong);
  onPhase("Decoding take");
  const encoded = await source.arrayBuffer();
  signal.throwIfAborted();
  // The editor must never open a second live device clock to decode a take.
  const decoded = await new OfflineAudioContext(2, 1, rate).decodeAudioData(encoded);
  signal.throwIfAborted();
  if (bounded && (decoded.numberOfChannels > 2 || decoded.length * decoded.numberOfChannels > CLEANUP_SAMPLE_BUDGET)) {
    throw new Error(tooLong);
  }
  // Copy once so the worker owns its input buffers. Never detach the decoded
  // buffer's backing memory or transfer PCM into the live audio graph.
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index).slice());
  onPhase(recipe?.kind === "deess" ? "Detecting sibilance" : recipe?.kind === "denoise" ? "Learning room tone" : "Analyzing pitch");
  signal.throwIfAborted();
  const worker = new Worker(new URL("../../workers/vocalPitchWorker.ts", import.meta.url), { type: "module" });
  return new Promise<VocalPitchResult>((resolve, reject) => {
    function cleanup() {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    }
    function abort() {
      cleanup();
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const result = event.data;
      if ("phase" in result) {
        onPhase(result.phase);
      } else {
        cleanup();
        if ("error" in result) reject(new Error(result.error));
        else resolve(result);
      }
    };
    function workerFailed() {
      cleanup();
      reject(new Error("Vocal processing stopped. Try rendering this take again."));
    }
    worker.onerror = workerFailed;
    worker.onmessageerror = workerFailed;
    try {
      worker.postMessage({ channels, sampleRate: decoded.sampleRate, recipe }, channels.map((channel) => channel.buffer));
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
