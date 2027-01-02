export const MAX_INSTRUMENT_ZONES = 512;
export const MAX_INSTRUMENT_ASSETS = 128;
export const MAX_INSTRUMENT_PCM_BYTES = 96 * 1024 * 1024;

export interface InstrumentZone {
  sampleId: string;
  lowKey: number;
  highKey: number;
  lowVelocity: number;
  highVelocity: number;
  rootNote: number;
  tuneCents?: number;
  gainDb?: number;
  sequence?: { length: number; position: number };
  trigger?: "attack" | "release" | "one-shot";
  loop?: { start: number; end: number };
  group?: number;
  offBy?: number;
  switchNote?: number;
  envelope?: { attack?: number; decay?: number; sustain?: number; release?: number };
}

export interface InstrumentAsset {
  id: string;
  blobKey: string;
  path: string;
  bytes: number;
}

/** Opt-in direct instruments keep the source and use only pinned local modules on reopen. */
export type DirectProgram =
  | { engine: "fluidsynth"; bank: number; program: number }
  | { engine: "sfizz"; effects: string[] };

export interface MultisampleDefinition {
  direct?: DirectProgram;
  id: string;
  name: string;
  family: "imported";
  version: 1;
  source: "sfz" | "sf2";
  license: "user-provided";
  polyphony: number;
  keyswitch?: { low: number; high: number; initial: number };
  assets: InstrumentAsset[];
  zones: InstrumentZone[];
}

export interface SampleInstrumentConfig {
  synthesis?: import("./synthRecipe").VoiceRecipe;
  blobKey: string;
  rootNote: number;
  definition?: MultisampleDefinition;
}

export function instrumentSampleKeys(config: SampleInstrumentConfig): string[] {
  return config.definition
    ? config.definition.assets.map((asset) => asset.blobKey)
    : [config.blobKey];
}

function invalid(field: string): never {
  throw new Error(`Invalid multisample instrument: ${field}.`);
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function string(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 512) invalid(field);
  return value;
}

function bounded(value: unknown, min: number, max: number, field: string, integer = true): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max ||
      (integer && !Number.isInteger(value))) invalid(field);
  return value;
}

export function normalizeInstrumentDefinition(raw: unknown): MultisampleDefinition {
  const def = object(raw, "expected a definition");
  const { source, assets, zones } = def;
  if (def.version !== 1 || def.family !== "imported" || def.license !== "user-provided" ||
      (source !== "sfz" && source !== "sf2")) invalid("unsupported format, version, or license marker");
  if (!Array.isArray(assets) || assets.length === 0 || assets.length > MAX_INSTRUMENT_ASSETS) invalid("asset count");
  if (!Array.isArray(zones) || zones.length === 0 || zones.length > MAX_INSTRUMENT_ZONES) invalid("zone count");
  const ids = new Set<string>();
  const keys = new Set<string>();
  const normalizedAssets = assets.map((rawAsset): InstrumentAsset => {
    const asset = object(rawAsset, "asset");
    const id = string(asset.id, "asset ID");
    const blobKey = string(asset.blobKey, "asset reference");
    if (ids.has(id) || keys.has(blobKey)) invalid("duplicate asset reference");
    ids.add(id);
    keys.add(blobKey);
    return { id, blobKey, path: string(asset.path, "asset name"), bytes: bounded(asset.bytes, 1, 50 * 1024 * 1024, "asset size") };
  });
  const used = new Set<string>();
  let keyswitch: MultisampleDefinition["keyswitch"];
  if (def.keyswitch !== undefined) {
    const range = object(def.keyswitch, "key switch");
    const low = bounded(range.low, 0, 127, "key switch low");
    const high = bounded(range.high, low, 127, "key switch high");
    keyswitch = { low, high, initial: bounded(range.initial, low, high, "initial key switch") };
  }
  const normalizedZones = zones.map((rawZone): InstrumentZone => {
    const zone = object(rawZone, "zone");
    const sampleId = string(zone.sampleId, "zone asset ID");
    if (!ids.has(sampleId)) invalid("zone has an unknown asset ID");
    used.add(sampleId);
    const lowKey = bounded(zone.lowKey, 0, 127, "low key");
    const highKey = bounded(zone.highKey, lowKey, 127, "high key");
    if (keyswitch && highKey >= keyswitch.low && lowKey <= keyswitch.high) invalid("key switch range overlaps an audible zone");
    const lowVelocity = bounded(zone.lowVelocity, 1, 127, "low velocity");
    const highVelocity = bounded(zone.highVelocity, lowVelocity, 127, "high velocity");
    const normalized: InstrumentZone = {
      sampleId, lowKey, highKey, lowVelocity, highVelocity,
      rootNote: bounded(zone.rootNote, 0, 127, "root note"),
    };
    if (zone.tuneCents !== undefined) normalized.tuneCents = bounded(zone.tuneCents, -2400, 2400, "tuning", false);
    if (zone.gainDb !== undefined) normalized.gainDb = bounded(zone.gainDb, -144, 24, "gain", false);
    if (zone.trigger !== undefined) {
      if (zone.trigger !== "attack" && zone.trigger !== "release" && zone.trigger !== "one-shot") invalid("trigger");
      normalized.trigger = zone.trigger;
    }
    if (zone.sequence !== undefined) {
      const seq = object(zone.sequence, "sequence");
      const length = bounded(seq.length, 1, 100, "sequence length");
      normalized.sequence = { length, position: bounded(seq.position, 1, length, "sequence position") };
    }
    if (zone.loop !== undefined) {
      const loop = object(zone.loop, "loop");
      const start = bounded(loop.start, 0, 3600, "loop start", false);
      const end = bounded(loop.end, start, 3600, "loop end", false);
      if (start === end || zone.trigger === "release" || zone.trigger === "one-shot") invalid("loop bounds or trigger");
      normalized.loop = { start, end };
    }
    if (zone.group !== undefined) normalized.group = bounded(zone.group, 1, 2147483647, "group");
    if (zone.offBy !== undefined) normalized.offBy = bounded(zone.offBy, 1, 2147483647, "off-by group");
    if (zone.switchNote !== undefined) {
      if (!keyswitch) return invalid("missing key switch range");
      normalized.switchNote = bounded(zone.switchNote, keyswitch.low, keyswitch.high, "zone key switch");
    }
    if (zone.envelope !== undefined) {
      const env = object(zone.envelope, "amplitude envelope");
      normalized.envelope = {};
      for (const key of ["attack", "decay", "sustain", "release"] as const) {
        if (env[key] !== undefined) normalized.envelope[key] = bounded(env[key], 0, key === "sustain" ? 1 : 60, key, false);
      }
    }
    return normalized;
  });
  if (used.size !== ids.size || !normalizedZones.some((zone) => zone.trigger !== "release")) invalid("unused assets or no attack zones");
  let direct: DirectProgram | undefined;
  if (def.direct !== undefined) {
    const d = object(def.direct, "direct program");
    if (source === "sf2" && d.engine === "fluidsynth" && assets.length === 1 && zones.length === 1) {
      direct = { engine: "fluidsynth", bank: bounded(d.bank, 0, 128, "bank"), program: bounded(d.program, 0, 127, "program") };
    } else if (source === "sfz" && d.engine === "sfizz" && zones.length <= 128 &&
        Array.isArray(d.effects) && d.effects.length === zones.length) {
      const ranges = { pan: [-100, 100], width: [-100, 100], cutoff: [20, 20000], resonance: [0, 40] };
      const effects = d.effects.map(text => {
        if (typeof text !== "string" || text.length > 192) invalid("region effects");
        if (!text) return "";
        const used = new Set<string>();
        return text.split(" ").map(token => {
          const [key, raw] = token.split("=");
          if (!Object.hasOwn(ranges, key) || used.has(key) || !raw || token !== key + "=" + raw) invalid("region effect");
          used.add(key);
          const [min, max] = ranges[key as keyof typeof ranges];
          return key + "=" + bounded(Number(raw), min, max, "region parameter", false);
        }).join(" ");
      });
      direct = { engine: "sfizz", effects };
    } else invalid("direct engine or program");
    bounded(def.polyphony, 1, 4, "direct voice limit");
  }
  return {
    ...(direct ? { direct } : {}),
    id: string(def.id, "ID"), name: string(def.name, "name"), version: 1, family: "imported", source,
    license: "user-provided", polyphony: bounded(def.polyphony, 1, 64, "polyphony"),
    assets: normalizedAssets, zones: normalizedZones, ...(keyswitch ? { keyswitch } : {}),
  };
}
