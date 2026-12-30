import type { NoteClip } from "../../types";
import { makeId } from "../../store";

export const neon = {
  name: "Neon Keys",
  family: "FM electric piano",
  title: "Last Train",
  credit: "Versilian Studios · VCSL",
  info: "TX81Z FM Piano · recorded synthesizer · 16 roots · 3 velocity layers · mono. Plays A0 through C7.",
  voices: 24,
};

// Interval ends are inclusive. Each row selects a different recorded attack.
const dynamics = {
  Reference: [
    [3, 1, 44, 9],
    [7, 45, 70, 5],
    [11, 71, 99, 2],
    [16, 100, 127, -2],
  ],
  neon: [
    [1, 1, 55, 7],
    [2, 56, 96, 3],
    [3, 97, 127, 0],
  ],
};
export function keysRegion(id: keyof typeof dynamics, layer: number) {
  const band = dynamics[id].find(([v]) => v === layer);
  if (!band) throw Error("Unknown recorded keyboard velocity.");
  return `lovel=${band[1]} hivel=${band[2]} volume=${band[3]}`;
}

// Four original bars with a changing top voice over a syncopated bass.
export function lastTrain(): NoteClip {
  return {
    id: makeId(),
    start: 0,
    length: 16,
    name: neon.title,
    notes: [
      "E2 G3 B3 F#4 D4",
      "C2 G3 B3 E4 A4",
      "A2 G3 C4 B4 E4",
      "B2 A3 D#4 F#4 E4",
    ].flatMap((bar, i) =>
      bar.split(" ").map((note, n) => ({
        note,
        time: i * 4 + [0, 0.75, 0.75, 1.5, 2.75][n],
        duration: [2.45, 2.6, 2.6, 0.88, 0.94][n],
        velocity: [0.64, 0.38, 0.52, 0.86, 0.62][n] + i * 0.035,
      })),
    ),
  };
}
