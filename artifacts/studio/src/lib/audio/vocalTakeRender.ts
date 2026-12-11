import { renderVocalPitch, type VocalPitchAnalysis, type VocalPitchSettings } from "./vocalPitch";

export type VocalTakeRecipe =
  | { kind: "correction"; pitch: VocalPitchSettings }
  | { kind: "harmony"; semitones: number }
  | { kind: "double"; delayMs: number; detuneCents: number; level: number; reversed: boolean };

export function renderVocalTake(channels: Float32Array[], sampleRate: number, analysis: VocalPitchAnalysis, recipe: VocalTakeRecipe) {
  if (recipe.kind === "correction") return renderVocalPitch(channels, sampleRate, analysis, recipe.pitch);

  const transpose = recipe.kind === "harmony" ? recipe.semitones : recipe.detuneCents / 100;
  const shifted = renderVocalPitch(channels, sampleRate, analysis, {
    mode: "natural", root: 0, scale: "chromatic", amount: 0, speedMs: 20, transpose,
  });
  if (recipe.kind === "harmony") return shifted;

  // Render the delayed layer alone. Its source track stays available for the
  // dry signal, and its saved form keeps the same clip boundaries and length.
  const delay = Math.round(recipe.delayMs * sampleRate / 1000);
  if (delay >= channels[0].length) throw new Error("This take is shorter than the selected double delay.");
  const fade = Math.max(1, Math.round(sampleRate * 0.004));
  return shifted.map((input) => {
    const length = input.length;
    const delayed = new Float32Array(length);
    for (let frame = delay; frame < length; frame++) {
      const blend = recipe.level * Math.min(1, (frame - delay) / fade, (length - frame - 1) / fade);
      const destination = recipe.reversed ? length - frame - 1 : frame;
      const source = recipe.reversed ? destination + delay : destination - delay;
      delayed[destination] = input[source] * blend;
    }
    return delayed;
  });
}
