import type { MasterBusSettings } from "../../types";

/** Pure persisted defaults. Kept separate from the Tone.js graph so storage,
 * tests, and non-audio UI do not initialize the audio engine just to migrate
 * project data. */
export const DEFAULT_MASTER_BUS: MasterBusSettings = {
  limiterThresholdDb: -0.6,
  limiterGainDb: 0,
  glueEnabled: true,
  glueThresholdDb: -14,
  glueRatio: 2,
  glueAttack: 0.025,
  glueRelease: 0.18,
  softClip: false,
  width: 1,
  oversample: false,
};

// Older and interrupted project writes can contain just some master controls.
// Repair the copy used by the UI and audio graph without mutating the source.
export function restoreMasterBus(value: unknown): MasterBusSettings {
  const defaults = DEFAULT_MASTER_BUS;
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...defaults };
  const raw = value as Record<string, unknown>;
  const number = (key: keyof MasterBusSettings, low: number, high: number) => {
    const n = raw[key];
    return typeof n === "number" && Number.isFinite(n)
      ? Math.max(low, Math.min(high, n))
      : defaults[key] as number;
  };
  return {
    limiterThresholdDb: number("limiterThresholdDb", -24, 0),
    limiterGainDb: number("limiterGainDb", -12, 12),
    glueEnabled: typeof raw.glueEnabled === "boolean" ? raw.glueEnabled : defaults.glueEnabled,
    glueThresholdDb: number("glueThresholdDb", -36, 0),
    glueRatio: number("glueRatio", 1, 10),
    glueAttack: number("glueAttack", 0, 0.1),
    glueRelease: number("glueRelease", 0.05, 1),
    softClip: typeof raw.softClip === "boolean" ? raw.softClip : defaults.softClip,
    width: number("width", 0, 2),
    oversample: typeof raw.oversample === "boolean" ? raw.oversample : defaults.oversample,
  };
}
