import {
  MAX_INSTRUMENT_ASSETS,
  MAX_INSTRUMENT_PCM_BYTES,
  type InstrumentZone,
} from "./multisampleDefinition";
import { MAX_SFZ_BYTES, normalizeSfzPath, parseSfz } from "./sfz";
import type { SoundFontBank } from "./soundFont";
import { buildInstrumentImport, MAX_INSTRUMENT_IMPORT_BYTES, type ImportAsset, type InstrumentImport } from "./instrumentImportData";
import { inspectInstrumentWave, instrumentPcmBytes, type InstrumentWaveInfo } from "./instrumentWave";

export async function importSfz(file: File, folder: readonly File[], signal?: AbortSignal): Promise<InstrumentImport> {
  return readSfz(file, folder, signal);
}

export async function prepareSfizz(file: File, folder: readonly File[]) {
  const effects: string[] = [];
  const source = await readSfz(file, folder, undefined, effects);
  return { source, effects };
}

async function readSfz(file: File, folder: readonly File[], signal?: AbortSignal, effects?: string[]): Promise<InstrumentImport> {
  if (file.size > MAX_SFZ_BYTES) throw new Error("SFZ definitions must fit within 512 KiB.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  const regions = parseSfz(text, effects);
  const paths = [...new Set(regions.map((region) => region.sampleId))];
  if (paths.length > MAX_INSTRUMENT_ASSETS) throw new Error("The SFZ references more than 128 sample files.");
  const files = new Map<string, File>();
  for (const sample of folder) {
    const relative = sample.webkitRelativePath;
    const key = (relative ? relative.slice(relative.indexOf("/") + 1) : sample.name).replaceAll("\\", "/").toLowerCase();
    if (files.has(key)) throw new Error(`More than one file matches "${key}".`);
    files.set(key, sample);
  }
  let mediaBytes = 0;
  let estimatedPcm = 0;
  const waveInfo = new Map<string, InstrumentWaveInfo>();
  const assets: ImportAsset[] = [];
  for (const path of paths) {
    signal?.throwIfAborted();
    const sample = files.get(normalizeSfzPath(path).toLowerCase());
    if (!sample) throw new Error(`Missing SFZ sample "${path}". Choose the folder containing the SFZ and its samples.`);
    mediaBytes += sample.size;
    if (mediaBytes > MAX_INSTRUMENT_IMPORT_BYTES) throw new Error("SFZ media exceeds the 48 MiB import budget.");
    const info = await inspectInstrumentWave(sample, path);
    estimatedPcm += instrumentPcmBytes(info, Math.max(48_000, info.sampleRate));
    if (estimatedPcm > MAX_INSTRUMENT_PCM_BYTES) throw new Error("SFZ exceeds the 96 MiB decoded PCM budget.");
    waveInfo.set(path, info);
    assets.push({
      id: path, name: path, blob: sample.slice(0, sample.size, "audio/wav"),
      durationSec: info.frames / info.sampleRate,
    });
  }
  const keyswitch = regions.find((region) => region.keySwitchRange)?.keySwitchRange;
  const zones = regions.map(({ loopFrames, implicitLoopMode, keySwitchRange, ...zone }): InstrumentZone => {
    if (keySwitchRange && (keySwitchRange.low !== keyswitch?.low || keySwitchRange.high !== keyswitch.high ||
        keySwitchRange.initial !== keyswitch.initial)) {
      throw new Error("SFZ imports support one shared key switch range and initial articulation.");
    }
    const info = waveInfo.get(zone.sampleId)!;
    if (implicitLoopMode && info.embeddedLoop) {
      throw new Error(`"${zone.sampleId}" contains a WAV loop. Specify loop_mode and loop frames to import it.`);
    }
    if (!loopFrames) return zone;
    if (loopFrames.last >= info.frames) throw new Error(`SFZ loop_end is outside "${zone.sampleId}".`);
    return { ...zone, loop: { start: loopFrames.start / info.sampleRate, end: (loopFrames.last + 1) / info.sampleRate } };
  });
  signal?.throwIfAborted();
  return buildInstrumentImport("sfz", file.name.replace(/\.sfz$/i, ""), zones, assets, keyswitch);
}

type SoundFontPreset = SoundFontBank["presets"][number];

export async function listSoundFontPresets(file: File, signal?: AbortSignal): Promise<SoundFontPreset[]> {
  return soundFontRequest(file, undefined, signal) as Promise<SoundFontPreset[]>;
}

export async function importSoundFont(file: File, selection: SoundFontPreset, signal?: AbortSignal): Promise<InstrumentImport> {
  return soundFontRequest(file, selection, signal) as Promise<InstrumentImport>;
}

async function soundFontRequest(
  file: File,
  selection?: SoundFontPreset,
  signal?: AbortSignal,
): Promise<SoundFontPreset[] | InstrumentImport> {
  if (file.size > MAX_INSTRUMENT_IMPORT_BYTES) throw new Error("SoundFont files must fit within 48 MiB.");
  signal?.throwIfAborted();
  async function readLocally() {
    if (file.size > 4 * 1024 * 1024) throw new Error("This browser requires Web Workers to import SoundFonts over 4 MiB.");
    const { readSoundFont } = await import("./soundFontImport");
    const result = await readSoundFont(file, selection);
    signal?.throwIfAborted();
    return result;
  }
  if (typeof Worker === "undefined") return readLocally();
  let worker: Worker;
  try {
    worker = new Worker(new URL("../../workers/soundFontImportWorker.ts", import.meta.url), { type: "module" });
  } catch {
    return readLocally();
  }
  try {
    return await new Promise<SoundFontPreset[] | InstrumentImport>((resolve, reject) => {
      const abort = () => { complete(); reject(signal?.reason); };
      signal?.addEventListener("abort", abort, { once: true });
      const complete = () => signal?.removeEventListener("abort", abort);
      worker.onmessage = (event) => {
        complete();
        if (event.data.error) reject(new Error(event.data.error));
        else resolve(event.data.result);
      };
      worker.onerror = (event) => { complete(); reject(new Error(event.message || "The SoundFont parser failed.")); };
      try { worker.postMessage({ file, selection }); } catch (error) { complete(); reject(error); }
    });
  } finally {
    worker.terminate();
  }
}
