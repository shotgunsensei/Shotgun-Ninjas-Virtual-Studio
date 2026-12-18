import { analyzeVocalPitch } from "../lib/audio/vocalPitch";
import { audioBufferToWavBlob } from "../lib/audio/sampleEdits";
import { renderVocalTake } from "../lib/audio/vocalTakeRender";
import { renderVocalCleanup } from "../lib/audio/vocalCleanup";
import type { VocalPitchResult, VocalJobRecipe } from "../lib/audio/vocalPitchJob";

self.onmessage = (event: MessageEvent<{ channels: Float32Array[]; sampleRate: number; recipe?: VocalJobRecipe }>) => {
  const { channels, sampleRate, recipe } = event.data;
  try {
    const result: VocalPitchResult = {};
    let output = channels;
    if (recipe?.kind === "deess" || recipe?.kind === "denoise") {
      // Unvoiced consonants and room tone are valid input. Do not run YIN
      // or reject a cleanup job because the recording lacks a stable note.
      const rendered = renderVocalCleanup(channels, sampleRate, recipe);
      result.cleanup = rendered.report;
      output = rendered.output;
    } else {
      const analysis = analyzeVocalPitch(channels, sampleRate);
      const { medianMidi, voicedFraction } = analysis;
      result.summary = { medianMidi, voicedFraction, sampleRate, channels: channels.length };
      if (recipe && (medianMidi !== null || recipe.kind === "double")) {
        self.postMessage({ phase: "Rendering vocal take" });
        output = renderVocalTake(channels, sampleRate, analysis, recipe);
      }
    }
    if (output !== channels) {
      result.blob = audioBufferToWavBlob({
        length: output[0].length,
        sampleRate,
        numberOfChannels: output.length,
        getChannelData: (index) => output[index],
      });
    }
    self.postMessage(result);
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
