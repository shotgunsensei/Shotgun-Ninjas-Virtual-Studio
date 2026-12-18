import { readCabinetResponse, cabinetsFit, withoutCabinetAudio } from "../audio/cabinetResponse";
import { waveHeader } from "../export/wav";
import { openDB } from "idb";
import type { Project } from "../../types";
import { parseProjectJson, projectHasUnembeddableSamples, remapPadSampleKeys, remapSampleInstrument, saveProject } from "./db";
import { projectWriteSchemaVersion } from "./migrate";

interface Section { value: Record<string, unknown>; assets: Record<string, string> }
export type CloudDocument = Record<string, Section>;
export type Changes = Record<string, Section | null>;
export interface Binding {
  workspaceId: string;
  revision: number;
  creating?: boolean;
  reviewRequired?: boolean;
  baseline: CloudDocument;
  pending?: { revision: number; operationId: string; changes: Changes; document: CloudDocument };
}

let bindingDb: ReturnType<typeof openDB> | undefined;
function bindings() {
  return bindingDb ??= openDB("shotgun-ninjas-cloud-links", 1, {
    upgrade(database) { database.createObjectStore("bindings"); },
  }).catch(cause => { bindingDb = undefined; throw cause; });
}

export async function readBinding(key: string): Promise<Binding | undefined> { return (await bindings()).get("bindings", key); }
export async function storeBinding(key: string, binding: Binding) { await (await bindings()).put("bindings", binding, key); }

export async function clearCloudBindings(actorId: string) {
  const tx = (await bindings()).transaction("bindings", "readwrite");
  for (const key of await tx.store.getAllKeys()) {
    if (typeof key === "string" && key.startsWith(`${actorId}/`)) await tx.store.delete(key);
  }
  await tx.done;
}

const fingerprints = new WeakMap<Blob, Promise<string>>();
export function assetDigest(blob: Blob) {
  let pending = fingerprints.get(blob);
  if (!pending) {
    pending = blob.arrayBuffer().then(bytes => crypto.subtle.digest("SHA-256", bytes))
      .then(hash => Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join(""));
    fingerprints.set(blob, pending);
  }
  return pending;
}

const sampleKey = (id: string) => `cloud:sample:${id}`;

export async function captureCloudProject(project: Project, maxAssetBytes: number) {
  if (projectHasUnembeddableSamples(project).hasMissing) {
    throw new Error("Restore the missing project media before syncing to cloud.");
  }
  const { id: _id, updatedAt: _updated, tracks, samples, chopLab, ...settings } = project;
  // Keep impulse bytes in the existing access-controlled media set, never
  // in shared JSON metadata. A bus and its response links change atomically.
  if (settings.mixerBuses) settings.mixerBuses = withoutCabinetAudio(settings.mixerBuses);
  const document: CloudDocument = { project: { value: {
    version: 1, settings: { ...settings, schemaVersion: projectWriteSchemaVersion(project) },
    tracks: tracks.map(track => track.id), samples: (samples ?? []).map(sample => sample.id),
  }, assets: {} } };
  const blobs = new Map<string, Blob>();
  async function digest(blob: Blob | undefined) {
    if (!blob || !blob.size) return undefined;
    if (blob.size > maxAssetBytes) throw new Error("A recording exceeds this cloud service’s file limit. Your local media is intact.");
    const hash = await assetDigest(blob);
    blobs.set(hash, blob);
    return hash;
  }
  const cabinetNames: Record<string, string> = {};
  for (const [b, bus] of (project.mixerBuses ?? []).entries()) {
    for (const [i, insert] of (bus.inserts ?? []).entries()) {
      if (insert.kind !== "cabinet" || !insert.response) continue;
      const { channels, sampleRate, samples, name } = insert.response;
      const bytes = Uint8Array.from(atob(samples), c => c.charCodeAt(0));
      const header = waveHeader(bytes.length / (channels * 4), channels, sampleRate, 32);
      const key = `cabinet-${b}-${i}`;
      cabinetNames[key] = name;
      document.project.assets[key] = (await digest(new Blob([header, bytes], { type: "audio/wav" })))!;
    }
  }
  if (Object.keys(cabinetNames).length) document.project.value.cabinetNames = cabinetNames;
  const sampleKeys = new Map((samples ?? []).map(sample => [sample.blobKey, sampleKey(sample.id)]));
  for (const track of tracks) {
    const assets: Section["assets"] = {};
    const clips = [];
    for (const { blob, blobKey, ...clip } of track.audioClips) {
      const hash = await digest(blob);
      if (hash) assets[clip.id] = hash;
      clips.push({ ...clip, blobKey: blobKey ? `cloud:clip:${track.id}:${clip.id}` : undefined });
    }
    document[`track/${track.id}`] = { assets, value: {
      ...track, audioClips: clips,
      sampleInstrument: remapSampleInstrument(track.sampleInstrument, sampleKeys),
      padSamples: remapPadSampleKeys(track.padSamples, sampleKeys),
    } };
  }
  for (const { blob, ...sample } of samples ?? []) {
    const hash = await digest(blob);
    document[`sample/${sample.id}`] = { value: { ...sample, blobKey: sampleKey(sample.id) }, assets: hash ? { audio: hash } : {} };
  }
  if (chopLab) {
    const { sampleBlob, sampleBlobKey, ...chop } = chopLab;
    const hash = await digest(sampleBlob);
    document.chop = { value: { ...chop, sampleBlobKey: sampleBlobKey ? "cloud:chop" : undefined }, assets: hash ? { audio: hash } : {} };
  }
  return { document, blobs };
}

// PostgreSQL JSONB does not preserve object key order. Compare values while
// ignoring omitted optional fields and preserving ordered note/track arrays.
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
}

export function diffCloudProject(baseline: CloudDocument, next: CloudDocument): Changes {
  const changes: Changes = {};
  for (const [key, value] of Object.entries(next)) {
    if (canonical(baseline[key]) !== canonical(value)) changes[key] = value;
  }
  for (const key of Object.keys(baseline)) if (!Object.hasOwn(next, key)) changes[key] = null;
  return changes;
}

export async function saveCloudCopy(document: CloudDocument, fetchAsset: (hash: string) => Promise<Blob>): Promise<Project> {
  const root = document.project?.value;
  if (root?.version !== 1 || !Array.isArray(root.tracks) || !Array.isArray(root.samples)) throw new Error("This cloud revision has no compatible project data.");
  const tracks = root.tracks.map(id => document[`track/${id}`]?.value);
  const samples = root.samples.map(id => document[`sample/${id}`]?.value);
  const project = parseProjectJson(JSON.stringify({ format: "shotgun-ninjas-studio-project", version: 1, project: {
    ...(root.settings as object), id: "cloud-import", updatedAt: Date.now(), tracks, samples, chopLab: document.chop?.value,
  } }));
  const assets = new Map<string, Blob>();
  async function hydrate(hash?: string) {
    if (!hash) return undefined;
    let blob = assets.get(hash);
    if (!blob) {
      blob = await fetchAsset(hash);
      if (hash !== await assetDigest(blob)) throw new Error("Cloud recording integrity check failed. Retry the download before saving this copy.");
      assets.set(hash, blob);
    }
    return blob;
  }
  for (const [b, bus] of (project.mixerBuses ?? []).entries()) {
    for (const [i, insert] of (bus.inserts ?? []).entries()) {
      if (insert.kind !== "cabinet") continue;
      const key = `cabinet-${b}-${i}`;
      const file = await hydrate(document.project.assets[key]);
      const name = (root.cabinetNames as Record<string, unknown> | undefined)?.[key];
      if (!file || typeof name !== "string") throw Error("Missing cabinet media. Keep the original project and retry.");
      insert.response = await readCabinetResponse(new File([file], name));
    }
  }
  if (!cabinetsFit(project.mixerBuses ?? [])) throw Error("Cabinet processing memory is full.");
  for (const track of project.tracks) {
    for (const clip of track.audioClips) clip.blob = await hydrate(document[`track/${track.id}`]?.assets[clip.id]);
  }
  for (const sample of project.samples ?? []) sample.blob = await hydrate(document[`sample/${sample.id}`]?.assets.audio);
  if (project.chopLab) project.chopLab.sampleBlob = await hydrate(document.chop?.assets.audio);
  await saveProject(project);
  return project;
}
