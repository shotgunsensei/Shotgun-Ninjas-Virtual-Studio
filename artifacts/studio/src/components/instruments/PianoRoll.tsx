import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { audio } from "../../lib/audio/engine";
import {
  editPianoRollNotes, fitPianoRollPitch, MIDI_KEY_NAMES, pianoMidiToName, pianoNoteToMidi, snapPianoRollBeat,
} from "../../lib/midi/pianoRollEdits";
import type { PianoRollEdit } from "../../lib/midi/pianoRollEdits";
import { CHORD_LABELS, expandToChord } from "../../lib/performance/scaleUtils";
import type { ChordType } from "../../lib/performance/scaleUtils";
import { visualTicker } from "../../lib/visualTicker";
import { getStore, makeId, useStore } from "../../store";
import type { NoteClip, NoteEvent, StepDivision, Track } from "../../types";

type KeyName = (typeof MIDI_KEY_NAMES)[number];
type Mode = NonNullable<NoteClip["scaleMode"]>;
type Tool = "Draw" | "Select" | "Erase" | "Scroll";
type Selection = { clipId: string; notes: NoteEvent[]; indices: number[] };
type EditResult = Pick<Selection, "notes" | "indices">;
type Gesture = {
  pointerId: number;
  clip: NoteClip;
  source: NoteClip | undefined;
  calculate: (x: number, y: number) => EditResult;
  label: string;
};

const MODES: { id: Mode; name: string; intervals: number[] }[] = [
  { id: "major", name: "Major", intervals: [0, 2, 4, 5, 7, 9, 11] },
  { id: "minor", name: "Minor", intervals: [0, 2, 3, 5, 7, 8, 10] },
  { id: "dorian", name: "Dorian", intervals: [0, 2, 3, 5, 7, 9, 10] },
  { id: "pentMajor", name: "Penta Maj", intervals: [0, 2, 4, 7, 9] },
  { id: "pentMinor", name: "Penta Min", intervals: [0, 3, 5, 7, 10] },
  { id: "chromatic", name: "Chromatic", intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
];
const DIVISIONS: { id: StepDivision; step: number }[] = [
  { id: "1/4", step: 1 }, { id: "1/8", step: 0.5 }, { id: "1/16", step: 0.25 },
  { id: "1/16T", step: 1 / 6 }, { id: "1/32", step: 0.125 },
];
const TOOLS: Tool[] = ["Draw", "Select", "Erase", "Scroll"];
const NO_NOTES: NoteEvent[] = [];
const NO_SELECTION: number[] = [];
const PX_PER_BEAT = 36;
const ROW_PX = 14;
const VEL_LANE_PX = 60;
const LOW_MIDI = 0;
const HIGH_MIDI = 127;
const ROW_COUNT = HIGH_MIDI - LOW_MIDI + 1;
const SELECT_CLASS = "bg-graphite border border-border rounded px-1 py-1 text-foreground disabled:opacity-50";
const ACTIONS: { label: string; edit: PianoRollEdit }[] = [
  { label: "Duplicate notes", edit: { kind: "duplicate" } },
  { label: "Quantize", edit: { kind: "quantize" } },
  { label: "Swing 57%", edit: { kind: "swing", amount: 0.14 } },
  { label: "Humanize", edit: { kind: "humanize", seed: 0 } },
  { label: "Transpose +1", edit: { kind: "move", beats: 0, semitones: 1 } },
  { label: "Transpose −1", edit: { kind: "move", beats: 0, semitones: -1 } },
  { label: "Transpose +12", edit: { kind: "move", beats: 0, semitones: 12 } },
  { label: "Transpose −12", edit: { kind: "move", beats: 0, semitones: -12 } },
  { label: "Invert up", edit: { kind: "invert", direction: 1 } },
  { label: "Invert down", edit: { kind: "invert", direction: -1 } },
  { label: "Legato", edit: { kind: "legato" } },
  { label: "Strum up", edit: { kind: "strum", direction: 1 } },
  { label: "Strum down", edit: { kind: "strum", direction: -1 } },
  { label: "Arpeggiate up", edit: { kind: "arpeggiate" } },
  { label: "Delete notes", edit: { kind: "delete" } },
];

function selectTrackClip(track: Track, clipId: string | null): NoteClip | undefined {
  return track.noteClips.find((item) => item.id === clipId) ?? track.noteClips[0];
}

export function PianoRoll({ track }: { track: Track }) {
  const isPlaying = useStore((s) => s.isPlaying);
  const loadRevision = useStore((s) => s.projectLoadRevision);
  const clip = useStore((s) => {
    const current = s.project.tracks.find((item) => item.id === track.id);
    return current && selectTrackClip(current, s.selectedClipId);
  });
  const totalBeats = clip?.length ?? 4;
  const bars = Math.max(1, Math.ceil(totalBeats / 4));
  const div = DIVISIONS.find((d) => d.id === clip?.division) ?? DIVISIONS[2];
  const widthPx = Math.max(1, totalBeats * PX_PER_BEAT);
  const rootPitch = pianoNoteToMidi(`${clip?.scaleRoot ?? "C"}0`) ?? 12;
  const scaleRoot = MIDI_KEY_NAMES[rootPitch % 12];
  const scaleMode = clip?.scaleMode ?? "minor";
  const intervals = MODES.find((mode) => mode.id === scaleMode)?.intervals ?? MODES[1].intervals;
  const rootNumber = MIDI_KEY_NAMES.indexOf(scaleRoot);
  const helpId = useId();
  const [tool, setTool] = useState<Tool>("Draw");
  const [chord, setChord] = useState<ChordType>("none");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [draft, setDraft] = useState<EditResult | null>(null);
  const [cursor, setCursor] = useState({ midi: 60, beat: 0 });
  const [probabilityInput, setProbabilityInput] = useState<string | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const velocityPlaneRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const scrollAnchor = useRef<string | null>(null);
  const selected = selection?.clipId === clip?.id && selection?.notes === clip?.notes
    ? selection?.indices ?? NO_SELECTION : NO_SELECTION;
  const visibleNotes = draft?.notes ?? clip?.notes ?? NO_NOTES;
  const visibleSelection = useMemo(() => new Set(draft?.indices ?? selected), [draft, selected]);
  const selectedProbability = useMemo(() => {
    if (!selected.length || !clip) return "";
    const chance = clip.notes[selected[0]].probability ?? 1;
    return selected.every((index) => (clip.notes[index].probability ?? 1) === chance) ? String(Math.round(chance * 100)) : "";
  }, [clip, selected]);

  function scrollToPitch(midi: number) {
    const view = viewportRef.current;
    if (!view) return;
    view.scrollTop = (HIGH_MIDI - midi) * ROW_PX - (view.clientHeight - ROW_PX) / 2;
  }

  useEffect(() => {
    const anchor = `${loadRevision}:${track.id}:${clip?.id ?? ""}`;
    if (scrollAnchor.current === anchor) return;
    scrollAnchor.current = anchor;
    gesture.current = null;
    setDraft(null);
    setProbabilityInput(null);
    const pitches = clip?.notes.flatMap(({ note }) => {
      const midi = pianoNoteToMidi(note);
      return midi === null ? [] : [midi];
    }).sort((a, b) => a - b) ?? [];
    const midi = pitches[Math.floor(pitches.length / 2)] ?? 60;
    setCursor({ midi, beat: 0 });
    scrollToPitch(midi);
    if (viewportRef.current) viewportRef.current.scrollLeft = 0;
    if (velocityPlaneRef.current) velocityPlaneRef.current.style.transform = "";
  }, [clip, loadRevision, track.id]);

  useEffect(() => {
    if (!isPlaying || !playheadRef.current) return;
    const start = clip?.start ?? 0;
    return visualTicker.subscribe(() => {
      const line = playheadRef.current;
      if (!line) return;
      const position = audio.positionBeats() - start;
      line.style.visibility = position >= 0 && position < totalBeats ? "visible" : "hidden";
      line.style.transform = `translateX(${position * PX_PER_BEAT}px)`;
    });
  }, [clip?.start, isPlaying, totalBeats]);

  function selectNotes(source: NoteClip | undefined, indices: number[]) {
    setSelection(source && indices.length ? { clipId: source.id, notes: source.notes, indices } : null);
    setProbabilityInput(null);
  }

  function createEmptyClip(): NoteClip {
    return {
      id: makeId(), start: 0, length: 4, notes: [], bars: 1,
      division: div.id, scaleRoot, scaleMode,
    };
  }

  function commit(source: NoteClip | undefined, next: NoteClip, indices: number[], label?: string): boolean {
    const store = getStore();
    const currentTrack = store.state.project.tracks.find((item) => item.id === track.id);
    if (!currentTrack || store.state.projectLoadRevision !== loadRevision ||
        selectTrackClip(currentTrack, store.state.selectedClipId) !== source) return false;
    store.updateNoteClip(track.id, next, label);
    if (!source) store.selectClip(next.id);
    selectNotes(next, indices);
    return true;
  }

  function perform(edit: PianoRollEdit, label: string) {
    if (!clip || !selected.length) return;
    const next = editPianoRollNotes(clip, selected, div.step, edit);
    if (next.notes !== clip.notes) {
      if (commit(clip, { ...clip, notes: next.notes }, next.indices, label) && edit.kind === "move" && edit.semitones) {
        const midi = pianoNoteToMidi(next.notes[next.indices[0]].note);
        if (midi !== null) {
          const view = viewportRef.current;
          const top = (HIGH_MIDI - midi) * ROW_PX;
          if (view && (top < view.scrollTop || top + ROW_PX > view.scrollTop + view.clientHeight)) scrollToPitch(midi);
        }
      }
    } else if (edit.kind === "duplicate") {
      getStore().setStatus("Make room at the end of this clip to duplicate those notes.", "info");
    } else if (edit.kind === "invert" || edit.kind === "strum" || edit.kind === "arpeggiate") {
      getStore().setStatus("Select notes on the same beat and allow room for the new voicing or timing.", "info");
    }
  }

  function updateMetadata(patch: Partial<NoteClip>, label: string) {
    commit(clip, { ...(clip ?? createEmptyClip()), ...patch }, selected, label);
  }

  function audition(midi: number, duration = 0.3, velocity = 0.85) {
    if (!isPlaying) audio.triggerNote(track.id, pianoMidiToName(midi), duration, velocity);
  }

  function chordPitches(pitch: number) {
    return [...new Set(expandToChord(pitch, chord))];
  }

  function makeDraw(source: NoteClip, pitch: number, beat: number, endBeat: number): EditResult {
    const step = Math.min(div.step, source.length);
    const time = Math.max(0, Math.min(source.length - step, beat));
    const duration = Math.max(step, Math.min(source.length - time, endBeat - time));
    const additions = chordPitches(pitch).map((midi) => ({ note: pianoMidiToName(midi), time, duration, velocity: 0.85 }));
    return { notes: [...source.notes, ...additions], indices: additions.map((_, i) => source.notes.length + i) };
  }

  function toggleSelection(index: number) {
    selectNotes(clip, selected.includes(index) ? selected.filter((item) => item !== index) : [...selected, index]);
  }

  function beginPointer(e: PointerEvent, next: Omit<Gesture, "pointerId">) {
    e.preventDefault();
    e.stopPropagation();
    gridRef.current?.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture.current = { ...next, pointerId: e.pointerId };
    setDraft(next.calculate(e.clientX, e.clientY));
  }

  function onGridPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary || !gridRef.current || tool === "Scroll") return;
    if (tool !== "Draw") {
      selectNotes(clip, []);
      gridRef.current.focus({ preventScroll: true });
      return;
    }
    const rect = gridRef.current.getBoundingClientRect();
    const midi = HIGH_MIDI - Math.floor((e.clientY - rect.top) / ROW_PX);
    if (midi < LOW_MIDI || midi > HIGH_MIDI) return;
    const beat = Math.max(0, snapPianoRollBeat((e.clientX - rect.left) / PX_PER_BEAT, div.step));
    const target = clip ?? createEmptyClip();
    if (target.length <= 0) return;
    setCursor({ midi, beat });
    chordPitches(midi).forEach((item) => audition(item));
    beginPointer(e, {
      source: clip, clip: target, label: chord === "none" ? "Draw note" : "Draw chord",
      calculate: (x) => makeDraw(target, midi, beat, snapPianoRollBeat((x - rect.left) / PX_PER_BEAT, div.step)),
    });
  }

  function onNotePointerDown(e: PointerEvent, index: number, mode: "move" | "resize" | "velocity") {
    if (e.button !== 0 || !e.isPrimary || !clip || tool === "Scroll") return;
    e.stopPropagation();
    if (tool === "Erase") {
      const next = editPianoRollNotes(clip, [index], div.step, { kind: "delete" });
      if (next.notes !== clip.notes) commit(clip, { ...clip, notes: next.notes }, next.indices, "Delete notes");
      return;
    }
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      e.preventDefault();
      gridRef.current?.focus({ preventScroll: true });
      toggleSelection(index);
      return;
    }
    const note = clip.notes[index];
    const midi = pianoNoteToMidi(note.note);
    if (mode === "move" && midi !== null) audition(midi, 0.3, note.velocity);
    const startX = e.clientX;
    const startY = e.clientY;
    const wasSelected = selected.includes(index);
    const selectedForEdit = wasSelected ? selected : [index];
    const label = mode === "resize" ? "Resize note" : mode === "velocity" ? "Edit velocity" : "Move notes";
    beginPointer(e, {
      source: clip, clip, label,
      calculate: (x, y) => {
        if (Math.abs(x - startX) < 3 && Math.abs(y - startY) < 3) {
          const indices = tool === "Select" && mode === "move"
            ? (wasSelected ? selected.filter((item) => item !== index) : [...selected, index])
            : selectedForEdit;
          return { notes: clip.notes, indices };
        }
        const beats = snapPianoRollBeat((x - startX) / PX_PER_BEAT, div.step);
        if (mode === "velocity") {
          return editPianoRollNotes(clip, selectedForEdit, div.step, { kind: "velocity", delta: (startY - y) / VEL_LANE_PX });
        }
        return editPianoRollNotes(clip, selectedForEdit, div.step, mode === "resize"
          ? { kind: "resize", beats }
          : { kind: "move", beats, semitones: Math.round((startY - y) / ROW_PX) });
      },
    });
  }

  function clearPointer(e: PointerEvent) {
    if (gesture.current?.pointerId !== e.pointerId) return;
    gesture.current = null;
    setDraft(null);
  }

  function onPointerMove(e: PointerEvent) {
    const active = gesture.current;
    if (active?.pointerId === e.pointerId) setDraft(active.calculate(e.clientX, e.clientY));
  }

  function onPointerUp(e: PointerEvent) {
    const active = gesture.current;
    if (active?.pointerId !== e.pointerId) return;
    const next = active.calculate(e.clientX, e.clientY);
    clearPointer(e);
    if (active.clip.notes !== next.notes) {
      commit(active.source, { ...active.clip, notes: next.notes }, next.indices, active.label);
    } else if (active.source === clip) {
      selectNotes(clip, next.indices);
    }
  }

  function onGridKeyDown(e: KeyboardEvent) {
    // Clip-level shortcuts must never act on note-editing or picker focus.
    if (e.key === "Delete" || e.key === "Backspace") {
      e.stopPropagation();
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      e.preventDefault();
      if (selected.length) perform({ kind: "delete" }, "Delete notes");
      return;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (!(e.target instanceof HTMLElement) || !gridRef.current?.contains(e.target)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && clip) {
      e.preventDefault();
      e.stopPropagation();
      selectNotes(clip, clip.notes.map((_, index) => index));
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && selected.length) {
      e.preventDefault();
      e.stopPropagation();
      perform({ kind: "duplicate" }, "Duplicate notes");
      return;
    }
    if (e.key === "Escape") {
      selectNotes(clip, []);
      return;
    }
    if (e.target !== gridRef.current) return;
    if (e.key === "Enter" && tool === "Draw") {
      e.preventDefault();
      const target = clip ?? createEmptyClip();
      if (target.length <= 0) return;
      const next = makeDraw(target, cursor.midi, cursor.beat, cursor.beat + div.step);
      if (commit(clip, { ...target, notes: next.notes }, next.indices, chord === "none" ? "Draw note" : "Draw chord")) {
        chordPitches(cursor.midi).forEach((midi) => audition(midi));
      }
      return;
    }
    if (e.key === "Enter" && clip && (tool === "Select" || tool === "Erase")) {
      e.preventDefault();
      const index = clip.notes.findIndex((note) => pianoNoteToMidi(note.note) === cursor.midi &&
        note.time <= cursor.beat && note.time + note.duration > cursor.beat);
      if (index < 0) return;
      if (tool === "Select") toggleSelection(index);
      else {
        const next = editPianoRollNotes(clip, [index], div.step, { kind: "delete" });
        commit(clip, { ...clip, notes: next.notes }, next.indices, "Delete notes");
      }
      return;
    }
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    const pitchDelta = e.key === "ArrowUp" ? (e.shiftKey ? 12 : 1) : e.key === "ArrowDown" ? (e.shiftKey ? -12 : -1) : 0;
    const beatDelta = e.key === "ArrowRight" ? div.step : e.key === "ArrowLeft" ? -div.step : 0;
    if (selected.length && tool !== "Select" && tool !== "Erase" && !e.ctrlKey && !e.metaKey) {
      const edit = e.shiftKey && beatDelta !== 0
        ? { kind: "resize" as const, beats: beatDelta }
        : { kind: "move" as const, beats: beatDelta, semitones: pitchDelta };
      perform(edit, edit.kind === "resize" ? "Resize note" : pitchDelta ? "Transpose notes" : "Move notes");
      return;
    }
    const midi = fitPianoRollPitch(cursor.midi + pitchDelta);
    const beat = Math.max(0, Math.min(Math.max(0, totalBeats - div.step), cursor.beat + beatDelta));
    setCursor({ midi, beat });
    if (pitchDelta) scrollToPitch(midi);
    const view = viewportRef.current;
    if (view && beatDelta) {
      const x = beat * PX_PER_BEAT;
      if (x < view.scrollLeft) view.scrollLeft = x;
      else if (x >= view.scrollLeft + view.clientWidth - PX_PER_BEAT) view.scrollLeft = x - view.clientWidth + PX_PER_BEAT;
    }
  }

  const buttonClass = "min-h-7 px-2 py-0.5 border rounded hover:border-primary/60";
  return (
    <section
      className="panel-inset panel-glow rounded-md p-2 space-y-2"
      data-piano-roll
      aria-label="Piano Roll"
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={clearPointer}
      onLostPointerCapture={clearPointer}
      onKeyDown={onGridKeyDown}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          Piano Roll · {bars} bar{bars > 1 ? "s" : ""}
        </span>
        <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
          {track.noteClips.length > 1 && (
            <select
              aria-label="MIDI clip"
              value={clip?.id ?? ""}
              onChange={(e) => getStore().selectClip(e.target.value)}
              className={SELECT_CLASS}
            >
              {track.noteClips.map((item, index) => (
                <option key={item.id} value={item.id}>{item.name ?? `Clip ${index + 1}`} · Bar {Math.floor(item.start / 4) + 1}</option>
              ))}
            </select>
          )}
          <select aria-label="Scale root" value={scaleRoot} data-scale-root className={SELECT_CLASS}
            onChange={(e) => updateMetadata({ scaleRoot: e.target.value as KeyName }, "Set clip key")}
          >
            {MIDI_KEY_NAMES.map((name) => <option key={name}>{name}</option>)}
          </select>
          <select aria-label="Scale mode" value={scaleMode} data-scale-mode className={SELECT_CLASS}
            onChange={(e) => updateMetadata({ scaleMode: e.target.value as Mode }, "Set clip scale")}
          >
            {MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.name}</option>)}
          </select>
          <select aria-label="Snap division" value={div.id} className={SELECT_CLASS}
            onChange={(e) => updateMetadata({ division: e.target.value as StepDivision }, "Set clip snap")}
          >
            {DIVISIONS.map((division) => <option key={division.id}>{division.id}</option>)}
          </select>
          <select aria-label="Jump to octave" value="" className={SELECT_CLASS} onChange={(e) => {
            const midi = Number(e.target.value);
            setCursor((current) => ({ ...current, midi }));
            scrollToPitch(midi);
          }}>
            <option value="" disabled>Octave</option>
            {Array.from({ length: 11 }, (_, i) => i * 12).map((midi) => (
              <option key={midi} value={midi}>{pianoMidiToName(midi)}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
        {TOOLS.map((mode) => (
          <button type="button" key={mode} aria-pressed={tool === mode}
            className={`${buttonClass} ${tool === mode ? "border-primary text-primary" : "border-border"}`}
            onClick={() => setTool(mode)}
          >{mode}</button>
        ))}
        <select aria-label="Chord to draw" value={chord} className={SELECT_CLASS} disabled={tool !== "Draw"}
          onChange={(e) => setChord(e.target.value as ChordType)}
        >
          {(Object.keys(CHORD_LABELS) as ChordType[]).map((name) => (
            <option key={name} value={name}>{name === "none" ? "Single note" : CHORD_LABELS[name]}</option>
          ))}
        </select>
        <select aria-label="Edit selected MIDI notes" value="" className={SELECT_CLASS} disabled={!selected.length}
          onChange={(e) => {
            if (e.target.value === "scale") {
              const scale = scaleMode === "pentMajor" ? "pentatonic_major"
                : scaleMode === "pentMinor" ? "pentatonic_minor" : scaleMode;
              perform({ kind: "scale", root: rootNumber, scale }, "Snap to scale");
              return;
            }
            const action = ACTIONS[Number(e.target.value)];
            if (action) perform(action.edit.kind === "humanize" ? { ...action.edit, seed: Date.now() } : action.edit, action.label);
          }}
        >
          <option value="" disabled>Note edits</option>
          <option value="scale">Snap to scale</option>
          {ACTIONS.map(({ label }, index) => <option key={label} value={index}>{label}</option>)}
        </select>
        <label className="flex items-center gap-1 text-muted-foreground">
          Chance %
          <input type="number" min={0} max={100} step={1} value={probabilityInput ?? selectedProbability}
            className={`${SELECT_CLASS} w-14`} disabled={!selected.length} placeholder="—"
            onChange={(e) => setProbabilityInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onBlur={() => {
              if (probabilityInput !== null && probabilityInput.trim() !== "") {
                const probability = Number(probabilityInput) / 100;
                if (Number.isFinite(probability)) perform({ kind: "probability", probability }, "Edit note probability");
              }
              setProbabilityInput(null);
            }}
          />
        </label>
      </div>

      <div ref={viewportRef} className="relative overflow-auto border border-border rounded-sm bg-graphite/40"
        style={{ maxHeight: 260, touchAction: tool === "Scroll" ? "pan-x pan-y" : "none" }}
        onScroll={(e) => {
          if (velocityPlaneRef.current) velocityPlaneRef.current.style.transform = `translateX(-${e.currentTarget.scrollLeft}px)`;
        }}
      >
        <div ref={gridRef} role="group" aria-label="MIDI note grid" aria-describedby={helpId} tabIndex={0}
          onPointerDown={onGridPointerDown}
          className="group relative focus-visible:outline-none"
          style={{ width: widthPx, height: ROW_COUNT * ROW_PX }}
        >
          {Array.from({ length: ROW_COUNT }, (_, i) => {
            const midi = HIGH_MIDI - i;
            const pitch = midi % 12;
            const isRoot = pitch === rootNumber;
            const isInScale = intervals.includes((pitch - rootNumber + 12) % 12);
            const isBlack = [1, 3, 6, 8, 10].includes(pitch);
            return (
              <div key={midi} aria-hidden
                className={`pointer-events-none absolute left-0 right-0 ${isRoot ? "bg-primary/15"
                  : isInScale ? "bg-foreground/5" : isBlack ? "bg-graphite/70" : "bg-graphite/30"}`}
                style={{ top: i * ROW_PX, height: ROW_PX }}
              >
                {pitch === 0 && (
                  <span className="sticky left-0 z-[1] font-mono text-[8px] leading-[14px] text-muted-foreground">{pianoMidiToName(midi)}</span>
                )}
              </div>
            );
          })}
          <div aria-hidden className="absolute inset-0 pointer-events-none" style={{
            backgroundImage: "linear-gradient(to right, hsl(var(--border) / 0.8) 1px, transparent 1px), linear-gradient(to right, hsl(var(--border) / 0.4) 1px, transparent 1px)",
            backgroundSize: `${PX_PER_BEAT * 4}px 100%, ${PX_PER_BEAT}px 100%`,
          }} />
          {visibleNotes.map((note, index) => {
            const midi = pianoNoteToMidi(note.note);
            if (midi === null) return null;
            const sel = visibleSelection.has(index);
            const displayWidth = Math.max(9, note.duration * PX_PER_BEAT);
            return (
              <div key={index} role="button" tabIndex={sel ? 0 : -1} aria-pressed={sel}
                aria-label={`${note.note}, beat ${Number((note.time + 1).toFixed(3))}`}
                onPointerDown={(e) => onNotePointerDown(e, index, "move")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleSelection(index);
                    gridRef.current?.focus({ preventScroll: true });
                  }
                }}
                data-piano-note={index}
                className={`absolute rounded-sm border ${sel
                  ? "bg-primary border-primary ring-1 ring-primary/80 glow-red" : "bg-primary/70 border-primary"}`}
                style={{
                  left: note.time * PX_PER_BEAT, width: displayWidth,
                  top: (HIGH_MIDI - midi) * ROW_PX + 1, height: ROW_PX - 2, opacity: 0.5 + note.velocity * 0.5,
                }}
              >
                <div onPointerDown={(e) => onNotePointerDown(e, index, "resize")} data-piano-note-resize={index}
                  className="absolute right-0 top-0 bottom-0 cursor-ew-resize hover:bg-foreground/40"
                  style={{ width: Math.min(6, displayWidth / 3) }} />
              </div>
            );
          })}
          {(!selected.length || tool === "Select" || tool === "Erase") && (
            <div aria-hidden className="absolute pointer-events-none hidden group-focus-visible:block border border-foreground/80"
              style={{ left: cursor.beat * PX_PER_BEAT, top: (HIGH_MIDI - cursor.midi) * ROW_PX, width: div.step * PX_PER_BEAT, height: ROW_PX }} />
          )}
          {isPlaying && (
            <div ref={playheadRef} aria-hidden className="absolute top-0 bottom-0 w-px bg-primary glow-red pointer-events-none" />
          )}
        </div>
      </div>

      <div className="relative border border-border rounded-sm bg-graphite/40 overflow-hidden"
        style={{ height: VEL_LANE_PX, touchAction: "none" }} data-velocity-lane
      >
        <div ref={velocityPlaneRef} className="relative" style={{ width: widthPx, height: VEL_LANE_PX }}>
          {visibleNotes.map((note, index) => (
            <div key={index} aria-hidden onPointerDown={(e) => onNotePointerDown(e, index, "velocity")}
              data-piano-velocity={index}
              className={`absolute bottom-0 cursor-ns-resize ${visibleSelection.has(index) ? "bg-primary" : "bg-primary/60 hover:bg-primary/80"}`}
              style={{ left: note.time * PX_PER_BEAT, width: 4, height: Math.max(2, note.velocity * VEL_LANE_PX) }} />
          ))}
        </div>
      </div>
      <p id={helpId} className="text-[9px] text-muted-foreground font-mono">
        Drag notes to move or resize. Select multiple notes with Select or Shift-click. In Draw, use arrows and Enter to add notes from the keyboard.
        On touch, choose Scroll to pan.
      </p>
    </section>
  );
}
