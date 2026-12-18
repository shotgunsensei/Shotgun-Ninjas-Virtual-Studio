import { FlacEncoder } from "../lib/export/flac";
import type { FlacRequest, FlacReply } from "../lib/export/flacJob";

let encoder: FlacEncoder | undefined;
self.onmessage = ({ data }: MessageEvent<FlacRequest>) => {
  try {
    if (data.settings) encoder = new FlacEncoder(data.settings);
    if (!encoder) throw new Error("FLAC stream was not initialized.");
    const blob = encoder.push(data.pcm, data.final);
    self.postMessage({ blob } satisfies FlacReply);
    if (data.final) encoder = undefined;
  } catch (error) {
    encoder = undefined;
    self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies FlacReply);
  }
};
