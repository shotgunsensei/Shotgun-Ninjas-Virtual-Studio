import type { AudioClip } from "../../types";
import { assertSampleImportAllowed } from "../storage/performanceGuards";

export async function stretchRegion(
  clip: AudioClip,
  seconds: number,
  signal: AbortSignal,
) {
  const source = clip.blob;
  if (!source) throw new Error("Relink the recording first.");
  assertSampleImportAllowed(source);
  const rate = 48000;
  const start = Math.round((clip.offsetSec ?? 0) * rate);
  const frames = Math.round(clip.durationSec * rate);
  const length = Math.round(seconds * rate);
  if (
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(frames) ||
    frames < 4800 ||
    !Number.isSafeInteger(length) ||
    length < Math.floor(frames / 2) ||
    length > frames * 2 + 1 ||
    Math.max(length, frames) > 6_000_000
  )
    throw new Error(
      "Choose 50–200% length and a region of at least 100 ms. Split long clips first.",
    );
  const budget = 6_000_000;
  if ((clip.sourceDurationSec ?? 0) * rate > budget * 2)
    throw new Error("Use a shorter source recording for this edit.");
  signal.throwIfAborted();
  const encoded = await source.arrayBuffer();
  signal.throwIfAborted();
  const decoded = await new OfflineAudioContext(2, 1, rate).decodeAudioData(
    encoded,
  );
  signal.throwIfAborted();
  if (
    decoded.numberOfChannels > 2 ||
    decoded.length * decoded.numberOfChannels > budget * 2 ||
    Math.max(length, frames) * decoded.numberOfChannels > budget
  )
    throw new Error(
      "Use mono or stereo, up to 62.5 seconds per stereo region and 125 seconds per stereo source.",
    );
  if (start + frames > decoded.length + 1)
    throw new Error("Trim this clip to fit its source audio first.");
  const begin = clip.reversed ? decoded.length - start - frames : start;
  const input = Array.from({ length: decoded.numberOfChannels }, (_, c) => {
    const channel = new Float32Array(frames);
    decoded.copyFromChannel(channel, c, Math.max(0, begin));
    return clip.reversed ? channel.reverse() : channel;
  });
  const target = Math.min(2 * frames, Math.max(Math.ceil(frames / 2), length));
  const worker = new Worker(
    new URL("../../workers/stretchWorker.ts", import.meta.url),
    { type: "module" },
  );
  return new Promise<{ blob: Blob; durationSec: number }>((resolve, reject) => {
    function done() {
      worker.terminate();
      signal.removeEventListener("abort", cancel);
    }
    function cancel() {
      done();
      reject(signal.reason);
    }
    function failed() {
      done();
      reject(new Error("Time stretch stopped. Try a shorter region."));
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessageerror = worker.onerror = failed;
    worker.onmessage = ({ data }) => {
      done();
      if (data.blob instanceof Blob)
        resolve({ blob: data.blob, durationSec: target / rate });
      else reject(new Error(data.error ?? "No stretch result."));
    };
    try {
      worker.postMessage(
        { input, rate, length: target },
        input.map((c) => c.buffer),
      );
    } catch (error) {
      done();
      reject(error);
    }
  });
}
