import { getStore, makeId, makeTrack } from "../../store";
import type { FxModuleId, FxModuleSettings, Track } from "../../types";
import { audio } from "../audio/engine";
import { vaultClip, vaultFile, type VaultAsset } from "./vault";

export function canInsertVault(asset: VaultAsset, track: Track) {
  switch (asset.recipe.type) {
    case "one-shot": return track.kind === "vocals";
    case "drum-pattern": return track.kind === "drums";
    case "chords": case "melody": return track.kind === "piano" || track.kind === "guitar" || track.kind === "bass";
    case "instrument": return false;
    case "effect": return true;
  }
}

export function insertVaultAsset(asset: VaultAsset, target?: { id: string; beat: number }, transpose = 0) {
  const store = getStore();
  const { project } = store.state;
  if (store.state.isRecording || store.state.countingIn) throw new Error("Finish recording before adding an asset.");
  const existing = project.tracks.find(track => track.id === target?.id);
  if (target && (!existing || !canInsertVault(asset, existing))) throw new Error("This asset needs a compatible arrangement track.");
  const { recipe } = asset;
  if (recipe.type === "effect") {
    const track = existing ?? project.tracks.find(track => track.id === store.state.selectedTrackId);
    if (!track) throw new Error("Select a track to apply this effect preset.");
    for (const [module, settings] of Object.entries(recipe.effects) as [FxModuleId, FxModuleSettings][]) store.setFxModule(track.id, module, settings);
    store.setStatus(`Applied ${asset.name} to ${track.name}.`, "info");
    return;
  }
  const track = existing ? { ...existing } : (recipe.type === "one-shot" ? makeTrack("vocals", asset.name, "clean") :
    recipe.type === "drum-pattern" ? makeTrack("drums", asset.name, "acoustic") : makeTrack("piano", asset.name, "synth"));
  const start = Math.max(0, Math.round((target?.beat ?? audio.positionBeats()) * 4) / 4);
  const id = makeId();
  const clip = vaultClip(asset, id, start, transpose);
  let end = start;
  if (clip) { track.noteClips = existing ? [...existing.noteClips, clip] : [clip]; end += clip.length; }
  if (recipe.type === "one-shot") {
    const file = vaultFile(asset);
    const durationSec = (file.bytes.byteLength - 44) / (2 * 44_100);
    track.audioClips = [...track.audioClips, { id, start, durationSec, sourceDurationSec: durationSec, blobKey: `${project.id}:${track.id}:${id}`, blob: new Blob([file.bytes], { type: file.type }) }];
    end += durationSec * project.bpm / 60;
  }
  if (recipe.type === "instrument") track.sound = recipe.sound;
  const tracks = existing ? project.tracks.map(candidate => candidate.id === existing.id ? track : candidate) : [...project.tracks, track];
  if (!store.commitTrackEdit(tracks, `Vault: ${asset.name}`, track.id)) throw new Error("This asset could not be added.");
  if (end > project.bars * 4) store.patchProject({ bars: Math.ceil(end / 4) });
  if (clip || recipe.type === "one-shot") store.selectClip(id);
  store.setStatus(`Added ${asset.name} from Sound Vault.`, "info");
}
