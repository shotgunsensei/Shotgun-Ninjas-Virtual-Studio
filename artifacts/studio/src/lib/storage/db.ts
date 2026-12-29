import { missingCabinets } from "../audio/cabinetResponse";
import { openDB, type IDBPDatabase } from "idb";
import type {
  ChopLabPersistedState,
  Project,
  SampleLibraryItem,
  Track,
} from "../../types";
import {
  migrateProject,
  missingInstrumentSamplePlaceholders,
  normalizeSampleInstrument,
  projectWriteSchemaVersion,
} from "./migrate";
import { APP_VERSION } from "../version";
import { compactBackupPlan, compactRestoreBytes, projectEnvelope } from "./projectEnvelope";
import { countPerf, timePerfAsync } from "../../utils/performanceDiagnostics";
import { blobContentFingerprint } from "./performanceGuards";
import { markSampleImport, timeSampleImport } from "../performance/sampleImportTrace";
import { MAX_JSON_IMPORT_BYTES, mediaChecksum, validateMediaTable, validateProjectImport } from "./importValidation";

const DB_NAME = "shotgun-ninjas-studio";
/** v1 — initial projects/blobs/meta stores.
 *  v2 — phase 3: add draft slot in `meta` (no new object stores, but we
 *       bump the version so the upgrade callback can scrub stale data). */
const DB_VERSION = 2;
const PROJECTS_STORE = "projects";
const BLOBS_STORE = "blobs";
const META_STORE = "meta";

const META_LAST_PROJECT = "lastProject";
const META_DRAFT = "draft";
const META_LAST_SAVED = "lastSaved";
const revisionKey = (id: string) => "revision:" + id;
const parkedDraft = (id: string) => "draft:" + id;
const versions = new Map<string, number>();
const unresolved = new Set<string>();
const snapshotPrefix = "sn-snapshot-";
type Reader = { get(key: string): Promise<unknown> };

export class RevisionConflict extends Error {
  constructor() {
    super("Another tab changed this song. Use Save as to keep your edits in a separate project.");
    this.name = "RevisionConflict";
  }
}

async function revision(meta: Reader, id: string) {
  return (await meta.get(revisionKey(id)) as { revision: number } | undefined)?.revision ?? 0;
}

// IndexedDB serializes writers across tabs. Compare before the first write,
// publish the new counter in the same transaction and only remember committed
// counters. A background read must never grant a stale editor a fresh lease.
async function nextRevision(meta: Reader, id: string, expected = versions.get(id) ?? 0) {
  if (unresolved.has(id))
    throw Error("A newer recovery draft exists. Recover it, discard it or use Save as.");
  const current = await revision(meta, id);
  if (current !== expected) throw new RevisionConflict();
  return current + 1;
}

export function describeSaveError(error: unknown) {
  if (error && typeof error === "object" && "name" in error && error.name === "QuotaExceededError")
    return "Browser storage is full. Export a backup with samples before closing Studio.";
  return error instanceof Error ? error.message : "Unable to save. Export a backup with samples.";
}

export async function storageWarning() {
  const estimate = await navigator.storage?.estimate?.();
  if (!estimate?.quota || estimate.usage === undefined) return "";
  const available = Math.max(0, estimate.quota - estimate.usage);
  return available < Math.min(256 * 1024 ** 2, estimate.quota * 0.15)
    ? "Low browser storage. About " + Math.floor(available / 1024 ** 2) + " MiB remain. Export a backup with samples."
    : "";
}


interface Schema {
  projects: { key: string; value: SerializedProject };
  blobs: { key: string; value: Blob };
  meta: {
    key: string;
    value:
      | { lastProjectId?: string }
      | DraftSnapshot
      | { revision: number }
      | LastSavedInfo;
  };
}

/** ChopLab state as stored in IDB — sampleBlob is excluded; only the key is kept. */
type SerializedChopLab = Omit<ChopLabPersistedState, "sampleBlob">;

interface SerializedProject extends Omit<Project, "tracks" | "samples" | "chopLab"> {
  tracks: Array<
    Omit<Project["tracks"][number], "audioClips"> & {
      audioClips: Array<Omit<Project["tracks"][number]["audioClips"][number], "blob">>;
    }
  >;
  samples?: Array<Omit<SampleLibraryItem, "blob">>;
  chopLab?: SerializedChopLab;
}

export interface DraftSnapshot {
  revision?: number;
  project: SerializedProject;
  ts: number;
  /** Project id the draft belongs to — recovery only offers the draft
   *  when the user lands back on the same project. */
  projectId: string;
}

export interface LastSavedInfo {
  projectId: string;
  ts: number;
}

let dbPromise: Promise<IDBPDatabase<Schema>> | null = null;

// Project persistence is intentionally process-wide and FIFO. Fingerprinting
// blobs can finish out of order, so letting each caller enter IndexedDB as soon
// as its hash resolves can make an older invocation overwrite a newer one.
// Internal operations call the unqueued implementations below when they are
// already inside this queue; queuing a public wrapper from a queued operation
// would wait on itself forever.
let persistenceWriteTail: Promise<void> = Promise.resolve();

type PersistenceTestGate = (
  operation: "save-project",
  project: Project,
) => void | Promise<void>;

async function waitForPersistenceTestGate(project: Project): Promise<void> {
  // The gate is compiled out of production builds. It gives the browser race
  // tests a deterministic boundary without slowing IndexedDB or replacing
  // native Blob/Worker APIs with timing-sensitive mocks.
  if (!import.meta.env.DEV) return;
  const gate = (
    globalThis as typeof globalThis & {
      __SN_TEST_PERSISTENCE_GATE__?: PersistenceTestGate;
    }
  ).__SN_TEST_PERSISTENCE_GATE__;
  await gate?.("save-project", project);
}

function enqueuePersistenceWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = persistenceWriteTail.then(operation, operation);
  persistenceWriteTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

// ── blob fingerprint cache ────────────────────────────────────────────────
// Tracks which blob keys have already been written to IDB in this session
// (key → "size:type:lastModified"). If the fingerprint has not changed
// we skip the IDB put, avoiding redundant re-serialization of large audio
// blobs on every autosave tick when nothing has changed.
const blobFpCache = new Map<string, string>();

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<Schema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
          db.createObjectStore(PROJECTS_STORE);
        }
        if (!db.objectStoreNames.contains(BLOBS_STORE)) {
          db.createObjectStore(BLOBS_STORE);
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE);
        }
      },
    });
  }
  return dbPromise;
}

type BlobWriteKind = "sample" | "choplab" | "audio-clip";

interface PendingBlobWrite {
  key: string;
  blob: Blob;
  fingerprint: string;
  kind: BlobWriteKind;
}

/**
 * Serialize a Project and fingerprint its blobs before opening an IndexedDB
 * transaction. Blob.arrayBuffer()/crypto work yields to another event-loop
 * task; doing it inside a transaction lets browsers auto-commit that
 * transaction before the first put, which made fresh sample saves fail.
 */
async function serializeAndCollectBlobs(project: Project): Promise<{
  serialized: SerializedProject;
  blobWrites: PendingBlobWrite[];
}> {
  const blobWrites = new Map<string, PendingBlobWrite>();
  const serializedSamples = await Promise.all(
    (project.samples ?? []).map(async (s) => {
      if (s.blob) {
        const sampleBlob = s.blob;
        const fp = await timeSampleImport(
          "blob-fingerprint",
          () => blobContentFingerprint(sampleBlob),
          { kind: "sample", bytes: sampleBlob.size },
        );
        if (blobFpCache.get(s.blobKey) !== fp) {
          blobWrites.set(s.blobKey, {
            key: s.blobKey,
            blob: sampleBlob,
            fingerprint: fp,
            kind: "sample",
          });
        }
      }
      return {
        id: s.id,
        name: s.name,
        blobKey: s.blobKey,
        durationSec: s.durationSec,
        createdAt: s.createdAt,
      };
    }),
  );
  // Flush chopLab sample blob if present.
  let serializedChopLab: SerializedChopLab | undefined;
  if (project.chopLab) {
    const cl = project.chopLab;
    if (cl.sampleBlob && cl.sampleBlobKey) {
      const sampleBlob = cl.sampleBlob;
      const sampleBlobKey = cl.sampleBlobKey;
      const fp = await timeSampleImport(
        "blob-fingerprint",
        () => blobContentFingerprint(sampleBlob),
        { kind: "choplab", bytes: sampleBlob.size },
      );
      if (blobFpCache.get(cl.sampleBlobKey) !== fp) {
        blobWrites.set(sampleBlobKey, {
          key: sampleBlobKey,
          blob: sampleBlob,
          fingerprint: fp,
          kind: "choplab",
        });
      }
    }
    // Strip the in-memory blob from the serialized form.
    const { sampleBlob: _sb, ...clRest } = cl;
    void _sb;
    serializedChopLab = clRest;
  }

  const serialized: SerializedProject = {
    ...project,
    schemaVersion: projectWriteSchemaVersion(project),
    updatedAt: Date.now(),
    samples: serializedSamples,
    chopLab: serializedChopLab,
    tracks: await Promise.all(
      project.tracks.map(async (t) => ({
        ...t,
        audioClips: await Promise.all(
          t.audioClips.map(async (c) => {
            let blobKey = c.blobKey;
            if (c.blob && !blobKey) {
              blobKey = `${project.id}:${t.id}:${c.id}`;
            }
            if (c.blob && blobKey) {
              const clipBlob = c.blob;
              const fp = await timeSampleImport(
                "blob-fingerprint",
                () => blobContentFingerprint(clipBlob),
                { kind: "audio-clip", bytes: clipBlob.size },
              );
              if (blobFpCache.get(blobKey) !== fp) {
                blobWrites.set(blobKey, {
                  key: blobKey,
                  blob: clipBlob,
                  fingerprint: fp,
                  kind: "audio-clip",
                });
              }
            }
            const { blob: _blob, ...persistedClip } = c;
            void _blob;
            return { ...persistedClip, blobKey };
          }),
        ),
      })),
    ),
  };
  return { serialized, blobWrites: Array.from(blobWrites.values()) };
}

async function flushBlobWrites(
  tx: ReturnType<IDBPDatabase<Schema>["transaction"]>,
  blobWrites: readonly PendingBlobWrite[],
): Promise<void> {
  // Queue every IDB request synchronously before awaiting. This keeps the
  // transaction active while the browser services the writes.
  const blobs = (
    tx as unknown as {
      objectStore: (name: string) => {
        put: (value: Blob, key: string) => Promise<unknown>;
      };
    }
  ).objectStore(BLOBS_STORE);
  await Promise.all(
    blobWrites.map((write) => {
      countPerf("sampleBlobWrites", 1, {
        kind: write.kind,
        bytes: write.blob.size,
      });
      return timeSampleImport(
        "indexeddb-blob-write",
        () => blobs.put(write.blob, write.key),
        { kind: write.kind, bytes: write.blob.size },
      ).then(() => {
        markSampleImport("sample-blob-written", {
          kind: write.kind,
          bytes: write.blob.size,
        });
      });
    }),
  );
}

async function saveProjectUnqueued(project: Project, remember = true): Promise<void> {
  if (remember && project.id.startsWith(snapshotPrefix))
    throw Error("Restore the snapshot as a working copy before editing.");
  await waitForPersistenceTestGate(project);
  return timePerfAsync("project-save", async () => {
    const db = await getDb();
    const { serialized, blobWrites } = await serializeAndCollectBlobs(project);
    const tx = db.transaction([PROJECTS_STORE, BLOBS_STORE, META_STORE], "readwrite");
    const meta = tx.objectStore(META_STORE);
    const token = await nextRevision(meta, project.id);
    try {
      await flushBlobWrites(tx, blobWrites);
      await tx.objectStore(PROJECTS_STORE).put(serialized, project.id);
      await meta.put({ revision: token }, revisionKey(project.id));
      if (remember) {
        await meta.put({ lastProjectId: project.id }, META_LAST_PROJECT);
        const savedInfo: LastSavedInfo = { projectId: project.id, ts: Date.now() };
        await meta.put(savedInfo, META_LAST_SAVED);
      }
      // Leave unrelated recovery slots alone, including transient demos.
      await meta.delete(parkedDraft(project.id));
      const pendingDraft = await meta.get(META_DRAFT) as DraftSnapshot | undefined;
      if (pendingDraft?.projectId === project.id) await meta.delete(META_DRAFT);
      await tx.done;
    } catch (error) {
      try { tx.abort(); } catch { /* already aborted */ }
      await tx.done.catch(() => undefined);
      throw error;
    }
    versions.set(project.id, token);
    for (const write of blobWrites) {
      blobFpCache.set(write.key, write.fingerprint);
    }
  }, {
    tracks: project.tracks.length,
    samples: project.samples?.length ?? 0,
  });
}

export function saveProject(project: Project): Promise<void> {
  return enqueuePersistenceWrite(() => saveProjectUnqueued(project));
}

// A clean tab may still be showing the unsaved starter. Check only the key
// before an app update, without hydrating another copy of the project.
export async function hasSavedProject(id: string): Promise<boolean> {
  const db = await getDb();
  return (await db.getKey(PROJECTS_STORE, id)) !== undefined;
}

export async function loadProject(id: string): Promise<Project | null> {
  return timePerfAsync("project-load", async () => {
    const db = await getDb();
    const tx = db.transaction([PROJECTS_STORE, BLOBS_STORE, META_STORE], "readonly");
    const meta = tx.objectStore(META_STORE);
    const [raw, token, latest, parked] = await Promise.all([
      tx.objectStore(PROJECTS_STORE).get(id),
      revision(meta, id),
      meta.get(META_DRAFT) as Promise<DraftSnapshot | undefined>,
      meta.get(parkedDraft(id)) as Promise<DraftSnapshot | undefined>,
    ]);
    if (!raw) return null;
    const project = await hydrateSerialized(raw, tx.objectStore(BLOBS_STORE));
    if (!versions.has(id)) {
      versions.set(id, token);
      if (parked || latest?.projectId === id) unresolved.add(id);
    }
    return project;
  }, { projectId: id });
}

async function hydrateSerialized(
  raw: SerializedProject,
  blobs: Reader,
): Promise<Project> {
  // Migrate first so the rest of the hydration sees a v{current}-shaped
  // project; then re-attach blobs by key.
  const migrated = migrateProject(raw).project;
  const reads = new Map<string, Promise<Blob | undefined>>();
  const readBlob = (key: string): Promise<Blob | undefined> => {
    let pending = reads.get(key);
    if (!pending) {
      pending = blobs.get(key) as Promise<Blob | undefined>;
      reads.set(key, pending);
    }
    return pending;
  };
  const tracks = await Promise.all(
    migrated.tracks.map(async (t) => ({
      ...t,
      audioClips: await Promise.all(
        (t.audioClips ?? []).map(async (c) => {
          const blob = c.blobKey ? await readBlob(c.blobKey) : undefined;
          return { ...c, blob };
        }),
      ),
    })),
  );
  const samples = await Promise.all(
    (migrated.samples ?? []).map(async (s) => {
      const blob = s.blobKey ? await readBlob(s.blobKey) : undefined;
      return { ...s, blob } as SampleLibraryItem;
    }),
  );
  // Re-attach the chopLab sample blob if a key is stored.
  let chopLab = migrated.chopLab;
  if (chopLab?.sampleBlobKey) {
    const sampleBlob = await readBlob(chopLab.sampleBlobKey);
    chopLab = { ...chopLab, sampleBlob };
  }
  return { ...migrated, tracks, samples, chopLab };
}

export async function listProjects(snapshots = false) {
  const db = await getDb();
  const tx = db.transaction([PROJECTS_STORE, META_STORE], "readonly");
  const store = tx.objectStore(PROJECTS_STORE);
  const keys = await store.getAllKeys();
  const out = [];
  for (const k of keys) {
    if (typeof k !== "string" || k.startsWith(snapshotPrefix) !== snapshots) continue;
    const proj = await store.get(k);
    if (proj) out.push({ id: proj.id, name: proj.name, updatedAt: proj.updatedAt,
      revision: await revision(tx.objectStore(META_STORE), k) });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

async function deleteProjectUnqueued(id: string, expected?: number): Promise<void> {
  const db = await getDb();
  const tx = db.transaction([PROJECTS_STORE, BLOBS_STORE, META_STORE], "readwrite");
  // Recovery drafts share the durable project's blob namespace. Keep their
  // referenced media while deleting the saved project record.
  const meta = tx.objectStore(META_STORE);
  const token = await nextRevision(meta, id, expected);
  const latest = await meta.get(META_DRAFT) as DraftSnapshot | undefined;
  const draft = latest?.projectId === id ? latest :
    await meta.get(parkedDraft(id)) as DraftSnapshot | undefined;
  const draftBlobKeys = new Set<string>();
  for (const track of draft?.project.tracks ?? []) {
    for (const clip of track.audioClips ?? []) {
      if (clip.blobKey) draftBlobKeys.add(clip.blobKey);
    }
  }
  for (const sample of draft?.project.samples ?? []) {
    if (sample.blobKey) draftBlobKeys.add(sample.blobKey);
  }
  if (draft?.project.chopLab?.sampleBlobKey) {
    draftBlobKeys.add(draft.project.chopLab.sampleBlobKey);
  }
  const blobKeys = (await tx.objectStore(BLOBS_STORE).getAllKeys()) as string[];
  const deletedKeys = blobKeys.filter(
    (key) => typeof key === "string" && key.startsWith(`${id}:`) && !draftBlobKeys.has(key),
  );
  await Promise.all(
    deletedKeys.map((key) => tx.objectStore(BLOBS_STORE).delete(key)),
  );
  await tx.objectStore(PROJECTS_STORE).delete(id);
  await meta.put({revision: token}, revisionKey(id));
  await tx.done;
  versions.set(id, token);
  // An active project can be saved again after deletion. Its unchanged blobs
  // must be written again; invalidate only after the deletion commits.
  for (const key of deletedKeys) blobFpCache.delete(key);
}

export function deleteProject(id: string, expected?: number): Promise<void> {
  return enqueuePersistenceWrite(() => deleteProjectUnqueued(id, expected));
}

export async function getLastProjectId(): Promise<string | null> {
  const db = await getDb();
  const meta = (await db.get(META_STORE, META_LAST_PROJECT)) as
    | { lastProjectId?: string }
    | undefined;
  return meta?.lastProjectId ?? null;
}

export async function setLastProjectId(id: string): Promise<void> {
  const db = await getDb();
  await db.put(META_STORE, { lastProjectId: id }, META_LAST_PROJECT);
}

export async function getLastSavedInfo(): Promise<LastSavedInfo | null> {
  const db = await getDb();
  const info = (await db.get(META_STORE, META_LAST_SAVED)) as
    | LastSavedInfo
    | undefined;
  return info ?? null;
}

// ---------- draft slot (autosaved unsaved work) ----------

/**
 * Write the current in-memory project to a dedicated "draft" slot in
 * IDB. Separate from the durable project record so a crash before the
 * user explicitly saves doesn't corrupt the last good save. The draft
 * carries its own timestamp so recovery can decide whether it's newer
 * than the last saved version.
 */
async function saveDraftUnqueued(project: Project): Promise<void> {
  return timePerfAsync("autosave", async () => {
    const db = await getDb();
    const { serialized, blobWrites } = await serializeAndCollectBlobs(project);
    const tx = db.transaction([BLOBS_STORE, META_STORE], "readwrite");
    const meta = tx.objectStore(META_STORE);
    const token = await nextRevision(meta, project.id);
    try {
      const prior = await meta.get(META_DRAFT) as DraftSnapshot | undefined;
      if (prior && prior.projectId !== project.id)
        await meta.put(prior, parkedDraft(prior.projectId));
      await flushBlobWrites(tx, blobWrites);
      const snapshot: DraftSnapshot = {
        project: serialized, ts: Date.now(), projectId: project.id, revision: token,
      };
      await meta.delete(parkedDraft(project.id));
      await meta.put(snapshot, META_DRAFT);
      await meta.put({revision: token}, revisionKey(project.id));
      await tx.done;
    } catch (error) {
      try { tx.abort(); } catch { /* already aborted */ }
      await tx.done.catch(() => undefined);
      throw error;
    }
    versions.set(project.id, token);
    for (const write of blobWrites) {
      blobFpCache.set(write.key, write.fingerprint);
    }
  }, {
    tracks: project.tracks.length,
    samples: project.samples?.length ?? 0,
  });
}

export function saveDraft(project: Project): Promise<void> {
  return enqueuePersistenceWrite(() => saveDraftUnqueued(project));
}

/** Preserve the current source before replacing it with another project. */
export async function preserveProjectForReplacement(
  project: Project,
  isTransientProject: boolean,
): Promise<void> {
  if (isTransientProject) await saveDraft(project);
  else await saveProject(project);
}

export async function loadDraft(id?: string): Promise<DraftSnapshot | null> {
  const db = await getDb();
  const meta = db.transaction([META_STORE], "readonly").objectStore(META_STORE);
  const latest = await meta.get(META_DRAFT) as DraftSnapshot | undefined;
  if (!id) return latest ?? (await listDrafts())[0] ?? null;
  if (latest?.projectId === id) return latest;
  return (await meta.get(parkedDraft(id)) as DraftSnapshot | undefined) ?? null;
}

export async function listDrafts(): Promise<DraftSnapshot[]> {
  const db = await getDb();
  const meta = db.transaction([META_STORE], "readonly").objectStore(META_STORE);
  const keys = (await meta.getAllKeys()).filter(k => typeof k === "string" && (k === META_DRAFT || k.startsWith("draft:")));
  const drafts = await Promise.all(keys.map(k => meta.get(k) as Promise<DraftSnapshot>));
  return drafts.sort((a, b) => b.ts - a.ts);
}

export function clearDraft(expected?: Pick<DraftSnapshot, "projectId" | "ts" | "revision">) {
  return enqueuePersistenceWrite(async () => {
    const db = await getDb();
    const tx = db.transaction([META_STORE], "readwrite");
    const meta = tx.objectStore(META_STORE);
    const latest = await meta.get(META_DRAFT) as DraftSnapshot | undefined;
    const key = expected && expected.projectId !== latest?.projectId ? parkedDraft(expected.projectId) : META_DRAFT;
    const snap = key === META_DRAFT ? latest : await meta.get(key) as DraftSnapshot | undefined;
    if (expected && (snap?.ts !== expected.ts || snap.revision !== expected.revision)) throw new RevisionConflict();
    if (!snap) return;
    await meta.delete(key);
    await tx.done;
    unresolved.delete(snap.projectId);
  });
}

export async function hydrateDraft(snap: DraftSnapshot): Promise<Project> {
  const db = await getDb();
  const tx = db.transaction([BLOBS_STORE, META_STORE], "readonly");
  const meta = tx.objectStore(META_STORE);
  const latest = await meta.get(META_DRAFT) as DraftSnapshot | undefined;
  const current = latest?.projectId === snap.projectId ? latest :
    await meta.get(parkedDraft(snap.projectId)) as DraftSnapshot | undefined;
  if (current?.ts !== snap.ts || current.revision !== snap.revision) throw new RevisionConflict();
  const token = await revision(meta, snap.projectId);
  const project = await hydrateSerialized(snap.project, tx.objectStore(BLOBS_STORE));
  if (!versions.has(snap.projectId)) versions.set(snap.projectId, token);
  unresolved.delete(snap.projectId);
  return project;
}

/**
 * Replace a missing sample blob (project-level sample library) with a
 * user-supplied file. The new blob is written to IDB under the
 * sample's existing blobKey so the next load resolves it cleanly.
 */
async function relocateSampleBlobUnqueued(
  blobKey: string,
  blob: Blob,
  projectId?: string,
): Promise<void> {
  const db = await getDb();
  const id = projectId ?? blobKey.split(":")[0];
  const tx = db.transaction([BLOBS_STORE, META_STORE], "readwrite");
  const meta = tx.objectStore(META_STORE);
  const token = await nextRevision(meta, id);
  await tx.objectStore(BLOBS_STORE).put(blob, blobKey);
  await meta.put({revision: token}, revisionKey(id));
  await tx.done;
  versions.set(id, token);
  blobFpCache.delete(blobKey);
}

export function relocateSampleBlob(
  blobKey: string,
  blob: Blob,
  projectId?: string,
): Promise<void> {
  return enqueuePersistenceWrite(() => relocateSampleBlobUnqueued(blobKey, blob, projectId));
}

/**
 * Deep-clone a project under a new id and name so the user can branch
 * a session ("Save As" / "Duplicate"). Blobs are re-keyed and copied so
 * deleting the original doesn't strand the new project.
 */
export function remapPadSampleKeys(
  padSamples: Track["padSamples"],
  sampleKeyMap: ReadonlyMap<string, string>,
): Track["padSamples"] {
  if (!padSamples) return undefined;
  return Object.fromEntries(
    Object.entries(padSamples).flatMap(([piece, sourceKey]) => {
      if (!sourceKey) return [];
      const destinationKey = sampleKeyMap.get(sourceKey);
      return destinationKey ? [[piece, destinationKey]] : [];
    }),
  ) as Track["padSamples"];
}

export function remapSampleInstrument(
  value: unknown,
  sampleKeyMap: ReadonlyMap<string, string>,
): Track["sampleInstrument"] {
  const instrument = normalizeSampleInstrument(value);
  if (!instrument) return undefined;
  const blobKey = sampleKeyMap.get(instrument.blobKey);
  if (!blobKey) throw new Error("The custom instrument source could not be copied.");
  if (!instrument.definition) return { ...instrument, blobKey };
  const assets = instrument.definition.assets.map((asset) => {
    const copiedKey = sampleKeyMap.get(asset.blobKey);
    if (!copiedKey) throw new Error(`The instrument sample "${asset.path}" could not be copied.`);
    return { ...asset, blobKey: copiedKey };
  });
  return { ...instrument, blobKey, definition: { ...instrument.definition, assets } };
}

async function duplicateProjectUnqueued(
  source: Project,
  newName: string,
  mode: "normal" | "snapshot" | "restore" = "normal",
): Promise<Project> {
  const db = await getDb();
  const newId = (mode === "snapshot" ? snapshotPrefix : "") + `${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  const sourceSamples = [
    ...(source.samples ?? []),
    ...missingInstrumentSamplePlaceholders(source.tracks, source.samples ?? []),
  ];
  const samplePlans = sourceSamples.map((sample) => ({
    source: sample,
    destinationKey: `${newId}:sample:${sample.id}`,
  }));
  const sampleKeyMap = new Map(
    samplePlans.map(({ source: sample, destinationKey }) => [
      sample.blobKey,
      destinationKey,
    ]),
  );

  const tracks = await Promise.all(
    source.tracks.map(async (t) => {
      const sources = new Map<string, { blob: Blob; key: string }>();
      const audioClips = await Promise.all(t.audioClips.map(async (c) => {
        const blob = c.blob ?? (c.blobKey ? await db.get(BLOBS_STORE, c.blobKey) as Blob | undefined : undefined);
        let blobKey = `${newId}:${t.id}:${c.id}`;
        // Only reuse the new owner's key for the same immutable take.
        if (blob && c.blobKey) {
          const prior = sources.get(c.blobKey);
          if (prior?.blob === blob) blobKey = prior.key;
          else if (!prior) sources.set(c.blobKey, { blob, key: blobKey });
        }
        return { ...c, blob, blobKey };
      }));
      return {
        ...t,
        padSamples: remapPadSampleKeys(t.padSamples, sampleKeyMap),
        sampleInstrument: remapSampleInstrument(t.sampleInstrument, sampleKeyMap),
        audioClips,
      };
    }),
  );
  const samples = await Promise.all(
    samplePlans.map(async ({ source: s, destinationKey }) => {
      let blob = s.blob;
      if (!blob && s.blobKey) {
        blob = (await db.get(BLOBS_STORE, s.blobKey)) as
          | Blob
          | undefined;
      }
      return { ...s, blob, blobKey: destinationKey };
    }),
  );
  // Copy the ChopLab sample blob under the new project's key.
  let dupChopLab = source.chopLab;
  if (source.chopLab && (source.chopLab.sampleBlob || source.chopLab.sampleBlobKey)) {
    let sampleBlob = source.chopLab.sampleBlob;
    if (!sampleBlob && source.chopLab.sampleBlobKey) {
      sampleBlob = (await db.get(
        BLOBS_STORE,
        source.chopLab.sampleBlobKey,
      )) as Blob | undefined;
    }
    const newChopKey = `${newId}:choplab:sample`;
    dupChopLab = {
      ...source.chopLab,
      sampleBlobKey: newChopKey,
      sampleBlob,
    };
  }

  const dup: Project = {
    ...source,
    id: newId,
    name: newName,
    tracks,
    samples,
    chopLab: dupChopLab,
    updatedAt: Date.now(),
    schemaVersion: projectWriteSchemaVersion({ tracks, mixerBuses: source.mixerBuses }),
  };
  if (mode !== "normal" && (
    samples.some(sample => !sample.blob) ||
    tracks.some(track => track.audioClips.some(clip => !clip.blob)) ||
    (dupChopLab?.sampleBlobKey && !dupChopLab.sampleBlob)
  )) throw Error("Some audio is missing. Relink the missing files before saving a version.");
  await saveProjectUnqueued(dup, mode === "normal");
  return dup;
}

export function duplicateProject(
  source: Project,
  newName: string,
): Promise<Project> {
  return enqueuePersistenceWrite(() => duplicateProjectUnqueued(source, newName));
}

export function createSnapshot(project: Project) {
  return enqueuePersistenceWrite(() => duplicateProjectUnqueued(project, project.name, "snapshot"));
}

export function restoreSnapshot(id: string) {
  return enqueuePersistenceWrite(async () => {
    if (!id.startsWith(snapshotPrefix)) throw Error("Invalid snapshot.");
    const saved = await loadProject(id);
    if (!saved) throw Error("Snapshot no longer available.");
    return duplicateProjectUnqueued(saved, saved.name + " · restored", "restore");
  });
}

/** Save a new library arrangement without redirecting the active tab on reload. */
export function saveLibraryProject(project: Project) {
  return enqueuePersistenceWrite(async () => {
    const db = await getDb();
    if (await db.get(PROJECTS_STORE, project.id)) throw Error("This project ID is already in use.");
    return saveProjectUnqueued(project, false);
  });
}

// ---------- JSON export / import ----------

/**
 * Brand + provenance block stamped on every export so a `.snproj.json`
 * file always tells you which app produced it.
 */
export interface ProjectJsonBrand {
  createdWith: string;
  appName: string;
  appUrl: string;
  appVersion: string;
  /** Project schema version (mirrors `project.schemaVersion`). */
  schemaVersion: number;
  exportedAt: number;
  exportMode: ProjectExportMode;
}

interface PortableMedia {
  mimeType?: string;
  base64?: string;
  mediaIndex?: number;
}

export interface ProjectJson {
  format: "shotgun-ninjas-studio-project";
  /** v1 = legacy (no brand block).
   *  v2 = includes brand, optional inline audio.
   *  v3 = compact JSON with a shared source table. */
  version: 1 | 2 | 3;
  brand?: ProjectJsonBrand;
  sources?: Array<{ bytes: number; mimeType: string; base64: string; checksum: string }>;
  project: Omit<Project, "tracks" | "samples" | "chopLab"> & {
    tracks: Array<
      Omit<Project["tracks"][number], "audioClips"> & {
        audioClips: Array<Omit<Track["audioClips"][number], "blob"> & PortableMedia>;
      }
    >;
    samples?: Array<Omit<SampleLibraryItem, "blob"> & PortableMedia>;
    chopLab?: Omit<ChopLabPersistedState, "sampleBlob"> & PortableMedia;
  };
}

export type ProjectExportMode = "project-only" | "project-with-samples" | "project-compact";

/** Summary of an incoming JSON file used to populate the Import Summary
 *  modal so the user can review before replacing the active project. */
export interface ProjectImportSummary {
  project: Project;
  jsonText: string;
  brand?: ProjectJsonBrand;
  trackCount: number;
  noteClipCount: number;
  audioClipCount: number;
  sampleCount: number;
  /** Samples referenced by the project that have no embedded blob — the
   *  user will need to re-import these manually after the project
   *  loads. */
  missingSampleNames: string[];
  /** True when `brand.appVersion` is older than the running app. */
  isOlderAppVersion: boolean;
}

async function blobToBase64(blob: Blob): Promise<{ base64: string; mimeType: string }> {
  const buf = await blob.arrayBuffer();
  // Large clips otherwise create an intermediate binary string and expand
  // every byte as a JS argument. Preserve the v2 encoding on older engines.
  const bytes = new Uint8Array(buf) as Uint8Array & { toBase64?(): string };
  const mimeType = blob.type || "application/octet-stream";
  if (bytes.toBase64) return { base64: bytes.toBase64(), mimeType };
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(
      ...bytes.subarray(i, Math.min(i + chunk, bytes.length)),
    );
    if (i > 0 && i % (chunk * 16) === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  return { base64: btoa(bin), mimeType };
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const codec = Uint8Array as typeof Uint8Array & { fromBase64?(text: string): Uint8Array<ArrayBuffer> };
  if (codec.fromBase64) return new Blob([codec.fromBase64(base64)], { type: mimeType });
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

/**
 * Serialize a project to a `.snproj.json` payload.
 *
 *   "project-with-samples" — embeds every audio-clip and sample-library
 *      blob as base64 so the file is fully portable.
 *   "project-compact" — stores each shared source once in a v3 table.
 *   "project-only" — keeps the project structure but strips embedded
 *      audio so the file stays small (collaborators will need to relink
 *      missing samples on the other side).
 */
export async function projectToJson(
  project: Project,
  mode: ProjectExportMode = "project-with-samples",
): Promise<string> {
  return timePerfAsync("json-export", async () => {
    if (mode === "project-compact") {
      const { payload, blobs, bytes, complete } = compactBackupPlan(project);
      if (!complete) throw new Error("Relink missing or empty audio before making a compact backup.");
      if (bytes > MAX_JSON_IMPORT_BYTES) throw new Error("This compact backup exceeds Studio's 150 MiB import limit.");
      if (compactRestoreBytes(payload) > MAX_JSON_IMPORT_BYTES) throw new Error("Restoring this backup would require over 150 MiB of local audio.");
      for (const [i, blob] of blobs.entries()) {
        const { base64, mimeType } = await blobToBase64(blob);
        payload.sources[i].base64 = base64;
        payload.sources[i].checksum = mediaChecksum(mimeType, base64);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      return JSON.stringify(payload);
    }
    const embed = mode === "project-with-samples";
    const sizeError = () => new Error(embed
      ? "This portable backup exceeds Studio's 150 MiB import limit. Try Compact backup under Advanced export options."
      : "This project exceeds Studio's 150 MiB JSON import limit.");
    if (embed) {
      let encodedBytes = 0;
      const count = (blob?: Blob) => {
        if (blob) encodedBytes += 4 * Math.ceil(blob.size / 3);
        if (encodedBytes >= MAX_JSON_IMPORT_BYTES) throw sizeError();
      };
      for (const track of project.tracks) for (const clip of track.audioClips) count(clip.blob);
      for (const sample of project.samples ?? []) count(sample.blob);
      count(project.chopLab?.sampleBlob);
    }
    // Keep v2's inline audio in every region but read each Blob only once.
    const encoded = new WeakMap<Blob, Promise<{ base64: string; mimeType: string }>>();
    function encode(blob: Blob) {
      const prior = encoded.get(blob);
      if (prior) return prior;
      const pending = blobToBase64(blob);
      encoded.set(blob, pending);
      return pending;
    }
    const tracks: ProjectJson["project"]["tracks"] = [];
    for (const t of project.tracks) {
      const audioClips: ProjectJson["project"]["tracks"][number]["audioClips"] = [];
      for (const c of t.audioClips) {
        if (!c.blob || !embed) {
          const { blob: _b, ...rest } = c;
          void _b;
          audioClips.push(rest);
        } else {
          const { base64, mimeType } = await encode(c.blob);
          const { blob: _ignored, ...rest } = c;
          void _ignored;
          audioClips.push({ ...rest, base64, mimeType });
        }
      }
      tracks.push({ ...t, audioClips });
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    const samples: ProjectJson["project"]["samples"] = [];
    for (const s of project.samples ?? []) {
        if (!s.blob || !embed) {
          const { blob: _b, ...rest } = s;
          void _b;
          samples.push(rest);
        } else {
          const { base64, mimeType } = await encode(s.blob);
          const { blob: _b, ...rest } = s;
          void _b;
          samples.push({ ...rest, base64, mimeType });
        }
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    let chopLab: ProjectJson["project"]["chopLab"];
    if (project.chopLab) {
      const { sampleBlob, ...persisted } = project.chopLab;
      if (embed && sampleBlob) {
        chopLab = { ...persisted, ...await encode(sampleBlob) };
      } else {
        chopLab = persisted;
      }
    }
    const payload = projectEnvelope(project, mode, { tracks, samples, chopLab });
    const json = JSON.stringify(payload, null, 2);
    // A UTF-16 code unit occupies at most three UTF-8 bytes. Smaller strings
    // cannot exceed the import budget, even when metadata contains Unicode.
    if (json.length > MAX_JSON_IMPORT_BYTES ||
        (json.length > MAX_JSON_IMPORT_BYTES / 3 && new Blob([json]).size > MAX_JSON_IMPORT_BYTES)) {
      throw sizeError();
    }
    return json;
  }, {
    mode,
    tracks: project.tracks.length,
    samples: project.samples?.length ?? 0,
  });
}

/**
 * Identify project media that has no audio data to embed in a portable backup.
 */
export function projectHasUnembeddableSamples(project: Project): {
  hasMissing: boolean;
  missingNames: string[];
} {
  const missing = missingCabinets(project.mixerBuses);
  for (const s of project.samples ?? []) {
    if (!s.blob) missing.push(s.name);
  }
  for (const t of project.tracks) {
    for (const c of t.audioClips) {
      if (!c.blob) missing.push(`${t.name} clip`);
    }
  }
  if (project.chopLab?.sampleName && !project.chopLab.sampleBlob) {
    missing.push(`Chop Lab: ${project.chopLab.sampleName}`);
  }
  return { hasMissing: missing.length > 0, missingNames: missing };
}

function parseEnvelope(text: string): ProjectJson {
  if (text.length > MAX_JSON_IMPORT_BYTES ||
      (text.length > MAX_JSON_IMPORT_BYTES / 3 && new Blob([text]).size > MAX_JSON_IMPORT_BYTES)) {
    throw new Error("This project exceeds Studio's 150 MiB JSON import limit.");
  }
  let data: ProjectJson;
  try {
    data = JSON.parse(text) as ProjectJson;
  } catch (err) {
    throw new Error(`File is not valid JSON: ${(err as Error).message}`);
  }
  if (
    !data ||
    typeof data !== "object" ||
    data.format !== "shotgun-ninjas-studio-project" ||
    (data.version !== 1 && data.version !== 2 && data.version !== 3) ||
    !data.project ||
    !Array.isArray((data.project as { tracks?: unknown[] }).tracks)
  ) {
    throw new Error("Not a valid Shotgun Ninjas Studio project file");
  }
  validateProjectImport(data.project, data.brand);
  validateMediaTable(data);
  if (data.version === 3 && compactRestoreBytes(data) > MAX_JSON_IMPORT_BYTES) {
    throw new Error("Restoring this backup would require over 150 MiB of local audio.");
  }
  return data;
}

/**
 * Parse a `.snproj.json` payload and build an import summary without
 * touching the active store. Surface this to the user via the Import
 * Summary modal so they can confirm before replacing their project.
 */
export function summarizeProjectJson(text: string): ProjectImportSummary {
  const data = parseEnvelope(text);
  const project = projectFromEnvelope(data, false);
  let noteClipCount = 0;
  let audioClipCount = 0;
  const missingSampleNames = missingCabinets(data.project.mixerBuses);
  for (const t of data.project.tracks) {
    noteClipCount += Array.isArray(t.noteClips) ? t.noteClips.length : 0;
    audioClipCount += Array.isArray(t.audioClips) ? t.audioClips.length : 0;
    for (const c of t.audioClips ?? []) {
      if (!c.base64 && c.mediaIndex === undefined) missingSampleNames.push(`${t.name} clip`);
    }
  }
  for (const s of data.project.samples ?? []) {
    if (!s.base64 && s.mediaIndex === undefined) missingSampleNames.push(s.name);
  }
  for (const sample of missingInstrumentSamplePlaceholders(data.project.tracks, data.project.samples ?? [])) {
    missingSampleNames.push(sample.name);
  }
  if (data.project.chopLab?.sampleName && !data.project.chopLab.base64 && data.project.chopLab.mediaIndex === undefined) {
    missingSampleNames.push(`Chop Lab: ${data.project.chopLab.sampleName}`);
  }
  const isOlderAppVersion =
    !!data.brand && compareVersions(data.brand.appVersion, APP_VERSION) < 0;
  return {
    project,
    jsonText: text,
    brand: data.brand,
    trackCount: project.tracks.length,
    noteClipCount,
    audioClipCount,
    sampleCount: (project.samples ?? []).length,
    missingSampleNames,
    isOlderAppVersion,
  };
}

function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function parseProjectJson(text: string): Project {
  const data = parseEnvelope(text);
  return projectFromEnvelope(data, true);
}

function projectFromEnvelope(data: ProjectJson, hydrateBlobs: boolean): Project {
  const newId = `${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const p = data.project;
  // The summary never decodes a source. On confirmed import the source
  // table is decoded once, regardless of the number of region references.
  const decoded = hydrateBlobs ? data.sources?.map((s) => base64ToBlob(s.base64, s.mimeType)) : undefined;
  const sourceSamples: NonNullable<ProjectJson["project"]["samples"]> = [
    ...(p.samples ?? []),
    ...missingInstrumentSamplePlaceholders(p.tracks, p.samples ?? []),
  ];
  const samplePlans = sourceSamples.map((sample) => ({
    source: sample,
    destinationKey: `${newId}:sample:${sample.id}`,
  }));
  const sampleKeyMap = new Map(
    samplePlans.map(({ source: sample, destinationKey }) => [
      sample.blobKey,
      destinationKey,
    ]),
  );
  const tracks = p.tracks.map((t, trackIndex) => {
    // A file's source key alone is untrusted. Require identical embedded
    // bytes and MIME type on this track, and always issue a fresh local key.
    const sources = new Map<string, { base64: string; mimeType: string; blob: Blob; blobKey: string }>();
    const audioClips = (t.audioClips ?? []).map(({ base64, mimeType, mediaIndex, ...rest }) => {
      if (mediaIndex !== undefined) {
        // File-local numeric indices keep user-supplied track and clip IDs
        // out of the storage namespace used by sample and Chop Lab owners.
        return { ...rest, blob: decoded?.[mediaIndex], blobKey: `${newId}:audio:${trackIndex}:${mediaIndex}` };
      }
      const blobKey = `${newId}:${t.id}:${rest.id}`;
      if (!hydrateBlobs || !base64 || !mimeType) return { ...rest, blob: undefined, blobKey };
      const key = rest.blobKey;
      const prior = key ? sources.get(key) : undefined;
      if (prior && prior.base64 === base64 && prior.mimeType === mimeType) {
        return { ...rest, blob: prior.blob, blobKey: prior.blobKey };
      }
      const blob = base64ToBlob(base64, mimeType);
      if (key && !prior) sources.set(key, { base64, mimeType, blob, blobKey });
      return { ...rest, blob, blobKey };
    });
    return {
      ...t,
      padSamples: remapPadSampleKeys(t.padSamples, sampleKeyMap),
      sampleInstrument: remapSampleInstrument(t.sampleInstrument, sampleKeyMap),
      audioClips,
    };
  });
  const samples = samplePlans.map(({ source: s, destinationKey }) => {
    const { base64, mimeType, mediaIndex, ...rest } = s;
    const blob = mediaIndex !== undefined ? decoded?.[mediaIndex]
      : hydrateBlobs && base64 && mimeType ? base64ToBlob(base64, mimeType) : undefined;
    return { ...rest, blob, blobKey: destinationKey } as SampleLibraryItem;
  });
  let chopLab: ChopLabPersistedState | undefined;
  if (p.chopLab) {
    const { base64, mimeType, mediaIndex, ...persisted } = p.chopLab;
    const sampleBlob = mediaIndex !== undefined ? decoded?.[mediaIndex]
      : hydrateBlobs && base64 && mimeType ? base64ToBlob(base64, mimeType) : undefined;
    const sampleBlobKey = `${newId}:choplab`;
    chopLab = { ...persisted, sampleBlob, sampleBlobKey };
  }
  // Funnel imported JSON through the migrator so old exports get the
  // same defaults / schema stamp as IndexedDB loads.
  const migrated = migrateProject({
    ...p,
    id: newId,
    tracks,
    samples,
    chopLab,
    updatedAt: Date.now(),
  }).project;
  return migrated;
}
