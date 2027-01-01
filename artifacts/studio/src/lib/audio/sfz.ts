import { MAX_INSTRUMENT_ZONES, type InstrumentZone } from "./multisampleDefinition";

export const MAX_SFZ_BYTES = 512 * 1024;

export interface SfzRegion extends InstrumentZone {
  loopFrames?: { start: number; last: number };
  implicitLoopMode: boolean;
  keySwitchRange?: { low: number; high: number; initial: number };
}

const headers = new Set(["control", "global", "master", "group", "region"]);
const opcodes = new Set([
  "sample", "key", "lokey", "hikey", "pitch_keycenter", "lovel", "hivel",
  "tune", "transpose", "volume", "seq_length", "seq_position", "trigger",
  "loop_mode", "loop_start", "loop_end", "group", "off_by", "off_mode",
  "ampeg_attack", "ampeg_decay", "ampeg_sustain", "ampeg_release",
  "sw_lokey", "sw_hikey", "sw_default", "sw_last",
]);
const pitches = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function normalizeSfzPath(path: string): string {
  const value = path.trim().replaceAll("\\", "/");
  const parts = value.split("/").filter((part) => part !== "" && part !== ".");
  if (!parts.length || value.startsWith("/") || parts.includes("..") || /[\u0000-\u001f:<>|?*$]/.test(value)) {
    throw new Error(`Unsupported SFZ sample path "${path}". Use files inside the selected folder.`);
  }
  return parts.join("/");
}

function numeric(opcode: string, raw: string, lower: number, upper: number, integer = true): number {
  const value = Number(raw);
  if (!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) || !Number.isFinite(value) ||
      value < lower || value > upper || (integer && !Number.isInteger(value))) {
    throw new Error(`SFZ ${opcode} must be ${integer ? "an integer" : "a number"} from ${lower} to ${upper}.`);
  }
  return value;
}

function keyNumber(opcode: string, raw: string): number {
  const note = /^([A-G])([#b]?)(-?\d+)$/i.exec(raw);
  if (!note) return numeric(opcode, raw, 0, 127);
  const alteration = note[2] === "#" ? 1 : note[2].toLowerCase() === "b" ? -1 : 0;
  return numeric(opcode, String((Number(note[3]) + 1) * 12 + pitches.indexOf(note[1].toUpperCase()) + alteration), 0, 127);
}

function toRegion(values: Record<string, string>, defaultPath: string): SfzRegion {
  const read = (key: string, fallback: string) => values[key] ?? fallback;
  if (!values.sample) throw new Error("Each SFZ region must reference a sample file.");
  const lowKey = keyNumber("lokey", read("lokey", "0"));
  const highKey = keyNumber("hikey", read("hikey", "127"));
  const lowVelocity = numeric("lovel", read("lovel", "1"), 1, 127);
  const highVelocity = numeric("hivel", read("hivel", "127"), lowVelocity, 127);
  if (highKey < lowKey) throw new Error("SFZ hikey must be at least lokey.");
  const mode = read("loop_mode", "no_loop");
  const trigger = read("trigger", "attack");
  if (trigger !== "attack" && trigger !== "release") throw new Error(`Unsupported SFZ trigger "${trigger}".`);
  if (!["no_loop", "one_shot", "loop_continuous"].includes(mode)) throw new Error(`Unsupported SFZ loop_mode "${mode}".`);
  if (values.off_mode && values.off_mode !== "fast") throw new Error(`Unsupported SFZ off_mode "${values.off_mode}".`);
  const rootNote = keyNumber("pitch_keycenter", read("pitch_keycenter", "60"));
  const tuneCents = numeric("tune", read("tune", "0"), -100, 100) +
    100 * numeric("transpose", read("transpose", "0"), -23, 23);
  const region: SfzRegion = {
    sampleId: [defaultPath, normalizeSfzPath(values.sample)].filter(Boolean).join("/"),
    lowKey, highKey, lowVelocity, highVelocity, rootNote, tuneCents,
    gainDb: numeric("volume", read("volume", "0"), -144, 24, false),
    trigger: mode === "one_shot" && trigger === "attack" ? "one-shot" : trigger,
    implicitLoopMode: values.loop_mode === undefined,
  };
  if (mode === "loop_continuous") {
    if (trigger === "release" || values.loop_start === undefined || values.loop_end === undefined) {
      throw new Error("SFZ loop_continuous requires an attack zone with explicit loop_start and loop_end frames.");
    }
    const start = numeric("loop_start", values.loop_start, 0, 2147483646);
    region.loopFrames = { start, last: numeric("loop_end", values.loop_end, start + 1, 2147483647) };
  }
  if (values.seq_position !== undefined || values.seq_length !== undefined) {
    if (trigger === "release") throw new Error("SFZ release-zone round robins are unsupported.");
    const length = numeric("seq_length", read("seq_length", "1"), 1, 100);
    region.sequence = { length, position: numeric("seq_position", read("seq_position", "1"), 1, length) };
  }
  if (values.group !== undefined) region.group = numeric("group", values.group, 0, 2147483647) || undefined;
  if (values.off_by !== undefined) region.offBy = numeric("off_by", values.off_by, 0, 2147483647) || undefined;
  if (["sw_lokey", "sw_hikey", "sw_default", "sw_last"].some((key) => values[key] !== undefined)) {
    if (!(values.sw_lokey && values.sw_hikey && values.sw_default)) {
      throw new Error("SFZ key switches require sw_lokey, sw_hikey and sw_default.");
    }
    region.keySwitchRange = {
      low: keyNumber("sw_lokey", values.sw_lokey),
      high: keyNumber("sw_hikey", values.sw_hikey),
      initial: keyNumber("sw_default", values.sw_default),
    };
    if (values.sw_last !== undefined) region.switchNote = keyNumber("sw_last", values.sw_last);
  }
  const envelope: NonNullable<InstrumentZone["envelope"]> = {};
  for (const segment of ["attack", "decay", "sustain", "release"] as const) {
    const opcode = `ampeg_${segment}`;
    if (values[opcode] !== undefined) envelope[segment] = segment === "sustain"
      ? numeric(opcode, values[opcode], 0, 100, false) / 100
      : numeric(opcode, values[opcode], 0, 60, false);
  }
  if (Object.keys(envelope).length) region.envelope = envelope;
  return region;
}

/** Only the worker can bake these static region effects. Never drop them on
 * the native path. Construct fresh numeric opcodes rather than passing SFZ
 * directives, sample names or arbitrary text to a third-party runtime. */
const regionEffects = {
  pan: [-100, 100], cutoff: [20, 20000], resonance: [0, 40], width: [-100, 100],
} as const;

/** Parse the documented, portable SFZ subset and report unsupported syntax. */
export function parseSfz(source: string, effects?: string[]): SfzRegion[] {
  const regions: SfzRegion[] = [];
  const scopes: Record<string, Record<string, string>> = {
    global: {}, master: {}, group: {}, region: {},
  };
  let scope = "";
  let defaultPath = "";
  const finishRegion = () => {
    if (scope !== "region") return;
    if (regions.length >= MAX_INSTRUMENT_ZONES) throw new Error("SFZ exceeds the supported region budget.");
    const values = { ...scopes.global, ...scopes.master, ...scopes.group, ...scopes.region };
    regions.push(toRegion(values, defaultPath));
    effects?.push(Object.entries(regionEffects).flatMap(([opcode, [min, max]]) =>
      values[opcode] === undefined ? [] : [opcode + "=" + numeric(opcode, values[opcode], min, max, false)]
    ).join(" "));
  };
  for (const [index, input] of source.split(/\r?\n/).entries()) {
    const line = input.split("//", 1)[0].trim();
    if (!line) continue;
    try {
      if (line.includes("#") && /^#/.test(line)) throw new Error("SFZ preprocessor directives are unsupported.");
      const tokens = Array.from(line.matchAll(/<([^<>]+)>|([a-z_][a-z_\d]*)\s*=/gi));
      let cursor = 0;
      for (const [position, token] of tokens.entries()) {
        if (line.slice(cursor, token.index).trim()) throw new Error("Unrecognized SFZ syntax.");
        cursor = token.index + token[0].length;
        if (token[1]) {
          finishRegion();
          scope = token[1].trim().toLowerCase();
          if (!headers.has(scope)) throw new Error(`Unsupported SFZ header <${scope}>.`);
          if (scope === "global") scopes.global = {};
          if (scope === "global" || scope === "master") scopes.master = {};
          if (scope === "global" || scope === "master" || scope === "group") scopes.group = {};
          if (scope === "region") scopes.region = {};
          continue;
        }
        const opcode = token[2].toLowerCase();
        const end = tokens[position + 1]?.index ?? line.length;
        const value = line.slice(cursor, end).trim();
        cursor = end;
        if (!value) throw new Error(`SFZ opcode "${opcode}" has no value.`);
        if (scope === "control" && opcode === "default_path") defaultPath = normalizeSfzPath(value);
        else {
          if (!scopes[scope] || !(opcodes.has(opcode) || (effects && Object.hasOwn(regionEffects, opcode)))) {
            throw new Error(`Unsupported SFZ opcode "${opcode}".`);
          }
          if (opcode === "key") {
            scopes[scope].lokey = value;
            scopes[scope].hikey = value;
            scopes[scope].pitch_keycenter = value;
          } else scopes[scope][opcode] = value;
        }
      }
      if (line.slice(cursor).trim()) throw new Error("Unrecognized SFZ syntax.");
    } catch (error) {
      throw new Error(`Line ${index + 1}: ${(error as Error).message}`);
    }
  }
  finishRegion();
  if (!regions.length) throw new Error("No playable SFZ regions were found.");
  return regions;
}
