import type { NoteClip, NoteEvent } from "../../types";
import { NOTE_NAMES, quantizeToScale } from "../performance/scaleUtils";
import type { ScaleId } from "../performance/scaleUtils";

export const MIDI_KEY_NAMES = NOTE_NAMES;
const NATURAL_PITCHES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MIN_DURATION = 1 / 960;
const BEAT_EPSILON = 1e-8;

export function pianoMidiToName(midi: number): string {
  return `${MIDI_KEY_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

export function pianoNoteToMidi(note: string): number | null {
  const match = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(note);
  if (!match) return null;
  const accidental = match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0;
  const midi = (Number(match[3]) + 1) * 12 + NATURAL_PITCHES[match[1].toUpperCase()] + accidental;
  return midi >= 0 && midi <= 127 ? midi : null;
}

export function fitPianoRollPitch(midi: number): number {
  return clamp(midi, 0, 127);
}

function clamp(value: number, lower: number, upper: number): number {
  return Math.max(lower, Math.min(upper, value));
}

export function snapPianoRollBeat(beat: number, grid: number): number {
  return Math.round(beat / grid) * grid;
}

type EditClip = Pick<NoteClip, "length" | "notes">;
type EditResult = { notes: NoteEvent[]; indices: number[] };
type Selected = { index: number; note: NoteEvent };

export type PianoRollEdit =
  | { kind: "delete" | "duplicate" | "quantize" | "legato" | "arpeggiate" }
  | { kind: "move"; beats: number; semitones: number }
  | { kind: "resize"; beats: number }
  | { kind: "velocity"; delta: number }
  | { kind: "probability"; probability: number }
  | { kind: "scale"; root: number; scale: ScaleId }
  | { kind: "invert" | "strum"; direction: 1 | -1 }
  | { kind: "swing"; amount: number }
  | { kind: "humanize"; seed: number };

function fitOnset(note: NoteEvent, wanted: number, length: number): NoteEvent {
  const time = clamp(wanted, 0, Math.max(0, length - MIN_DURATION));
  return { ...note, time, duration: Math.min(note.duration, length - time) };
}

function groupByOnset(selected: Selected[]): Selected[][] {
  const ordered = [...selected].sort((a, b) => a.note.time - b.note.time || a.index - b.index);
  const groups: Selected[][] = [];
  for (const entry of ordered) {
    const group = groups[groups.length - 1];
    if (group && Math.abs(group[0].note.time - entry.note.time) < BEAT_EPSILON) group.push(entry);
    else groups.push([entry]);
  }
  return groups;
}

function orderByPitch(group: Selected[], direction: 1 | -1) {
  return group
    .flatMap((entry) => {
      const midi = pianoNoteToMidi(entry.note.note);
      return midi === null ? [] : [{ ...entry, midi }];
    })
    .sort((a, b) => direction * (a.midi - b.midi) || a.index - b.index);
}

function sameValues(before: NoteEvent, after: NoteEvent): boolean {
  return before.note === after.note && before.time === after.time && before.duration === after.duration &&
    before.velocity === after.velocity && before.microTiming === after.microTiming &&
    before.probability === after.probability;
}

export function editPianoRollNotes(
  clip: EditClip,
  selection: readonly number[],
  grid: number,
  edit: PianoRollEdit,
): EditResult {
  const indices = [...new Set(selection)].filter((index) => Number.isInteger(index) && index >= 0 && index < clip.notes.length);
  const selected = indices.map((index) => ({ index, note: clip.notes[index] }));
  const unchanged = { notes: clip.notes, indices };
  if (!selected.length) return unchanged;
  const selectedIndices = new Set(indices);
  if (edit.kind === "delete") {
    return { notes: clip.notes.filter((_, index) => !selectedIndices.has(index)), indices: [] };
  }
  if (edit.kind === "duplicate") {
    let start = Infinity;
    let end = -Infinity;
    for (const { note } of selected) {
      start = Math.min(start, note.time, note.time + (note.microTiming ?? 0));
      end = Math.max(end, note.time + note.duration, note.time + (note.microTiming ?? 0) + note.duration);
    }
    const delta = Math.max(grid, Math.ceil((end - start - BEAT_EPSILON) / grid) * grid);
    if (end + delta > clip.length + BEAT_EPSILON) return unchanged;
    return {
      notes: [...clip.notes, ...selected.map(({ note }) => ({ ...note, time: note.time + delta }))],
      indices: selected.map((_, index) => clip.notes.length + index),
    };
  }

  let notes = clip.notes;
  function update(entry: Selected, next: NoteEvent) {
    if (sameValues(entry.note, next)) return;
    if (notes === clip.notes) notes = [...clip.notes];
    notes[entry.index] = next;
  }

  if (edit.kind === "move") {
    let lowPitch = 127;
    let highPitch = 0;
    let earliest = Infinity;
    let latest = -Infinity;
    for (const { note } of selected) {
      const midi = pianoNoteToMidi(note.note);
      if (midi !== null) {
        lowPitch = Math.min(lowPitch, midi);
        highPitch = Math.max(highPitch, midi);
      }
      earliest = Math.min(earliest, note.time, note.time + (note.microTiming ?? 0));
      latest = Math.max(latest, note.time + note.duration, note.time + (note.microTiming ?? 0) + note.duration);
    }
    const beats = clamp(edit.beats, Math.min(0, -earliest), Math.max(0, clip.length - latest));
    const semitones = clamp(edit.semitones, -lowPitch, 127 - highPitch);
    for (const entry of selected) {
      const { note } = entry;
      const midi = pianoNoteToMidi(note.note);
      update(entry, {
        ...note,
        time: note.time + beats,
        note: midi === null || semitones === 0 ? note.note : pianoMidiToName(midi + semitones),
      });
    }
    return { notes, indices };
  }

  if (edit.kind === "legato" || edit.kind === "invert" || edit.kind === "strum" || edit.kind === "arpeggiate") {
    const groups = groupByOnset(selected);
    for (const [index, group] of groups.entries()) {
      const onset = group[0].note.time;
      const nextOnset = groups[index + 1]?.[0].note.time;
      if (edit.kind === "legato") {
        if (nextOnset === undefined) continue;
        for (const entry of group) {
          update(entry, { ...entry.note, duration: Math.min(nextOnset - onset, clip.length - entry.note.time) });
        }
        continue;
      }
      if (group.length < 2) continue;
      const ordered = orderByPitch(group, "direction" in edit ? edit.direction : 1);
      if (ordered.length !== group.length) continue;
      if (edit.kind === "invert") {
        const first = ordered[0];
        const last = ordered[ordered.length - 1];
        const octaves = Math.floor(Math.abs(last.midi - first.midi) / 12) + 1;
        const midi = first.midi + octaves * 12 * edit.direction;
        if (midi >= 0 && midi <= 127) update(first, { ...first.note, note: pianoMidiToName(midi) });
        continue;
      }
      const finalBeat = Math.min(nextOnset ?? clip.length, clip.length);
      const maxSpacing = (finalBeat - onset - MIN_DURATION) / (ordered.length - 1);
      const step = edit.kind === "strum" ? Math.min(1 / 48, maxSpacing) : grid;
      if (step <= 0 || step > maxSpacing) continue;
      for (const [position, entry] of ordered.entries()) {
        const offset = position * step;
        const time = onset + offset;
        const duration = edit.kind === "arpeggiate" ? Math.min(grid, entry.note.duration, finalBeat - time)
          : Math.min(Math.max(MIN_DURATION, entry.note.duration - offset), finalBeat - time);
        update(entry, { ...entry.note, time, duration });
      }
    }
    return { notes, indices };
  }

  let seed = edit.kind === "humanize" ? edit.seed >>> 0 : 0;
  function bipolar() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000 * 2 - 1;
  }
  for (const entry of selected) {
    const { note } = entry;
    switch (edit.kind) {
      case "resize": {
        const available = clip.length - Math.max(note.time, note.time + (note.microTiming ?? 0));
        if (available > 0) update(entry, { ...note, duration: clamp(note.duration + edit.beats, Math.min(grid, available), available) });
        break;
      }
      case "velocity":
        update(entry, { ...note, velocity: clamp(note.velocity + edit.delta, 0.01, 1) });
        break;
      case "probability": {
        const probability = clamp(edit.probability, 0, 1);
        if (probability !== (note.probability ?? 1)) update(entry, { ...note, probability });
        break;
      }
      case "scale": {
        const midi = pianoNoteToMidi(note.note);
        if (midi === null) break;
        const next = quantizeToScale(midi, edit.root, edit.scale);
        if (midi !== next) update(entry, { ...note, note: pianoMidiToName(next) });
        break;
      }
      case "quantize":
        update(entry, fitOnset({ ...note, microTiming: undefined }, snapPianoRollBeat(note.time + (note.microTiming ?? 0), grid), clip.length));
        break;
      case "swing": {
        const step = Math.round(note.time / grid);
        if (Math.abs(step * grid - note.time) > BEAT_EPSILON) break;
        const offset = step % 2 === 1 ? grid * clamp(edit.amount, 0, 0.5) : 0;
        const microTiming = Math.min(offset, Math.max(0, clip.length - MIN_DURATION - note.time));
        if (microTiming !== (note.microTiming ?? 0)) update(entry, { ...note, microTiming });
        break;
      }
      case "humanize": {
        const shift = bipolar() * Math.min(0.025, grid / 6);
        const microTiming = clamp((note.microTiming ?? 0) + shift, -note.time, Math.max(0, clip.length - MIN_DURATION - note.time));
        update(entry, { ...note, microTiming, velocity: clamp(note.velocity + 0.06 * bipolar(), 0.01, 1) });
        break;
      }
    }
  }
  return { notes, indices };
}
