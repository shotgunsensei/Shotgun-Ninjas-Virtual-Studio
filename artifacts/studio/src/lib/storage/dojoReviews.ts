import { openDB, type DBSchema } from "idb";
import type { Project } from "../../types";
import { parseProjectJson, projectToJson, saveProject, summarizeProjectJson } from "./db";
import { MAX_JSON_IMPORT_BYTES } from "./importValidation";
import { blobContentFingerprint } from "./performanceGuards";

export interface ReviewComment {
  id: string;
  author: string;
  text: string;
  beat: number;
  createdAt: number;
}

interface ReviewHeader {
  format: "shotgun-ninjas-dojo";
  version: 1;
  id: string;
  projectName: string;
  beatCount: number;
  snapshotHash: string;
  createdAt: number;
  comments: ReviewComment[];
}

export interface DojoReview extends ReviewHeader {
  sourceProjectId?: string;
  snapshot: Blob;
}

interface ReviewDb extends DBSchema {
  reviews: { key: string; value: DojoReview };
}

const HEADER_LIMIT = 4 * 1024 * 1024;
const COMMENT_LIMIT = 1024;
const ID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const HASH = /^sha256:[\da-f]{64}:\d+:application\/json$/;
let db: ReturnType<typeof openDB<ReviewDb>> | undefined;
const reviewDb = () => db ??= openDB<ReviewDb>("shotgun-ninjas-dojo", 1, {
  upgrade(database) { database.createObjectStore("reviews", { keyPath: "id" }); },
});

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Dojo review file.");
  return value as Record<string, unknown>;
}

function boundedText(value: unknown, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("A Dojo review has invalid or oversized text.");
  return value.trim();
}

function date(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 8.64e15) {
    throw new Error("Invalid review timestamp.");
  }
  return value;
}

function comment(value: unknown, beatCount: number): ReviewComment {
  const { id, author, text, beat, createdAt } = record(value);
  if (typeof id !== "string" || !ID.test(id) || typeof beat !== "number" || !Number.isFinite(beat) || beat < 1 || beat > beatCount + 1) {
    throw new Error("Invalid review comment ID or beat.");
  }
  return { id, author: boundedText(author, 64), text: boundedText(text, 1000), beat, createdAt: date(createdAt) };
}

export function mergeReviewComments(existing: readonly ReviewComment[], incoming: readonly ReviewComment[]): ReviewComment[] {
  const result = new Map(existing.map((note) => [note.id, note]));
  for (const note of incoming) {
    const previous = result.get(note.id);
    if (previous && (previous.author !== note.author || previous.text !== note.text ||
        previous.beat !== note.beat || previous.createdAt !== note.createdAt)) {
      throw new Error("The feedback contains conflicting comments. Local comments were preserved.");
    }
    result.set(note.id, note);
    if (result.size > COMMENT_LIMIT) throw new Error("This review has too many comments to open safely.");
  }
  return [...result.values()].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

function parseHeader(text: string): ReviewHeader {
  const { format, version, id, projectName, beatCount, snapshotHash, createdAt, comments } = record(JSON.parse(text));
  if (format !== "shotgun-ninjas-dojo" || version !== 1 || typeof id !== "string" || !ID.test(id) ||
      typeof beatCount !== "number" || !Number.isSafeInteger(beatCount) || beatCount < 1 ||
      typeof snapshotHash !== "string" || !HASH.test(snapshotHash) || !Array.isArray(comments) || comments.length > COMMENT_LIMIT) {
    throw new Error("Invalid or unsupported Dojo review file.");
  }
  return { format, version, id, projectName: boundedText(projectName, 256), beatCount,
    snapshotHash, createdAt: date(createdAt), comments: mergeReviewComments([], comments.map((note) => comment(note, beatCount))) };
}

function headerBlob(review: ReviewHeader): Blob {
  const { format, version, id, projectName, beatCount, snapshotHash, createdAt, comments } = review;
  const header = new Blob([JSON.stringify({ format, version, id, projectName, beatCount, snapshotHash, createdAt, comments }), "\n"]);
  if (header.size > HEADER_LIMIT) throw new Error("Review comments exceed the portable feedback size limit.");
  return header;
}

export function exportReview(review: DojoReview, includeProject: boolean): Blob {
  const parts = [headerBlob(review)];
  if (includeProject) parts.push(review.snapshot);
  return new Blob(parts, { type: "application/octet-stream" });
}

export async function listReviews(): Promise<DojoReview[]> {
  return (await (await reviewDb()).getAll("reviews")).sort((a, b) => b.createdAt - a.createdAt);
}

export async function createReview(project: Project): Promise<DojoReview> {
  const projectName = boundedText(project.name || "Untitled project", 256);
  const snapshot = new Blob([await projectToJson(project)], { type: "application/json" });
  const snapshotHash = await blobContentFingerprint(snapshot);
  if (!HASH.test(snapshotHash)) throw new Error("Creating a review requires SHA-256 in a secure browser context.");
  const review: DojoReview = {
    format: "shotgun-ninjas-dojo", version: 1, id: crypto.randomUUID(), projectName,
    beatCount: project.bars * 4, createdAt: Date.now(), snapshotHash, snapshot, sourceProjectId: project.id, comments: [],
  };
  await (await reviewDb()).add("reviews", review);
  return review;
}

export async function importReview(file: Blob): Promise<DojoReview> {
  if (file.size > MAX_JSON_IMPORT_BYTES + HEADER_LIMIT) throw new Error("This review file is too large for Studio.");
  const prefix = new Uint8Array(await file.slice(0, HEADER_LIMIT).arrayBuffer());
  const end = prefix.indexOf(10);
  if (end < 0) throw new Error("Dojo review header is missing or oversized.");
  const header = parseHeader(new TextDecoder("utf-8", { fatal: true }).decode(prefix.subarray(0, end)));
  const snapshot = file.slice(end + 1, file.size, "application/json");
  if (snapshot.size > MAX_JSON_IMPORT_BYTES) throw new Error("The attached project exceeds Studio's import limit.");
  if (snapshot.size) {
    if (await blobContentFingerprint(snapshot) !== header.snapshotHash) throw new Error("The attached project does not match the review fingerprint.");
    const summary = summarizeProjectJson(await snapshot.text());
    const name = (summary.project.name || "Untitled project").trim();
    if (summary.project.bars * 4 !== header.beatCount || name !== header.projectName) {
      throw new Error("The review metadata does not match the attached project.");
    }
  }
  return updateReview(header.id, (existing) => {
    if (!existing) {
      if (!snapshot.size) throw new Error("Open the original project review before importing its feedback.");
      return { ...header, snapshot };
    }
    if (existing.snapshotHash !== header.snapshotHash || existing.beatCount !== header.beatCount ||
        existing.createdAt !== header.createdAt || existing.projectName !== header.projectName) {
      throw new Error("This feedback belongs to a different review snapshot.");
    }
    return { ...existing, comments: mergeReviewComments(existing.comments, header.comments) };
  });
}

export async function addReviewComment(id: string, fields: Pick<ReviewComment, "author" | "text" | "beat">): Promise<DojoReview> {
  return updateReview(id, (existing) => {
    if (!existing) throw new Error("That review is no longer available.");
    const note = comment({ ...fields, id: crypto.randomUUID(), createdAt: Date.now() }, existing.beatCount);
    return { ...existing, comments: mergeReviewComments(existing.comments, [note]) };
  });
}

async function updateReview(id: string, update: (existing: DojoReview | undefined) => DojoReview): Promise<DojoReview> {
  const tx = (await reviewDb()).transaction("reviews", "readwrite");
  const existing = await tx.store.get(id);
  const next = update(existing);
  headerBlob(next);
  await tx.store.put(next);
  await tx.done;
  return next;
}

export async function saveReviewProject(review: DojoReview): Promise<string> {
  const project = parseProjectJson(await review.snapshot.text());
  project.name = `${project.name.slice(0, 220)} (Review)`;
  await saveProject(project);
  return project.name;
}
