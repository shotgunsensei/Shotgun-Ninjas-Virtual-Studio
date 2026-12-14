import { inspectInstrumentWave, instrumentPcmBytes, type InstrumentWaveInfo } from "../audio/instrumentWave";
import { MAX_INSTRUMENT_PCM_BYTES } from "../audio/multisampleDefinition";
import type { VaultRecording } from "./recordingCatalog";

// The longest reviewed source is just over 20 MB. Bound the entire LRU to
// the same budget as one large transfer, and avoid pinning decoded buffers.
const MAX_BYTES = 24 * 1024 * 1024;
const MAX_RECENT = 8;
const recent = new Map<string, Blob>();
let recentBytes = 0;

// Keep only the verification receipt once a project owns the immutable blob.
// Neither this map nor the WAV header reader keeps evicted recordings alive.
const receipts = new WeakMap<Blob, { hash: string; wave: InstrumentWaveInfo }>();

function preflight(item: VaultRecording) {
  if (!/^[0-9a-f]{64}$/.test(item.sha256) ||
      !Number.isSafeInteger(item.bytes) || item.bytes < 45 || item.bytes > MAX_BYTES ||
      !Number.isInteger(item.sampleRate) || item.sampleRate < 8000 || item.sampleRate > 192000 ||
      ![1, 2].includes(item.channels) || !Number.isFinite(item.durationSec) || item.durationSec <= 0) {
    throw new Error("The Sound Vault recording has invalid catalog details or exceeds the 24 MiB loading budget.");
  }
}

/** Only insert bytes verified for this entry, even after a selection or cache change. */
export function verifiedDuration(item: VaultRecording, blob: Blob): number {
  const receipt = receipts.get(blob);
  if (!receipt || receipt.hash !== item.sha256 || blob.size !== item.bytes) {
    throw new Error("Choose this recording again to verify its audio.");
  }
  const { frames, sampleRate, channels } = receipt.wave;
  const seconds = frames / sampleRate;
  // Catalog duration can be rounded to milliseconds. Use actual source frames for editing.
  if (sampleRate !== item.sampleRate || channels !== item.channels ||
      !Number.isFinite(item.durationSec) || Math.abs(seconds - item.durationSec) > 0.001) {
    throw new Error("The WAV format or duration does not match the Sound Vault catalog.");
  }
  return seconds;
}

/** Bound decoded bytes even when a static host omits Content-Length or serves gzip. */
export async function readVaultBytes(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
  exact = false,
  progress?: () => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const length = response.headers.get("Content-Length");
  const encoded = response.headers.get("Content-Encoding");
  const declared = length !== null && (!encoded || encoded === "identity") ? Number(length) : undefined;
  if (signal.aborted || response.status !== 200 || !response.body ||
      (declared !== undefined && (!Number.isSafeInteger(declared) || declared < 0 ||
        declared > maxBytes || (exact && declared !== maxBytes)))) {
    void response.body?.cancel().catch(() => {});
    signal.throwIfAborted();
    throw new Error("The complete Sound Vault file is unavailable. Please try again.");
  }
  const data = new Uint8Array(declared ?? maxBytes);
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (value.length > data.length - offset) throw new Error("The Sound Vault file exceeds its expected size.");
      data.set(value, offset);
      offset += value.length;
      if (value.length) progress?.();
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  if ((exact || declared !== undefined) && offset !== data.length) throw new Error("The Sound Vault download was incomplete.");
  return data.subarray(0, offset);
}

async function download(item: VaultRecording, signal: AbortSignal, progress: () => void): Promise<Blob> {
  const { sha256, bytes } = item;
  const url = `${import.meta.env?.BASE_URL ?? "/"}vault/audio/${sha256}.wav`;
  const response = await fetch(url, { mode: "same-origin", credentials: "omit", redirect: "error", signal });
  const data = await readVaultBytes(response, bytes, signal, true, progress);
  signal.throwIfAborted();
  const digest = await crypto.subtle.digest("SHA-256", data);
  signal.throwIfAborted();
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  if (hash !== sha256) throw new Error("The recording failed its Sound Vault integrity check.");
  const blob = new Blob([data], { type: "audio/wav" });
  const wave = await inspectInstrumentWave(blob, item.name);
  signal.throwIfAborted();
  if (instrumentPcmBytes(wave, Math.max(48_000, wave.sampleRate)) > MAX_INSTRUMENT_PCM_BYTES) {
    throw new Error("This recording exceeds the decoded audio memory budget.");
  }
  receipts.set(blob, { hash, wave });
  return blob;
}

interface Transfer { controller: AbortController; promise: Promise<Blob>; users: number }
const pending = new Map<string, Transfer>();
// Queue waiters need a completion signal only. Racing blob promises would
// retain earlier winners until the slowest transfer also settles.
const active = new Set<Promise<void>>();

async function load(item: VaultRecording, controller: AbortController) {
  const { signal } = controller;
  while (active.size >= 2) {
    await Promise.race(active);
    signal.throwIfAborted();
  }
  // A 20 MB WAV on a mobile connection can legitimately take over 30s.
  // Limit stalls, not the total time of a transfer that is progressing.
  let timer: ReturnType<typeof setTimeout>;
  function progress() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      controller.abort(new DOMException("The Sound Vault download stalled. Try again.", "TimeoutError"));
    }, 30_000);
  }
  progress();
  const task = download(item, signal, progress);
  const finished = task.then(() => {}, () => {});
  active.add(finished);
  try {
    return await task;
  } finally {
    clearTimeout(timer!);
    active.delete(finished);
  }
}

/** Preview and insert can share a request. Only the last cancellation stops the transfer. */
function subscribe(item: VaultRecording, signal: AbortSignal): Promise<Blob> {
  const hash = item.sha256;
  let transfer = pending.get(hash);
  if (!transfer || transfer.controller.signal.aborted) {
    const controller = new AbortController();
    // Snapshot the validated path and size before waiting for a free slot.
    const promise = load({ ...item }, controller).finally(() => {
      if (pending.get(hash)?.controller === controller) pending.delete(hash);
    });
    transfer = { controller, promise, users: 0 };
    pending.set(hash, transfer);
  }
  const job = transfer;
  job.users++;
  return new Promise<Blob>((resolve, reject) => {
    const abort = () => {
      if (--job.users === 0) job.controller.abort();
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    job.promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export async function fetchRecording(item: VaultRecording, signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  preflight(item);
  if (!globalThis.crypto?.subtle) throw new Error("Use HTTPS or localhost to verify Sound Vault recordings.");
  const { sha256 } = item;
  const blob = recent.get(sha256) ?? await subscribe(item, signal);
  signal.throwIfAborted();
  verifiedDuration(item, blob);
  if (!recent.delete(sha256)) recentBytes += blob.size;
  recent.set(sha256, blob);
  while (recentBytes > MAX_BYTES || recent.size > MAX_RECENT) {
    const [oldest, removed] = recent.entries().next().value!;
    recent.delete(oldest);
    recentBytes -= removed.size;
  }
  return blob;
}
