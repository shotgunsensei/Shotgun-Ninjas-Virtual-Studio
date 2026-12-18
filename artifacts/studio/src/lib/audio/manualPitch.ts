import type { VocalPitchAnalysis } from "./vocalPitch";

/** Frame indices are relative to the original source. End is exclusive. */
export interface PitchNote {
  first: number;
  end: number;
  midi: number;
}

export interface PitchTarget {
  note: number;
  first: number;
  end: number;
  target: number;
}

export interface PitchTrace {
  hop: number;
  length: number;
  notes: PitchNote[];
  midi: (number | null)[];
}

export const MIN_PITCH_FRAMES = 6;

function median(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}

/** Split at gaps or a sustained change in the measured pitch. Retain the
 * original, unsmoothed YIN frames for both the graph and the actual shift. */
export function pitchTrace(analysis: VocalPitchAnalysis, length: number): PitchTrace {
  const midi = analysis.frames.map(frame => frame.midi);
  // A partial frame at the file boundary is visible but cannot be edited as
  // a complete 10 ms interval. Leave the tail untouched.
  const complete = Math.min(midi.length, Math.floor(length / analysis.hop));
  const notes: PitchNote[] = [];
  let first = 0;
  while (first < complete) {
    if (midi[first] === null) { first++; continue; }
    let end = first;
    while (end < complete && midi[end] !== null) end++;
    const region = midi.slice(first, end) as number[];
    let from = 0;
    while (from + MIN_PITCH_FRAMES <= region.length) {
      const base = median(region.slice(from, from + 5));
      let next = from + MIN_PITCH_FRAMES;
      for (; next + 2 < region.length; next++) {
        const movement = region[next] - base;
        if (Math.abs(movement) < .72) continue;
        const direction = Math.sign(movement);
        if (direction * (region[next + 1] - base) > .6 && direction * (region[next + 2] - base) > .6) break;
      }
      if (next + 2 >= region.length) next = region.length;
      notes.push({ first: first + from, end: first + next, midi: median(region.slice(from, next)) });
      from = next;
    }
    first = end;
  }
  return { hop: analysis.hop, length, notes, midi };
}

export function planPitchTargets(trace: PitchTrace, edits: PitchTarget[]) {
  if (edits.length > trace.notes.length) throw Error("Choose at most one target for each measured note.");
  const used = new Set<number>();
  return edits.map(edit => {
    const note = trace.notes[edit.note];
    if (!Number.isInteger(edit.note) || !note || used.has(edit.note) ||
        !Number.isInteger(edit.first) || !Number.isInteger(edit.end) ||
        edit.first < note.first || edit.end > note.end || edit.end - edit.first < MIN_PITCH_FRAMES ||
        !Number.isInteger(edit.target) || Math.abs(Math.round(note.midi) - edit.target) > 12) {
      throw Error("Choose a measured note, at least 60 ms within it and a target within one octave.");
    }
    used.add(edit.note);
    const center = median(trace.midi.slice(edit.first, edit.end) as number[]);
    return {
      first: edit.first, end: edit.end,
      startSample: edit.first * trace.hop, endSample: Math.min(trace.length, edit.end * trace.hop),
      transpose: edit.target - center,
    };
  });
}
