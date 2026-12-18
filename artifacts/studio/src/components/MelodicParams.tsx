import { audio } from "../lib/audio/engine";
import { DEFAULT_SOUND_PARAMS } from "../lib/audio/sounds/soundParamsDefaults";
import { useState } from "react";
import { getStore, useStore } from "../store";
import { findPreset, presetSoundParams } from "../lib/audio/sounds/presets";
import { shapeBassGates, usesTuned808 } from "../lib/audio/tuned808";
import type { SoundParams, Track } from "../types";

/**
 * MelodicParams — exposes the per-voice sound-shaping knobs for melodic
 * tracks (piano / guitar / bass). The sliders write through
 * `audio.setSoundParams` for immediate audibility AND persist on the
 * Track via `patchTrack({ sound })` so the values survive reloads and
 * apply when the voice is rebuilt (kit/preset swap).
 *
 * Defaults come from `track.sound`, falling back to neutral starting
 * values that match the engine's bypass state for the relevant nodes.
 */
export function MelodicParams({ track }: { track: Track }) {
  const bass = usesTuned808(track) && findPreset(track.presetId);
  const cur: SoundParams = { ...(bass ? presetSoundParams(bass) : DEFAULT_SOUND_PARAMS), ...track.sound };

  const set = (patch: Partial<SoundParams>) => {
    audio.setSoundParams(track.id, patch);
    getStore().patchTrack(track.id, {
      sound: { ...(track.sampleInstrument?.definition ? track.sound : cur), ...patch },
    });
  };

  return (
    <div className="panel-inset rounded-md p-2 space-y-1">
      <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground mb-1">
        Sound
      </div>
      {bass && <BassSlides key={`${track.id}:${cur.glide}`} track={track} current={cur} />}
      {!track.sampleInstrument?.definition && <Group label="Envelope">
        <Row label="Attack" value={cur.attack} onChange={(v) => set({ attack: v })} />
        {!track.sampleInstrument && <Row label="Decay" value={cur.decay} onChange={(v) => set({ decay: v })} />}
        {!track.sampleInstrument && <Row label="Sustain" value={cur.sustain} onChange={(v) => set({ sustain: v })} />}
        <Row label="Release" value={cur.release} onChange={(v) => set({ release: v })} />
      </Group>}
      <Group label="Filter">
        <Row label="Cutoff" value={cur.cutoff} onChange={(v) => set({ cutoff: v })} />
        <Row label="Resonance" value={cur.resonance} onChange={(v) => set({ resonance: v })} />
      </Group>
      <Group label="FX">
        <Row label="Reverb" value={cur.reverbSend} onChange={(v) => set({ reverbSend: v })} />
        <Row label="Delay" value={cur.delaySend} onChange={(v) => set({ delaySend: v })} />
        <Row label="Chorus" value={cur.chorusSend} onChange={(v) => set({ chorusSend: v })} />
        <Row label="Drive" value={cur.drive} onChange={(v) => set({ drive: v })} />
        <Row label="Width" value={cur.width} onChange={(v) => set({ width: v })} />
        {!track.sampleInstrument && !bass && <Row
          label="Glide"
          value={cur.glide / 0.4}
          onChange={(v) => set({ glide: v * 0.4 })}
        />}
      </Group>
    </div>
  );
}

function BassSlides({ track, current }: { track: Track; current: SoundParams }) {
  const label = "808 glide";
  const [ms, setMs] = useState(Math.round(current.glide * 1000));
  const selected = useStore(s => s.selectedClipId);
  const busy = useStore(s => s.isRecording || s.countingIn);
  const canUndo = useStore(s => s.undoTrackLabel === label && getStore().canUndoSoundEdit(track.id, label));
  const clip = track.noteClips.find(c => c.id === selected) ?? (track.noteClips.length === 1 ? track.noteClips[0] : undefined);
  const changeGates = (link: boolean) => {
    const store = getStore();
    if (!clip || store.state.project.tracks.find(t => t.id === track.id) !== track) return;
    const next = shapeBassGates(clip, link, store.state.project.bpm);
    if (next !== clip) store.updateNoteClip(track.id, next, link ? "Link 808 notes" : "Separate 808 notes");
  };
  const button = "rounded bg-secondary px-2 py-1 hover:text-primary disabled:opacity-50";
  return <fieldset disabled={busy || !!track.reference} className="space-y-1 text-[11px] pb-2">
    <legend className="font-mono text-primary">808 · Mono glide</legend>
    <svg viewBox="0 0 200 28" aria-label="Proposed pitch slide" role="img" className="w-full text-sky-400">
      <path d="M38 1V27 M194 1V27" stroke="currentColor" strokeDasharray="2 3" opacity=".5" />
      <path d={`M2 23 H38 L${38 + ms * 0.39} 5 H198`} stroke="currentColor" strokeWidth="2" fill="none"/>
    </svg>
    <label className="flex gap-2 items-center font-mono">
      <input type="range" aria-label="808 glide milliseconds" min="0" max="400" step="1" value={ms}
        className="min-w-0 flex-1 accent-primary" onChange={e => setMs(Number(e.target.value))}/>
      <output>{ms ? `${ms} ms` : "Off"}</output>
    </label>
    <div className="flex flex-wrap gap-1">
      <button type="button" className={button} disabled={ms === Math.round(current.glide * 1000)}
        onClick={() => getStore().editTrack(track.id, { sound: { ...current, glide: ms / 1000 } }, label)}>Apply glide</button>
      {canUndo && <button type="button" className={button} onClick={() => getStore().replayTrackHistory("undo")}>Undo glide</button>}
    </div>
    <p className="text-muted-foreground">Touch or overlap different pitches to slide. Leave a gap to retrigger.</p>
    {clip ? <>
      <p className="truncate" title={clip.name}>Edit gates · {clip.name || "MIDI clip"}</p>
      <div className="flex flex-wrap gap-1">
        <button type="button" className={button} onClick={() => changeGates(true)}>Link notes</button>
        <button type="button" className={button} onClick={() => changeGates(false)}>Separate notes</button>
      </div>
    </> : <p>Select a MIDI clip to edit its gates.</p>}
  </fieldset>;
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <div className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground/80">
        {label}
      </div>
      {children}
    </div>
  );
}

function Row({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="font-mono text-[9px] text-muted-foreground w-16 truncate">
        {label}
      </span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="flex-1 h-3 accent-primary"
      />
      <span className="font-mono text-[9px] text-foreground/80 w-8 text-right">
        {Math.round(value * 100)}
      </span>
    </div>
  );
}
