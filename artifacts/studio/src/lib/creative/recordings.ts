import { getStore, makeId, makeTrack } from "../../store";
import { audio } from "../audio/engine";
import loopGrid from "./loopGrid.json";
import { verifiedDuration } from "./recordingAudio";
import type { VaultRecording } from "./recordingCatalog";

export { fetchRecording } from "./recordingAudio";

export function gridFor(item: VaultRecording) {
  return loopGrid.loops.find(
    (grid) => grid.id === item.id && grid.sha256 === item.sha256,
  );
}

export async function fitLoop(
  item: VaultRecording,
  blob: Blob,
  bpm: number,
  signal: AbortSignal,
) {
  const durationSec = verifiedDuration(item, blob);
  if (item.kind !== "loop" || !item.bpm || !Number.isFinite(bpm) || bpm <= 0)
    throw new Error("Choose a loop with a known tempo.");
  const grid = gridFor(item);
  if (
    !grid ||
    grid.bpm !== item.bpm ||
    grid.endExclusive !== Math.round(durationSec * item.sampleRate)
  )
    throw new Error("The loop grid does not match this recording.");
  const beats = grid.bars * grid.timeSignature[0];
  if (Math.abs((durationSec * item.bpm) / 60 - beats) > 0.001)
    throw new Error("The loop does not end on its grid.");
  const { stretchRegion } = await import("../audio/stretchJob");
  signal.throwIfAborted();
  const rendered = await stretchRegion(
    {
      id: item.id,
      start: 0,
      durationSec,
      sourceDurationSec: durationSec,
      blob,
    },
    (beats * 60) / bpm,
    signal,
  );
  return { ...rendered, source: blob, bpm };
}

/** Keep the original WAV, tempo and pitch. No URL is needed once the clip belongs to the project. */
export function insertRecording(
  item: VaultRecording,
  blob: Blob,
  target?: {
    id?: string;
    beat: number;
    fitted?: Awaited<ReturnType<typeof fitLoop>>;
  },
): void {
  const store = getStore();
  const { project, isRecording, countingIn } = store.state;
  if (isRecording || countingIn)
    throw new Error("Finish recording before adding a Sound Vault recording.");
  const existing = project.tracks.find((track) => track.id === target?.id);
  if (target?.id !== undefined && existing?.kind !== "vocals")
    throw new Error("Drop this recording onto an audio track.");
  const durationSec = verifiedDuration(item, blob);
  const start = Math.max(
    0,
    Math.round((target?.beat ?? audio.positionBeats()) * 4) / 4,
  );
  if (!Number.isFinite(start))
    throw new Error("Choose a position on the timeline.");
  const track = existing
    ? { ...existing }
    : makeTrack("vocals", item.name, "clean");
  if (!existing) {
    track.fx = { reverb: 0, delay: 0, filter: 1 };
    track.meta = { ...track.meta, sourceLabel: "Sound Vault" };
  }
  const id = makeId();
  track.audioClips = [
    ...track.audioClips,
    {
      id,
      name: item.name,
      start,
      durationSec,
      sourceDurationSec: durationSec,
      blobKey: `${project.id}:${track.id}:${id}`,
      blob,
    },
  ];
  const fitted = target?.fitted;
  if (
    fitted &&
    (existing || fitted.source !== blob || fitted.bpm !== project.bpm)
  )
    throw new Error("Preview the loop again at the new tempo.");
  const tracks = existing
    ? project.tracks.map((candidate) =>
        candidate.id === existing.id ? track : candidate,
      )
    : [...project.tracks, track];
  let focus = track.id,
    clipId = id;
  if (fitted) {
    track.muted = true;
    const label = item.name + " · " + project.bpm + " BPM";
    const wet = makeTrack("vocals", label, "clean");
    wet.fx = { reverb: 0, delay: 0, filter: 1 };
    wet.meta = { ...wet.meta, sourceLabel: "Sound Vault" };
    focus = wet.id;
    clipId = makeId();
    wet.audioClips = [
      {
        id: clipId,
        name: label,
        start,
        durationSec: fitted.durationSec,
        sourceDurationSec: fitted.durationSec,
        blobKey: [project.id, focus, clipId].join(":"),
        blob: fitted.blob,
      },
    ];
    tracks.push(wet);
  }
  const bars = Math.ceil(
    (start + ((fitted?.durationSec ?? durationSec) * project.bpm) / 60 - 1e-6) /
      4,
  );
  const extend =
    bars > project.bars && !store.state.isPlaying ? { bars } : undefined;
  if (
    !store.commitTrackEdit(
      tracks,
      `Vault: ${item.name}`,
      focus,
      undefined,
      extend,
    )
  ) {
    throw new Error("This recording could not be added.");
  }
  if (!extend && bars > project.bars) store.patchProject({ bars });
  store.selectClip(clipId);
  store.setStatus(`Added ${item.name} from Sound Vault.`, "info");
}
