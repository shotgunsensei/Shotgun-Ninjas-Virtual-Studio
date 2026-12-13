import { getStore, makeId, makeTrack } from "../../store";
import { audio } from "../audio/engine";
import { verifiedDuration } from "./recordingAudio";
import type { VaultRecording } from "./recordingCatalog";

export { fetchRecording } from "./recordingAudio";

/** Keep the original WAV, tempo and pitch. No URL is needed once the clip belongs to the project. */
export function insertRecording(item: VaultRecording, blob: Blob, target?: { id?: string; beat: number }): void {
  const store = getStore();
  const { project, isRecording, countingIn } = store.state;
  if (isRecording || countingIn) throw new Error("Finish recording before adding a Sound Vault recording.");
  const existing = project.tracks.find(track => track.id === target?.id);
  if (target?.id !== undefined && existing?.kind !== "vocals") throw new Error("Drop this recording onto an audio track.");
  const durationSec = verifiedDuration(item, blob);
  const start = Math.max(0, Math.round((target?.beat ?? audio.positionBeats()) * 4) / 4);
  if (!Number.isFinite(start)) throw new Error("Choose a position on the timeline.");
  const track = existing ? { ...existing } : makeTrack("vocals", item.name, "clean");
  if (!existing) {
    track.fx = { reverb: 0, delay: 0, filter: 1 };
    track.meta = { ...track.meta, sourceLabel: "Sound Vault" };
  }
  const id = makeId();
  track.audioClips = [...track.audioClips, {
    id, name: item.name, start, durationSec, sourceDurationSec: durationSec,
    blobKey: `${project.id}:${track.id}:${id}`, blob,
  }];
  const tracks = existing
    ? project.tracks.map(candidate => candidate.id === existing.id ? track : candidate)
    : [...project.tracks, track];
  if (!store.commitTrackEdit(tracks, `Vault: ${item.name}`, track.id)) {
    throw new Error("This recording could not be added.");
  }
  const bars = Math.ceil((start + durationSec * project.bpm / 60) / 4);
  if (bars > project.bars) store.patchProject({ bars });
  store.selectClip(id);
  store.setStatus(`Added ${item.name} from Sound Vault.`, "info");
}
