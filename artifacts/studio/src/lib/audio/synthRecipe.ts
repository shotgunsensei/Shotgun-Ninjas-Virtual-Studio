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

export function readRecipe(value: unknown): Recipe | undefined {
  if (!value || typeof value !== "object") return;
  const { engine, color, shape, attack, decay, rate, depth, target } = value as Recipe;
  if (!engines.includes(engine) || !["color","shape","level"].includes(target) ||
    ![color, shape, attack, decay, rate, depth].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return;
  return { engine, color, shape, attack, decay, rate, depth, target };
}
