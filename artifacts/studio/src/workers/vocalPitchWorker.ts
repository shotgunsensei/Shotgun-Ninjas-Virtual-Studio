import { analyzeVocalPitch } from "../lib/audio/vocalPitch";
import { audioBufferToWavBlob } from "../lib/audio/sampleEdits";
import { renderVocalTake, type VocalTakeRecipe } from "../lib/audio/vocalTakeRender";

self.onmessage = (event: MessageEvent<{ channels: Float32Array[]; sampleRate: number; recipe?: VocalTakeRecipe }>) => {
  const { channels, sampleRate, recipe } = event.data;
  try {
    const analysis = analyzeVocalPitch(channels, sampleRate);
    // Keep the full-resolution f0 contour in this worker; only return a summary
    // for the panel, avoiding a second large message for long recordings.
    const { medianMidi, voicedFraction } = analysis;
    const summary = { medianMidi, voicedFraction, sampleRate, channels: channels.length };
    if (!recipe || (medianMidi === null && recipe.kind !== "double")) {
      self.postMessage({ summary });
      return;
    }
    self.postMessage({ phase: "Rendering vocal take" });
    const output = renderVocalTake(channels, sampleRate, analysis, recipe);
    if (output === channels) {
      self.postMessage({ summary });
      return;
    }
    const blob = audioBufferToWavBlob({
      length: output[0].length,
      sampleRate,
      numberOfChannels: output.length,
      getChannelData: (index) => output[index],
    });
    self.postMessage({ summary, blob });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
