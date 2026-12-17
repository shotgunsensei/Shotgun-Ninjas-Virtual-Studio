import { useEffect, useRef, useState } from "react";
import * as Tone from "tone";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { audio } from "../lib/audio/engine";
import { importSfz } from "../lib/audio/instrumentImport";
import { studies } from "../lib/audio/afterglow";
import { engines, readRecipe, studyLimits, type Study, type Recipe, type VoiceRecipe } from "../lib/audio/synthRecipe";
import { voices, roots, preset, mapping } from "../lib/audio/synthLab";
import { getStore } from "../store";
import type { Track } from "../types";

const slot = "studio.synthLab.v1";
const controlNames = [
  "Oscillator A", "Oscillator B", "Oscillator B mix", "Unison voices", "Spread · cents",
  "Low pass · Hz", "Resonance", "Glide from · semitones", "LFO destination", "LFO rate · Hz",
  "LFO depth", "Attack · seconds", "Decay · seconds", "Sustain", "Hold · seconds", "Release · seconds",
];
function StudyControls({ patch, change }: { patch: Study; change(patch: Study): void }) {
  return <div className="grid grid-cols-2 gap-3">
    {studyLimits.map(([min, max, step], i) => {
      const label = controlNames[i];
      const choices = i < 2 ? ["Sine", "Triangle", "Saw"] :
        i === 8 ? ["Cutoff", "Balance", "Pitch", "Level"] : undefined;
      const update = (value: string) => {
        const values = [...patch.values];
        values[i] = Number(value);
        change({ ...patch, values });
      };
      return <label key={label} className="grid min-w-0 gap-1">
        <span>{label}{!choices && " · "+patch.values[i]}</span>
        {choices ? <select aria-label={label} className="min-h-9 w-full rounded border bg-background"
          value={patch.values[i]} onChange={e => update(e.target.value)}>
          {choices.map((name, j) => <option key={name} value={j}>{name}</option>)}
        </select> : <input type="range" className="w-full" aria-label={label}
          min={min} max={max} step={step} value={patch.values[i]} onChange={e => update(e.target.value)} />}
      </label>;
    })}
  </div>;
}
function bank(): VoiceRecipe[] {
  try {
    const list = JSON.parse(localStorage.getItem(slot) ?? "[]");
    return Array.isArray(list) ? list.map(readRecipe).filter((x): x is VoiceRecipe => !!x) : [];
  } catch { return []; }
}

export default function SynthLab({ track, close }: { track: Track; close(): void }) {
  const [patch, change] = useState(track.sampleInstrument?.synthesis ?? preset("Subtractive"));
  const [saved, setSaved] = useState(bank);
  const [busy, setBusy] = useState(false);
  const [message, say] = useState("");
  const session = useRef<{ worker: Worker; player?: Tone.Player } | undefined>(undefined);
  const study = patch.engine === "Afterglow" ? patch : undefined;
  const [, color, shape] = voices[patch.engine === "Afterglow" ? "Subtractive" : patch.engine];
  const name = patch.engine === "Afterglow" ? studies[patch.preset].name : voices[patch.engine][0];

  function cancel() {
    const job = session.current;
    session.current = undefined;
    job?.worker.terminate();
    job?.player?.dispose();
  }
  useEffect(() => cancel, []);
  async function render(preview: boolean) {
    cancel();
    const store = getStore();
    const { project, projectLoadRevision } = store.state;
    const silence = audio.getSilenceGeneration();
    const valid = () => store.state.projectLoadRevision === projectLoadRevision &&
      project.id === store.state.project.id && store.state.project.tracks.find(t => t.id === track.id) === track;
    say("");
    setBusy(true);
    try {
      const job = session.current = { worker: new Worker(new URL("../lib/audio/synthLab.worker.ts", import.meta.url), { type: "module" }) } as NonNullable<typeof session.current>;
      if (preview) await audio.unlock();
      if (session.current !== job) return;
      const waves = await new Promise<ArrayBuffer[]>((resolve, reject) => {
        job.worker.onerror = () => reject(Error("Unable to render. Please retry."));
        job.worker.onmessage = event => resolve(event.data);
        job.worker.postMessage({ recipe: patch, preview });
      });
      job.worker.terminate();
      if (session.current !== job) return;
      if (preview) {
        const buffer = await Tone.getContext().decodeAudioData(waves[0]);
        if (session.current !== job) return;
        if (silence === audio.getSilenceGeneration() && valid()) {
          const player = job.player = new Tone.Player({ url: buffer, volume: -7 });
          audio.connectToMaster(player);
          player.onstop = () => { if (job.player === player) { job.player = undefined; player.dispose(); } };
          player.start(Tone.now()+.02);
        }
      } else {
        const data = await importSfz(new File([mapping()], name+".sfz"),
          waves.map((bytes,i) => new File([bytes], "voice-"+roots[i]+".wav", { type: "audio/wav" })));
        if (session.current !== job) return;
        if (!valid() || !store.applyImportedInstrument(project.id, track.id,
          { ...data.instrument, synthesis: patch }, data.samples, "Apply Synth Lab voice")) {
          throw Error("Stop playback and reopen Synth Lab on the intended track.");
        }
        close();
      }
    } catch (error) { cancel(); say((error as Error).message); }
    finally { setBusy(false); }
  }

  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
      <DialogHeader><DialogTitle>Synth Lab</DialogTitle>
        <DialogDescription>Design a voice for {track.name}. Apply replaces the instrument and keeps your MIDI. Undo restores the previous voice.</DialogDescription>
      </DialogHeader>
      <fieldset disabled={busy} className="grid gap-2 text-sm">
        <label className="grid gap-1">Synthesis
          <select aria-label="Synthesis" className="min-h-9 rounded border bg-background px-2" value={study ? "study-"+study.preset : patch.engine}
            onChange={e => {
              const choice = e.target.value;
              if (choice.startsWith("study-")) {
                const id = Number(choice.slice(6));
                change({ engine: "Afterglow", preset: id, values: [...studies[id].values] });
              } else change(preset(choice as Recipe["engine"]));
            }}>
            {engines.map(id => <option key={id} value={id}>{id} · {voices[id][0]}</option>)}
            <optgroup label="Afterglow">{studies.map((p,i) =>
              <option key={p.name} value={"study-"+i}>{p.name}</option>)}</optgroup>
          </select>
        </label>
        {patch.engine === "Afterglow" ? <StudyControls patch={patch} change={change} /> : <>
        {(["color","shape","attack","decay","rate","depth"] as const).map((key, i) =>
          <label key={key} className="grid gap-1">
            <span>{[color, shape, "Attack", "Decay", "LFO rate", "LFO depth"][i]} · {key === "rate" ? (.15+patch.rate*9).toFixed(2)+" Hz" : Math.round(patch[key]*100)+"%"}</span>
            <input type="range" min="0" max="100" value={Math.round(patch[key]*100)}
              onChange={e => change({ ...patch, [key]: Number(e.target.value)/100 })}/>
          </label>)}
        <label className="grid gap-1">LFO destination
          <select className="min-h-9 rounded border bg-background px-2" value={patch.target}
            onChange={e => change({ ...patch, target: e.target.value as Recipe["target"] })}>
            <option value="color">{color}</option><option value="shape">{shape}</option><option value="level">Level</option>
          </select>
        </label>
        </>}
        {saved.length > 0 && <select aria-label="Reuse saved voice" className="min-h-9 rounded border bg-background px-2" value=""
          onChange={e => { if (e.target.value) change(saved[Number(e.target.value)]); }}>
          <option value="">Recall a voice and modulation…</option>
          {saved.map((p,i) => <option key={i} value={i}>{i+1} · {p.engine === "Afterglow" ? studies[p.preset].name : p.engine+" · "+p.target+" "+Math.round(p.depth*100)+"%"}</option>)}
        </select>}
      </fieldset>
      <p className="text-xs text-muted-foreground">{study ? "Eight finite multisamples, up to 6.8 MiB. Glide starts at each attack." : "Eight 2.4 second multisamples per render · about 1.6 MiB."} Reopen to edit the voice. Older Studio versions play the samples.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} variant="outline" onClick={() => void render(true)}>Preview C4</Button>
        <Button disabled={busy} variant="outline" onClick={() => {
          const next = [patch,...saved.filter(p => JSON.stringify(p)!==JSON.stringify(patch))];
          try { localStorage.setItem(slot,JSON.stringify(next)); setSaved(next); say("Saved on this device."); }
          catch { say("Device storage unavailable. Apply to keep the voice with the project."); }
        }}>Save voice</Button>
        <Button disabled={busy} onClick={() => void render(false)}>Apply voice</Button>
      </div>
      <p role="status" className="text-xs">{busy ? "Rendering locally…" : message}</p>
    </DialogContent>
  </Dialog>;
}
