import { MAX_INSTRUMENT_ASSETS, MAX_INSTRUMENT_ZONES, type InstrumentZone } from "./multisampleDefinition";

/**
 * Reads the SF2.04 RIFF and Hydra structures as sample mappings for Studio.
 * The subset preserves authored selection, tuning, and attenuation for finite
 * mono PCM16 samples. Studio supplies its own voice and controller response.
 * Explicit SoundFont articulation outside this subset is rejected per preset.
 */

export type SoundFontErrorCode =
  | "invalid-file"
  | "unsupported-feature"
  | "resource-limit"
  | "preset-not-found";

export class SoundFontImportError extends Error {
  constructor(readonly code: SoundFontErrorCode, message: string) {
    super(message);
    this.name = "SoundFontImportError";
  }
}

export interface SoundFontPresetSummary {
  readonly name: string;
  readonly bank: number;
  readonly program: number;
}

export type SoundFontZone = Readonly<Pick<InstrumentZone,
  "sampleId" | "lowKey" | "highKey" | "lowVelocity" | "highVelocity" | "rootNote" | "tuneCents" | "gainDb"
>>;

export interface SoundFontPreset extends SoundFontPresetSummary {
  readonly zones: readonly SoundFontZone[];
}

export interface SoundFontSample {
  readonly id: string;
  readonly name: string;
  readonly sampleRate: number;
  readonly frames: number;
  readonly durationSec: number;
  readonly wav: Blob;
}

export interface SoundFontBank {
  readonly name: string;
  readonly presets: readonly SoundFontPresetSummary[];
  getPreset(bank: number, program: number): SoundFontPreset;
  getSample(sampleId: string): SoundFontSample;
}

interface Chunk { id: string; offset: number; size: number }
interface Table { offset: number; rows: number }
interface Level { kind: "preset" | "instrument"; bags: Table; generators: Table; reference: number }
interface KeyRange { low: number; high: number }

interface ZoneGenerators {
  reference?: number;
  keys?: KeyRange;
  velocities?: KeyRange;
  attenuation?: number;
  coarseTune?: number;
  fineTune?: number;
  scaleTuning?: number;
  rootNote?: number;
}

interface LocalZone extends ZoneGenerators { reference: number }

interface SampleHeader {
  name: string;
  start: number;
  end: number;
  sampleRate: number;
  rootNote: number;
  pitchCorrection: number;
}

const MAX_BANK_BYTES = 128 * 1024 * 1024;
const MAX_LIST_CHUNKS = 64;
const MAX_REGION_CANDIDATES = 8_192;
const ALL_MIDI: KeyRange = { low: 0, high: 127 };

const generator = {
  instrument: 41,
  keyRange: 43,
  velocityRange: 44,
  attenuation: 48,
  coarseTune: 51,
  fineTune: 52,
  sample: 53,
  sampleModes: 54,
  scaleTuning: 56,
  rootKey: 58,
} as const;

function fail(code: SoundFontErrorCode, message: string): never {
  throw new SoundFontImportError(code, message);
}

function fourCc(view: DataView, offset: number): string {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
}

function* readChunks(view: DataView, start: number, end: number): Generator<Chunk> {
  for (let position = start; position < end;) {
    if (end - position < 8) fail("invalid-file", "SoundFont chunk header is truncated.");
    const id = fourCc(view, position);
    const size = view.getUint32(position + 4, true);
    const offset = position + 8;
    const next = offset + size + (size % 2);
    if (next > end) fail("invalid-file", `SoundFont chunk ${id} exceeds its container.`);
    position = next;
    yield { id, size, offset };
  }
}

function uniqueChunks(chunks: Iterable<Chunk>): Map<string, Chunk> {
  const result = new Map<string, Chunk>();
  for (const chunk of chunks) {
    if (result.size >= MAX_LIST_CHUNKS) fail("resource-limit", "SoundFont contains too many chunks in one list.");
    if (result.has(chunk.id)) fail("invalid-file", `Duplicate SoundFont chunk ${chunk.id}.`);
    result.set(chunk.id, chunk);
  }
  return result;
}

function requireChunk(chunks: Map<string, Chunk>, id: string): Chunk {
  return chunks.get(id) ?? fail("invalid-file", `SoundFont is missing ${id}.`);
}

function readList(view: DataView, list: Chunk): Map<string, Chunk> {
  return uniqueChunks(readChunks(view, list.offset + 4, list.offset + list.size));
}

function readTable(chunks: Map<string, Chunk>, id: string, stride: number, minRows: number): Table {
  const chunk = requireChunk(chunks, id);
  const rows = chunk.size / stride;
  // Hydra's bag, generator, modulator, sample and instrument indices are words.
  if (!Number.isInteger(rows) || rows < minRows || rows > 65_536) {
    fail("invalid-file", `SoundFont ${id} has an invalid record count.`);
  }
  return { offset: chunk.offset, rows };
}

function readText(view: DataView, offset: number, size: number, fallback: string): string {
  let name = "";
  for (let index = 0; index < size; index++) {
    const byte = view.getUint8(offset + index);
    if (byte === 0) break;
    if (byte >= 32 && byte !== 127) name += String.fromCharCode(byte);
  }
  return name.trim() || fallback;
}

function validateOwners(view: DataView, owners: Table, stride: number, bagOffset: number, bags: Table, name: string): void {
  const index = (row: number) => view.getUint16(owners.offset + row * stride + bagOffset, true);
  if (index(0) !== 0 || index(owners.rows - 1) !== bags.rows - 1) {
    fail("invalid-file", `SoundFont ${name} has invalid zone boundaries.`);
  }
  for (let row = 1; row < owners.rows; row++) {
    if (index(row - 1) >= index(row)) fail("invalid-file", `SoundFont ${name} has unsorted or empty zones.`);
  }
}

function validateBags(view: DataView, level: Level, mods: Table): void {
  const { bags, generators, kind } = level;
  let previousGen = 0;
  let previousMod = 0;
  for (let row = 0; row < bags.rows; row++) {
    const offset = bags.offset + row * 4;
    const gen = view.getUint16(offset, true);
    const mod = view.getUint16(offset + 2, true);
    if ((row === 0 && (gen !== 0 || mod !== 0)) || gen < previousGen || mod < previousMod) {
      fail("invalid-file", `SoundFont ${kind} zone indices are invalid.`);
    }
    previousGen = gen;
    previousMod = mod;
  }
  if (previousGen !== generators.rows - 1 || previousMod !== mods.rows - 1) {
    fail("invalid-file", `SoundFont ${kind} zone indices exceed or omit table records.`);
  }
}

function readRange(view: DataView, offset: number, label: string): KeyRange {
  const low = view.getUint8(offset);
  const high = view.getUint8(offset + 1);
  if (low > high || high > 127) fail("invalid-file", `${label} contains an invalid MIDI range.`);
  return { low, high };
}

function readZone(view: DataView, level: Level, bag: number, label: string): ZoneGenerators {
  const offset = level.bags.offset + bag * 4;
  const first = view.getUint16(offset, true);
  const end = view.getUint16(offset + 4, true);
  if (view.getUint16(offset + 2, true) !== view.getUint16(offset + 6, true)) {
    fail("unsupported-feature", `${label} uses SoundFont modulators.`);
  }
  if (first === end) fail("invalid-file", `${label} has an empty generator list.`);

  const values: ZoneGenerators = {};
  const seen = new Set<number>();
  for (let row = first; row < end; row++) {
    const record = level.generators.offset + row * 4;
    const op = view.getUint16(record, true);
    const amount = view.getInt16(record + 2, true);
    if (seen.has(op)) fail("invalid-file", `${label} repeats SoundFont generator ${op}.`);
    seen.add(op);
    switch (op) {
      case generator.instrument:
      case generator.sample:
        if (op !== level.reference || row !== end - 1) {
          fail("invalid-file", `${label} has a misplaced SoundFont reference.`);
        }
        values.reference = view.getUint16(record + 2, true);
        break;
      case generator.keyRange:
        if (row !== first) fail("invalid-file", `${label} has a misplaced key range.`);
        values.keys = readRange(view, record + 2, label);
        break;
      case generator.velocityRange:
        if (row !== first && (row !== first + 1 || !values.keys)) {
          fail("invalid-file", `${label} has a misplaced velocity range.`);
        }
        values.velocities = readRange(view, record + 2, label);
        break;
      case generator.attenuation:
        if (Math.abs(amount) > 1_440 || (level.kind === "instrument" && amount < 0)) {
          fail("invalid-file", `${label} has invalid attenuation.`);
        }
        values.attenuation = amount;
        break;
      case generator.coarseTune:
        if (Math.abs(amount) > 120) fail("invalid-file", `${label} has an invalid coarse tune.`);
        values.coarseTune = amount;
        break;
      case generator.fineTune:
        if (Math.abs(amount) > 99) fail("invalid-file", `${label} has an invalid fine tune.`);
        values.fineTune = amount;
        break;
      case generator.scaleTuning:
        if (Math.abs(amount) > 1_200 || (level.kind === "instrument" && amount < 0)) {
          fail("invalid-file", `${label} has invalid scale tuning.`);
        }
        values.scaleTuning = amount;
        break;
      case generator.rootKey:
        if (level.kind !== "instrument" || amount < -1 || amount > 127) {
          fail("invalid-file", `${label} has an invalid root-key override.`);
        }
        values.rootNote = amount;
        break;
      case generator.sampleModes:
        if (level.kind !== "instrument") fail("invalid-file", `${label} sets sample mode at preset level.`);
        if (amount !== 0) fail("unsupported-feature", `${label} requires loop or nonstandard sample playback.`);
        break;
      default:
        fail("unsupported-feature", `${label} uses unsupported SoundFont generator ${op}.`);
    }
  }
  return values;
}

function readZones(view: DataView, level: Level, start: number, end: number, label: string): LocalZone[] {
  let global: ZoneGenerators | undefined;
  const zones: LocalZone[] = [];
  for (let bag = start; bag < end; bag++) {
    const zone = readZone(view, level, bag, label);
    if (zone.reference === undefined) {
      if (bag !== start || end - start < 2) fail("invalid-file", `${label} has a zone without a reference.`);
      global = zone;
    } else {
      zones.push({ ...global, ...zone, reference: zone.reference });
    }
  }
  return zones;
}

function readSampleHeader(view: DataView, headers: Table, sampleBytes: Chunk, index: number): SampleHeader {
  if (index >= headers.rows - 1) fail("invalid-file", `SoundFont sample ${index} is missing.`);
  const offset = headers.offset + index * 46;
  const name = readText(view, offset, 20, `Sample ${index + 1}`);
  const sampleType = view.getUint16(offset + 44, true);
  if (sampleType !== 1) {
    fail("unsupported-feature", `SoundFont sample ${name} is not a mono PCM sample (type ${sampleType}).`);
  }
  const start = view.getUint32(offset + 20, true);
  const end = view.getUint32(offset + 24, true);
  const sampleRate = view.getUint32(offset + 36, true);
  const originalPitch = view.getUint8(offset + 40);
  if (start >= end || end * 2 > sampleBytes.size) fail("invalid-file", `SoundFont sample ${name} is outside its PCM data.`);
  if (sampleRate === 0 || (originalPitch > 127 && originalPitch !== 255)) {
    fail("invalid-file", `SoundFont sample ${name} has invalid pitch or rate metadata.`);
  }
  if (sampleRate < 400 || sampleRate > 192_000) fail("unsupported-feature", `SoundFont sample ${name} has an unsupported rate.`);
  return { name, start, end, sampleRate, rootNote: originalPitch === 255 ? 60 : originalPitch, pitchCorrection: view.getInt8(offset + 41) };
}

function intersect(left = ALL_MIDI, right = ALL_MIDI): KeyRange {
  return { low: Math.max(left.low, right.low), high: Math.min(left.high, right.high) };
}

function wavHeader(sampleRate: number, byteLength: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44);
  const header = new DataView(bytes.buffer);
  for (const [offset, id] of [[0, "RIFF"], [8, "WAVE"], [12, "fmt "], [36, "data"]] as const) {
    for (let i = 0; i < 4; i++) bytes[offset + i] = id.charCodeAt(i);
  }
  header.setUint32(4, 36 + byteLength, true);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  header.setUint32(40, byteLength, true);
  return bytes;
}

/** Parses bank metadata without copying PCM. Keep the source immutable while using the returned bank. */
export function parseSoundFont(source: ArrayBuffer): SoundFontBank {
  if (source.byteLength > MAX_BANK_BYTES) fail("resource-limit", "SoundFont exceeds the 128 MiB browser import budget.");
  const view = new DataView(source);
  if (view.byteLength < 12 || fourCc(view, 0) !== "RIFF" || fourCc(view, 8) !== "sfbk") {
    fail("invalid-file", "Expected a little-endian RIFF SoundFont bank.");
  }
  if (view.getUint32(4, true) + 8 !== view.byteLength) fail("invalid-file", "SoundFont RIFF size does not match the file.");

  const lists = new Map<string, Chunk>();
  for (const chunk of readChunks(view, 12, view.byteLength)) {
    if (chunk.id !== "LIST" || chunk.size < 4) fail("invalid-file", "SoundFont has an invalid top-level list.");
    const id = fourCc(view, chunk.offset);
    if (id !== "INFO" && id !== "sdta" && id !== "pdta") fail("unsupported-feature", `SoundFont contains an unsupported ${id} list.`);
    if (lists.has(id)) fail("invalid-file", `Duplicate SoundFont list ${id}.`);
    lists.set(id, { ...chunk, id });
  }
  const info = readList(view, requireChunk(lists, "INFO"));
  const version = requireChunk(info, "ifil");
  if (version.size !== 4) fail("invalid-file", "SoundFont version record has an invalid size.");
  const major = view.getUint16(version.offset, true);
  const minor = view.getUint16(version.offset + 2, true);
  if (major !== 2 || minor > 4) fail("unsupported-feature", `SoundFont version ${major}.${minor} is unsupported.`);
  const title = requireChunk(info, "INAM");
  const name = readText(view, title.offset, Math.min(title.size, 256), "SoundFont");
  const sampleData = readList(view, requireChunk(lists, "sdta"));
  if (sampleData.has("sm24")) fail("unsupported-feature", "24-bit SoundFont sample data is unsupported.");
  const samples = requireChunk(sampleData, "smpl");
  if (sampleData.size !== 1) fail("unsupported-feature", "SoundFont contains additional sample data tables.");
  if (samples.size === 0 || samples.size % 2 !== 0) fail("invalid-file", "SoundFont PCM data is empty or misaligned.");

  const hydra = readList(view, requireChunk(lists, "pdta"));
  const presetHeaders = readTable(hydra, "phdr", 38, 2);
  const instrumentHeaders = readTable(hydra, "inst", 22, 2);
  const sampleHeaders = readTable(hydra, "shdr", 46, 2);
  const presetLevel: Level = {
    kind: "preset", bags: readTable(hydra, "pbag", 4, 2), generators: readTable(hydra, "pgen", 4, 2), reference: generator.instrument,
  };
  const instrumentLevel: Level = {
    kind: "instrument", bags: readTable(hydra, "ibag", 4, 2), generators: readTable(hydra, "igen", 4, 2), reference: generator.sample,
  };
  if (hydra.size !== 9) fail("unsupported-feature", "SoundFont contains additional articulation tables.");
  validateOwners(view, presetHeaders, 38, 24, presetLevel.bags, "preset headers");
  validateOwners(view, instrumentHeaders, 22, 20, instrumentLevel.bags, "instrument headers");
  validateBags(view, presetLevel, readTable(hydra, "pmod", 10, 1));
  validateBags(view, instrumentLevel, readTable(hydra, "imod", 10, 1));

  const presets: SoundFontPresetSummary[] = [];
  const presetIndices = new Map<number, number>();
  for (let index = 0; index < presetHeaders.rows - 1; index++) {
    const offset = presetHeaders.offset + index * 38;
    const program = view.getUint16(offset + 20, true);
    const bank = view.getUint16(offset + 22, true);
    if (program > 127 || bank > 128) fail("invalid-file", "SoundFont contains an invalid bank or program number.");
    const key = bank * 128 + program;
    if (presetIndices.has(key)) fail("invalid-file", `SoundFont repeats bank ${bank}, program ${program}.`);
    presetIndices.set(key, index);
    presets.push(Object.freeze({ name: readText(view, offset, 20, `Program ${program + 1}`), bank, program }));
  }

  return {
    name,
    presets: Object.freeze(presets),
    getPreset(bank, program) {
      const keyValid = Number.isInteger(bank) && bank >= 0 && bank <= 128 && Number.isInteger(program) && program >= 0 && program <= 127;
      const index = keyValid ? presetIndices.get(bank * 128 + program) : undefined;
      if (index === undefined) fail("preset-not-found", `SoundFont bank ${bank}, program ${program} is missing.`);
      const preset = presets[index];
      const offset = presetHeaders.offset + index * 38;
      const firstPresetBag = view.getUint16(offset + 24, true);
      const nextPresetBag = view.getUint16(offset + 38 + 24, true);
      const presetZones = readZones(view, presetLevel, firstPresetBag, nextPresetBag, `Preset ${preset.name}`);
      const zones: SoundFontZone[] = [];
      const instruments = new Map<number, LocalZone[]>();
      const sampleCache = new Map<number, SampleHeader>();
      let regionCandidates = 0;
      for (const presetZone of presetZones) {
        const instrument = presetZone.reference;
        if (instrument >= instrumentHeaders.rows - 1) fail("invalid-file", `Preset ${preset.name} refers to a missing instrument.`);
        let instrumentZones = instruments.get(instrument);
        if (!instrumentZones) {
          const header = instrumentHeaders.offset + instrument * 22;
          const instrumentName = readText(view, header, 20, `Instrument ${instrument + 1}`);
          const firstInstrumentBag = view.getUint16(header + 20, true);
          const nextInstrumentBag = view.getUint16(header + 22 + 20, true);
          instrumentZones = readZones(view, instrumentLevel, firstInstrumentBag, nextInstrumentBag, `Instrument ${instrumentName}`);
          instruments.set(instrument, instrumentZones);
        }
        regionCandidates += instrumentZones.length;
        if (regionCandidates > MAX_REGION_CANDIDATES) fail("resource-limit", `Preset ${preset.name} exceeds the browser region expansion budget.`);
        for (const instrumentZone of instrumentZones) {
          const sampleIndex = instrumentZone.reference;
          if (sampleIndex >= sampleHeaders.rows - 1) fail("invalid-file", `SoundFont sample ${sampleIndex} is missing.`);
          const keys = intersect(presetZone.keys, instrumentZone.keys);
          const velocities = intersect(presetZone.velocities, instrumentZone.velocities);
          // MIDI treats Note On with a velocity of zero as Note Off.
          const lowVelocity = Math.max(1, velocities.low);
          if (keys.low > keys.high || lowVelocity > velocities.high) continue;
          if (zones.length >= MAX_INSTRUMENT_ZONES) fail("resource-limit", `Preset ${preset.name} exceeds Studio's ${MAX_INSTRUMENT_ZONES}-zone budget.`);
          if ((instrumentZone.scaleTuning ?? 100) + (presetZone.scaleTuning ?? 0) !== 100) {
            fail("unsupported-feature", `Preset ${preset.name} uses nonstandard scale tuning.`);
          }
          const attenuation = (presetZone.attenuation ?? 0) + (instrumentZone.attenuation ?? 0);
          if (attenuation < 0 || attenuation > 1_440) fail("unsupported-feature", `Preset ${preset.name} has attenuation outside the supported range.`);
          let sample = sampleCache.get(sampleIndex);
          if (!sample) {
            if (sampleCache.size >= MAX_INSTRUMENT_ASSETS) fail("resource-limit", `Preset ${preset.name} exceeds Studio's ${MAX_INSTRUMENT_ASSETS}-sample budget.`);
            sample = readSampleHeader(view, sampleHeaders, samples, sampleIndex);
            sampleCache.set(sampleIndex, sample);
          }
          const rootOverride = instrumentZone.rootNote ?? -1;
          const tuneCents = sample.pitchCorrection
            + 100 * ((presetZone.coarseTune ?? 0) + (instrumentZone.coarseTune ?? 0))
            + (presetZone.fineTune ?? 0) + (instrumentZone.fineTune ?? 0);
          if (Math.abs(tuneCents) > 2_400) fail("unsupported-feature", `Preset ${preset.name} has tuning beyond Studio's two-octave adjustment range.`);
          zones.push({
            sampleId: `sf2:${sampleIndex}`,
            lowKey: keys.low,
            highKey: keys.high,
            lowVelocity,
            highVelocity: velocities.high,
            rootNote: rootOverride >= 0 ? rootOverride : sample.rootNote,
            ...(tuneCents !== 0 ? { tuneCents } : {}),
            ...(attenuation !== 0 ? { gainDb: -attenuation / 10 } : {}),
          });
        }
      }
      if (zones.length === 0) fail("invalid-file", `Preset ${preset.name} has no playable key and velocity ranges.`);
      return { ...preset, zones };
    },
    getSample(sampleId) {
      const match = /^sf2:(0|[1-9][0-9]{0,4})$/.exec(sampleId);
      if (!match) fail("invalid-file", "SoundFont sample identifier is invalid.");
      const sample = readSampleHeader(view, sampleHeaders, samples, Number(match[1]));
      const frames = sample.end - sample.start;
      const pcm = new Uint8Array(source, samples.offset + sample.start * 2, frames * 2);
      return {
        id: sampleId, name: sample.name, sampleRate: sample.sampleRate, frames,
        durationSec: frames / sample.sampleRate,
        wav: new Blob([wavHeader(sample.sampleRate, pcm.byteLength), pcm], { type: "audio/wav" }),
      };
    },
  };
}
