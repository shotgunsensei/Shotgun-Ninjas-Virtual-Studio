import { timeStretch } from "../lib/audio/timeStretch";
import { audioBufferToWavBlob } from "../lib/audio/sampleEdits";

self.onmessage = ({
  data,
}: MessageEvent<{ input: Float32Array[]; rate: number; length: number }>) => {
  try {
    const { input, rate, length } = data;
    const result = timeStretch(input, rate, length);
    const blob = audioBufferToWavBlob({
      length,
      sampleRate: rate,
      numberOfChannels: result.length,
      getChannelData: (i) => result[i],
    });
    self.postMessage({ blob });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Stretch failed.",
    });
  }
};
