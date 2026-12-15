import type { FxRack, NoteClip, NoteEvent, SoundParams } from "../../types";
import { encodeDrumPatternMidi, encodeMelodicClipMidi } from "../export/midi";

const rate = 44_100;
const provenance = { creator: "Shotgun Ninjas Productions", license: "CC0-1.0", pack: "Studio Originals 1" } as const;

type ExtraDrum = "clap" | "ohat" | "tomLow" | "tomHigh";
type Drum = "kick" | "snare" | "closedHat" | ExtraDrum;
type Voice = "bass" | "keys" | "guitar" | "tines" | "bell" | "bow" | "sub" | "finger";
type Steps = readonly (readonly [number, Drum, number])[];
type Notes = readonly (readonly [number, number, number, number])[];
type Recipe =
  | { type: "one-shot"; drum: Drum }
  | { type: "one-shot"; texture: "riser" | "bell" | "drop" }
  | { type: "audio-loop"; beats: number; steps: Steps }
  | { type: "audio-loop"; beats: number; voice: Voice; notes: Notes }
  | { type: "drum-pattern"; beats: number; steps: Steps }
  | { type: "melody" | "chords"; beats: number; notes: Notes }
  | { type: "instrument"; sound: Partial<SoundParams> }
  | { type: "effect"; effects: FxRack };

interface Entry {
  id: string;
  name: string;
  genre: string;
  instrument: string;
  mood: string;
  tags: readonly string[];
  bpm?: number;
  key?: string;
  recipe: Recipe;
}

const swingSteps = [0, 0.56, 1, 1.56, 2, 2.56, 3, 3.56] as const;
const copper = { genre: "Country rock", bpm: 112, mood: "Open" };
const velvet = { genre: "Neo soul", bpm: 80, mood: "Relaxed" };
const quarry = { genre: "Trap", bpm: 148, mood: "Dark" };
const summit = { genre: "Cinematic", bpm: 96, mood: "Expansive" };
const authored: readonly Entry[] = [
  { id: "sub-kick", name: "Sub kick", genre: "Trap", instrument: "Kick", mood: "Deep", tags: ["drum", "sub"], recipe: { type: "one-shot", drum: "kick" } },
  { id: "wire-snare", name: "Wire snare", genre: "Hip-hop", instrument: "Snare", mood: "Tight", tags: ["drum", "noise"], recipe: { type: "one-shot", drum: "snare" } },
  { id: "short-hat", name: "Short closed hat", genre: "House", instrument: "Hi-hat", mood: "Bright", tags: ["drum", "metallic"], recipe: { type: "one-shot", drum: "closedHat" } },
  { id: "back-room", name: "Back room swing", genre: "Hip-hop", instrument: "Drums", mood: "Laid-back", bpm: 90, tags: ["pattern", "swing"], recipe: { type: "drum-pattern", beats: 4,
    steps: [[0, "kick", .9], [1.56, "kick", .61], [2.5, "kick", .78], [1, "snare", .81], [3, "snare", .9], ...swingSteps.map((step, i) => [step, "closedHat", i % 2 ? .34 : .6] as const)] } },
  { id: "signal-house", name: "Signal house", genre: "House", instrument: "Drums", mood: "Driving", bpm: 124, tags: ["pattern", "four-on-the-floor"], recipe: { type: "drum-pattern", beats: 4,
    steps: [[0, "kick", .89], [1, "kick", .86], [2, "kick", .9], [3, "kick", .88], [1, "snare", .65], [3, "snare", .74], [0.5, "closedHat", .58], [1.5, "closedHat", .71], [2.5, "closedHat", .53], [3.5, "closedHat", .77]] } },
  { id: "bluelight-motif", name: "Blue light motif", genre: "Synthwave", instrument: "Synth", mood: "Restless", bpm: 108, key: "A minor", tags: ["melody", "syncopation"], recipe: { type: "melody", beats: 4,
    notes: [[0, 69, .4, .7], [.5, 76, .22, .58], [.75, 72, .55, .69], [1.5, 67, .38, .68], [2, 69, .48, .78], [2.75, 64, .25, .56], [3, 67, .76, .7]] } },
  { id: "paper-lanterns", name: "Paper lanterns", genre: "Lo-fi", instrument: "Keys", mood: "Warm", bpm: 82, key: "C major", tags: ["chords", "sevenths"], recipe: { type: "chords", beats: 8,
    notes: [[0, 48, 1.85, .62], [0, 59, 1.85, .46], [0, 64, 1.75, .58], [0, 67, 1.8, .55],
      [2, 45, 1.84, .58], [2, 55, 1.82, .53], [2, 60, 1.72, .58], [2, 64, 1.83, .5],
      [4, 50, 1.83, .63], [4, 57, 1.8, .56], [4, 60, 1.78, .48], [4, 65, 1.82, .56],
      [6, 43, 1.89, .66], [6, 53, 1.85, .52], [6, 59, 1.79, .63], [6, 62, 1.8, .48]] } },
  { id: "soft-circuit", name: "Soft circuit keys", genre: "Ambient", instrument: "Synth", mood: "Soft", tags: ["preset", "keys"], recipe: { type: "instrument", sound: { attack: .035, decay: .2, sustain: .52, release: .58, cutoff: .42, resonance: .22 } } },
  { id: "edge-warmth", name: "Edge warmth", genre: "Synthwave", instrument: "Saturation", mood: "Warm", tags: ["preset", "effect", "drive"], recipe: { type: "effect", effects: { saturation: { enabled: true, amount: .22, preset: "custom" } } } },
  { id: "switchyard-break", name: "Switchyard break", genre: "Drum and bass", instrument: "Drums", mood: "Urgent", bpm: 172, tags: ["loop", "breakbeat", "drums"], recipe: { type: "audio-loop", beats: 8,
    steps: [[0, "kick", 1], [.75, "kick", .72], [1, "snare", .92], [2.5, "kick", .88], [2.75, "snare", .35], [3, "snare", .95], [4, "kick", .85], [5, "snare", .88], [5.75, "kick", .76], [6.5, "kick", .85], [7, "snare", .91], [7.75, "snare", .34],
      ...[.25, .5, 1.5, 2, 2.25, 3.5, 3.75, 4.5, 5.25, 5.5, 6, 6.75, 7.25, 7.5].map((beat, i) => [beat, "closedHat", i % 3 === 0 ? .68 : .45] as const)] } },
  { id: "neon-conduit", name: "Neon conduit", genre: "Techno", instrument: "Synth bass", mood: "Tense", bpm: 132, key: "F minor", tags: ["loop", "bass", "syncopation"], recipe: { type: "audio-loop", beats: 4, voice: "bass",
    notes: [[0, 29, .19, .85], [.5, 29, .22, .7], [.75, 41, .15, .56], [1.25, 36, .18, .72], [1.75, 29, .22, .92], [2, 32, .2, .68], [2.5, 29, .2, .78], [2.75, 39, .19, .55], [3.25, 36, .2, .7], [3.75, 27, .18, .67]] } },
  { id: "rain-on-paper", name: "Rain on paper", genre: "Ambient", instrument: "Synth keys", mood: "Calm", bpm: 76, key: "D minor", tags: ["loop", "keys", "arpeggio"], recipe: { type: "audio-loop", beats: 8, voice: "keys",
    notes: [[0, 50, 2.6, .62], [.5, 69, .85, .62], [1, 72, 1.25, .52], [1.5, 76, 1.1, .57], [2.75, 65, .95, .52], [3.5, 74, .7, .63], [4, 46, 2.5, .69], [4.75, 65, 1.8, .47], [5.25, 69, 1.45, .62], [6, 72, 1.05, .5], [6.75, 67, 1.6, .57], [7.5, 62, .8, .62]] } },
  { id: "pressure-lift", name: "Pressure lift", genre: "Cinematic", instrument: "Synth FX", mood: "Rising", tags: ["riser", "transition", "noise"], recipe: { type: "one-shot", texture: "riser" } },
  // Two independent eight-beat arrangements. Each part can be used on its own.
  { id: "porch-pocket", name: "Porch pocket", genre: "Lo-fi", instrument: "Drums", mood: "Loose", bpm: 88, tags: ["loop", "porch", "swing"], recipe: { type: "audio-loop", beats: 8,
    steps: [[0,"kick",1],[.04,"closedHat",.48],[.58,"closedHat",.27],[1.03,"snare",.81],[1.58,"kick",.64],[1.6,"closedHat",.37],
      [2,"closedHat",.55],[2.32,"kick",.82],[2.58,"closedHat",.32],[3.03,"snare",.9],[3.58,"closedHat",.42],[3.81,"snare",.19],
      [4,"kick",.95],[4.08,"closedHat",.48],[4.58,"closedHat",.29],[4.8,"kick",.46],[5.03,"snare",.85],[5.58,"closedHat",.38],
      [6,"kick",.86],[6.05,"closedHat",.51],[6.58,"kick",.55],[7.02,"snare",.84],[7.33,"closedHat",.43],[7.66,"closedHat",.25]] } },
  { id: "porch-steps", name: "Porch steps", genre: "Lo-fi", instrument: "Synth bass", mood: "Rounded", bpm: 88, key: "C major", tags: ["loop", "porch", "bass"], recipe: { type: "audio-loop", beats: 8, voice: "bass",
    notes: [[0,38,1.34,.89],[1.58,45,.32,.6],[2.32,36,.83,.74],[3.58,40,.28,.59],[4,41,1.56,.9],[6,43,.43,.77],[6.58,35,.29,.57],[7.33,36,.49,.78]] } },
  { id: "porch-glass", name: "Porch glass", genre: "Lo-fi", instrument: "Synth keys", mood: "Mellow", bpm: 88, key: "C major", tags: ["loop", "porch", "chords"], recipe: { type: "audio-loop", beats: 8, voice: "keys",
    notes: [[.06,53,1.03,.54],[.11,60,1.14,.45],[.16,64,1.19,.49],[1.58,69,.31,.57],[2.31,52,.91,.58],[2.35,59,.9,.46],[2.4,67,.85,.59],
      [3.58,64,.24,.47],[4.05,57,1.39,.51],[4.09,60,1.34,.48],[4.13,67,1.24,.62],[5.58,69,.22,.5],[6,53,.56,.58],[6.04,59,.6,.51],[6.1,65,.63,.47],[7.33,64,.34,.53]] } },
  { id: "relay-pulse", name: "Relay pulse", genre: "House", instrument: "Drums", mood: "Driving", bpm: 126, tags: ["loop", "relay", "drums"], recipe: { type: "audio-loop", beats: 8,
    steps: [[0,"kick",1],[.5,"closedHat",.75],[.75,"closedHat",.24],[1,"kick",.95],[1,"snare",.72],[1.5,"closedHat",.68],
      [2,"kick",1],[2.25,"snare",.19],[2.5,"closedHat",.8],[3,"kick",.97],[3,"snare",.76],[3.5,"closedHat",.65],[3.75,"kick",.39],
      [4,"kick",1],[4.5,"closedHat",.7],[5,"kick",.93],[5,"snare",.73],[5.5,"closedHat",.69],[5.75,"closedHat",.29],
      [6,"kick",1],[6.5,"closedHat",.76],[6.75,"snare",.24],[7,"snare",.86],[7.5,"snare",.54],[7.75,"closedHat",.39]] } },
  { id: "relay-current", name: "Relay current", genre: "House", instrument: "Synth bass", mood: "Bouncy", bpm: 126, key: "E minor", tags: ["loop", "relay", "bass"], recipe: { type: "audio-loop", beats: 8, voice: "bass",
    notes: [[.25,40,.4,.84],[.75,52,.17,.48],[1.5,40,.38,.94],[2.25,43,.45,.74],[2.75,47,.15,.59],[3.5,38,.29,.82],
      [4.25,36,.6,.92],[5,48,.17,.42],[5.5,36,.4,.87],[6.25,38,.37,.81],[6.75,45,.16,.55],[7.25,50,.2,.6],[7.5,35,.33,.88]] } },
  { id: "relay-sparks", name: "Relay sparks", genre: "House", instrument: "Synth keys", mood: "Bright", bpm: 126, key: "E minor", tags: ["loop", "relay", "melody"], recipe: { type: "audio-loop", beats: 8, voice: "keys",
    notes: [[0,71,.18,.72],[.5,76,.2,.83],[1.25,79,.26,.62],[1.75,76,.18,.54],[2,67,.3,.66],[2.5,74,.22,.78],[3.25,71,.28,.69],
      [4,72,.18,.76],[4.5,76,.17,.81],[5.25,79,.27,.66],[5.75,83,.13,.6],[6,81,.26,.73],[6.5,78,.29,.71],[7,74,.16,.55],[7.5,71,.18,.66]] } },
  // Studio Originals 1.3. Each trio shares two bars and a harmonic rhythm.
  { id: "copper-backbeat", name: "Copper backbeat", ...copper, instrument: "Drums", tags: ["loop", "road", "backbeat"],
    recipe: { type: "audio-loop", beats: 8, steps: [
      [0,"kick",.94],[.75,"kick",.51],[1,"snare",.83],[2,"kick",.9],[2.5,"kick",.62],[3,"snare",.86],[3.75,"snare",.2],
      [4,"kick",.91],[5,"snare",.85],[5.5,"kick",.56],[6.25,"kick",.89],[7,"snare",.87],[7.5,"tomHigh",.65],[7.75,"tomLow",.86],
      ...[0,.51,1,1.51,2,2.51,3,4,4.51,5,5.51,6,6.51,7].map((b,i) => [b,"closedHat",i%2 ? .35 : .56] as const),
      [3.5,"ohat",.44]] } },
  { id: "copper-walk", name: "Copper walk", ...copper, instrument: "Synth bass", key: "G major", tags: ["loop", "bass", "walk"],
    recipe: { type: "audio-loop", beats: 8, voice: "finger", notes: [
      [0,43,.82,.87],[1,38,.47,.65],[1.75,40,.19,.48],[2,42,.71,.84],[3,38,.46,.7],[3.75,35,.19,.57],
      [4,36,1.31,.87],[5.5,43,.4,.69],[6,38,.71,.76],[7,45,.41,.67],[7.5,42,.35,.65]] } },
  { id: "copper-twang", name: "Copper twang", ...copper, instrument: "Synth guitar", key: "G major", tags: ["loop", "guitar", "double stops"],
    recipe: { type: "audio-loop", beats: 8, voice: "guitar", notes: [
      [0,59,.43,.61],[.03,67,.64,.68],[.75,69,.18,.45],[1,71,.37,.69],[1.51,67,.32,.56],[2,57,.72,.59],[2.03,66,.54,.67],
      [2.78,64,.14,.4],[3,62,.81,.66],[4,60,.72,.62],[4.02,64,.62,.67],[4.78,67,.18,.47],[5,72,.33,.72],
      [5.5,71,.32,.54],[6,66,.7,.6],[6.03,69,.61,.62],[7.05,62,.46,.57],[7.54,66,.28,.43]] } },

  { id: "velvet-pocket", name: "Velvet pocket", ...velvet, instrument: "Drums", tags: ["loop", "ghost notes", "swing"],
    recipe: { type: "audio-loop", beats: 8, steps: [
      [0,"kick",.96],[.58,"closedHat",.43],[.83,"snare",.18],[1.05,"snare",.81],[1.56,"closedHat",.47],[1.82,"kick",.58],
      [2,"closedHat",.54],[2.33,"kick",.78],[2.6,"closedHat",.38],[3.04,"snare",.85],[3.55,"ohat",.36],[3.83,"kick",.47],
      [4,"closedHat",.58],[4.36,"kick",.87],[4.6,"closedHat",.34],[5.05,"snare",.8],[5.34,"snare",.23],[5.58,"closedHat",.51],
      [6,"kick",.9],[6.35,"closedHat",.34],[6.58,"closedHat",.46],[6.84,"snare",.21],[7.04,"snare",.81],[7.58,"closedHat",.52]] } },
  { id: "velvet-glide", name: "Velvet glide", ...velvet, instrument: "Synth bass", key: "Bb major", tags: ["loop", "bass", "pocket"],
    recipe: { type: "audio-loop", beats: 8, voice: "finger", notes: [
      [0,34,1.21,.87],[1.55,41,.18,.49],[1.82,33,.14,.44],[2,31,.59,.86],[2.8,38,.25,.54],[3.55,43,.19,.52],
      [3.83,36,.37,.7],[4.36,36,.86,.84],[5.56,39,.28,.53],[6,41,1.12,.91],[7.56,33,.17,.45],[7.81,36,.14,.5]] } },
  { id: "velvet-voicings", name: "Velvet voicings", ...velvet, instrument: "Synth tines", key: "Bb major", tags: ["loop", "keys", "ninths"],
    recipe: { type: "audio-loop", beats: 8, voice: "tines", notes: [
      [.04,53,1.09,.42],[.07,57,1.17,.47],[.09,60,1.13,.45],[.11,62,1.23,.55],[1.57,69,.23,.45],
      [2.04,50,1.26,.39],[2.05,53,1.32,.45],[2.09,57,1.26,.51],[2.11,58,1.22,.55],[3.55,62,.17,.49],
      [4.02,51,1.22,.43],[4.05,55,1.25,.46],[4.07,58,1.14,.48],[4.1,62,1.27,.52],[5.54,67,.29,.48],
      [6.06,51,1.07,.44],[6.08,57,1.08,.51],[6.09,62,1.16,.52],[6.12,67,1.13,.48],[7.56,65,.22,.53]] } },

  { id: "quarry-rolls", name: "Quarry rolls", ...quarry, instrument: "Drums", tags: ["loop", "triplets", "half time"],
    recipe: { type: "audio-loop", beats: 8, steps: [
      [0,"kick",.94],[1.75,"kick",.61],[2,"clap",.88],[2.75,"snare",.29],[3.5,"kick",.83],[4.75,"kick",.92],
      [5.5,"kick",.51],[6,"clap",.91],[6.75,"kick",.81],[7.56,"snare",.34],[7.75,"snare",.46],
      ...[0,.5,1,1.5,2,2.5,3,3.16,3.33,3.5,4,4.5,5,5.5,5.75,6,6.5,7,7.25,7.5,7.625,7.75,7.875].map(
        (b,i) => [b,"closedHat",i%3 === 0 ? .58 : .34] as const),
      [3.75,"ohat",.36],[4.75,"ohat",.3]] } },
  { id: "quarry-floor", name: "Quarry floor", ...quarry, instrument: "Synth bass", key: "C# minor", tags: ["loop", "sub", "bass"],
    recipe: { type: "audio-loop", beats: 8, voice: "sub", notes: [
      [0,25,1.35,.88],[1.75,37,.26,.65],[2.75,32,.46,.69],[3.5,35,.94,.83],
      [4.75,33,.53,.84],[5.5,45,.26,.61],[6.75,32,.55,.77],[7.51,28,.32,.69]] } },
  { id: "quarry-lights", name: "Quarry lights", ...quarry, instrument: "Synth bells", key: "C# minor", tags: ["loop", "bell", "melody"],
    recipe: { type: "audio-loop", beats: 8, voice: "bell", notes: [
      [0,73,.42,.76],[.75,68,.39,.52],[1.5,76,.15,.42],[1.75,75,.41,.58],[2.75,68,.56,.64],
      [3.5,71,.29,.57],[4.75,69,.41,.71],[5,76,.61,.56],[6.5,71,.18,.44],[6.75,68,.44,.61],[7.5,64,.28,.45]] } },

  { id: "summit-march", name: "Summit march", ...summit, instrument: "Drums", tags: ["loop", "toms", "crescendo"],
    recipe: { type: "audio-loop", beats: 8, steps: [
      [0,"tomLow",.76],[1.5,"tomHigh",.47],[2,"kick",.59],[2.75,"tomHigh",.38],[3,"tomLow",.72],[3.75,"tomHigh",.44],
      [4,"kick",.77],[4.75,"tomLow",.63],[5.5,"tomHigh",.56],[5.75,"tomHigh",.49],[6,"tomLow",.88],[6.5,"snare",.46],
      [7,"snare",.65],[7.25,"tomHigh",.71],[7.5,"tomLow",.78],[7.75,"snare",.83]] } },
  { id: "summit-drones", name: "Summit drones", ...summit, instrument: "Synth bass", key: "A minor", tags: ["loop", "drone", "bass"],
    recipe: { type: "audio-loop", beats: 8, voice: "bass", notes: [
      [0,33,1.73,.82],[2,40,.54,.61],[2.75,45,.15,.51],[3,41,.91,.78],[4,36,1.37,.84],[5.5,43,.21,.57],[6,38,1.28,.79],[7.5,40,.3,.72]] } },
  { id: "summit-strings", name: "Summit strings", ...summit, instrument: "Synth strings", key: "A minor", tags: ["loop", "strings", "suspension"],
    recipe: { type: "audio-loop", beats: 8, voice: "bow", notes: [
      [0,52,2.37,.5],[.03,60,2.21,.48],[1.5,64,1.18,.55],[2,59,.75,.44],[2.75,60,1.07,.47],[3,53,.93,.51],[3,69,.94,.55],
      [4,55,1.61,.54],[4.13,64,1.56,.58],[4.28,72,1.36,.64],[5.75,71,.95,.5],[6,57,1.29,.48],[6,65,1.25,.53],
      [6.85,69,.49,.59],[7.5,64,.44,.63],[7.5,59,.44,.41]] } },

  { id: "estuary-rhythm", name: "Estuary cross rhythm", genre: "Afro house", bpm: 116, instrument: "Drums", mood: "Rolling", tags: ["loop","syncopated"], recipe: { type:"audio-loop", beats:8, steps:[
    [0,"kick",.9],[1,"kick",.8],[2,"kick",.84],[3,"kick",.75],[4,"kick",.88],[5,"kick",.74],[6,"kick",.9],[7,"kick",.76],
    [.75,"tomHigh",.56],[1.5,"clap",.68],[2.25,"tomLow",.62],[3.5,"clap",.7],[4.75,"tomHigh",.6],[5.5,"clap",.68],[6.25,"tomLow",.56],[7.25,"tomHigh",.51],[7.5,"clap",.7],
    ...Array.from({length:8},(_,i)=>[i+.5,"closedHat",i%2?.36:.49] as const)] } },
  { id: "estuary-tide", name: "Estuary tide", genre: "Afro house", bpm:116, key:"D minor", instrument:"Synth bass", mood:"Rolling", tags:["loop","syncopated"], recipe:{type:"audio-loop",beats:8,voice:"finger",notes:[
    [0,38,.48,.7],[.75,38,.25,.52],[1.5,45,.42,.6],[2.75,48,.44,.6],[3.5,45,.29,.49],[4,34,.55,.68],[4.75,41,.21,.59],[5.5,46,.58,.6],[6.5,36,.4,.61],[7.25,43,.55,.57]] } },
  { id: "estuary-spray", name: "Estuary spray", genre: "Afro house", bpm:116, key:"D minor", instrument:"Synth guitar", mood:"Rolling", tags:["loop","syncopated"], recipe:{type:"audio-loop",beats:8,voice:"guitar",notes:[
    [.25,65,.26,.6],[.5,69,.36,.51],[1.25,72,.37,.6],[2,74,.28,.55],[2.5,69,.62,.57],[3.25,65,.41,.52],[4.25,62,.29,.55],[4.5,65,.42,.56],[5.25,69,.35,.57],[6,67,.26,.52],[6.75,64,.33,.51],[7.5,60,.27,.49]] } },
  { id: "ember-shuffle", name: "Ember shuffle", genre:"Blues", bpm:96, instrument:"Drums", mood:"Loose", tags:["loop","shuffle"], recipe:{type:"audio-loop",beats:8,steps:[
    [0,"kick",.85],[1,"snare",.79],[1.67,"kick",.6],[2,"kick",.75],[3,"snare",.81],[4,"kick",.82],[5,"snare",.79],[5.67,"kick",.68],[6.33,"kick",.7],[7,"snare",.8],[7.67,"tomLow",.64],
    ...Array.from({length:16},(_,i)=>[Math.floor(i/2)+(i%2?2/3:0),"closedHat",i%2?.32:.54] as const)] } },
  { id:"ember-walk", name:"Ember stairs", genre:"Blues", bpm:96, key:"A major", instrument:"Synth bass", mood:"Loose", tags:["loop","shuffle"], recipe:{type:"audio-loop",beats:8,voice:"finger",notes:[
    [0,33,.8,.74],[1,37,.71,.62],[2,40,.84,.68],[3,42,.58,.56],[3.67,43,.28,.52],[4,38,.75,.67],[5,42,.55,.62],[5.67,43,.28,.52],[6,45,.87,.72],[7,44,.54,.59],[7.67,40,.25,.58]] } },
  { id:"ember-reply", name:"Ember reply", genre:"Blues", bpm:96, key:"A major", instrument:"Synth tines", mood:"Loose", tags:["loop","shuffle"], recipe:{type:"audio-loop",beats:8,voice:"tines",notes:[
    [0,61,.6,.54],[0,67,.62,.45],[.67,69,.29,.62],[1.67,72,.22,.46],[2,73,.71,.59],[3,69,.32,.55],[3.67,67,.24,.5],[4,66,.62,.52],[4,72,.57,.44],[5.67,69,.22,.57],[6,66,.8,.58],[7.33,64,.25,.51],[7.67,62,.23,.49]] } },
  { id: "courtyard-clap", name: "Courtyard clap", genre: "Trap", instrument: "Clap", mood: "Wide", tags: ["drum", "flam"], recipe: { type: "one-shot", drum: "clap" } },
  { id: "foil-open-hat", name: "Foil open hat", genre: "House", instrument: "Hi-hat", mood: "Bright", tags: ["drum", "metallic"], recipe: { type: "one-shot", drum: "ohat" } },
  { id: "cedar-floor-tom", name: "Cedar floor tom", genre: "Cinematic", instrument: "Low tom", mood: "Deep", tags: ["drum", "shell"], recipe: { type: "one-shot", drum: "tomLow" } },
  { id: "resin-rack-tom", name: "Resin rack tom", genre: "Country rock", instrument: "High tom", mood: "Punchy", tags: ["drum", "stick"], recipe: { type: "one-shot", drum: "tomHigh" } },
  { id: "bronze-strike", name: "Bronze strike", genre: "Ambient", instrument: "Synth bell", mood: "Shimmering", tags: ["metal", "impact"], recipe: { type: "one-shot", texture: "bell" } },
  { id: "gravity-fall", name: "Gravity fall", genre: "Cinematic", instrument: "Synth FX", mood: "Falling", tags: ["sub", "drop", "transition"], recipe: { type: "one-shot", texture: "drop" } },

  { id: "runway-fill", name: "Runway fill", genre: "Country rock", instrument: "Drums", mood: "Rolling", bpm: 112, tags: ["fill", "toms"],
    recipe: { type: "drum-pattern", beats: 4, steps: [
      [0,"kick",.9],[0,"ohat",.58],[.75,"snare",.36],[1,"snare",.89],[1.5,"snare",.77],[1.75,"snare",.46],
      [2,"tomHigh",.86],[2.25,"tomHigh",.52],[2.5,"tomLow",.87],[3,"kick",.74],[3.5,"tomLow",.84],[3.75,"snare",.7]] } },
  { id: "slipstream-fill", name: "Slipstream fill", genre: "Trap", instrument: "Drums", mood: "Tight", bpm: 148, tags: ["fill", "roll", "clap"],
    recipe: { type: "drum-pattern", beats: 4, steps: [
      [0,"kick",.91],[.5,"closedHat",.55],[.75,"closedHat",.32],[1,"clap",.79],[1.75,"kick",.63],
      [2,"snare",.57],[2.5,"snare",.61],[3,"snare",.62],[3.25,"snare",.65],[3.5,"snare",.71],[3.625,"snare",.52],[3.75,"clap",.86]] } },
  { id: "porcelain-arc", name: "Porcelain arc", ...velvet, instrument: "Keys", key: "Bb major", tags: ["melody", "answer"],
    recipe: { type: "melody", beats: 8, notes: [
      [.58,65,.27,.61],[.89,69,.48,.68],[1.57,72,.34,.71],[2,74,.87,.78],[3.34,70,.22,.56],[3.59,69,.25,.54],
      [4,67,1.02,.72],[5.57,62,.29,.48],[6.06,63,.57,.61],[6.86,65,.28,.5],[7.31,69,.49,.72]] } },
  { id: "tower-answer", name: "Tower answer", ...quarry, instrument: "Synth", key: "C# minor", tags: ["melody", "countermelody"],
    recipe: { type: "melody", beats: 8, notes: [
      [.5,61,.27,.52],[1,64,.3,.61],[2.25,63,.38,.49],[3,59,.26,.54],[3.75,63,.19,.51],
      [4.25,64,.26,.58],[5.75,69,.21,.61],[6,68,.45,.55],[7,63,.31,.5],[7.5,61,.33,.56]] } },
  { id: "service-road", name: "Service road", ...copper, instrument: "Keys", key: "G major", tags: ["chords", "progression"],
    recipe: { type: "chords", beats: 8, notes: [
      [0,55,1.3,.57],[.03,59,1.3,.5],[.07,62,1.33,.55],[1.55,64,.26,.49],[2,54,1.72,.56],[2.04,57,1.72,.51],[2.08,62,1.7,.52],
      [4,55,1.24,.51],[4.04,60,1.3,.57],[4.08,64,1.36,.52],[5.5,67,.24,.6],[6,57,1.74,.48],[6.03,62,1.69,.52],[6.05,66,1.73,.59]] } },
  { id: "ridge-tension", name: "Ridge tension", ...summit, instrument: "Keys", key: "A minor", tags: ["chords", "suspension"],
    recipe: { type: "chords", beats: 8, notes: [
      [0,45,2.73,.53],[0,52,2.61,.49],[0,59,1.33,.49],[1.5,60,1.27,.54],[3,41,.9,.58],[3,53,.91,.52],[3,60,.84,.49],
      [4,43,1.8,.54],[4,52,1.74,.5],[4,60,1.71,.57],[6,50,1.35,.53],[6,53,1.32,.52],[6,57,1.37,.54],[7.5,52,.42,.56],[7.5,59,.42,.51]] } },
];

export const VAULT_ASSETS = authored.map(item => ({ ...item, ...provenance }));
export type VaultAsset = typeof VAULT_ASSETS[number];
export function isVaultAudio(asset: VaultAsset) {
  return asset.recipe.type === "one-shot" || asset.recipe.type === "audio-loop";
}

export function isPitchedVaultAsset(asset: VaultAsset) {
  return asset.recipe.type === "melody" || asset.recipe.type === "chords" || (asset.recipe.type === "audio-loop" && "voice" in asset.recipe);
}

export function searchVault(query: string, kind: string, genre: string, tags: Record<string, string[]> = {}) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return VAULT_ASSETS.filter(asset => {
    if (kind && asset.recipe.type !== kind || genre && asset.genre !== genre) return false;
    const metadata = [asset.name, asset.genre, asset.instrument, asset.mood, asset.creator, asset.license, asset.pack,
      asset.bpm, asset.key, isVaultAudio(asset) ? "wav PCM 44100" : "MIDI preset JSON",
      asset.recipe.type === "audio-loop" ? "editable MIDI" : "",
      ...asset.tags, ...(tags[asset.id] ?? [])].join(" ").toLowerCase();
    return terms.every(term => metadata.includes(term));
  });
}

function noteName(midi: number) { return `${["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][midi % 12]}${Math.floor(midi / 12) - 1}`; }

export function vaultClip(asset: VaultAsset, id: string, start = 0, semitones = 0, loopMidi = false): NoteClip | undefined {
  const { recipe } = asset;
  if (recipe.type === "audio-loop" && !loopMidi) return;
  let notes: NoteEvent[];
  if ("steps" in recipe) notes = recipe.steps.map(([time, note, velocity]) => ({
    time, note: note === "closedHat" ? "hat" : note, velocity, duration: Math.min(.13, recipe.beats - time),
  }));
  else if ("notes" in recipe) notes = recipe.notes.map(([time, midi, duration, velocity]) => ({
    time, note: noteName(midi + semitones), duration: Math.min(duration, recipe.beats - time), velocity,
  }));
  else return undefined;
  return { id, name: asset.name, start, length: recipe.beats, bars: Math.ceil(recipe.beats / 4), division: "1/16", notes };
}

// Original transient models. Xorshift keeps each noise burst repeatable
// without sampled recordings, audio nodes, or a second playback clock.
function transient(sound: ExtraDrum | "bell" | "drop") {
  const length = Math.round(rate * ({ clap: .37, ohat: .54, tomLow: .66, tomHigh: .39, bell: 1.7, drop: 1.35 })[sound]);
  const out = new Float32Array(length);
  let random = 0xa85c1f1, low = 0, high = 0, phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    random ^= random << 13; random ^= random >>> 17; random ^= random << 5;
    const noise = (random >>> 0) / 0x80000000 - 1;
    low += (noise - low) * .1;
    high += (noise - high) * .48;
    let signal: number;
    if (sound === "clap") {
      // Three tightly spaced hand attacks, followed by a diffuse tail.
      const decay = t < .011 ? Math.exp(-t * 201) : t < .027 ? .84 * Math.exp(-188 * (t - .011))
        : .57 * Math.exp(-22 * (t - .027)) + .48 * Math.exp(-118 * (t - .027));
      signal = (high - low) * decay * .94;
    } else if (sound === "ohat") {
      signal = ((noise - high) * .44 + .09 * Math.sin(t * 30421) * Math.sin(t * 17711)
        + .07 * Math.sin(t * 21871) * Math.sin(t * 11321)) * Math.exp(-t * 9);
    } else if (sound === "tomLow") {
      phase += 2 * Math.PI * (87 + 57 * Math.exp(-t * 26)) / rate;
      signal = (.68 * Math.sin(phase) + .14 * Math.sin(phase * 1.58)) * Math.exp(-t * 8)
        + .17 * high * Math.exp(-t * 114);
    } else if (sound === "tomHigh") {
      phase += 2 * Math.PI * (178 + 73 * Math.exp(-t * 67)) / rate;
      signal = .55 * Math.sin(phase) * Math.exp(-t * 14) + .23 * Math.sin(phase * 2.34) * Math.exp(-t * 32)
        + (.18 * noise + .11 * Math.sin(phase * 5.2)) * Math.exp(-t * 91);
    } else if (sound === "bell") {
      const x = 2 * Math.PI * 440 * t;
      signal = (.37 * Math.sin(x) + .2 * Math.sin(1.005 * x)) * Math.exp(-t * 2.9) +
        .23 * Math.sin(2.69 * x) * Math.exp(-t * 5.5) + .14 * Math.sin(4.21 * x) * Math.exp(-t * 14);
    } else {
      phase += 2 * Math.PI * (34 + 231 * Math.exp(-t * 9)) / rate;
      signal = (.72 * Math.sin(phase) + .11 * Math.sin(2 * phase)) * Math.exp(-t * 2.5)
        + .13 * low * Math.exp(-t * 6);
    }
    out[i] = signal * Math.min(1, i / 28, (length - 1 - i) / 220);
  }
  return out;
}

export function oneShot(drum: Drum) {
  if (drum !== "kick" && drum !== "snare" && drum !== "closedHat") return transient(drum);
  const length = Math.round(rate * (drum === "kick" ? .42 : drum === "snare" ? .27 : .13));
  const out = new Float32Array(length);
  let random = 0x8351371;
  let smooth = 0;
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    random ^= random << 13; random ^= random >>> 17; random ^= random << 5;
    const noise = (random >>> 0) / 0x80000000 - 1;
    smooth += (noise - smooth) * (drum === "snare" ? .45 : .1);
    phase += 2 * Math.PI * (48 + 132 * Math.exp(-t * 58)) / rate;
    const signal = drum === "kick" ? .8 * Math.sin(phase) * Math.exp(-t * 11) + .11 * noise * Math.exp(-t * 145)
      : drum === "snare" ? (.63 * smooth + .15 * Math.sin(2 * Math.PI * 178 * t)) * Math.exp(-t * 25)
      : (noise - smooth) * .36 * Math.exp(-t * 53);
    out[i] = signal * Math.min(1, i / 32, (length - 1 - i) / 180);
  }
  return out;
}

export function renderVaultAudio(asset: VaultAsset, bpm: number, semitones: number): Float32Array<ArrayBuffer> {
  const { recipe } = asset;
  if (recipe.type === "one-shot") {
    if ("drum" in recipe) return oneShot(recipe.drum);
    if (recipe.texture !== "riser") return transient(recipe.texture);
    const out = new Float32Array(rate * 2);
    let phase = 0;
    let noise = 0x16ab13;
    let band = 0;
    for (let i = 0; i < out.length; i++) {
      const position = i / (out.length - 1);
      noise ^= noise << 13; noise ^= noise >>> 17; noise ^= noise << 5;
      band += ((noise >>> 0) / 0x80000000 - 1 - band) * (.025 + .52 * position ** 3);
      phase += 2 * Math.PI * (91 * 2 ** (position * 5)) / rate;
      out[i] = (.4 * band + .19 * Math.sin(phase)) * position ** 2 * Math.min(1, (out.length - 1 - i) / 600);
    }
    return out;
  }
  const beat = 60 / Math.max(40, Math.min(240, bpm));
  const duration = ("beats" in recipe ? recipe.beats : 2) * beat;
  const loop = recipe.type === "audio-loop";
  const buffer = new Float32Array(loop ? Math.round(duration * rate) : Math.ceil((duration + .42) * rate));
  const mix = (frame: number, sample: number) => {
    const index = loop ? frame % buffer.length : frame;
    if (index < buffer.length) buffer[index]! += sample;
  };
  if ("steps" in recipe) {
    const samples: Partial<Record<Drum, Float32Array>> = {};
    for (const [time, drum, velocity] of recipe.steps) {
      const frame = Math.round(time * beat * rate);
      const hit = samples[drum] ??= oneShot(drum);
      hit.forEach((sample, index) => mix(frame + index, sample * velocity * (loop ? .68 : .76)));
    }
  } else {
    const notes = "notes" in recipe ? recipe.notes : [[0, 57, .7, .7], [.5, 64, .62, .45], [1, 69, .85, .65]] as const;
    for (const [time, midi, length, velocity] of notes) {
      const frame = Math.round(time * beat * rate);
      const held = length * beat;
      const hz = 440 * 2 ** ((midi + semitones - 69) / 12);
      const voice = loop && "voice" in recipe ? recipe.voice : undefined;
      const attack = recipe.type === "instrument" ? recipe.sound.attack ?? .015 :
        voice === "bow" ? .12 : voice === "guitar" || voice === "finger" || voice === "bell" ? .003 : .015;
      const tail = voice === "keys" ? .34 : voice === "bass" || voice === "sub" || voice === "finger" ? .055
        : voice === "bell" ? .57 : voice === "guitar" ? .115 : .25;
      for (let i = 0; i < (held + tail) * rate; i++) {
        const t = i / rate;
        const env = Math.min(1, t / attack) * Math.min(1, (held + tail - t) / tail) * Math.exp(-t * .65);
        const radians = hz * t * 2 * Math.PI;
        let signal: number;
        switch (voice) {
          case "bass": signal = Math.sin(radians) + Math.exp(-t * 14) * (.42 * Math.sin(radians * 2) + .24 * Math.sin(radians * 3)); break;
          case "keys": signal = Math.sin(radians + .34 * Math.exp(-t * 4) * Math.sin(radians * 2.01)) + .13 * Math.sin(radians * 3.003); break;
          case "finger": signal = Math.sin(radians) + .26 * Math.sin(2 * radians) * Math.exp(-t * 4)
            + .21 * Math.sin(3 * radians) * Math.exp(-t * 12) + .18 * Math.sin(6.02 * radians) * Math.exp(-t * 50); break;
          case "guitar": signal = .85 * Math.sin(radians) * Math.exp(-t * 1.6)
            + (.44 * Math.sin(2.001 * radians) + .24 * Math.sin(3.005 * radians)) * Math.exp(-t * 5)
            + .22 * Math.sin(5.01 * radians) * Math.exp(-t * 24); break;
          case "tines": signal = Math.sin(radians + 1.65 * Math.exp(-t * 9) * Math.sin(3.5 * radians))
            * (.98 + .06 * Math.sin(30 * t)); break;
          case "sub": signal = 1.16 * Math.sin(radians - .84 * Math.exp(-t * 57)) + .23 * Math.sin(2 * radians); break;
          case "bell": signal = Math.sin(radians) * Math.exp(-t * 1.6)
            + .48 * Math.sin(2.73 * radians) * Math.exp(-t * 4) + .22 * Math.sin(4.08 * radians) * Math.exp(-t * 9); break;
          case "bow": signal = .58 * Math.sin(.997 * radians) + .54 * Math.sin(1.003 * radians)
            + .3 * Math.sin(2 * radians) + .21 * Math.sin(3 * radians) + .14 * Math.sin(4 * radians); break;
          default: signal = Math.sin(radians) + .19 * Math.sin(radians * 2);
        }
        mix(frame + i, signal * env * velocity * .19);
      }
    }
  }
  if (loop) {
    // Align to the exact bar length and suppress a discontinuity when wrapping.
    for (let i = 0; i < 64; i++) {
      const tail = buffer.length - 1 - i;
      buffer[i]! *= i / 64;
      buffer[tail]! *= i / 64;
    }
  }
  return buffer;
}

/** 16-bit mono PCM. Used unchanged by preview, download and the manifest builder. */
export function vaultWav(samples: Float32Array): ArrayBuffer {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const string = (offset: number, value: string) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  string(0, "RIFF"); view.setUint32(4, bytes.byteLength - 8, true); string(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); string(36, "data"); view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true));
  return bytes;
}

export function vaultFile(asset: VaultAsset, canonical = false, bpm = asset.bpm ?? 120, transpose = 0) {
  if (isVaultAudio(asset)) return { extension: "wav", type: "audio/wav", bytes: new Uint8Array(vaultWav(renderVaultAudio(asset, bpm, transpose))) };
  const clip = vaultClip(asset, "preview");
  if (clip) {
    const name = canonical ? "" : asset.name;
    const midi = asset.recipe.type === "drum-pattern" ? encodeDrumPatternMidi(bpm, name, clip) : encodeMelodicClipMidi(bpm, name, clip);
    return { extension: "mid", type: "audio/midi", bytes: Uint8Array.from(midi) };
  }
  const data = canonical ? asset.recipe : { version: 1, creator: asset.creator, license: asset.license, id: asset.id, name: asset.name, recipe: asset.recipe };
  return { extension: "json", type: "application/json", bytes: new TextEncoder().encode(JSON.stringify(data, null, 2)) };
}

export function vaultWaveform(samples: Float32Array, columns = 48) {
  const peaks = new Array<number>(columns).fill(0);
  for (let i = 0; i < samples.length; i++) {
    const column = Math.floor(i * columns / samples.length);
    peaks[column] = Math.max(peaks[column]!, Math.abs(samples[i]!));
  }
  return peaks;
}
