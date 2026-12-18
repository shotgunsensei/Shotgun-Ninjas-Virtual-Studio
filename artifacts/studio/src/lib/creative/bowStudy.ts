import type { NoteClip, NoteEvent } from "../../types";
import { makeId } from "../../store";
import { bows, type Bow } from "./bowNames";
import type rows from "./bow.json";
import type windRows from "./wind.json";
import type { Wind } from "./windNames";

export type ArticulatedSample =
  | (typeof rows)[Bow][number]
  | (typeof windRows)[Wind][number];

export function articulatedRegion(
  row: ArticulatedSample,
  name: string,
  rate: number,
) {
  const frame = (v: number) => Math.round((v * rate) / 48000);
  const vel =
    row.layers === 3
      ? [1, 54, 94, 128]
      : row.layers === 2
        ? [1, 83, 128]
        : [1, 128];
  return [
    "<region> sample=" + name,
    "lokey=" + row.lo,
    "hikey=" + row.hi,
    "pitch_keycenter=" + row.key,
    "tune=" + row.tune,
    "volume=" + row.trimDb,
    "sw_last=" + row.art,
    "lovel=" + vel[row.layer - 1] + " hivel=" + (vel[row.layer] - 1),
    row.takes === 1 ? "" : "seq_length=2 seq_position=" + row.variation,
    "ampeg_release=" + (row.loopEnd ? 0.22 : row.art === 13 ? 0.095 : 0.26),
    row.loopEnd
      ? "loop_mode=loop_continuous loop_start=" +
        frame(row.loopStart) +
        " loop_end=" +
        (frame(row.loopEnd) - 1)
      : "",
  ].join(" ");
}

// Original four-bar phrases. Each switch leads the first audible attack, and
// remains editable in the same piano-roll lane as the pitches it affects.
export function bowStudy(id: Bow): NoteClip {
  const notes: NoteEvent[] = [];
  function add(note: string, time: number, duration: number, velocity: number) {
    notes.push({ note, time, duration, velocity });
  }
  function run(time: number, names: string, step: number, accents: number[]) {
    names.split(" ").forEach((name, i) => {
      if (name !== "-")
        add(name, time + i * step, step * 0.72, accents[i % accents.length]);
    });
  }
  add("C0", 0, 0.06, 0.5);
  if (id === "violin") {
    add("E4", 0.125, 0.93, 0.51);
    add("G4", 1, 1.5, 0.74);
    add("B4", 2.5, 0.5, 0.64);
    add("E5", 3, 0.93, 0.87);
  } else if (id === "viola") {
    add("A3", 0.125, 2.15, 0.68);
    add("E4", 0.75, 1.42, 0.53);
    add("F4", 2, 0.71, 0.76);
    add("D4", 2.75, 1.17, 0.62);
  } else if (id === "cello") {
    add("D2", 0.125, 2.92, 0.77);
    add("A2", 1.5, 0.92, 0.53);
    add("C3", 2.5, 0.48, 0.64);
    add("F3", 3, 0.92, 0.88);
  } else {
    add("E1", 0.125, 2.4, 0.81);
    add("B1", 2.5, 0.36, 0.63);
    add("D2", 3, 0.87, 0.65);
  }
  add("C#0", 3.875, 0.08, 0.5);
  if (id === "violin")
    run(4, "D5 D5 B4 D5 E5 - G5 E5", 0.5, [0.82, 0.74, 0.55, 0.65]);
  if (id === "viola")
    run(4, "A3 E4 - E4 F4 E4 D4 B3", 0.5, [0.72, 0.58, 0.55, 0.8]);
  if (id === "cello")
    run(4, "G2 G2 - D3 G2 A2 Bb2 -", 0.5, [0.83, 0.73, 0.57, 0.54]);
  if (id === "bass")
    run(4, "E1 - B1 E1 E1 - A1 B1", 0.5, [0.89, 0.66, 0.6, 0.76]);
  add("D0", 7.875, 0.08, 0.5);
  if (id === "violin")
    run(8, "A4 C5 E5 - C5 B4 G4 -", 0.5, [0.79, 0.58, 0.93, 0.66]);
  if (id === "viola")
    run(8, "C4 - G3 A3 C4 D4 - G3", 0.5, [0.87, 0.72, 0.56, 0.68]);
  if (id === "cello")
    run(8, "C3 E3 C3 G2 C2 - G2 C3", 0.5, [0.82, 0.6, 0.56, 0.66]);
  if (id === "bass")
    run(8, "G1 G1 D2 - A1 C2 - B1", 0.5, [0.74, 0.68, 0.86, 0.61]);
  add("C0", 11.875, 0.08, 0.5);
  if (id === "violin") {
    add("F#4", 12, 1.4, 0.78);
    add("B4", 13.5, 0.56, 0.66);
    add("E4", 14, 1.86, 0.6);
  }
  if (id === "viola") {
    add("F3", 12, 1.9, 0.73);
    add("C4", 12.75, 1.25, 0.62);
    add("A3", 14, 1.78, 0.64);
  }
  if (id === "cello") {
    add("Bb2", 12, 1.24, 0.72);
    add("A2", 13.25, 0.82, 0.61);
    add("D2", 14, 1.81, 0.8);
  }
  if (id === "bass") {
    add("F#1", 12, 0.78, 0.73);
    add("B1", 12.75, 0.75, 0.68);
    add("E1", 13.5, 2.34, 0.81);
  }
  return { id: makeId(), start: 0, length: 16, name: bows[id].title, notes };
}
