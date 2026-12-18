import { decodeInstrumentSample } from "./sampleInstrumentDecode";

const MiB = 1024 * 1024;
const MAX_IDLE_FILES = 128;
const pools = new WeakMap<BaseAudioContext, InstrumentPcmPool>();

interface Resident {
  buffer: AudioBuffer;
  bytes: number;
  pins: number;
  discard: boolean;
}

export interface InstrumentLease {
  buffer: AudioBuffer;
  release(): void;
}

function idleBudget() {
  const memory =
    typeof navigator === "undefined"
      ? undefined
      : (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  // A missing memory hint (including Safari) uses the conservative profile.
  return (memory === undefined || memory <= 4 ? 8 : 32) * MiB;
}

/** Only immutable Blob identity in this exact context can reuse a decode.
 * Instruments pin the PCM through their final voice. The opportunistic idle
 * budget shrinks as pinned memory grows. It never steals playable voices. */
export class InstrumentPcmPool {
  private readonly entries = new Map<Blob, Resident>();
  private readonly idle = new Map<Blob, Resident>();
  private pinnedBytes = 0;
  private idleBytes = 0;
  private idleEncoded = 0;
  private hits = 0;
  private evictions = 0;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly budget = idleBudget(),
  ) {}

  async acquire(
    blob: Blob,
    current: () => boolean,
  ): Promise<InstrumentLease | null> {
    if (!current()) return null;
    let entry = this.entries.get(blob);
    if (!entry) {
      const buffer = await decodeInstrumentSample(blob, this.context, current);
      if (!buffer || !current()) return null;
      // Multiple consumers may finish the coalesced decode in this microtask.
      entry = this.entries.get(blob);
      if (!entry) {
        const bytes =
          buffer.length *
          buffer.numberOfChannels *
          Float32Array.BYTES_PER_ELEMENT;
        entry = { buffer, bytes, pins: 0, discard: false };
        this.entries.set(blob, entry);
      }
    } else {
      this.hits++;
    }
    const resident = entry;
    if (resident.pins++ === 0) {
      if (this.idle.delete(blob)) {
        this.idleBytes -= resident.bytes;
        this.idleEncoded -= blob.size;
      }
      this.pinnedBytes += resident.bytes;
      this.trim();
    }
    let held = true;
    return {
      buffer: resident.buffer,
      release: () => {
        if (!held) return;
        held = false;
        if (--resident.pins > 0) return;
        this.pinnedBytes -= resident.bytes;
        if (resident.discard) {
          this.entries.delete(blob);
          return;
        }
        this.idle.set(blob, resident);
        this.idleBytes += resident.bytes;
        this.idleEncoded += blob.size;
        this.trim();
      },
    };
  }

  /** Never touches stored files. Retired projects cannot refill idle memory
   * when the last remaining track is subsequently disposed. */
  retain(library: ReadonlySet<Blob>) {
    for (const [blob, entry] of this.entries) {
      entry.discard = !library.has(blob);
      if (entry.discard && !entry.pins) this.evict(blob, entry);
    }
  }

  clearIdle() {
    for (const [blob, entry] of this.idle) this.evict(blob, entry);
  }

  snapshot() {
    return {
      pinnedBytes: this.pinnedBytes,
      idleBytes: this.idleBytes,
      idleEncoded: this.idleEncoded,
      idleFiles: this.idle.size,
      pinnedFiles: this.entries.size - this.idle.size,
      hits: this.hits,
      evictions: this.evictions,
      budget: this.budget,
    };
  }

  private trim() {
    for (const [blob, entry] of this.idle) {
      if (
        this.idleBytes + this.pinnedBytes <= this.budget &&
        this.idleEncoded <= this.budget / 2 &&
        this.idle.size <= MAX_IDLE_FILES
      )
        break;
      this.evict(blob, entry);
    }
  }

  private evict(blob: Blob, entry: Resident) {
    this.idle.delete(blob);
    this.entries.delete(blob);
    this.idleBytes -= entry.bytes;
    this.idleEncoded -= blob.size;
    this.evictions++;
  }
}

export function instrumentPcm(context: BaseAudioContext) {
  let pool = pools.get(context);
  if (!pool) {
    pool = new InstrumentPcmPool(context);
    pools.set(context, pool);
  }
  return pool;
}

export function existingInstrumentPcm(context: BaseAudioContext) {
  return pools.get(context);
}
