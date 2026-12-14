import { readVaultBytes } from "./recordingAudio";
import { RECORDING_CATALOG_SHA256 } from "./recordingManifest";

export interface VaultRecording {
  id: string;
  sha256: string;
  bytes: number;
  name: string;
  collection: string;
  creator: string;
  license: "CC0-1.0";
  kind: "loop" | "sample";
  instrument: string;
  tags: string[];
  durationSec: number;
  sampleRate: number;
  channels: number;
  bpm?: number;
  key?: string;
  peaks: number[];
}

const maxIndexBytes = 512 * 1024;
let index: Promise<VaultRecording[]> | undefined;

// Only the open catalog asks for metadata. Reopens and React's strict-mode
// remount share one bounded request. Failed requests remain retryable.
export function loadRecordingCatalog(): Promise<VaultRecording[]> {
  return index ??= fetchIndex().catch(error => {
    index = undefined;
    throw error;
  });
}

async function fetchIndex(): Promise<VaultRecording[]> {
  if (!globalThis.crypto?.subtle) throw new Error("Open Studio over HTTPS to verify recordings.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}vault/catalog-v1.json?v=${RECORDING_CATALOG_SHA256}`, {
      signal: controller.signal, mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-cache",
    });
    if (response.status !== 200) throw new Error("Recording index unavailable.");
    const bytes = await readVaultBytes(response, maxIndexBytes, controller.signal);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    // Only parse the exact metadata whose schema, file inventory and rights
    // were checked with this build. Never accept a URL from a catalog row.
    if (Array.from(hash, b => b.toString(16).padStart(2, "0")).join("") !== RECORDING_CATALOG_SHA256) {
      throw new Error("Recording index changed. Refresh Studio to try the latest version.");
    }
    return JSON.parse(new TextDecoder().decode(bytes)).recordings;
  } finally {
    clearTimeout(timer);
  }
}

export function searchRecordings(items: VaultRecording[], query: string, kind: string, source: string, tags: Record<string, string[]>) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = items.filter(item => {
    if (source && source !== "recordings" && item.collection !== source) return false;
    if (kind && kind !== (item.kind === "loop" ? "audio-loop" : "one-shot")) return false;
    if (!terms.length) return true;
    const text = [item.name, item.instrument, item.collection, item.key, item.bpm, item.creator, item.license,
      item.kind, "recording wav pcm", item.sampleRate, ...item.tags, ...(tags[item.id] ?? [])].join(" ").toLowerCase();
    return terms.every(term => text.includes(term));
  });
  // Repeated words in a layer/take name can match a different take.
  // Keep broader hits available, with the requested recording first.
  const name = query.trim().toLowerCase();
  const exact = name ? matches.findIndex(item => item.name.toLowerCase() === name) : -1;
  if (exact > 0) matches.unshift(...matches.splice(exact, 1));
  return matches;
}
