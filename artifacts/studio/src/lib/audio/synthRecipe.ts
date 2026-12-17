export const engines = ["Subtractive", "Wavetable", "FM", "Granular", "Plucked string"] as const;
export type Engine = typeof engines[number];
export type Recipe = {
  engine: Engine;
  color: number;
  shape: number;
  attack: number;
  decay: number;
  rate: number;
  depth: number;
  target: "color" | "shape" | "level";
};

// Keep the same ordered values as the original Afterglow patch files.
// Only validated numeric controls cross into the offline synthesis worker.
export const studyLimits = [
  [0,2,1], [0,2,1], [0,1,.01], [1,4,1], [0,28,1], [75,9800,25],
  [0,.92,.01], [-12,12,1], [0,3,1], [.1,11,.01], [0,1,.01],
  [.002,1,.001], [.02,1,.01], [0,1,.01], [.2,6,.1], [.05,2,.01],
] as const;
export type Study = { engine: "Afterglow"; preset: number; values: number[] };
export type VoiceRecipe = Recipe | Study;

export function readRecipe(value: unknown): VoiceRecipe | undefined {
  if (!value || typeof value !== "object") return;
  if ("engine" in value && value.engine === "Afterglow") {
    const { preset, values } = value as Study;
    if (!Number.isInteger(preset) || preset < 0 || preset > 3 ||
        !Array.isArray(values) || values.length !== studyLimits.length ||
        !studyLimits.every(([min,max,step], i) => Number.isFinite(values[i]) &&
          values[i] >= min && values[i] <= max && (step < 1 || Number.isInteger(values[i])))) return;
    return { engine: "Afterglow", preset, values: values.slice() };
  }
  const { engine, color, shape, attack, decay, rate, depth, target } = value as Recipe;
  if (!engines.includes(engine) || !["color","shape","level"].includes(target) ||
    ![color, shape, attack, decay, rate, depth].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return;
  return { engine, color, shape, attack, decay, rate, depth, target };
}
