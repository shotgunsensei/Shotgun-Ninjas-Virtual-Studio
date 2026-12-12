import { randomUUID, randomBytes } from "node:crypto";
import type { PoolClient as Client } from "@workspace/db";
import {
  applyChanges, boundedText, CloudError, documentMetadata, entityId, integer, object, readChanges, sha256, uuidPattern,
  type Changes, type CloudDocument,
} from "./cloudProtocol";

export type Identity = { id: string; email: string };
export type Role = "owner" | "editor" | "contributor" | "listener";
interface Access { id: string; role: Role; canCopy: boolean; revision: number; title: string; updatedAt: string }
interface Revision { revision: number; operationId: string; authorId: string | null; changes: Changes; createdAt: string; revertedRevision: number | null }

export async function cloudTransaction<T>(identity: Identity, operation: (client: Client) => Promise<T>, exclusiveAccount = false): Promise<T> {
  const { pool } = await import("@workspace/db");
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE studio_cloud_api");
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SELECT set_config('studio_cloud.actor', $1, true), set_config('studio_cloud.email', $2, true)", [identity.id, identity.email]);
    await client.query(exclusiveAccount ? "SELECT pg_advisory_xact_lock(2, hashtext($1))" :
      "SELECT pg_advisory_xact_lock_shared(2, hashtext($1))", [identity.id]);
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { broken = true; }
    throw error;
  } finally {
    client.release(broken);
  }
}

const projectFields = `p.id, p.title, p.revision, p.updated_at AS "updatedAt",
  studio_cloud.project_role(p.id) AS role, studio_cloud.can_copy(p.id) AS "canCopy"`;
const revisionFields = `revision, operation_id AS "operationId", author_id AS "authorId",
  created_at AS "createdAt", changes, reverted_revision AS "revertedRevision"`;

export async function projectLock(db: Client, id: string) {
  await db.query("SELECT pg_advisory_xact_lock(1, hashtext($1))", [id]);
}

export async function projects(db: Client) {
  return (await db.query<Access>(`SELECT ${projectFields} FROM studio_cloud.projects p ORDER BY updated_at DESC LIMIT 256`)).rows;
}

export async function access(db: Client, id: string, roles?: readonly Role[], needCopy = false): Promise<Access> {
  if (!uuidPattern.test(id)) throw new CloudError(404, "Shared project unavailable.");
  const info = (await db.query<Access>(`SELECT ${projectFields} FROM studio_cloud.projects p WHERE p.id = $1`, [id])).rows[0];
  if (!info) throw new CloudError(404, "Shared project unavailable.");
  if (roles && !roles.includes(info.role) || needCopy && !info.canCopy) throw new CloudError(403, "Your project role does not allow that action.");
  return info;
}

export async function createProject(db: Client, identity: Identity, input: unknown) {
  const body = object(input);
  const title = boundedText(body.title, 120, "project name");
  const id = boundedText(body.id, 36, "workspace identifier");
  if (!uuidPattern.test(id)) throw new CloudError(400, "Invalid workspace identifier.");
  const prior = (await db.query<{ owner_id: string }>("SELECT owner_id FROM studio_cloud.projects WHERE id = $1", [id])).rows[0];
  if (prior?.owner_id === identity.id) return access(db, id);
  const owned = (await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM studio_cloud.projects WHERE owner_id = $1", [identity.id])).rows[0]!;
  if (owned.count >= 32) throw new CloudError(413, "Your cloud workspace storage quota is full.");
  const added = await db.query("INSERT INTO studio_cloud.projects (id, owner_id, title) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [id, identity.id, title]);
  if (!added.rowCount) throw new CloudError(409, "Workspace identifier already exists.");
  return access(db, id);
}

export async function state(db: Client, id: string, revision?: number) {
  await db.query("SELECT pg_advisory_xact_lock_shared(1, hashtext($1))", [id]);
  const info = await access(db, id, undefined, true);
  if (revision !== undefined && revision > info.revision) throw new CloudError(404, "Revision unavailable.");
  const history = revision === undefined ? undefined : await loadHistory(db, id);
  const document = history ? atRevision(history, revision!) :
    (await db.query<{ contents: CloudDocument }>("SELECT contents FROM studio_cloud.documents WHERE project_id = $1", [id])).rows[0]?.contents ?? {};
  return { ...info, revision: revision ?? info.revision, document };
}

async function loadHistory(db: Client, id: string) {
  return (await db.query<Revision>(`SELECT ${revisionFields} FROM studio_cloud.revisions WHERE project_id = $1 ORDER BY revision`, [id])).rows;
}

function atRevision(history: Revision[], revision: number) {
  let document: CloudDocument = {};
  for (const row of history) {
    if (row.revision > revision) break;
    document = applyChanges(document, row.changes);
  }
  return document;
}

async function writeRevision(db: Client, id: string, identity: Identity, head: number, operationId: string,
  digest: string, changes: Changes, maxHistoryBytes: number, revertedRevision: number | null) {
  const previous = (await db.query<{ contents: CloudDocument }>("SELECT contents FROM studio_cloud.documents WHERE project_id = $1", [id])).rows[0]?.contents ?? {};
  const next = applyChanges(previous, changes);
  const encoded = JSON.stringify(changes);
  const { title, digests } = documentMetadata(next);
  const assets = await db.query("SELECT 1 FROM studio_cloud.assets WHERE project_id = $1 AND digest = ANY($2::text[])", [id, digests]);
  if (assets.rowCount !== digests.length) throw new CloudError(409, "Upload the missing project recordings before syncing this revision.");
  const used = (await db.query<{ bytes: number }>("SELECT coalesce(sum(octet_length(changes::text)), 0)::integer AS bytes FROM studio_cloud.revisions WHERE project_id = $1", [id])).rows[0]!.bytes;
  if (used + Buffer.byteLength(encoded) > maxHistoryBytes) throw new CloudError(413, "Cloud revision storage is full. Keep a local copy or create a new workspace.");
  const revision = head + 1;
  await db.query(`INSERT INTO studio_cloud.documents (project_id, contents) VALUES ($1,$2)
    ON CONFLICT (project_id) DO UPDATE SET contents = EXCLUDED.contents`, [id, JSON.stringify(next)]);
  await db.query("UPDATE studio_cloud.projects SET revision = $2, title = $3, updated_at = now() WHERE id = $1", [id, revision, title]);
  await db.query(`INSERT INTO studio_cloud.revisions(project_id, revision, operation_id, author_id, digest, changes, reverted_revision)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, revision, operationId, identity.id, digest, encoded, revertedRevision]);
  return { revision, head: revision };
}

export async function commit(db: Client, identity: Identity, id: string, input: unknown, maxHistoryBytes: number) {
  const body = object(input);
  const operationId = boundedText(body.operationId, 36, "operation identifier");
  if (!uuidPattern.test(operationId)) throw new CloudError(400, "Invalid operation identifier.");
  const base = integer(body.baseRevision, "base revision");
  const changes = body.changes === undefined ? undefined : readChanges(body.changes);
  const undo = body.undoRevision === undefined ? undefined : integer(body.undoRevision, "revision to undo");
  const restore = body.restoreRevision === undefined ? undefined : integer(body.restoreRevision, "revision to restore");
  if ([changes, undo, restore].filter(value => value !== undefined).length !== 1) throw new CloudError(400, "Choose a change, undo or restore.");
  const digest = sha256(JSON.stringify({ base, changes, undo, restore }));
  await projectLock(db, id);
  const info = await access(db, id, restore === undefined ? ["owner", "editor"] : ["owner"], true);
  const existing = (await db.query<{ revision: number; digest: string }>("SELECT revision, digest FROM studio_cloud.revisions WHERE project_id = $1 AND operation_id = $2", [id, operationId])).rows[0];
  if (existing) {
    if (existing.digest !== digest) throw new CloudError(409, "This operation identifier was used for different changes.");
    return { revision: existing.revision, head: info.revision };
  }
  if (base > info.revision) throw new CloudError(409, "The base revision is unavailable.", { head: info.revision });
  if (info.revision >= 2000) throw new CloudError(413, "Cloud revision history is full. Keep a local copy or create a new workspace.");
  if (changes) {
    const collisions = (await db.query<{ section: string }>(`SELECT DISTINCT jsonb_object_keys(changes) AS section
      FROM studio_cloud.revisions WHERE project_id = $1 AND revision > $2 AND changes ?| $3::text[]`, [id, base, Object.keys(changes)])).rows;
    const overlapping = collisions.map(row => row.section).filter(section => Object.hasOwn(changes, section));
    if (overlapping.length) throw new CloudError(409, "A collaborator changed the same project section. Both versions are preserved.", { head: info.revision, sections: overlapping });
    return writeRevision(db, id, identity, info.revision, operationId, digest, changes, maxHistoryBytes, null);
  }
  const history = await loadHistory(db, id);
  const target = history.find(row => row.revision === (undo ?? restore));
  if (!target) throw new CloudError(404, "Revision unavailable.");
  const current = atRevision(history, info.revision);
  if (undo !== undefined) {
    if (target.authorId !== identity.id || target.revertedRevision !== null || history.some(row => row.revertedRevision === undo)) {
      throw new CloudError(403, "Only your own active revision can be undone.");
    }
    const keys = Object.keys(target.changes);
    const later = history.filter(row => row.revision > undo);
    if (later.some(row => keys.some(key => Object.hasOwn(row.changes, key)))) {
      throw new CloudError(409, "Another revision changed one of these sections. Undo would overwrite it.");
    }
    const before = atRevision(history, undo - 1);
    return writeRevision(db, id, identity, info.revision, operationId, digest,
      Object.fromEntries(keys.map(key => [key, before[key] ?? null])), maxHistoryBytes, undo);
  }
  if (base !== info.revision) throw new CloudError(409, "The project changed. Refresh before restoring a revision.");
  const snapshot = atRevision(history, target.revision);
  const keys = [...new Set([...Object.keys(snapshot), ...Object.keys(current)])];
  return writeRevision(db, id, identity, info.revision, operationId, digest,
    Object.fromEntries(keys.map(key => [key, snapshot[key] ?? null])), maxHistoryBytes, null);
}

export async function invite(db: Client, id: string, input: unknown) {
  await projectLock(db, id);
  await access(db, id, ["owner"]);
  const body = object(input);
  const email = boundedText(body.email, 254, "invite email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new CloudError(400, "Invalid invite email.");
  const role = memberRole(body.role);
  await db.query("DELETE FROM studio_cloud.invitations WHERE project_id = $1 AND (expires_at <= now() OR email = $2)", [id, email]);
  const pending = (await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM studio_cloud.invitations WHERE project_id = $1", [id])).rows[0]!;
  if (pending.count >= 64) throw new CloudError(429, "Too many pending invitations.");
  const code = randomBytes(32).toString("base64url");
  await db.query("INSERT INTO studio_cloud.invitations(digest, project_id, email, role, export_allowed) VALUES ($1,$2,$3,$4,$5)",
    [sha256(code), id, email, role, body.canCopy === true]);
  return { code, expiresInHours: 24 };
}

export async function redeem(db: Client, input: unknown) {
  const code = boundedText(object(input).code, 43, "invitation code");
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw new CloudError(404, "Invitation unavailable.");
  const row = (await db.query<{ id: string | null }>("SELECT studio_cloud.accept_invite($1) AS id", [sha256(code)])).rows[0];
  if (!row?.id) throw new CloudError(404, "Invitation unavailable or expired for this email.");
  return access(db, row.id);
}

export function memberRole(value: unknown) {
  if (value !== "editor" && value !== "contributor" && value !== "listener") throw new CloudError(400, "Invalid collaborator role.");
  return value;
}

function cursor(value: unknown) {
  const body = object(value);
  const id = (field: unknown) => {
    if (field === undefined || field === null) return null;
    if (typeof field !== "string" || !entityId.test(field)) throw new CloudError(400, "Invalid comment or cursor target.");
    return field;
  };
  const beat = body.beat ?? null;
  if (beat !== null && (typeof beat !== "number" || !Number.isFinite(beat) || beat < 0 || beat > 100_000)) {
    throw new CloudError(400, "Invalid cursor beat.");
  }
  const trackId = id(body.trackId);
  const clipId = id(body.clipId);
  if (clipId && !trackId) throw new CloudError(400, "Select a track for the clip comment.");
  return { trackId, clipId, beat };
}

export async function presence(db: Client, actor: string, id: string, input: unknown) {
  await access(db, id);
  const { trackId, beat } = cursor(input);
  await db.query(`INSERT INTO studio_cloud.presence(project_id, user_id, track_id, beat) VALUES ($1,$2,$3,$4)
    ON CONFLICT (project_id,user_id) DO UPDATE SET track_id = EXCLUDED.track_id, beat = EXCLUDED.beat, seen_at = now()`, [id, actor, trackId, beat]);
}

export async function postMessage(db: Client, actor: string, id: string, input: unknown) {
  await projectLock(db, id);
  await access(db, id, ["owner", "editor", "contributor"]);
  const body = object(input);
  const message = boundedText(body.message, 1000, "message");
  const { trackId, clipId, beat } = cursor(body);
  const count = (await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM studio_cloud.messages WHERE project_id = $1", [id])).rows[0]!.count;
  if (count >= 5000) throw new CloudError(413, "Project message storage is full.");
  const key = body.id === undefined ? randomUUID() : boundedText(body.id, 36, "message identifier");
  if (!uuidPattern.test(key)) throw new CloudError(400, "Invalid message identifier.");
  const stored = await db.query(`INSERT INTO studio_cloud.messages(project_id,id,author_id,body,track_id,clip_id,beat)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, [id, key, actor, message, trackId, clipId, beat]);
  if (!stored.rowCount) throw new CloudError(409, "This message identifier is already in use.");
  return { id: key };
}

export async function activity(db: Client, id: string) {
  const info = await access(db, id);
  const online = (await db.query(`SELECT p.user_id AS "userId", p.track_id AS "trackId", p.beat, p.seen_at AS "seenAt"
    FROM studio_cloud.presence p WHERE p.project_id = $1 AND p.seen_at >= now() - interval '25 seconds'
    AND (EXISTS (SELECT 1 FROM studio_cloud.projects WHERE id = p.project_id AND owner_id = p.user_id)
      OR studio_cloud.active_member(p.project_id, p.user_id))
    ORDER BY p.seen_at DESC LIMIT 64`, [id])).rows;
  const messages = (await db.query(`SELECT id, author_id AS "authorId", body, track_id AS "trackId", clip_id AS "clipId", beat, created_at AS "createdAt"
    FROM studio_cloud.messages WHERE project_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100`, [id])).rows;
  const revisions = info.canCopy ? (await db.query(`SELECT revision, author_id AS "authorId", created_at AS "createdAt", reverted_revision AS "revertedRevision"
    FROM studio_cloud.revisions WHERE project_id = $1 ORDER BY revision DESC LIMIT 100`, [id])).rows : [];
  return { ...info, online, messages, revisions };
}
