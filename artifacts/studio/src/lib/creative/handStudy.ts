import { makeId } from "../../store";
import type { NoteClip } from "../../types";
import { midiNoteToName } from "../midi/midi";

export const handName = "Palm Room · VCSL";

// Matched open and muted bongos above the congas. Keep R, S, F, M and B
// free for Studio shortcuts.
export const handLayout = [
  [60, "High bongo", "t"],
  [66, "High bongo mute", "y"],
  [61, "Low bongo", "u"],
  [67, "Low bongo mute", "i"],
  [63, "Quinto", "g"],
  [65, "Conga", "h"],
  [64, "Tumba", "j"],
  [62, "Tumba FM", "k"],
] as const;

type Stroke = [beat: number, midi: (typeof handLayout)[number][0], velocity: number];

// Harbor Steps. A low three-accent call, alternating open and muted answers,
// then a pair of quiet quinto doubles leading back to the downbeat.
const bars: Stroke[][] = [
  [
    [0, 64, 113], [.5, 60, 78], [.75, 66, 36], [1, 63, 83],
    [1.5, 65, 107], [1.77, 62, 39], [2, 61, 81], [2.25, 67, 40],
    [2.5, 63, 63], [3, 64, 110], [3.5, 65, 71], [3.75, 62, 37],
  ],
  [
    [0, 65, 102], [0, 60, 90], [.27, 66, 35], [.75, 63, 76],
    [1, 61, 98], [1.25, 67, 48], [1.5, 64, 119], [2, 60, 86],
    [2.5, 61, 71], [2.76, 67, 32], [3, 63, 108], [3.52, 65, 91],
  ],
  [
    [0, 64, 116], [.25, 62, 34], [.5, 62, 39], [.75, 60, 74],
    [1, 66, 48], [1.5, 65, 105], [1.5, 61, 79], [1.75, 67, 41],
    [2.25, 63, 87], [2.5, 65, 74], [3, 64, 114], [3.75, 60, 101],
  ],
  [
    [0, 66, 54], [.25, 63, 34], [.5, 63, 39], [.75, 61, 78],
    [1, 67, 50], [1.5, 64, 108], [1.75, 63, 36], [2, 63, 40],
    [2.25, 60, 82], [2.5, 61, 89], [2.75, 63, 99], [3, 65, 109],
    [3.5, 62, 118],
  ],
];

export function handStudy(): NoteClip {
  return {
    id: makeId(),
    name: "Harbor Steps",
    start: 0,
    length: 16,
    notes: bars.flatMap((bar, i) => bar.map(([beat, midi, velocity]) => ({
      note: midiNoteToName(midi),
      time: i * 4 + beat,
      duration: .125,
      velocity: velocity / 127,
    }))),
  };
}
