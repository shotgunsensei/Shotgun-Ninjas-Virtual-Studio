import { createHash } from "node:crypto";

export class CloudError extends Error {
  constructor(public status: number, message: string, public detail?: unknown) { super(message); }
}

export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const hashPattern = /^[a-f0-9]{64}$/;
export const entityId = /^[A-Za-z0-9_.:-]{1,120}$/;
export const maxDocumentBytes = 4 * 1024 * 1024;
export const maxPatchBytes = 4 * 1024 * 1024;

export function sha256(value: string | Buffer) { return createHash("sha256").update(value).digest("hex"); }

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new CloudError(400, "Expected a JSON object.");
  return value as Record<string, unknown>;
}

export function boundedText(value: unknown, max: number, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\0")) {
    throw new CloudError(400, `Invalid ${label}.`);
  }
  return value.trim();
}

export function integer(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000) {
    throw new CloudError(400, `Invalid ${label}.`);
  }
  return value;
}

export interface Section {
  value: Record<string, unknown>;
  assets: Record<string, string>;
}
export type CloudDocument = Record<string, Section>;
export type Changes = Record<string, Section | null>;

export function readChanges(input: unknown): Changes {
  const entries = Object.entries(object(input));
  if (!entries.length || entries.length > 1024) throw new CloudError(400, "Invalid project change count.");
  return Object.fromEntries(entries.map(([key, raw]) => {
    if (key !== "project" && key !== "chop" && !/^(track|sample)\/[A-Za-z0-9_.:-]{1,120}$/.test(key)) {
      throw new CloudError(400, "Unknown project section.");
    }
    if (raw === null) return [key, null];
    const section = object(raw);
    const value = object(section.value);
    const assets = object(section.assets);
    for (const [slot, digest] of Object.entries(assets)) {
      if (!entityId.test(slot) || typeof digest !== "string" || !hashPattern.test(digest)) {
        throw new CloudError(400, "Invalid media reference.");
      }
    }
    const queue: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
    while (queue.length) {
      const item = queue.pop()!;
      if (item.depth > 32) throw new CloudError(400, "Project metadata is nested too deeply.");
      if (typeof item.value === "number" && !Number.isFinite(item.value) ||
          typeof item.value === "string" && (item.value.includes("\0") || item.value.length > 16_384)) {
        throw new CloudError(400, "Project metadata contains an invalid value.");
      }
      if (item.value && typeof item.value === "object") {
        for (const [field, child] of Object.entries(item.value)) {
          if (["__proto__", "prototype", "constructor", "base64", "blob", "sampleBlob"].includes(field)) {
            throw new CloudError(400, "Project metadata contains an unsupported field.");
          }
          queue.push({ value: child, depth: item.depth + 1 });
        }
      }
    }
    return [key, { value, assets: assets as Record<string, string> }];
  }));
}

export function applyChanges(document: CloudDocument, changes: Changes): CloudDocument {
  const next = { ...document };
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return next;
}

export function documentMetadata(document: CloudDocument): { title: string; digests: string[] } {
  if (Buffer.byteLength(JSON.stringify(document)) > maxDocumentBytes) throw new CloudError(413, "Cloud project metadata exceeds its size limit.");
  const root = document.project?.value;
  if (!root || root.version !== 1) throw new CloudError(400, "Cloud project format version 1 is required.");
  for (const [field, prefix, limit] of [["tracks", "track", 128], ["samples", "sample", 512]] as const) {
    const ids = root[field];
    if (!Array.isArray(ids) || ids.length > limit || new Set(ids).size !== ids.length ||
        ids.some(id => typeof id !== "string" || !entityId.test(id) || document[`${prefix}/${id}`]?.value.id !== id) ||
        Object.keys(document).filter(key => key.startsWith(`${prefix}/`)).length !== ids.length) {
      throw new CloudError(400, `The project references invalid ${field}.`);
    }
  }
  return {
    title: boundedText(object(root.settings).name, 120, "project name"),
    digests: [...new Set(Object.values(document).flatMap(section => Object.values(section.assets)))],
  };
}

/** Accept a bounded set of native audio containers. Never serve submitted MIME types. */
export function recordingType(bytes: Buffer): string {
  if (bytes.length >= 44 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE" &&
      bytes.readUInt32LE(4) === bytes.length - 8) {
    let offset = 12;
    let format = false;
    let data = false;
    while (offset + 8 <= bytes.length) {
      const type = bytes.toString("ascii", offset, offset + 4);
      const size = bytes.readUInt32LE(offset + 4);
      const start = offset + 8;
      if (start + size > bytes.length) break;
      if (type === "fmt " && size >= 16) {
        const encoding = bytes.readUInt16LE(start);
        format = [1, 3, 0xfffe].includes(encoding) && bytes.readUInt16LE(start + 2) > 0 && bytes.readUInt32LE(start + 4) > 0;
      }
      if (type === "data") data = size > 0;
      offset = start + size + (size % 2);
    }
    if (format && data && offset >= bytes.length) return "audio/wav";
  }
  if (bytes.length >= 64 && bytes.toString("ascii", 0, 4) === "OggS" && bytes[4] === 0 &&
      bytes.toString("ascii", 28, 36) === "OpusHead" && bytes[26] === 1 && bytes[27] === 19) return "audio/ogg";
  if (bytes.length >= 64 && bytes.readUInt32BE(0) === 0x1a45dfa3 &&
      bytes.subarray(0, 64).includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d])) &&
      bytes.subarray(0, 4096).includes(Buffer.from("A_OPUS"))) return "audio/webm";
  throw new CloudError(415, "Cloud recordings must be PCM WAV, Ogg Opus, or WebM Opus audio.");
}
