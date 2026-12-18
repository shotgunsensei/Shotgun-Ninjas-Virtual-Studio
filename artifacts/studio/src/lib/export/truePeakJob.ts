import { applyCeiling, type CeilingCurve, type CeilingReport, type CeilingSettings } from "./truePeak";

type CeilingResult = { curve: CeilingCurve; report: CeilingReport };
export interface CeilingRequest {
  start?: CeilingSettings;
  left: Float32Array;
  right: Float32Array;
  end?: "analysis" | "verify";
}
export type CeilingReply = { next: true } | { result: CeilingResult } | { error: string };
const batch = 32768;

/** One transferable stereo block in flight. The original rendered PCM stays
 * untouched, including pre-roll, and a failed job produces no download. */
export async function prepareCeiling(
  source: AudioBuffer, first: number, ceilingDbtp: number,
  progress: (value: number) => void, signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const frames = source.length - first;
  if (source.numberOfChannels !== 2 || !Number.isSafeInteger(first) || first < 0 || frames < 1)
    throw Error("True-peak limiting requires a stereo mix.");
  if (typeof Worker === "undefined") throw Error("True-peak limiting requires a Web Worker.");
  const settings = { frames, sampleRate: source.sampleRate, ceilingDbtp };
  const left = source.getChannelData(0);
  const right = source.getChannelData(1);
  const worker = new Worker(new URL("../../workers/truePeakWorker.ts", import.meta.url), { type: "module" });
  let onAbort: () => void;
  const { curve, report } = await new Promise<CeilingResult>((resolve, reject) => {
    let cursor = 0;
    let verifying = false;
    const fail = () => reject(Error("True-peak worker failed. Reload Studio or turn off the ceiling."));
    worker.onmessageerror = worker.onerror = fail;
    worker.onmessage = ({ data }: MessageEvent<CeilingReply>) => {
      if ("error" in data) return reject(Error(data.error));
      if ("result" in data) return resolve(data.result);
      if (cursor === frames) {
        if (verifying) return fail();
        verifying = true;
        cursor = 0;
      }
      send();
    };
    function send() {
      try {
        progress(((verifying ? frames : 0) + cursor) / (frames * 2));
        signal?.throwIfAborted();
        const stop = Math.min(frames, cursor + batch);
        const l = left.slice(first + cursor, first + stop);
        const r = right.slice(first + cursor, first + stop);
        worker.postMessage({
          start: !cursor && !verifying ? settings : undefined,
          left: l, right: r, end: stop === frames ? verifying ? "verify" : "analysis" : undefined,
        } satisfies CeilingRequest, [l.buffer, r.buffer]);
        cursor = stop;
      } catch (error) { reject(error); }
    }
    onAbort = () => reject(signal!.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    send();
  }).finally(() => {
    signal?.removeEventListener("abort", onAbort);
    worker.terminate();
  });
  signal?.throwIfAborted();
  progress(1);

  async function* windows() {
    for (let start = 0; start < frames; start += batch) {
      signal?.throwIfAborted();
      const stop = first + Math.min(frames, start + batch);
      const l = left.slice(first + start, stop);
      const r = right.slice(first + start, stop);
      applyCeiling(curve, start, l, r);
      yield [l, r];
    }
  }
  return { windows, report };
}
