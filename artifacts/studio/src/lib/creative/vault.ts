import type { FxRack, NoteClip, NoteEvent, SoundParams } from "../../types";
import { encodeDrumPatternMidi, encodeMelodicClipMidi } from "../export/midi";

const rate = 44_100;
const provenance = { creator: "Shotgun Ninjas Productions", license: "CC0-1.0", pack: "Studio Originals 1" } as const;

type Drum = "kick" | "snare" | "closedHat";
type Steps = readonly (readonly [number, Drum, number])[];
type Notes = readonly (readonly [number, number, number, number])[];
type Recipe =
  | { type: "one-shot"; drum: Drum }
  | { type: "one-shot"; texture: "riser" }
  | { type: "audio-loop"; beats: number; steps: Steps }
  | { type: "audio-loop"; beats: number; voice: "bass" | "keys"; notes: Notes }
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
      ...asset.tags, ...(tags[asset.id] ?? [])].join(" ").toLowerCase();
    return terms.every(term => metadata.includes(term));
  });
}

function noteName(midi: number) { return `${["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][midi % 12]}${Math.floor(midi / 12) - 1}`; }

export function vaultClip(asset: VaultAsset, id: string, start = 0, semitones = 0): NoteClip | undefined {
  const { recipe } = asset;
  let notes: NoteEvent[];
  if (recipe.type === "drum-pattern") notes = recipe.steps.map(([time, note, velocity]) => ({ time, note: note === "closedHat" ? "hat" : note, velocity, duration: .13 }));
  else if (recipe.type === "melody" || recipe.type === "chords") notes = recipe.notes.map(([time, midi, duration, velocity]) => ({ time, note: noteName(midi + semitones), duration, velocity }));
  else return undefined;
  return { id, name: asset.name, start, length: recipe.beats, bars: Math.ceil(recipe.beats / 4), division: "1/16", notes };
}

export function oneShot(drum: Drum) {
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
    const samples = { kick: oneShot("kick"), snare: oneShot("snare"), closedHat: oneShot("closedHat") };
    for (const [time, drum, velocity] of recipe.steps) {
      const frame = Math.round(time * beat * rate);
      samples[drum].forEach((sample, index) => mix(frame + index, sample * velocity * (loop ? .68 : .76)));
    }
  } else {
    const notes = "notes" in recipe ? recipe.notes : [[0, 57, .7, .7], [.5, 64, .62, .45], [1, 69, .85, .65]] as const;
    for (const [time, midi, length, velocity] of notes) {
      const frame = Math.round(time * beat * rate);
      const held = length * beat;
      const hz = 440 * 2 ** ((midi + semitones - 69) / 12);
      const attack = recipe.type === "instrument" ? recipe.sound.attack ?? .015 : .015;
      const voice = loop && "voice" in recipe ? recipe.voice : undefined;
      const tail = voice === "keys" ? .34 : voice === "bass" ? .055 : .25;
      for (let i = 0; i < (held + tail) * rate; i++) {
        const t = i / rate;
        const env = Math.min(1, t / attack) * Math.min(1, (held + tail - t) / tail) * Math.exp(-t * .65);
        const radians = hz * t * 2 * Math.PI;
        const signal = voice === "bass"
          ? Math.sin(radians) + Math.exp(-t * 14) * (.42 * Math.sin(radians * 2) + .24 * Math.sin(radians * 3))
          : voice === "keys" ? Math.sin(radians + .34 * Math.exp(-t * 4) * Math.sin(radians * 2.01)) + .13 * Math.sin(radians * 3.003)
          : Math.sin(radians) + .19 * Math.sin(radians * 2);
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
