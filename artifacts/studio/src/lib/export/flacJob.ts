import type { FlacSettings } from "./flac";

export interface FlacRequest { settings?: FlacSettings; pcm: ArrayBuffer; final: boolean }
export type FlacReply = { blob: Blob } | { error: string };

/** One outstanding batch at a time. Never keep the full WAV alongside FLAC. */
export function startFlacJob(settings: FlacSettings, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (typeof Worker === "undefined") throw new Error("FLAC export requires a Web Worker. Choose WAV on this browser.");
  const worker = new Worker(new URL("../../workers/flacWorker.ts", import.meta.url), { type: "module" });
  let first = true;
  let pending: { resolve: (blob: Blob) => void; reject: (reason: unknown) => void } | undefined;
  let failure: Error | undefined;

  let closed = false;
  function dispose() {
    if (closed) return;
    closed = true;
    signal?.removeEventListener("abort", dispose);
    worker.terminate();
    pending?.reject(signal?.reason ?? failure ?? new Error("FLAC encoding stopped."));
    pending = undefined;
  }
  signal?.addEventListener("abort", dispose, { once: true });
  worker.onmessageerror = worker.onerror = () => {
    failure = new Error("FLAC worker failed. Check that Studio has loaded or choose WAV.");
    dispose();
  };
  worker.onmessage = ({ data }: MessageEvent<FlacReply>) => {
    if ("error" in data) pending?.reject(new Error(data.error));
    else if (data.blob instanceof Blob) pending?.resolve(data.blob);
    else pending?.reject(new Error("Missing FLAC output."));
    pending = undefined;
  };
  function push(pcm: ArrayBuffer, final: boolean) {
    signal?.throwIfAborted();
    if (failure) throw failure;
    return new Promise<Blob>((resolve, reject) => {
      pending = { resolve, reject };
      worker.postMessage({ pcm, final, settings: first ? settings : undefined } satisfies FlacRequest, [pcm]);
      first = false;
    });
  }
  return { push, dispose };
}
