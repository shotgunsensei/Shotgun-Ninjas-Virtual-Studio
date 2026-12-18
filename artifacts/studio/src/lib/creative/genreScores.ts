import type { DrumKitId, NoteEvent, Project } from "../../types";
import { makeId, makeTrack } from "../../store";

// Studio Originals v1. The five rhythm columns use hexadecimal sixteenth
// positions. The tune spells scale degrees on that same grid with . for space.
// Scores use local voices, never external sample lookups.
export type Score = [
  genre: string,
  title: string,
  bpm: number,
  key: string,
  kit: DrumKitId,
  bass: string,
  harmony: string,
  lead: string,
  progression: string,
  kicks: string,
  backbeat: string,
  hats: string,
  bassHits: string,
  chordHits: string,
  tune: string,
  feel: string,
];

// prettier-ignore
export const scores: Score[] = [
  ["Hip-hop","Canal Letters",92,"D-","boombap","finger","keys.electric","shape.reed","1645","06a","4c","02468ace","06ab","067c","1..35.43..2.3..5","swing"],
  ["Trap","Rear Window",146,"F-","trap","808","pad.dark","bell.crystal","1667","037be","8","0245678acef","037be","08","5...3.1..2.3.57.","roll"],
  ["Drill","Cut Stone",142,"C#-","cybertrap","short-808","shape.fog","pluck.koto-night","1216","05ae","8d","0368bde","05ae","03a","1...4.32...21.7.","roll"],
  ["Phonk","Ember Run",156,"G-","demontruck","808","shape.mica","bell.mallet","1514","048ab","4c","0268ace","04ab","268e","1.1.538.5..43.2.","stab"],
  ["EDM","Paper Sky",128,"A-","cyberpunk","sub","pad.neon-air","lead.silk","6345","048c","4c","26ae","26ae","026ae","1.35.8.7.58.3.2.","stab"],
  ["House","Two Blocks",124,"F#-","neondojo","finger","keys.electric","brass.short-stab","1473","048c","4c","026ae","036aef","369e","..3.5.7..3.8.5.2","swing"],
  ["Techno","Rail Logic",132,"C-","cyberpunk","acid","keys.synth","shape.prism","1112","048c","6c","1235679bdef","013679be","27bd","1.82.1..51.2.18.","stab"],
  ["Dubstep","Low Orbit",140,"E-","demontruck","reese","pad.choir-shadow","lead.gritty","1614","036b","8","024689acde","03bcd","08c","5...2..31...8.7.","roll"],
  ["Drum and bass","Split Horizon",174,"B-","cybertrap","reese","pad.neon-air","lead.arcade-pulse","1674","07ad","4c","01235689abde","07ad","06a","1.2.5..38.75..32","roll"],
  ["Rock","Overpass",122,"E-","garageband","finger","guitar.crunch","guitar.clean","1764","028a","4c","02468ace","02468ace","0268ac","1.35..6.5.4.2..3","power"],
  ["Metal","Iron Bloom",162,"D-","garageband","short-808","guitar.crunch","shape.arc","1126","01246789acef","4c","02468ace","01246789acef","01246789acef","8...51.2.1.3..21","power"],
  ["Country","Red Clay",104,"G+","southerndirt","finger","guitar.clean","guitar.nylon","1415","08a","4c","246ace","08e","0468ce","3..21.35.6.5..31","strum"],
  ["Blues","Corner Light",82,"A+","boombap","finger","guitar.clean","shape.reed","1411","08b","4c","0368be","048c","0478bc","1..35.6.5..3.2.1","shuffle"],
  ["Jazz","Night Ferry",138,"D-","lofi","finger","keys.electric","shape.reed","2516","0b","49c","03478bcf","048c","37a","..235.76.53..2.7","walk"],
  ["Gospel","Sunday Linen",98,"C+","southerndirt","finger","keys.grand-piano","pad.choir-shadow","1645","0368d","4c","02468abce","068bcf","0368bcf","3.56.8.7..5.6.3.","wide"],
  ["R&B","Amber Room",76,"Eb-","lofi","sub","keys.electric","lead.silk","4615","079e","4c","024679ace","079f","079","..5.3.21.3..7.5.","wide"],
  ["Pop","Postcard",116,"D+","neondojo","finger","keys.neon-glass","lead.silk","1564","048ac","4c","0268ae","0368ac","0368ae","1.3.3.5..65.3.2.","strum"],
  ["Reggae","Cedar Dock",78,"G+","southerndirt","finger","guitar.clean","keys.electric","1545","8","8","0268ae","058be","26ae","..3..2.1.5..2.3.","skank"],
  ["Funk","Meter Maid",110,"A-","boombap","finger","guitar.clean","brass.short-stab","1417","0369b","4c","01245789abde","03679bef","13679be",".13..5.7.8.5..3.","chop"],
  ["Cinematic","North Tower",88,"D-","cinematic","sub","shape.fog","brass.cinematic","1467","0ac","e","48c","08","08","1.....5.8...7.5.","hold"],
  ["Orchestral","Map of Snow",108,"C-","cinematic","finger","keys.grand-piano","shape.arc","1651","08","c","068c","048c","02468ace","1..23.5.8..65.3.","arp"],
  ["Ambient","Violet Shoal",66,"B+","lofi","sub","pad.neon-air","bell.kalimba","1426","0","a","6e","0","0a","5......3..7...2.","hold"],
  ["Lo-fi","Tin Roof",74,"F+","lofi","finger","keys.tape-upright","shape.mica","3625","069","4c","02468ac","069b","069","3.2..1.5...6.3.2","swing"],
  ["Synthwave","Night Toll",108,"F#-","arcadeghosts","sub","keys.synth","lead.arcade-pulse","6175","048c","4c","02468ace","02468ace","02468ace","1.53..85.73.5.21","arp"],
  ["Industrial","Cold Mill",126,"C#-","cyberpunk","reese","shape.arc","lead.gritty","1217","01368bd","4ac","12569ade","01368bd","0368bd","1.1.2..81.5..21.","power"],
];

export const names = "C C# D D# E F F# G G# A A# B".split(" ");
export const sections = [
  "Intro",
  "Verse",
  "Pre-chorus",
  "Chorus",
  "Bridge",
  "Breakdown",
  "Solo",
  "Outro",
];
export const roles = ["Drums", "Bass", "Harmony", "Melody"];
export const parts = [12, 7, 15, 15, 14, 3, 15, 12];
const grid = (str: string) => Array.from(str, (v) => parseInt(v, 16));
const pitch = (midi: number) => names[midi % 12] + (Math.floor(midi / 12) - 1);
export const keyName = (value: string) =>
  value.slice(0, -1) + (value.endsWith("-") ? " minor" : " major");

export function buildScore(score: Score): Project {
  const [
    ,
    name,
    bpm,
    key,
    kit,
    low,
    mid,
    top,
    progression,
    kicks,
    backbeat,
    hats,
    bassHits,
    chordHits,
    tune,
    feel,
  ] = score;
  const tonic = names.indexOf(key.slice(0, -1).replace("Eb", "D#"));
  const mode = key.endsWith("-")
    ? [0, 2, 3, 5, 7, 8, 10]
    : [0, 2, 4, 5, 7, 9, 11];
  const root = tonic > 6 ? tonic - 12 : tonic;
  const note = (octave: number, step: number) =>
    pitch(octave + root + mode[step % 7] + Math.floor(step / 7) * 12);
  const tracks = [
    makeTrack("drums", name + " · Drums", "acoustic"),
    makeTrack("bass", name + " · Bass", "finger"),
    ...[mid, top].map((preset, i) =>
      preset.startsWith("guitar.")
        ? makeTrack("guitar", name + " · " + roles[i + 2], "clean")
        : makeTrack("piano", name + " · " + roles[i + 2], "electric"),
    ),
  ];
  tracks[0].kitId = kit;
  ["bass." + low, mid, top].forEach((preset, i) => {
    tracks[i + 1].presetId = preset;
  });
  const swing = ["swing", "shuffle", "walk"].includes(feel);
  const wide = ["wide", "walk", "swing", "shuffle"].includes(feel);
  const attack = (i: number) => i * 0.25 + (swing && i % 4 === 2 ? 0.13 : 0);
  const strikes = (indices: number[], i: number, cap: number) =>
    Math.min(cap, (attack(indices[i + 1] ?? 16) - attack(indices[i])) * 0.91);
  tracks.forEach((track, part) => {
    track.volume = [0.68, 0.57, 0.44, 0.56][part];
    track.pan = [0, 0, -0.16, 0.13][part];
    track.fx.reverb = [0.03, 0, 0.13, 0.11][part];
    track.noteClips = sections.flatMap((section, sectionIndex) => {
      if (!(parts[sectionIndex] & (1 << part))) return [];
      const notes: NoteEvent[] = [];
      const energy = [0.72, 0.88, 0.94, 1, 0.84, 0.76, 0.95, 0.65][
        sectionIndex
      ];
      for (let bar = 0; bar < 2; bar++) {
        const pos = sectionIndex * 2 + bar;
        const degree =
          Number(progression[(pos + (sectionIndex === 4 ? 1 : 0)) % 4]) - 1;
        const chord = pos === 15 ? 0 : degree;
        const put = (
          tone: string,
          step: number,
          duration: number,
          level: number,
          delay = 0,
        ) => {
          const local = attack(step) + delay;
          if (local >= 4 || (pos === 15 && step >= 9)) return;
          notes.push({
            note: tone,
            time: bar * 4 + local,
            duration: Math.min(duration, 4 - local),
            velocity: Math.min(1, energy * level),
          });
        };
        if (part === 0) {
          for (const step of grid(kicks))
            put("kick", step, 0.18, step % 4 === 0 ? 0.96 : 0.8);
          for (const step of grid(backbeat))
            put("snare", step, 0.16, step % 4 === 0 ? 0.9 : 0.63);
          for (const step of grid(hats))
            if (sectionIndex !== 5 || step % 2 === 0)
              put(
                step === 14 && bar ? "ohat" : "hat",
                step,
                0.12,
                step % 4 === 0 ? 0.55 : 0.36,
              );
          if (bar && [2, 5, 6].includes(sectionIndex)) {
            for (const step of feel === "roll"
              ? [13, 13.5, 14, 14.5, 15, 15.5]
              : [14, 15])
              if (!grid(backbeat).includes(step))
                put(
                  step < 15 ? "snare" : "tomLow",
                  step,
                  0.1,
                  0.5 + (step - 13) * 0.14,
                );
          }
        } else if (part === 1) {
          const hits = grid(bassHits);
          hits.forEach((step, i) => {
            let offset = i % 4 === 2 ? 4 : i % 4 === 3 ? 7 : 0;
            if (feel === "walk") offset = [0, 2, 4, 5][i % 4];
            if (feel === "power") offset = step === hits.at(-1) ? 4 : 0;
            const line = chord + offset;
            const tone = note(line > 8 ? 24 : 36, line);
            put(
              tone,
              step,
              strikes(hits, i, low === "finger" ? 0.83 : 2.75),
              i === 0 ? 0.93 : 0.76,
            );
          });
        } else if (part === 2) {
          const hits = grid(chordHits);
          hits.forEach((step, i) => {
            const offsets =
              feel === "power"
                ? [0, 4]
                : feel === "arp"
                  ? [[0, 4, 7, 2, 4, 7, 9, 4][i % 8]]
                  : wide
                    ? [0, 2, 4, 6]
                    : [0, 2, 4];
            if (mid.startsWith("guitar.") && i % 2 === 1) offsets.reverse();
            const cap =
              feel === "hold"
                ? 4
                : ["skank", "chop", "stab"].includes(feel)
                  ? 0.2
                  : 0.94;
            offsets.forEach((interval, j) => {
              let v = chord + interval;
              if (v > 8 && feel !== "arp") v -= 7;
              put(
                note(48, v),
                step,
                strikes(hits, i, cap),
                0.7 - j * 0.05,
                mid.startsWith("guitar.") ? j * 0.028 : 0,
              );
            });
          });
        } else {
          const hits = Array.from(tune, (v, i) => (v === "." ? -1 : i)).filter(
            (i) => i >= 0,
          );
          hits.forEach((step, i) => {
            if (sectionIndex === 0 && i % 2 === 1) return;
            let offset = Number(tune[step]) - 1;
            if (sectionIndex === 6)
              offset = Number(tune[hits[hits.length - 1 - i]]) - 1 + 2;
            if (bar && sectionIndex === 3 && i > 1) offset += 2;
            if (pos === 15 && i === 0) offset = 0;
            put(
              note(60, chord + offset),
              step,
              strikes(hits, i, feel === "hold" ? 2.8 : 1.1),
              i % 3 === 0 ? 0.92 : 0.76,
            );
          });
        }
      }
      return [
        {
          id: makeId(),
          name: section + " · " + roles[part],
          start: sectionIndex * 8,
          length: 8,
          notes,
        },
      ];
    });
  });
  return {
    id: makeId(),
    name,
    bpm,
    bars: 16,
    loopEnabled: false,
    loopStartBeat: 24,
    loopEndBeat: 32,
    metronome: false,
    countIn: false,
    masterVolume: 0.72,
    tracks,
    midiMappings: [],
    updatedAt: Date.now(),
    sections: sections.map((label, i) => ({ id: makeId(), bar: i * 2, label })),
  };
}
