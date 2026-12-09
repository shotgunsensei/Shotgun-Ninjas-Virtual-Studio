import type { SoundParams, Track } from "../../../types";
import { findPreset } from "./presets";
import { DEFAULT_SOUND_PARAMS } from "./soundParamsDefaults";

export const USER_SYNTH_PRESET_FORMAT = "shotgun-ninjas-synth-preset";
export const USER_SYNTH_PRESET_MAX_BYTES = 16_384;
export const USER_SYNTH_PRESET_MAX_NAME_LENGTH = 80;
export const USER_SYNTH_PRESET_STORAGE_PREFIX = "studio.userSynthPreset.v1:";

export interface UserSynthPreset {
  format: typeof USER_SYNTH_PRESET_FORMAT;
  version: 1;
  name: string;
  presetId: string;
  sound: SoundParams;
}

export interface StoredUserSynthPreset {
  id: string;
  preset: UserSynthPreset;
}

type SourceTrack = Pick<Track, "kind" | "presetId" | "sampleInstrument" | "sound">;
type PresetStorage = Pick<Storage, "key" | "length" | "getItem" | "setItem">;

const FILE_KEYS = ["format", "version", "name", "presetId", "sound"];
const SOUND_KEYS = Object.keys(DEFAULT_SOUND_PARAMS) as (keyof SoundParams)[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

export function findModeledPreset(id: string | undefined) {
  const preset = findPreset(id);
  return preset && preset.synth.engine !== "sampler" && !preset.layers?.length ? preset : null;
}

export function userSynthCaptureError(track: SourceTrack): string | null {
  if (track.sampleInstrument) return "Load a modeled factory preset to save its sound controls. This track uses an imported sample instrument.";
  const preset = findModeledPreset(track.presetId);
  if (!preset?.compatibleWith.includes(track.kind)) {
    return "Load a modeled factory preset to save its sound controls. Sample-backed factory presets are excluded.";
  }
  return null;
}

function readName(value: unknown): string {
  if (typeof value !== "string") throw new Error("Give the synth preset a name.");
  const name = value.trim();
  if (!name || name.length > USER_SYNTH_PRESET_MAX_NAME_LENGTH || /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(name)) {
    throw new Error(`Use a single-line preset name with 1 to ${USER_SYNTH_PRESET_MAX_NAME_LENGTH} characters.`);
  }
  return name;
}

export function validateUserSynthPreset(value: unknown): UserSynthPreset {
  if (!isRecord(value) || value.format !== USER_SYNTH_PRESET_FORMAT) {
    throw new Error("Choose a Shotgun Ninjas synth preset JSON file.");
  }
  if (value.version !== 1) throw new Error("This synth preset file version is unsupported.");
  if (!hasExactKeys(value, FILE_KEYS)) throw new Error("This synth preset file has missing or unsupported fields.");
  const name = readName(value.name);
  const presetId = value.presetId;
  if (typeof presetId !== "string" || !findModeledPreset(presetId)) {
    throw new Error("The base preset must be an available modeled factory preset.");
  }
  const input = value.sound;
  if (!isRecord(input) || !hasExactKeys(input, SOUND_KEYS)) {
    throw new Error("This synth preset contains missing or unsupported sound controls.");
  }
  const sound = { ...DEFAULT_SOUND_PARAMS };
  for (const key of SOUND_KEYS) {
    const setting = input[key];
    const max = key === "glide" ? 0.4 : 1;
    if (typeof setting !== "number" || !Number.isFinite(setting) || setting < 0 || setting > max) {
      throw new Error(`The ${key} control must be a number from 0 to ${max}.`);
    }
    sound[key] = setting;
  }
  return { format: USER_SYNTH_PRESET_FORMAT, version: 1, name, presetId, sound };
}

export function captureUserSynthPreset(name: string, track: SourceTrack): UserSynthPreset {
  const error = userSynthCaptureError(track);
  if (error) throw new Error(error);
  // Store exactly the recognized controls displayed by the inspector, including old partial track snapshots.
  const sound: Partial<SoundParams> = { ...DEFAULT_SOUND_PARAMS };
  for (const key of SOUND_KEYS) {
    if (track.sound && Object.hasOwn(track.sound, key)) sound[key] = track.sound[key];
  }
  return validateUserSynthPreset({ format: USER_SYNTH_PRESET_FORMAT, version: 1, name, presetId: track.presetId, sound });
}

export function parseUserSynthPreset(text: string): UserSynthPreset {
  if (text.length > USER_SYNTH_PRESET_MAX_BYTES || new TextEncoder().encode(text).byteLength > USER_SYNTH_PRESET_MAX_BYTES) {
    throw new Error("Synth preset files must be 16 KB or smaller.");
  }
  let value: unknown;
  try {
    value = JSON.parse(text.trim());
  } catch {
    throw new Error("This synth preset is not valid JSON.");
  }
  return validateUserSynthPreset(value);
}

export function serializeUserSynthPreset(preset: UserSynthPreset): string {
  return `${JSON.stringify(validateUserSynthPreset(preset), null, 2)}\n`;
}

export function readLocalUserSynthPresets(storage: PresetStorage): {
  presets: StoredUserSynthPreset[];
  invalidCount: number;
} {
  const presets: StoredUserSynthPreset[] = [];
  let invalidCount = 0;
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(USER_SYNTH_PRESET_STORAGE_PREFIX)) continue;
    const data = storage.getItem(key);
    if (data === null) continue;
    try {
      presets.push({ id: key.slice(USER_SYNTH_PRESET_STORAGE_PREFIX.length), preset: parseUserSynthPreset(data) });
    } catch {
      invalidCount++;
    }
  }
  presets.sort((a, b) => a.preset.name.localeCompare(b.preset.name) || a.id.localeCompare(b.id));
  return { presets, invalidCount };
}

export function writeLocalUserSynthPreset(storage: PresetStorage, preset: UserSynthPreset): void {
  const data = serializeUserSynthPreset(preset);
  const key = `${USER_SYNTH_PRESET_STORAGE_PREFIX}${crypto.randomUUID()}`;
  storage.setItem(key, data);
}
