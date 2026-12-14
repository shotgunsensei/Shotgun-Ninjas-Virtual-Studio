import type { DrumKitId, NoteEvent } from "../../types";
import { pianoMidiToName, pianoNoteToMidi } from "../midi/pianoRollEdits";
import { quantizeToScale } from "../performance/scaleUtils";
import { progression, type Tonality } from "./musicTheory";

type DrumStyle = { kit: DrumKitId; kicks: number[]; snares: number[]; hats: number[] };
const eighths = [0, 2, 4, 6, 8, 10, 12, 14];
const styles = {
  trap: { kit: "trap", kicks: [0, 6, 11, 14], snares: [8], hats: eighths },
  house: { kit: "cyberpunk", kicks: [0, 4, 8, 12], snares: [4, 12], hats: [2, 6, 10, 14] },
  "country rock": { kit: "southerndirt", kicks: [0, 7, 8, 10], snares: [4, 12], hats: eighths },
  metal: { kit: "demontruck", kicks: [0, 1, 2, 6, 7, 8, 9, 10, 14, 15], snares: [4, 12], hats: [0, 4, 8, 12] },
  "hip hop": { kit: "boombap", kicks: [0, 3, 9, 11], snares: [4, 12], hats: eighths },
  rock: { kit: "garageband", kicks: [0, 2, 8, 10], snares: [4, 12], hats: eighths },
  pop: { kit: "neondojo", kicks: [0, 6, 8, 10], snares: [4, 12], hats: eighths },
} satisfies Record<string, DrumStyle>;
export type Genre = keyof typeof styles;

export function genreOf(text: string): Genre {
  if (/\b(country|bluegrass)\b/.test(text)) return "country rock";
  if (/\b(metal|metalcore)\b/.test(text)) return "metal";
  if (/\b(rock|punk)\b/.test(text)) return "rock";
  if (/\b(trap|drill)\b/.test(text)) return "trap";
  if (/\b(house|techno|edm)\b/.test(text)) return "house";
  if (/\b(hip[ -]?hop|boom[ -]?bap|rap|lo[ -]?fi)\b/.test(text)) return "hip hop";
  return "pop";
}

export function drumPart(genre: Genre, bars: number, variant: number, build = false) {
  const style = styles[genre];
  const notes: NoteEvent[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const fill = bar === bars - 1 || (build && bar === Math.floor(bars / 2) - 1);
    const dynamic = build && bar < bars / 2 ? 0.73 : 1;
    const hit = (step: number, note: string, velocity: number) => {
      const swing = genre === "hip hop" && step % 4 === 2 ? 0.045 : 0;
      notes.push({ note, time: bar * 4 + step / 4 + swing, duration: 0.09, velocity: dynamic * velocity });
    };
    for (const step of style.kicks) hit(step, "kick", step === 0 ? 0.91 : 0.78);
    for (const step of style.snares) hit(step, genre === "house" ? "clap" : "snare", 0.82);
    for (const step of style.hats) {
      if (build && bar < bars / 2 && step % 4 !== 0 && genre !== "house") continue;
      const open = genre === "house" || (step === 14 && !fill && bar % 2 === 1);
      hit(step, open ? "ohat" : "hat", step % 4 === 0 ? 0.49 : 0.33);
    }
    if (genre === "trap") {
      const lead = (bar + variant) % 2 ? 2 : 6;
      for (const step of [lead + 0.5, lead + 1, lead + 1.5]) hit(step, "hat", 0.35);
    }
    if (build && bar === Math.floor(bars / 2)) hit(0, "crash", 0.58);
    if (fill) {
      hit(13, "tomHigh", 0.57);
      hit(15, "tomLow", 0.74);
    } else if ((bar + variant) % 2) hit(7, "snare", 0.27);
  }
  return { kit: style.kit, notes };
}

type Part = "chords" | "bass" | "melody" | "metal";
function pitch(note: string, lower: number) {
  return lower + ((pianoNoteToMidi(note)! - lower + 120) % 12);
}

export function melodicPart(part: Part, key: Tonality, bars: number, variant: number, tension: boolean) {
  const cycle = progression(key, variant, tension);
  const notes: NoteEvent[] = [];
  let last: number[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const chord = cycle[bar % cycle.length];
    const add = (beat: number, midi: number, duration: number, velocity: number) => {
      notes.push({ note: pianoMidiToName(midi), time: 4 * bar + beat, duration, velocity });
    };
    if (part === "chords") {
      // Try all three inversions and choose the smallest total voice movement.
      const voicings = [0, 1, 2].map((i) => {
        const low = pitch(chord.notes[i], 45);
        return chord.notes.map((n) => pitch(n, low)).sort((a, b) => a - b);
      });
      const travel = (v: number[]) => v.reduce((sum, n, i) => sum + Math.abs(n - last[i]), 0);
      const v = last.length ? voicings.sort((a, b) => travel(a) - travel(b))[0] : voicings[0];
      v.forEach((n, i) => add(0, n, 3.75, 0.61 - i * 0.04));
      if (tension) {
        const ninth = pitch(chord.notes[0], v[2] + 1) + 2;
        add(2, quantizeToScale(ninth, key.root, key.mode), 1.6, 0.42);
      }
      last = v;
    } else if (part === "bass") {
      const root = pitch(chord.notes[0], 29);
      add(0, root, 1.3, 0.78);
      add(variant % 2 ? 1.75 : 1.5, root, 0.4, 0.55);
      add(2.5, pitch(chord.notes[2], root), 0.7, 0.64);
      if (bar % 2) add(3.5, root + 12, 0.35, 0.54);
    } else if (part === "metal") {
      const root = pitch(chord.notes[0], 38);
      for (const beat of [0, 0.25, 0.5, 1.5, 1.75, 2, 2.25, 2.5, 3.5, 3.75])
        add(beat, beat === 1.5 || beat === 3.5 ? root + 7 : root, 0.17, beat % 2 === 0 ? 0.86 : 0.67);
    } else {
      const times = variant % 2 ? [0, 0.5, 1.5, 2.5, 3.25] : [0, 0.75, 1.5, 2, 3.25];
      const contour = (bar + variant) % 2 ? [2, 1, 0, 2, 1] : [0, 1, 2, 1, 0];
      times.forEach((t, i) =>
        add(t, pitch(chord.notes[contour[i]], 60), i === 3 ? 0.69 : 0.4, i === 0 ? 0.73 : 0.59),
      );
    }
  }
  return notes;
}

// Derive a single answer from the upper voice, even if the source is a chord.
export function answerVoice(notes: NoteEvent[], key: Tonality, counter: boolean, variant: number) {
  const upper = new Map<number, NoteEvent>();
  for (const n of notes) {
    const onset = Math.round(n.time * 16);
    const current = upper.get(onset);
    if (!current || pianoNoteToMidi(current.note)! < pianoNoteToMidi(n.note)!) upper.set(onset, n);
  }
  const line = [...upper.values()].sort((a, b) => a.time - b.time);
  const scale = Array.from({ length: 108 }, (_, i) => i + 12).filter(
    (midi) => quantizeToScale(midi, key.root, key.mode) === midi,
  );
  const closest = (note: NoteEvent) => {
    const pitch = pianoNoteToMidi(note.note)!;
    const nearest = quantizeToScale(Math.max(12, Math.min(119, pitch)), key.root, key.mode);
    return scale.indexOf(nearest);
  };
  return line.map((n, i) => {
    const direction = variant % 2 ? -1 : 1;
    const time = n.time + (counter ? 0.5 : 0);
    const target = counter ? 2 * closest(line[0]) - closest(n) - direction * 3 : closest(n) + direction * 2;
    // Keep the scale degree when a transposition falls outside the playable span.
    let degree = target;
    while (degree < 0) degree += 7;
    while (degree >= scale.length) degree -= 7;
    const midi = scale[degree];
    return {
      time,
      note: pianoMidiToName(midi),
      duration: Math.min(n.duration, counter ? 0.45 : 2),
      velocity: Math.max(0.1, n.velocity * (counter && i % 2 ? 0.61 : 0.76)),
    };
  });
}
