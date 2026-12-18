import type { NoteClip, NoteEvent } from "../../types";
import { makeId } from "../../store";

export const forgeName = "Forge Room · MuldjordKit";
export const drumLayout = [
  [49, "Crash", "q"],
  [51, "Ride", "w"],
  [52, "China", "e"],
  [48, "High tom", "r"],
  [45, "Mid tom", "t"],
  [41, "Floor tom", "y"],
  [42, "Closed hat", "a"],
  [46, "Open hat", "s"],
  [38, "Snare", "d"],
  [36, "Kick", "f"],
] as const;

export function forgeStudy(): NoteClip {
  const notes: NoteEvent[] = [];
  const hit = (note: string, time: number, velocity: number) =>
    notes.push({ note, time, velocity, duration: 0.115 });
  // Iron Gate. Alternating hands and a descending tom fill.
  for (let i = 0; i < 8; i++)
    hit("D2", i * 0.5, [0.31, 0.31, 0.54, 0.54, 0.72, 0.72, 0.94, 0.94][i]);
  for (let bar = 1; bar < 4; bar++) {
    const at = bar * 4;
    hit(["", "C#3", "D#3", "E3"][bar], at, 0.8);
    for (const beat of [0, 0.75, 2, 2.5])
      hit("C2", at + beat, beat % 1 ? 0.64 : 0.93);
    for (const beat of [1, 3]) hit("D2", at + beat, 0.93);
    for (let i = 1; i < 8; i++)
      hit(i === 5 ? "A#2" : "F#2", at + i * 0.5, i % 2 ? 0.51 : 0.79);
  }
  ["C3", "A2", "F2"].forEach((n, i) => hit(n, 15.25 + i * 0.25, 0.93));
  return {
    id: makeId(),
    name: "Iron Gate",
    start: 0,
    length: 16,
    notes: notes.sort((a, b) => a.time - b.time),
  };
}
