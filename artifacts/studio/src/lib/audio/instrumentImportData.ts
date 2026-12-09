import type { SampleLibraryItem } from "../../types";
import {
  normalizeInstrumentDefinition,
  type InstrumentZone,
  type MultisampleDefinition,
  type SampleInstrumentConfig,
} from "./multisampleDefinition";

export const MAX_INSTRUMENT_IMPORT_BYTES = 48 * 1024 * 1024;

export interface ImportAsset {
  id: string;
  name: string;
  blob: Blob;
  durationSec: number;
}

export interface InstrumentImport {
  instrument: SampleInstrumentConfig;
  samples: SampleLibraryItem[];
}

export function buildInstrumentImport(
  source: "sfz" | "sf2",
  name: string,
  zones: InstrumentZone[],
  assets: ImportAsset[],
  keyswitch?: MultisampleDefinition["keyswitch"],
): InstrumentImport {
  if (assets.reduce((sum, asset) => sum + asset.blob.size, 0) > MAX_INSTRUMENT_IMPORT_BYTES) {
    throw new Error("Instrument media exceeds the 48 MiB import budget.");
  }
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const now = Date.now();
  const samples = assets.map((asset, index): SampleLibraryItem => ({
    id: `${id}-${index}`,
    name: asset.name,
    blobKey: `instrument:${id}:${index}`,
    durationSec: asset.durationSec,
    blob: asset.blob,
    createdAt: now,
  }));
  const definition = normalizeInstrumentDefinition({
    id, name, source, family: "imported", version: 1, license: "user-provided",
    polyphony: 32, zones, keyswitch,
    assets: assets.map((asset, index) => ({
      id: asset.id, path: asset.name, blobKey: samples[index].blobKey, bytes: asset.blob.size,
    })),
  });
  return {
    instrument: {
      blobKey: definition.assets[0].blobKey,
      rootNote: definition.zones.find((zone) => zone.sampleId === definition.assets[0].id)!.rootNote,
      definition,
    },
    samples,
  };
}
