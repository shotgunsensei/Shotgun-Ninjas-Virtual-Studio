import type { Project } from "../../types";
import type { Command } from "./commands";
import {
  buildScore,
  names,
  roles,
  scores,
  type Score,
} from "../creative/genreScores";

export interface SongSettings {
  genre: number;
  key: string;
  bpm: number;
  bars: number;
  mood: "Gentle" | "Steady" | "Driving";
  complexity: "Sparse" | "Standard" | "Detailed";
  include: boolean[];
  harmony:
    | "Genre"
    | "keys.grand-piano"
    | "guitar.clean"
    | "keys.electric"
    | "pad.neon-air";
}

export function arrangement(
  settings: SongSettings,
  project: Project,
  start: number,
) {
  const { genre, key, bpm, bars, include, mood, complexity, harmony } =
    settings;
  if (
    !scores[genre] ||
    !names.includes(key.slice(0, -1)) ||
    !/[+-]$/.test(key) ||
    !Number.isInteger(bpm) ||
    bpm < 40 ||
    bpm > 240 ||
    ![8, 16, 24, 32].includes(bars) ||
    !Number.isInteger(start) ||
    start < 0 ||
    start % 4 !== 0
  )
    throw Error("Choose a valid key, bar and tempo from 40 to 240 BPM.");
  if (!include.some(Boolean)) throw Error("Choose at least one part.");
  const score: Score = [...scores[genre]];
  score[2] = bpm;
  score[3] = key;
  if (harmony !== "Genre") score[6] = harmony;
  const music = buildScore(score);
  const commands: Command[] = [];
  if (project.bpm !== bpm) commands.push({ op: "tempo", bpm });
  const span = bars / 8;
  let retained = 0;
  for (const [index, s] of music.sections!.entries()) {
    const bar = start / 4 + index * span;
    if (project.sections?.some((section) => section.bar === bar)) {
      retained++;
      continue;
    }
    commands.push({ op: "section", label: s.label, bar });
  }
  for (const [i, t] of music.tracks.entries()) {
    if (!include[i]) continue;
    const track = "np-song-" + i;
    commands.push(
      {
        op: "track",
        id: track,
        name: score[0] + " · " + roles[i],
        kind: t.kind,
      },
      {
        op: "instrument",
        track,
        preset: t.preset,
        ...(i === 0 ? { kitId: t.kitId } : { presetId: t.presetId }),
      },
      { op: "adjust", track, param: "volume", value: t.volume },
      { op: "adjust", track, param: "pan", value: t.pan },
      { op: "adjust", track, param: "reverb", value: t.fx.reverb },
    );
    for (const clip of t.noteClips) {
      const section = clip.start / 8;
      const notes = [];
      for (let bar = 0; bar < span; bar++) {
        const last = bar === span - 1;
        // Always keep the written cadence. Extended phrases alternate lead-ins,
        // with the source fill held back for the last bar of each section.
        const source = last ? 1 : [2, 5, 6].includes(section) ? 0 : bar % 2;
        const events = clip.notes.filter(
          (n) => Math.floor(n.time / 4) === source,
        );
        for (const [index, n] of events.entries()) {
          const beat = n.time - 4 * source;
          const quiet = complexity === "Sparse";
          if (
            quiet &&
            ((i === 0 &&
              (n.note === "hat" || n.note === "ohat") &&
              beat % 1 !== 0) ||
              (i === 3 && index % 2 === 1) ||
              (i === 1 && index > 0 && beat % 1 !== 0))
          )
            continue;
          const accent = beat < 0.1 ? 1 : 0;
          const velocity =
            n.velocity *
            (mood === "Driving"
              ? 1.06 + 0.08 * accent
              : mood === "Gentle"
                ? 0.74
                : 1);
          const length = mood === "Driving" && i !== 0 ? 0.8 : 1;
          const time = bar * 4 + beat;
          const note = {
            ...n,
            time,
            velocity: Math.min(1, velocity * (last || span === 1 ? 1 : 0.93)),
            duration: n.duration * length,
          };
          if (
            complexity === "Detailed" &&
            i === 3 &&
            section !== 7 &&
            note.duration >= 0.44 &&
            index % 3 === 0
          ) {
            const off = note.duration * 0.6;
            notes.push(
              { ...note, duration: off * 0.88 },
              {
                ...note,
                time: time + off,
                duration: note.duration - off,
                velocity: note.velocity * 0.67,
              },
            );
          } else notes.push(note);
        }
      }
      if (notes.length)
        commands.push({
          op: i === 0 ? "pattern" : "midi",
          track,
          name: clip.name!,
          start: start + section * span * 4,
          length: span * 4,
          notes,
        });
    }
  }
  return { commands, retained };
}
