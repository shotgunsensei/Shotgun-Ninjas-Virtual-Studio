import { decodeBlob } from "./sampleEdits";
import type { VocalTakeRecipe } from "./vocalTakeRender";

export interface VocalPitchSummary {
  medianMidi: number | null;
  voicedFraction: number;
  sampleRate: number;
  channels: number;
}

export interface VocalPitchResult {
  summary: VocalPitchSummary;
  blob?: Blob;
}

type WorkerMessage = VocalPitchResult | { phase: string } | { error: string };

export async function processVocalPitch(
  source: Blob,
  signal: AbortSignal,
  onPhase: (phase: string) => void,
  recipe?: VocalTakeRecipe,
): Promise<VocalPitchResult> {
  onPhase("Decoding take");
  const decoded = await decodeBlob(source);
  signal.throwIfAborted();
  // Copy once so the worker owns its input buffers. Never detach the decoded
  // buffer's backing memory or transfer PCM into the live audio graph.
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index).slice());
  const worker = new Worker(new URL("../../workers/vocalPitchWorker.ts", import.meta.url), { type: "module" });
  onPhase("Analyzing pitch");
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
      reject(new Error("Pitch processing stopped. Try rendering this take again."));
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
