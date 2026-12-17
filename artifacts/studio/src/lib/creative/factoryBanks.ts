import { importSfz } from "../audio/instrumentImport";
import { readVaultBytes, fetchRecording } from "./recordingAudio";
import { loadRecordingCatalog } from "./recordingCatalog";
import acoustic from "./acoustic.json";
import { getStore, makeId, makeTrack } from "../../store";
import type { DrumPadSamplePiece, SampleLibraryItem } from "../../types";
import { ensemble, groups } from "./ensembles";
import { midiTrack } from "./vaultArrangement";

const chamber = ["Upright piano · 14.13 MiB", "Cello spiccato · 8.12 MiB"];
export const packs = [
  ...groups.map(name => name+" · 16 bars of MIDI"),
  "Clarinet staccato · 2.43 MiB", "Contrabass pizzicato · 5.60 MiB",
  "SDB kit · 7 pads", "Synth kit · 7 pads", "X0X 1 kit · 7 pads", "X0X 2 kit · 7 pads",
  ...chamber,
];
const pads: [DrumPadSamplePiece, string][] = [["kick","Kick"],["snare","Snare"],["hat","Closed hi-hat"],
  ["ohat","Open hi-hat"],["clap","Clap"],["tomLow","Low tom"],["tomHigh","High tom"]];

export async function loadPack(choice: number, signal: AbortSignal) {
  const store = getStore();
  const { project, projectLoadRevision } = store.state;
  function check() {
    signal.throwIfAborted();
    if (store.state.projectLoadRevision !== projectLoadRevision || project.id !== store.state.project.id ||
      store.state.isPlaying || store.state.isRecording || store.state.countingIn) {
      throw Error("Stop playback and retry in the intended project.");
    }
  }
  check();
  const label = packs[choice];
  if (!label) throw Error("Unknown pack.");
  const name = label.split(" · ")[0];
  if (choice < groups.length) {
    const tracks = ensemble(name, makeId).map(({ asset, clips }) => ({
      ...midiTrack(asset), volume:.49, noteClips: clips,
    }));
    const timeline = { bars: Math.max(project.bars,16) };
    if (!store.commitTrackEdit([...project.tracks,...tracks], "Add "+name, tracks[0].id, undefined, timeline)) throw Error("Unable to add arrangement.");
    return;
  }
  const library: SampleLibraryItem[] = [];
  const winds = choice === groups.length;
  const study = chamber.indexOf(label);
  const isKit = choice >= groups.length + 2 && study < 0;
  const track = isKit ? makeTrack("drums",name,"electronic") : winds || study >= 0 ? makeTrack("piano",name,"synth") : makeTrack("bass",name,"finger");
  const key = (id: string) => project.id+":sample:"+id;
  if (isKit) {
    const catalog = await loadRecordingCatalog();
    track.padSamples = {};
    for (const [pad, hit] of pads) {
      check();
      const item = catalog.find(row => row.collection === "Stargate" && row.name === hit+" · "+name);
      if (!item) throw Error("Kit unavailable in this catalog.");
      const blob = await fetchRecording(item,signal);
      const id = makeId();
      track.padSamples[pad] = key(id);
      library.push({ id, name:item.name, blob, blobKey:key(id), durationSec:item.durationSec, createdAt:Date.now() });
    }
  } else {
    const rows = study >= 0
      ? (await import("./afterglow.json")).default.filter(x => x.instrument === (study === 0 ? "upright" : "spiccato"))
      : acoustic.filter(x => x.instrument === (winds ? "clarinet-staccato" : "contrabass-pizzicato"));
    const lines = [study >= 0 ? "<global> loop_mode=no_loop" : "<global> loop_mode=one_shot"];
    const bank = study >= 0 ? "afterglow" : "acoustic";
    const files: File[] = [];
    for (const row of rows) {
      check();
      const path = row.sha256+".wav";
      const response = await fetch(import.meta.env.BASE_URL+bank+"/audio/"+path,
        { mode:"same-origin", redirect:"error", credentials:"omit", signal });
      const data = await readVaultBytes(response,row.bytes,signal,true);
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",data));
      if (Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("") !== row.sha256) throw Error("Instrument checksum mismatch.");
      files.push(new File([data],path,{type:"audio/wav"}));
      const articulation = "roundRobin" in row
        ? "seq_length=2 seq_position="+row.roundRobin : "ampeg_release="+row.release;
      lines.push(`<region> sample=${path} lokey=${row.lowMidi} hikey=${row.highMidi} pitch_keycenter=${row.rootMidi} lovel=${row.lowVelocity} hivel=${row.highVelocity} ${articulation}`);
    }
    const { instrument, samples } = await importSfz(new File([lines.join("\n")],name+".sfz"),files,signal);
    library.push(...samples.map(s => ({...s,blobKey:key(s.id)})));
    const definition = instrument.definition!;
    const assets = definition.assets.map((asset,i)=>({...asset,blobKey:library[i].blobKey}));
    track.sampleInstrument = { ...instrument, blobKey:assets[0].blobKey, definition:{...definition,assets} };
  }
  check();
  const current = store.state.project;
  if (!store.commitTrackEdit([...current.tracks,track], "Add "+name,track.id,undefined,
    { samples:[...current.samples ?? [],...library] })) throw Error("Unable to add instrument.");
}
