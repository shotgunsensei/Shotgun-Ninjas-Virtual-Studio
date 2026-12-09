import assert from "node:assert/strict";

type Gen = readonly [operator: number, amount: number];
type Zone = { generators: readonly Gen[]; modulator?: boolean };
type Preset = { name: string; bank: number; program: number; zones: readonly Zone[] };
type Instrument = { name: string; zones: readonly Zone[] };
type Sample = { name: string; pcm: readonly number[]; root: number; correction?: number; type?: number; rate?: number };
type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
export const keys = (low: number, high: number): Gen => [43, low + high * 256];
export const velocity = (low: number, high: number): Gen => [44, low + high * 256];
export const zone = (...generators: Gen[]): Zone => ({ generators });

function concat(...parts: Bytes[]): Bytes {
  const output = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function records(count: number, stride: number, write: (index: number, view: DataView, offset: number) => void): Bytes {
  const bytes = new Uint8Array(count * stride);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < count; index++) write(index, view, index * stride);
  return bytes;
}

function text(view: DataView, offset: number, value: string) {
  const bytes = encoder.encode(value);
  assert.ok(bytes.length <= 20);
  new Uint8Array(view.buffer, view.byteOffset + offset, bytes.length).set(bytes);
}

function chunk(id: string, payload: Bytes): Bytes {
  const header = new Uint8Array(8);
  header.set(encoder.encode(id));
  new DataView(header.buffer).setUint32(4, payload.length, true);
  return concat(header, payload, new Uint8Array(payload.length % 2));
}

function list(id: string, ...parts: Bytes[]): Bytes {
  return chunk("LIST", concat(encoder.encode(id), ...parts));
}

function zoneTables(owners: readonly { zones: readonly Zone[] }[], prefix: "p" | "i") {
  const zones = owners.flatMap((owner) => owner.zones);
  const generators = zones.flatMap((item) => item.generators);
  const modulators = zones.filter((item) => item.modulator).length;
  const ownerBags = [0];
  for (const owner of owners) ownerBags.push(ownerBags.at(-1)! + owner.zones.length);
  let generatorIndex = 0;
  let modulatorIndex = 0;
  const bags = records(zones.length + 1, 4, (index, view, offset) => {
    view.setUint16(offset, generatorIndex, true);
    view.setUint16(offset + 2, modulatorIndex, true);
    if (index < zones.length) {
      generatorIndex += zones[index].generators.length;
      if (zones[index].modulator) modulatorIndex++;
    }
  });
  return {
    ownerBags,
    chunks: [
      chunk(`${prefix}bag`, bags),
      chunk(`${prefix}mod`, records(modulators + 1, 10, (index, view, offset) => {
        if (index < modulators) {
          view.setUint16(offset, 2, true);
          view.setUint16(offset + 2, 48, true);
          view.setInt16(offset + 4, 50, true);
        }
      })),
      chunk(`${prefix}gen`, records(generators.length + 1, 4, (index, view, offset) => {
        if (index === generators.length) return;
        const [operator, amount] = generators[index];
        view.setUint16(offset, operator, true);
        view.setInt16(offset + 2, amount, true);
      })),
    ],
  };
}

// Generated in test, with original deterministic waveforms and independent
// sample guard frames. No external instrument asset is bundled.
export const samplePcm = Array.from({ length: 96 }, (_, index) => Math.round(Math.sin(index * Math.PI / 11) * 15_000));
export const defaultSamples: readonly Sample[] = [
  { name: "Soft test carrier", pcm: samplePcm, root: 69, correction: -7 },
  { name: "Hard test carrier", pcm: samplePcm.map((value) => -value), root: 65, correction: 5, rate: 32_000 },
  { name: "Untuned test hit", pcm: samplePcm.slice(0, 70), root: 255 },
];

const defaultPresets: readonly Preset[] = [
  { name: "Layer Test", bank: 0, program: 12, zones: [
    zone(keys(32, 72), [51, 1], [48, 25]),
    zone(keys(45, 75), velocity(1, 100), [52, -8], [41, 0]),
  ] },
  { name: "Percussion Test", bank: 128, program: 0, zones: [zone([41, 1])] },
];

export const defaultInstruments: readonly Instrument[] = [
  { name: "Layered test", zones: [
    zone(keys(36, 84), [52, 3], [48, 15]),
    zone(keys(60, 90), velocity(1, 64), [51, -1], [58, 57], [53, 0]),
    zone(keys(50, 66), velocity(65, 127), [52, 10], [54, 0], [53, 1]),
    zone(keys(20, 30), [53, 0]),
  ] },
  { name: "Unpitched test", zones: [zone([53, 2])] },
];

export function makeBank({
  presets = defaultPresets,
  instruments = defaultInstruments,
  samples = defaultSamples,
  version = [2, 4],
  sm24 = false,
}: {
  presets?: readonly Preset[];
  instruments?: readonly Instrument[];
  samples?: readonly Sample[];
  version?: readonly [number, number];
  sm24?: boolean;
} = {}): ArrayBuffer {
  const p = zoneTables(presets, "p");
  const i = zoneTables(instruments, "i");
  const info = list("INFO",
    chunk("ifil", records(1, 4, (_, view) => {
      view.setUint16(0, version[0], true);
      view.setUint16(2, version[1], true);
    })),
    chunk("isng", encoder.encode("EMU8000\0")),
    chunk("INAM", encoder.encode("Test\0")),
  );
  const samplePositions: number[] = [];
  const pcm = samples.flatMap((sample) => [...sample.pcm, ...Array<number>(46).fill(0)]);
  let next = 0;
  for (const sample of samples) {
    samplePositions.push(next);
    next += sample.pcm.length + 46;
  }
  const sampleData = list("sdta",
    chunk("smpl", records(pcm.length, 2, (index, view, offset) => view.setInt16(offset, pcm[index], true))),
    ...(sm24 ? [chunk("sm24", new Uint8Array(pcm.length))] : []),
  );
  const presetHeaders = chunk("phdr", records(presets.length + 1, 38, (index, view, offset) => {
    const preset = presets[index];
    text(view, offset, preset?.name ?? "EOP");
    view.setUint16(offset + 20, preset?.program ?? 0, true);
    view.setUint16(offset + 22, preset?.bank ?? 0, true);
    view.setUint16(offset + 24, p.ownerBags[index], true);
  }));
  const instrumentHeaders = chunk("inst", records(instruments.length + 1, 22, (index, view, offset) => {
    text(view, offset, instruments[index]?.name ?? "EOI");
    view.setUint16(offset + 20, i.ownerBags[index], true);
  }));
  const sampleHeaders = chunk("shdr", records(samples.length + 1, 46, (index, view, offset) => {
    const sample = samples[index];
    text(view, offset, sample?.name ?? "EOS");
    if (!sample) return;
    const start = samplePositions[index];
    view.setUint32(offset + 20, start, true);
    view.setUint32(offset + 24, start + sample.pcm.length, true);
    view.setUint32(offset + 28, start + 8, true);
    view.setUint32(offset + 32, start + sample.pcm.length - 8, true);
    view.setUint32(offset + 36, sample.rate ?? 44_100, true);
    view.setUint8(offset + 40, sample.root);
    view.setInt8(offset + 41, sample.correction ?? 0);
    view.setUint16(offset + 44, sample.type ?? 1, true);
  }));
  const presetData = list("pdta", presetHeaders, ...p.chunks, instrumentHeaders, ...i.chunks, sampleHeaders);
  return chunk("RIFF", concat(encoder.encode("sfbk"), info, sampleData, presetData)).buffer;
}
