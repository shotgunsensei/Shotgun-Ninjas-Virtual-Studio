import {useState} from "react";
import {getStore, useStore} from "../store";
import {presetSoundParams} from "../lib/audio/sounds/presets";
import type {MelodicPresetDef} from "../lib/audio/sounds/types";
import type {SoundParams,Track} from "../types";

// Snapshots are panel-local. Only the chosen parameters enter project history.
const alternate = {
  "shape.mica": ["Felt", {cutoff:.24, attack:.07, decay:.63, release:.36, drive:.045}],
  "shape.fog": ["Short pulse", {cutoff:.75, attack:.009, decay:.13, sustain:.14, release:.1, chorusSend:.05}],
  "shape.cinder": ["Open growl", {cutoff:.66, decay:.45, sustain:.72, release:.18, resonance:.28, drive:.36}],
  "shape.prism": ["Muted mallet", {cutoff:.32, decay:.1, sustain:0, release:.06, reverbSend:.03, delaySend:0}],
  "shape.reed": ["Wide lead", {cutoff:.79, resonance:.14, attack:.045, release:.31, chorusSend:.25, width:.7}],
  "shape.arc": ["Slow swell", {attack:.34, decay:.58, sustain:.82, release:.44, reverbSend:.22, cutoff:.38}],
} as const;

type Id = keyof typeof alternate;
export function SynthBlend({track,preset}:{track:Track;preset:MelodicPresetDef}) {
  const [name,settings]=alternate[preset.id as Id];
  const base=presetSoundParams(preset);
  const [a,setA]=useState({label:"Original",sound:base});
  const [b,setB]=useState<{label:string;sound:SoundParams}>({label:name,sound:{...base,...settings}});
  const [percent,setPercent]=useState(50);
  const busy=useStore(state=>state.isRecording||state.countingIn);
  const label="Shape "+preset.name;
  const canUndo=useStore(state=>state.undoTrackLabel===label && getStore().canUndoSoundEdit(track.id,label));
  const current={...base,...track.sound};
  const keys=Object.keys(base) as (keyof SoundParams)[];
  const sound={...base};
  for(const key of keys) sound[key]=percent===100 ? b.sound[key] :
    a.sound[key]+(b.sound[key]-a.sound[key])*percent/100;
  const undo=()=>{
    const store=getStore();
    if(store.canUndoSoundEdit(track.id,label)) store.replayTrackHistory("undo");
  };
  const apply=()=>{
    const store=getStore();
    const found=store.state.project.tracks.find(t=>t.id===track.id);
    if(!found || found.reference || found.sampleInstrument || found.presetId!==preset.id || store.state.isRecording || store.state.countingIn) return;
    store.editTrack(found.id,{sound},label);
  };
  const x=6+sound.attack*54, y=38-32*sound.sustain, z=x+8+sound.decay*41;
  const button="rounded border border-border px-1.5 py-1 hover:border-primary disabled:opacity-50";
  return <fieldset className="space-y-1 rounded border border-border p-2 text-xs" disabled={busy || !!track.reference}>
    <legend className="font-mono text-primary">Shape · {preset.name}</legend>
    <p>{preset.description.replace(/^Shape · /,"")}</p>
    <svg viewBox="0 0 200 42" role="img" aria-label="Proposed volume envelope" className="w-full text-primary">
      <path d={`M2 38 L${x} 4 L${z} ${y} H132 L${136+60*sound.release} 38`} stroke="currentColor" strokeWidth="2" fill="none" />
    </svg>
    <div className="flex justify-between"><span>A · {a.label}</span><span>B · {b.label}</span></div>
    <input aria-label="Synth blend" type="range" min="0" max="100" step="1" className="w-full accent-primary" value={percent} onChange={e=>setPercent(Number(e.target.value))}/>
    <p>{percent}% B · Filter {Math.round(sound.cutoff*100)} · Release {Math.round(sound.release*100)}</p>
    <div className="flex flex-wrap gap-1">
      <button type="button" className={button} onClick={()=>setA({label:"Captured",sound:current})}>Capture A</button>
      <button type="button" className={button} onClick={()=>setB({label:"Captured",sound:current})}>Capture B</button>
      <button type="button" className={button} onClick={()=>{setA({label:"Original",sound:base});setB({label:name,sound:{...base,...settings}});setPercent(50)}}>Reset pair</button>
      <button type="button" className={button} disabled={keys.every(k=>current[k]===sound[k])} onClick={apply}>Apply blend</button>
      {canUndo && <button type="button" className={button} onClick={undo}>Undo blend</button>}
    </div>
    <p className="text-muted-foreground">Capture the current Sound controls at either end. Apply to hear the blend. Save it in My synth presets before switching sounds.</p>
  </fieldset>
}
