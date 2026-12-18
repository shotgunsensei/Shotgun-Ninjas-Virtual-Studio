import { withoutCabinetAudio, missingCabinets } from "../audio/cabinetResponse";
import type { Project } from "../../types";
import { APP_NAME, APP_URL, APP_VERSION, CREATED_WITH } from "../version";
import type { ProjectExportMode, ProjectJson } from "./db";
import { missingInstrumentSamplePlaceholders, projectWriteSchemaVersion } from "./migrate";

// Keep the size preview and writer on the same portable format.
export function projectEnvelope(
  project: Project,
  mode: ProjectExportMode,
  media: Pick<ProjectJson["project"], "tracks" | "samples" | "chopLab">,
): ProjectJson {
  const now = Date.now();
  const schemaVersion = projectWriteSchemaVersion(project);
  return {
    format: "shotgun-ninjas-studio-project",
    version: mode === "project-compact" ? 3 : 2,
    brand: {
      createdWith: CREATED_WITH,
      appName: APP_NAME,
      appUrl: APP_URL,
      appVersion: APP_VERSION,
      schemaVersion,
      exportedAt: now,
      exportMode: mode,
    },
    project: {
      ...project,
      ...(mode === "project-only" && project.mixerBuses ? { mixerBuses: withoutCabinetAudio(project.mixerBuses) } : {}),
      schemaVersion,
      createdAt: project.createdAt ?? project.updatedAt ?? now,
      updatedAt: now,
      ...media,
    },
  };
}

/** Build the same compact metadata for Producer review and export. The
 * checksum placeholder has a fixed width. No media bytes are read here. */
export function compactBackupPlan(project: Project) {
  let complete = !missingCabinets(project.mixerBuses).length && !missingInstrumentSamplePlaceholders(project.tracks, project.samples ?? []).length;
  const blobs: Blob[] = [];
  const indices = new Map<Blob, number>();
  function index(blob?: Blob): number | undefined {
    if (!blob?.size) {
      complete = false;
      return undefined;
    }
    const prior = indices.get(blob);
    if (prior !== undefined) return prior;
    indices.set(blob, blobs.length);
    return blobs.push(blob) - 1;
  }
  const tracks = project.tracks.map((track) => ({
    ...track,
    audioClips: track.audioClips.map(({ blob, ...clip }) => ({ ...clip, mediaIndex: index(blob) })),
  }));
  const samples = (project.samples ?? []).map(({ blob, ...sample }) => ({ ...sample, mediaIndex: index(blob) }));
  let chopLab;
  if (project.chopLab) {
    const { sampleBlob, ...state } = project.chopLab;
    chopLab = {
      ...state,
      mediaIndex: sampleBlob || state.sampleName ? index(sampleBlob) : undefined,
    };
  }
  const sources = blobs.map((blob) => ({
    mimeType: blob.type || "application/octet-stream",
    bytes: blob.size,
    base64: "",
    checksum: "00000000",
  }));
  const payload = { ...projectEnvelope(project, "project-compact", { tracks, samples, chopLab }), sources };
  const bytes = new Blob([JSON.stringify(payload)]).size +
    blobs.reduce((sum, blob) => sum + 4 * Math.ceil(blob.size / 3), 0);
  return { payload, blobs, bytes, complete };
}

// A source is written once per track and once per independently relinkable
// sample. Count those writes so a tiny table cannot fan out across thousands
// of destination owners and exhaust local storage during restoration.
export function compactRestoreBytes({ project, sources }: ProjectJson): number {
  let bytes = 0;
  function count(index?: number) {
    if (index !== undefined) bytes += sources![index].bytes;
  }
  for (const track of project.tracks) {
    for (const index of new Set((track.audioClips ?? []).map((c) => c.mediaIndex))) count(index);
  }
  for (const sample of project.samples ?? []) count(sample.mediaIndex);
  count(project.chopLab?.mediaIndex);
  return bytes;
}
