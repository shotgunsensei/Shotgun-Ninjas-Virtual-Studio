import type { CabinetResponse, MixerBus } from "../../types";
import { inspectInstrumentWave } from "./instrumentWave";

const MAX_SOURCE_BYTES = 96 * 1024;
const MAX_FRAMES = 8192;
const MAX_SECONDS = 0.1;
const MAX_PACKED = Math.ceil(MAX_FRAMES * 2 * 4 / 3) * 4;

// Cache only immutable, validated responses. No session-wide cache holds on to
// removed files or disposed audio contexts.
type ResponseData = { channels: Float32Array[]; path: string };
const sources = new WeakMap<CabinetResponse, ResponseData>();

function checkShape(rate: number, channels: number, frames: number) {
  if (!Number.isInteger(rate) || rate < 8000 || rate > 192000 || ![1, 2].includes(channels) ||
      !Number.isInteger(frames) || frames < 1 || frames > MAX_FRAMES || frames / rate > MAX_SECONDS) {
    throw Error("Choose a mono or stereo cabinet WAV up to 100 ms and 8,192 frames.");
  }
}

function overview(channels: Float32Array[]) {
  const stride = Math.max(1, Math.ceil(channels[0].length / 120));
  let peak = 0;
  const bins: number[] = [];
  for (let i = 0; i < channels[0].length; i += stride) {
    let value = 0;
    for (const samples of channels) {
      for (let j = i; j < Math.min(samples.length, i + stride); j++) value = Math.max(value, Math.abs(samples[j]));
    }
    peak = Math.max(peak, value);
    bins.push(value);
  }
  if (peak < 1e-8) throw Error("The cabinet response is silent.");
  return bins.map((value, index) => {
    const x = Math.round(index * 119 / Math.max(1, bins.length - 1));
    const h = Math.round(14 * Math.sqrt(value / peak));
    return "M" + x + " " + (15 - h) + "V" + (15 + h);
  }).join("");
}

export function validateCabinetResponse(value: unknown): CabinetResponse {
  if (!value || typeof value !== "object") throw Error("Missing cabinet response.");
  if (sources.has(value as CabinetResponse)) return value as CabinetResponse;
  const { name, sampleRate, channels, samples } = value as CabinetResponse;
  if (typeof name !== "string" || !name.trim() || name.length > 96 || /[\u0000-\u001f/\\]/.test(name) ||
      typeof samples !== "string" || !samples || samples.length > MAX_PACKED) throw Error("Invalid cabinet response.");
  let raw: string;
  try { raw = atob(samples); }
  catch { throw Error("Invalid cabinet PCM encoding."); }
  if (btoa(raw) !== samples) throw Error("Invalid cabinet PCM encoding.");
  const frames = raw.length / (channels * 4);
  checkShape(sampleRate, channels, frames);
  const data = new DataView(Uint8Array.from(raw, byte => byte.charCodeAt(0)).buffer);
  const decoded = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const sample = data.getFloat32((i * channels + c) * 4, true);
      if (!Number.isFinite(sample) || Math.abs(sample) > 1) throw Error("Cabinet samples must be finite and within ±1.");
      decoded[c][i] = sample;
    }
  }
  const result = Object.freeze({ name, sampleRate, channels, samples });
  sources.set(result, { channels: decoded, path: overview(decoded) });
  return result;
}

/** Inspect before allocating. Keep exact PCM16/24 and float32 values, never
 * upload the file or copy its optional RIFF chunks into a project. */
export async function readCabinetResponse(file: File): Promise<CabinetResponse> {
  if (!file.size || file.size > MAX_SOURCE_BYTES) throw Error("Choose a cabinet WAV no larger than 96 KiB.");
  const name = file.name.replace(/[\u0000-\u001f/\\]/g, "").trim().slice(0, 96) || "Cabinet.wav";
  const { sampleRate, channels, frames, codec, bits, dataOffset } = await inspectInstrumentWave(file, name);
  checkShape(sampleRate, channels, frames);
  if (!(codec === 1 && (bits === 16 || bits === 24)) && !(codec === 3 && bits === 32)) {
    throw Error("Choose a 16-bit or 24-bit PCM or 32-bit float WAV.");
  }
  const count = channels * frames;
  const input = new DataView(await file.slice(dataOffset, dataOffset + count * bits / 8).arrayBuffer());
  const output = new DataView(new ArrayBuffer(count * 4));
  for (let i = 0; i < count; i++) {
    const pos = i * bits / 8;
    const sample = bits === 16 ? input.getInt16(pos, true) / 32768
      : bits === 24 ? ((input.getInt8(pos + 2) << 16) | input.getUint16(pos, true)) / 8388608
      : input.getFloat32(pos, true);
    output.setFloat32(i * 4, sample, true);
  }
  const bytes = new Uint8Array(output.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 4096) binary += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return validateCabinetResponse({ name, sampleRate, channels, samples: btoa(binary) });
}

export function cabinetSummary(response: CabinetResponse) {
  const data = sources.get(validateCabinetResponse(response))!;
  return { path: data.path, ms: data.channels[0].length * 1000 / response.sampleRate };
}

function sinc(x: number) {
  return Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
}

// Distribute each tap onto the target timeline with an eight-lobe windowed
// sinc. Normalize tap weights at both ends to preserve DC and onset timing.
function writeTaps(source: Float32Array, dest: Float32Array, ratio: number) {
  if (ratio === 1) { dest.set(source); return; }
  const width = Math.max(1, ratio);
  const weights = new Float64Array(Math.ceil(16 * width) + 1);
  for (let i = 0; i < source.length; i++) {
    if (!source[i]) continue;
    const t = i * ratio;
    const start = Math.max(0, Math.ceil(t - 8 * width));
    const end = Math.min(dest.length - 1, Math.floor(t + 8 * width));
    let sum = 0;
    for (let n = start; n <= end; n++) {
      const x = (n - t) / width;
      weights[n - start] = sinc(x) * sinc(x / 8);
      sum += weights[n - start];
    }
    if (Math.abs(sum) > 1e-6) {
      const weight = source[i] / sum;
      for (let n = start; n <= end; n++) dest[n] += weight * weights[n - start];
    } else {
      dest[Math.min(dest.length - 1, Math.round(t))] += source[i];
    }
  }
}

export function createCabinet(context: BaseAudioContext, impulse: CabinetResponse) {
  const source = sources.get(validateCabinetResponse(impulse))!.channels;
  const ratio = context.sampleRate / impulse.sampleRate;
  const frames = Math.max(1, Math.ceil(source[0].length * ratio));
  const buffer = context.createBuffer(source.length, frames, context.sampleRate);
  let bound = 0;
  for (let c = 0; c < source.length; c++) {
    const dest = buffer.getChannelData(c);
    writeTaps(source[c], dest, ratio);
    let sum = 0;
    for (const value of dest) sum += Math.abs(value);
    bound = Math.max(bound, sum);
  }
  // Limit worst-case gain for dense or malicious files. Preserve the stereo
  // ratio and never boost quiet responses. The serialized taps stay untouched.
  if (bound > 2) for (let c = 0; c < source.length; c++) {
    const dest = buffer.getChannelData(c);
    for (let i = 0; i < dest.length; i++) dest[i] *= 2 / bound;
  }
  const node = context.createConvolver();
  node.normalize = false;
  node.buffer = buffer;
  return node;
}


/** Keep an empty slot and automation when the caller asks for no media. */
export function withoutCabinetAudio(buses: MixerBus[]) {
  return buses.map(bus => !bus.inserts?.some(i => i.kind === "cabinet") ? bus : ({
    ...bus, inserts: bus.inserts.map(i => i.kind === "cabinet" ? { ...i, response: null } : i),
  }));
}

export function missingCabinets(buses?: MixerBus[]) {
  return buses?.flatMap(bus => bus.inserts?.flatMap((i, index) =>
    i.kind === "cabinet" && !i.response ? [bus.name + " · cabinet " + (index + 1)] : []) ?? []) ?? [];
}

// Reserve space for the response plus a render-rate buffer and convolution
// partitions. Also charge empty slots to bound pathological imports.
export const CABINET_BUDGET = 8 * 1024 * 1024;
export function cabinetCost(response: unknown) {
  const data = (response as CabinetResponse | null)?.samples;
  return 65536 + (typeof data === "string" ? 4 * data.length : 0);
}

export function cabinetsFit(buses: MixerBus[]) {
  let bytes = 0;
  for (const bus of buses) for (const insert of bus.inserts ?? []) {
    if (insert.kind === "cabinet") bytes += cabinetCost(insert.response);
    if (bytes > CABINET_BUDGET) return false;
  }
  return true;
}
