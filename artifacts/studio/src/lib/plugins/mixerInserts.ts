import type { MixerBusInsert } from "../../types";
import type { PluginParameterDescriptor } from "./types";
import { validateCabinetResponse } from "../audio/cabinetResponse";
import { AMP_PRESETS, type AmpParameter } from "../audio/ampProcessing";

export const MIXER_INSERT_PARAMETER_VERSION = 1;
export const BUTTERWORTH_Q_DB = -10 * Math.log10(2);
export type MixerInsertKind = MixerBusInsert["kind"];
export type MixerInsertParameter = AmpParameter | "q" | "threshold" | "ratio" | "mix";

type Parameter = PluginParameterDescriptor & { id: MixerInsertParameter };
type Definition = {
  id: string;
  name: string;
  version: typeof MIXER_INSERT_PARAMETER_VERSION;
  parameters: readonly Parameter[];
  presets: Readonly<Record<string, Partial<Record<MixerInsertParameter, number>>>>;
};

const parameter = (id: MixerInsertParameter, label: string, min: number, max: number, defaultValue: number, unit: string): Parameter =>
  ({ id, label, min, max, defaultValue, unit, automatable: true });
const frequency = (defaultValue: number, label = "Frequency") => parameter("frequency", label, 20, 20_000, defaultValue, "Hz");
const mix = parameter("mix", "Wet mix", 0, 1, 1, "%");
const resonance = (db = false) => db
  ? parameter("q", "Resonance", -18, 18, BUTTERWORTH_Q_DB, "dB")
  : parameter("q", "Q", 0.1, 24, 0.707, "");
const gain = parameter("gain", "Gain", -18, 18, 0, "dB");
const definition = (kind: MixerInsertKind, name: string, parameters: Parameter[], presets: Definition["presets"]): Definition =>
  ({ id: `effect.mixer.${kind}`, name, version: MIXER_INSERT_PARAMETER_VERSION, parameters: [...parameters, mix], presets });

export const MIXER_INSERTS: Readonly<Record<MixerInsertKind, Definition>> = {
  highpass: definition("highpass", "High-pass", [frequency(80, "Cutoff"), resonance(true)], { "Vocal rumble": { frequency: 100 } }),
  lowpass: definition("lowpass", "Low-pass", [frequency(8_000, "Cutoff"), resonance(true)], { "Dark return": { frequency: 3_000 } }),
  bandpass: definition("bandpass", "Band-pass", [frequency(1_200), resonance()], { "Narrow midrange": { frequency: 1_200, q: 2 } }),
  notch: definition("notch", "Notch", [frequency(1_000), resonance()], { "50 Hz hum": { frequency: 50, q: 12 }, "60 Hz hum": { frequency: 60, q: 12 } }),
  peaking: definition("peaking", "Parametric band", [frequency(1_000), resonance(), gain], { "Reduce low mids": { frequency: 280, q: 1.1, gain: -3 } }),
  lowshelf: definition("lowshelf", "Low shelf", [frequency(160), gain], { "Low-end lift": { frequency: 120, gain: 2 } }),
  highshelf: definition("highshelf", "High shelf", [frequency(6_500), gain], { "Air lift": { frequency: 10_000, gain: 2 } }),
  compressor: definition("compressor", "Compressor", [
    parameter("threshold", "Threshold", -100, 0, -24, "dB"), parameter("ratio", "Ratio", 1, 20, 4, ":1"),
  ], { "Parallel compression": { threshold: -30, ratio: 6, mix: 0.4 } }),
  sidechain: definition("sidechain", "Sidechain compressor", [
    parameter("threshold", "Threshold", -48, 0, -24, "dB"),
  ], { "Gentle pocket": { threshold: -22, mix: 0.5 }, "Deep pulse": { threshold: -36, mix: 1 } }),
  cabinet: definition("cabinet", "Cabinet", [], {}),
  amp: definition("amp", "Amplifier", [
    parameter("drive", "Drive", 0, 36, AMP_PRESETS.Clean.drive, "dB"),
    parameter("bass", "Bass", -12, 12, AMP_PRESETS.Clean.bass, "dB"),
    parameter("presence", "Presence", -12, 12, AMP_PRESETS.Clean.presence, "dB"),
    parameter("frequency", "Speaker tone", 800, 12_000, AMP_PRESETS.Clean.frequency, "Hz"),
    parameter("gain", "Output gain", -24, 12, AMP_PRESETS.Clean.gain, "dB"),
  ], AMP_PRESETS),
};

export function isMixerInsertKind(kind: unknown): kind is MixerInsertKind {
  return typeof kind === "string" && Object.hasOwn(MIXER_INSERTS, kind);
}

export function getMixerInsertValue(insert: MixerBusInsert, param: Parameter): number {
  const raw = (insert as MixerBusInsert & Partial<Record<MixerInsertParameter, number>>)[param.id];
  return typeof raw === "number" && Number.isFinite(raw) ? Math.min(param.max, Math.max(param.min, raw)) : param.defaultValue;
}

export function normalizeMixerInsert(insert: MixerBusInsert): MixerBusInsert | undefined {
  if (!isMixerInsertKind(insert.kind) || (insert.parameterVersion !== undefined && insert.parameterVersion !== 1)) return;
  const { id, kind, parameterVersion } = insert;
  const values = Object.fromEntries(MIXER_INSERTS[kind].parameters.flatMap((param) => {
    const optional = param.id === "mix" || param.id === "q" || param.id === "gain";
    return optional && !Object.hasOwn(insert, param.id) ? [] : [[param.id, getMixerInsertValue(insert, param)]];
  }));
  const key = insert.kind === "sidechain" && typeof insert.keyTrackId === "string" && insert.keyTrackId.trim()
    ? {keyTrackId:insert.keyTrackId} : {};
  const cabinet = insert.kind === "cabinet" ? { response: insert.response === null ? null : validateCabinetResponse(insert.response) } : {};
  return { id, kind, ...key, ...cabinet, enabled: insert.enabled === true, ...(parameterVersion ? { parameterVersion } : {}), ...values } as MixerBusInsert;
}

export function createMixerInsert(kind: MixerInsertKind, id: string, preset?: string): MixerBusInsert {
  if (kind === "cabinet") return { id, kind, response: null, parameterVersion: 1, mix: 1, enabled: true };
  const { version, presets } = MIXER_INSERTS[kind];
  return normalizeMixerInsert({ id, kind, enabled: true, parameterVersion: version,
    ...(preset && Object.hasOwn(presets, preset) ? presets[preset] : {}),
  } as MixerBusInsert)!;
}
