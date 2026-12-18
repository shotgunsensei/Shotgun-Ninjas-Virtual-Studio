import { pitchTrace } from "../lib/audio/manualPitch";
import { waveHeader } from "../lib/export/wav";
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
      if (recipe?.kind === "manual") result.summary.trace = pitchTrace(analysis, channels[0].length);
      if (recipe && (recipe.kind !== "manual" || recipe.edits.length) && (medianMidi !== null || recipe.kind === "double")) {
        self.postMessage({ phase: "Rendering vocal take" });
        output = renderVocalTake(channels, sampleRate, analysis, recipe);
      }
    }
    if (output !== channels && recipe?.kind === "manual") {
      // A float WAV preserves every untouched decoded sample, even when the
      // submitted take has more than 16 bits of resolution.
      const frames = output[0].length;
      const data = new DataView(new ArrayBuffer(frames * output.length * 4));
      for (let i = 0; i < frames; i++) for (let c = 0; c < output.length; c++) {
        data.setFloat32(4 * (i * output.length + c), output[c][i], true);
      }
      result.blob = new Blob([waveHeader(frames, output.length, sampleRate, 32), data], { type: "audio/wav" });
    } else if (output !== channels) {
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
