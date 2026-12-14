import type { NoteClip, NoteEvent, Project, Track } from "../../types";
import { buildDiatonicTriads } from "../creative/creativeCompass";
import { MIDI_KEY_NAMES, pianoNoteToMidi } from "../midi/pianoRollEdits";

export type Mode = "major" | "minor";
export type Tonality = { root: number; mode: Mode };
export type Source = { track: Track; clip: NoteClip };

// Bound the sketch independently from the size of the full arrangement.
const EVENT_LIMIT = 4096;
const CLIP_LIMIT = 512;

export function sourceClip(
  project: Project,
  selectedId: string | null,
  beat: number,
  pitched = false,
): Source | undefined {
  const usable = (t: Track) => !t.reference && t.kind !== "vocals" && (!pitched || t.kind !== "drums");
  for (const track of [...project.tracks.filter((t) => t.id === selectedId), ...project.tracks]) {
    if (!usable(track)) continue;
    const clips = track.noteClips.slice(0, CLIP_LIMIT).filter((c) => c.notes.length);
    const clip = clips.find((c) => c.start <= beat && beat < c.start + c.length) ?? clips[0];
    if (clip) return { track, clip };
  }
  return undefined;
}

const CHORDS = [
  { intervals: [0, 4, 7], name: "major" },
  { intervals: [0, 3, 7], name: "minor" },
  { intervals: [0, 3, 6], name: "diminished" },
  { intervals: [0, 4, 7, 10], name: "dominant 7" },
  { intervals: [0, 4, 7, 11], name: "major 7" },
];

// Only recognize exact voicings. Omit inherently ambiguous sets such as Am7 / C6.
function identify(pitches: Set<number>) {
  if (pitches.size < 3 || pitches.size > 4) return;
  for (const root of pitches) {
    const chord = CHORDS.find(
      (c) => c.intervals.length === pitches.size && c.intervals.every((i) => pitches.has((root + i) % 12)),
    );
    if (chord) return { root, name: MIDI_KEY_NAMES[root] + " " + chord.name };
  }
  return undefined;
}

export function tonalEvidence(project: Project) {
  const events: { time: number; midi: number }[] = [];
  const weights = Array<number>(12).fill(0);
  const solo = project.tracks.some((t) => t.solo && !t.reference);
  let inspected = 0;
  let clips = 0;
  outer: for (const t of project.tracks) {
    if (t.kind === "drums" || t.kind === "vocals" || t.reference || t.muted || (solo && !t.solo)) continue;
    for (const clip of t.noteClips) {
      if (++clips > CLIP_LIMIT) break outer;
      for (const n of clip.notes) {
        if (++inspected > EVENT_LIMIT) break outer;
        const midi = pianoNoteToMidi(n.note);
        const time = clip.start + n.time + (n.microTiming ?? 0);
        const weight = Math.min(n.duration, 4) * n.velocity * (n.probability ?? 1);
        if (midi === null || !Number.isFinite(time) || !Number.isFinite(weight) || weight <= 0) continue;
        events.push({ time, midi });
        weights[midi % 12] += weight;
      }
    }
  }
  events.sort((a, b) => a.time - b.time || a.midi - b.midi);
  const chords: string[] = [];
  const roots = Array<number>(12).fill(0);
  for (let i = 0; i < events.length; ) {
    const onset = events[i].time;
    const pitches = new Set<number>();
    while (i < events.length && events[i].time - onset <= 1 / 32) pitches.add(events[i++].midi % 12);
    const chord = identify(pitches);
    if (chord) {
      roots[chord.root]++;
      if (chords.length < 6 && chords.at(-1) !== chord.name) chords.push(chord.name);
    }
  }

  const total = weights.reduce((a, b) => a + b, 0);
  const distinct = weights.filter((v) => v > 0).length;
  const count = events.length;
  const candidates: (Tonality & { score: number; fit: number })[] = [];
  if (distinct >= 4) {
    for (const mode of ["major", "minor"] as const) {
      const intervals = mode === "major" ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
      for (let root = 0; root < 12; root++) {
        const at = (d: number) => weights[(root + d) % 12] / total;
        if (!at(0) || !at(intervals[2])) continue;
        const fit = intervals.reduce((sum, d) => sum + at(d), 0);
        // Relative major/minor share notes. Prefer established triad roots and phrase boundaries.
        const score =
          fit +
          0.33 * at(0) +
          0.13 * at(7) +
          0.1 * at(intervals[2]) +
          (events[0].midi % 12 === root ? 0.07 : 0) +
          (events[count - 1].midi % 12 === root ? 0.04 : 0) +
          Math.min(0.08, roots[root] * 0.04);
        candidates.push({ root, mode, score, fit });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const key = best && best.fit >= 0.85 && best.score - (candidates[1]?.score ?? 0) > 0.025 ? best : undefined;
  return { key, count, chords, limited: inspected > EVENT_LIMIT || clips > CLIP_LIMIT };
}

export function progression(key: Tonality, variant: number, tension = false) {
  const diatonic = buildDiatonicTriads(key.root, key.mode, "piano");
  const cycles =
    key.mode === "major"
      ? [
          [0, 4, 5, 3],
          [0, 5, 1, 4],
          [0, 3, 4, 0],
        ]
      : [
          [0, 5, 2, 6],
          [0, 3, 5, 4],
          [0, 6, 5, 3],
        ];
  const degrees = tension && variant % 3 === 0 ? [0, 5, 3, 4] : cycles[variant % cycles.length];
  return degrees.map((i) => diatonic[i]);
}

// Pool timing and dynamics by sixteenth-note position. Use medians so a fill
// or a single very loud hit does not dictate every other bar.
export function extractGroove(clip: NoteClip) {
  const bins = Array.from({ length: 16 }, () => [] as { offset: number; velocity: number }[]);
  for (const n of clip.notes.slice(0, EVENT_LIMIT)) {
    const beat = n.time + (n.microTiming ?? 0);
    if (beat < 0 || !Number.isFinite(beat) || n.velocity <= 0 || n.probability === 0) continue;
    const step = Math.round(beat * 4);
    bins[step % 16].push({ offset: beat - step / 4, velocity: n.velocity });
  }
  function median(values: number[]) {
    values.sort((a, b) => a - b);
    return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
  }
  return bins.map((bin) =>
    bin.length
      ? {
          offset: median(bin.map((n) => n.offset)),
          velocity: median(bin.map((n) => n.velocity)),
        }
      : undefined,
  );
}

export function grooveNotes(source: NoteClip, notes: NoteEvent[], bars: number) {
  const feel = extractGroove(source);
  if (!feel.some(Boolean)) throw new Error("Choose a MIDI clip with active notes to extract its timing.");
  const part = notes.map((n) => {
    const cell = feel[Math.round(n.time * 4) % 16];
    if (!cell) return n;
    return { ...n, time: Math.max(0, n.time + cell.offset), velocity: (cell.velocity + n.velocity) / 2 };
  });
  // A syncopation can land between every existing hit. Carry those missing
  // accents into the hat part so that the source rhythm is still represented.
  const occupied = new Set(notes.map((n) => Math.round(n.time * 4)));
  for (let i = 0; i < bars * 16; i++) {
    const cell = feel[i % 16];
    if (!cell || occupied.has(i)) continue;
    part.push({
      note: "hat",
      time: Math.max(0, i / 4 + cell.offset),
      velocity: cell.velocity * 0.6,
      duration: 0.09,
    });
  }
  return part;
}

export function inspectMidi(project: Project, selectedId: string | null): string[] {
  const { key, count, chords, limited } = tonalEvidence(project);
  const result = [
    count +
      " pitched MIDI events" +
      (limited ? " in the analysis window" : "") +
      ". Project tempo " +
      project.bpm +
      " BPM.",
  ];
  if (key) {
    const label = MIDI_KEY_NAMES[key.root] + " " + key.mode;
    const cycle = progression(key, 0);
    result.push(
      "Likely key " +
        label +
        " · " +
        Math.round(key.fit * 100) +
        "% of weighted note time in scale. Try " +
        label +
        " pentatonic for a simpler lead.",
    );
    result.push("Try " + cycle.map((c) => c.roman).join(" – ") + " · " + cycle.map((c) => c.name).join(" → "));
  } else {
    result.push("The notes do not establish a clear key yet. Include a key in your request, such as F minor.");
  }
  if (chords.length) result.push("Simultaneous MIDI chords · " + chords.join(" → "));
  const source = sourceClip(project, selectedId, 0);
  if (source) {
    const cells = extractGroove(source.clip).filter((c) => c !== undefined);
    const offset = Math.max(0, ...cells.map((c) => Math.abs(c.offset)));
    result.push(
      source.track.name +
        " groove · " +
        cells.length +
        " of 16 positions, up to " +
        Math.round((offset * 60000) / project.bpm) +
        " ms off the grid.",
    );
  }
  return result;
}
