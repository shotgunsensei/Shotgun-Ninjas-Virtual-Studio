import type { Project, SampleLibraryItem, Track } from "../../types";
import { instrumentSampleKeys, MAX_INSTRUMENT_PCM_BYTES } from "./multisampleDefinition";
import { inspectInstrumentWave, instrumentPcmBytes } from "./instrumentWave";

export type MissingSampleEntry =
  | {
      kind: "library";
      sampleId: string;
      blobKey: string;
      name: string;
    }
  | {
      kind: "clip";
      sampleId: string;
      blobKey: string;
      name: string;
      trackId: string;
      trackName: string;
    };

export type MissingSampleRecoveryPatch =
  | { kind: "library"; samples: SampleLibraryItem[] }
  | { kind: "clip"; tracks: Track[] };

export type MissingSampleSkipPatch = {
  action: "muted" | "skipped";
  tracks?: Track[];
};

export function missingSampleEntryKey(entry: MissingSampleEntry): string {
  return entry.kind === "clip"
    ? `clip:${entry.trackId}:${entry.sampleId}:${entry.blobKey}`
    : `library:${entry.sampleId}:${entry.blobKey}`;
}

function findLibrarySample(
  project: Project,
  entry: Extract<MissingSampleEntry, { kind: "library" }>,
): SampleLibraryItem | undefined {
  return (project.samples ?? []).find(
    (sample) =>
      sample.id === entry.sampleId && sample.blobKey === entry.blobKey,
  );
}

function findAudioClip(
  project: Project,
  entry: Extract<MissingSampleEntry, { kind: "clip" }>,
) {
  const track = project.tracks.find((candidate) => candidate.id === entry.trackId);
  const clip = track?.audioClips.find(
    (candidate) =>
      candidate.id === entry.sampleId && candidate.blobKey === entry.blobKey,
  );
  return { track, clip };
}

/** Verify a replacement against all mapped instruments before any durable write. */
export async function preflightMappedSampleRecovery(
  project: Project,
  entry: MissingSampleEntry,
  blob: Blob,
): Promise<void> {
  if (entry.kind !== "library") return;
  const library = new Map((project.samples ?? []).map((sample) => [sample.blobKey, sample.blob]));
  for (const track of project.tracks) {
    const definition = track.sampleInstrument?.definition;
    const asset = definition?.assets.find((candidate) => candidate.blobKey === entry.blobKey);
    if (!definition || !asset) continue;

    const replacement = await inspectInstrumentWave(blob, asset.path);
    const duration = replacement.frames / replacement.sampleRate;
    const invalidLoop = definition.zones.find((zone) =>
      zone.sampleId === asset.id && zone.loop && zone.loop.end > duration,
    )?.loop;
    if (invalidLoop) {
      throw new Error(`“${asset.path}” must be at least ${invalidLoop.end.toFixed(3)} s to preserve the loop on “${track.name}”.`);
    }

    let estimatedBytes = instrumentPcmBytes(replacement, Math.max(48_000, replacement.sampleRate));
    for (const other of definition.assets) {
      if (other === asset) continue;
      const current = library.get(other.blobKey);
      if (!current) continue;
      const info = await inspectInstrumentWave(current, other.path).catch(() => undefined);
      if (info) estimatedBytes += instrumentPcmBytes(info, Math.max(48_000, info.sampleRate));
    }
    if (estimatedBytes > MAX_INSTRUMENT_PCM_BYTES) {
      throw new Error(`The replacement would exceed the 96 MiB decoded audio budget for “${track.name}”.`);
    }
  }
}

/**
 * Build the narrow project patch that puts a recovered Blob back on the exact
 * library item or arrangement clip which produced the missing-sample entry.
 * Matching both the owner and blob key prevents duplicate clip ids from
 * hydrating the wrong track.
 */
export function buildMissingSampleRecoveryPatch(
  project: Project,
  entry: MissingSampleEntry,
  blob: Blob,
  decodedDurationSec: number,
): MissingSampleRecoveryPatch {
  if (!Number.isFinite(decodedDurationSec) || decodedDurationSec <= 0) {
    throw new Error("The selected file does not contain playable audio.");
  }

  if (entry.kind === "library") {
    const target = findLibrarySample(project, entry);
    if (!target) {
      throw new Error(
        `“${entry.name}” is no longer the missing sample in this project.`,
      );
    }
    return {
      kind: "library",
      samples: (project.samples ?? []).map((sample) =>
        sample === target
          ? { ...sample, blob, durationSec: decodedDurationSec }
          : sample,
      ),
    };
  }

  const { track, clip } = findAudioClip(project, entry);
  if (!track || !clip) {
    throw new Error(
      `“${entry.name}” is no longer the missing clip on ${entry.trackName}.`,
    );
  }
  return {
    kind: "clip",
    tracks: project.tracks.map((candidate) =>
      candidate === track
        ? {
            ...candidate,
            audioClips: candidate.audioClips.map((audioClip) =>
              audioClip === clip
                ? {
                    ...audioClip,
                    blob,
                    sourceDurationSec: decodedDurationSec,
                  }
                : audioClip,
            ),
          }
        : candidate,
    ),
  };
}

export function isMissingSampleRecovered(
  project: Project,
  entry: MissingSampleEntry,
  blob: Blob,
): boolean {
  if (entry.kind === "library") {
    return findLibrarySample(project, entry)?.blob === blob;
  }
  return findAudioClip(project, entry).clip?.blob === blob;
}

/** Build the exact track mute needed by the wizard's explicit skip action. */
export function buildMissingSampleSkipPatch(
  project: Project,
  entry: MissingSampleEntry,
): MissingSampleSkipPatch {
  if (entry.kind === "clip") {
    const { track, clip } = findAudioClip(project, entry);
    if (!track || !clip) {
      throw new Error(
        `“${entry.name}” is no longer the missing clip on ${entry.trackName}.`,
      );
    }
    return {
      action: "muted",
      tracks: project.tracks.map((candidate) =>
        candidate === track ? { ...candidate, muted: true } : candidate,
      ),
    };
  }

  const target = findLibrarySample(project, entry);
  if (!target) {
    throw new Error(
      `“${entry.name}” is no longer the missing sample in this project.`,
    );
  }
  const owners = project.tracks.filter((track) =>
    (track.sampleInstrument !== undefined && instrumentSampleKeys(track.sampleInstrument).includes(entry.blobKey)) ||
    Object.values(track.padSamples ?? {}).includes(entry.blobKey),
  );
  if (owners.length === 0) return { action: "skipped" };
  const ownerIds = new Set(owners.map((track) => track.id));
  return {
    action: "muted",
    tracks: project.tracks.map((track) =>
      ownerIds.has(track.id) ? { ...track, muted: true } : track,
    ),
  };
}
