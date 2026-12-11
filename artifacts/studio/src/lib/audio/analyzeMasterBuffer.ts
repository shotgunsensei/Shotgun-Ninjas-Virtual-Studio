import type { MasteringAnalysis } from "./masteringAnalysis";

export type MasteringWorkerRequest =
  | { type: "start"; sampleRate: number; channelCount: number; frames: number }
  | { type: "block"; channels: Float32Array[] }
  | { type: "finish" };

export type MasteringWorkerReply =
  | { type: "next" }
  | { type: "result"; analysis: MasteringAnalysis }
  | { type: "error"; message: string };

/** Send one block at a time so long renders never allocate a second full PCM copy. */
export function analyzeMasterBuffer(
  buffer: AudioBuffer,
  startFrame: number,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<MasteringAnalysis> {
  signal.throwIfAborted();
  const frames = buffer.length - startFrame;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../../workers/masteringAnalysisWorker.ts", import.meta.url), { type: "module" });
    let frame = startFrame;
    function close() {
      signal.removeEventListener("abort", abort);
      worker.terminate();
    }
    function fail(error: unknown) {
      close();
      reject(error);
    }
    function abort() {
      fail(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = (event) => fail(new Error(event.message || "The mastering analysis worker could not start."));
    worker.onmessageerror = () => fail(new Error("The mastering analysis worker returned an unreadable result."));
    worker.onmessage = ({ data }: MessageEvent<MasteringWorkerReply>) => {
      if (data.type === "error") {
        fail(new Error(data.message));
        return;
      }
      if (data.type === "result") {
        close();
        resolve(data.analysis);
        return;
      }
      try {
        onProgress((frame - startFrame) / frames);
        if (frame === buffer.length) {
          worker.postMessage({ type: "finish" } satisfies MasteringWorkerRequest);
          return;
        }
        const end = Math.min(frame + buffer.sampleRate, buffer.length);
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
          buffer.getChannelData(channel).slice(frame, end),
        );
        worker.postMessage({ type: "block", channels } satisfies MasteringWorkerRequest, channels.map((channel) => channel.buffer));
        frame = end;
      } catch (error) {
        fail(error);
      }
    };
    try {
      worker.postMessage({
        type: "start", sampleRate: buffer.sampleRate, channelCount: buffer.numberOfChannels, frames,
      } satisfies MasteringWorkerRequest);
    } catch (error) {
      fail(error);
    }
  });
}
