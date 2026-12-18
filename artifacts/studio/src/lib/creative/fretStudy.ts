import type { NoteClip, NoteEvent } from "../../types";
import { makeId } from "../../store";
import { frets, isFive, type Fret } from "./fretNames";
import type rows from "./fret.json";

export type FretSample = (typeof rows)[Fret][number];

/** One audible attack per key, articulation and velocity, with independent take rotation. */
export function fretRegion(
  id: Fret,
  row: FretSample,
  name: string,
  roots: readonly number[],
) {
  const index = roots.indexOf(row.key);
  const low =
    index === 0
      ? isFive(id)
        ? 23
        : 40
      : Math.floor((roots[index - 1] + row.key) / 2) + 1;
  const high =
    index === roots.length - 1
      ? isFive(id)
        ? 57
        : 79
      : Math.floor((roots[index + 1] + row.key) / 2);
  const key =
    "<region> sample=" +
    name +
    " lokey=" +
    low +
    " hikey=" +
    high +
    " pitch_keycenter=" +
    row.key;
  const base = key + " tune=" + row.tune + " volume=" + row.trimDb;
  if (row.kind === "release") return base + " sw_last=60 trigger=release";
  if (row.kind === "short") return base + " sw_last=61 ampeg_release=0.06";
  const velocity =
    id === "finger"
      ? [1, 56, 97, 128]
      : id === "pick"
        ? [1, 85, 128]
        : id === "clean" && row.key <= 64
          ? [1, 93, 128]
          : [1, 128];
  const layer =
    " lovel=" + velocity[row.layer - 1] + " hivel=" + (velocity[row.layer] - 1);
  const rr =
    id === "nylon" ? "" : " seq_length=2 seq_position=" + row.variation;
  const articulation = id === "finger" ? " sw_last=60" : "";
  return (
    base +
    articulation +
    layer +
    rr +
    " ampeg_release=" +
    (isFive(id) ? 0.09 : 0.32)
  );
}

export function fretStudy(id: Fret): NoteClip {
  const notes: NoteEvent[] = [];
  function add(note: string, time: number, duration: number, velocity: number) {
    notes.push({ note, time, duration, velocity: velocity / 127 });
  }
  switch (id) {
    case "finger": {
      // The switch lead time keeps articulation changes unambiguous in the editor.
      add("C4", 0, 0.08, 90);
      add("C#4", 3.75, 0.12, 88);
      add("C4", 7.75, 0.12, 90);
      const runs = [
        ["E1", "E1", "B1", "D2", "G1", "A1"],
        ["A1", "A1", "E2", "G2", "C2", "B1"],
        ["C2", "G1", "C2", "E2", "G2", "F#2"],
        ["B1", "B1", "F#1", "A1", "D2", "E1"],
      ];
      runs.forEach((run, b) =>
        run.forEach((n, i) =>
          add(
            n,
            b * 4 + [0.13, 0.75, 1.5, 2, 2.75, 3.25][i],
            [0.43, 0.32, 0.31, 0.56, 0.31, 0.41][i],
            [108, 43, 76, 99, 66, 91][i],
          ),
        ),
      );
      break;
    }
    case "pick": {
      const bars = [
        "D1 D1 A1 D2 C2 A1 C2",
        "F1 F1 C2 F2 G2 F2 E2",
        "G1 D2 G1 F2 A1 Bb1 B1",
        "A1 A1 E2 G2 E2 C#2 D2",
      ];
      bars.forEach((bar, b) =>
        bar
          .split(" ")
          .forEach((n, i) =>
            add(
              n,
              4 * b + [0, 0.5, 1, 1.75, 2.5, 3, 3.5][i],
              [0.27, 0.36, 0.62, 0.55, 0.32, 0.33, 0.45][i],
              [114, 71, 88, 107, 80, 91, 72][i],
            ),
          ),
      );
      break;
    }
    case "nylon": {
      const grips = [
        "A2 E3 A3 C4 E4",
        "F2 C3 A3 C4 F4",
        "G2 D3 G3 B3 E4",
        "E2 B2 G#3 D4 E4",
      ];
      grips.forEach((grip, b) => {
        const strings = grip.split(" ");
        [0, 1, 2, 4, 3, 2, 4, 3].forEach((s, i) =>
          add(
            strings[s],
            4 * b + i / 2,
            s === 0 ? 2.7 : Math.min(1.1, 3.95 - i / 2),
            [103, 77, 83, 108, 83, 69, 97, 75][i] - b * 2,
          ),
        );
      });
      break;
    }
    case "clean": {
      const shapes = [
        "E2 B2 E3 G3 B3 E4",
        "C3 E3 G3 C4 E4",
        "G2 B2 D3 G3 B3 G4",
        "D3 A3 D4 F#4",
      ];
      shapes.forEach((shape, b) => {
        const chord = shape.split(" ");
        [0, 0.75, 1.5, 2.5, 3.5].forEach((start, i) => {
          const up = i === 1 || i === 4;
          const sweep = up ? [...chord].reverse().slice(0, 3) : chord;
          sweep.forEach((n, j) =>
            add(
              n,
              b * 4 + start + j * (up ? 0.016 : 0.024),
              [0.54, 0.21, 0.71, 0.61, 0.28][i],
              [108, 69, 97, 104, 78][i] - j * 3,
            ),
          );
        });
      });
    }
  }
  return {
    id: makeId(),
    name: frets[id].title,
    start: 0,
    length: 16,
    notes: notes.sort((a, b) => a.time - b.time),
  };
}
