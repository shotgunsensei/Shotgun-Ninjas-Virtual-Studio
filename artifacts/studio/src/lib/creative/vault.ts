import type { FxRack, NoteClip, NoteEvent, SoundParams } from "../../types";
import { encodeDrumPatternMidi, encodeMelodicClipMidi } from "../export/midi";

const rate = 44_100;
const provenance = { creator: "Shotgun Ninjas Productions", license: "CC0-1.0", pack: "Studio Originals 1" } as const;

type Drum = "kick" | "snare" | "closedHat";
type Recipe =
  | { type: "one-shot"; drum: Drum }
  | { type: "drum-pattern"; beats: number; steps: readonly (readonly [number, Drum, number])[] }
  | { type: "melody" | "chords"; beats: number; notes: readonly (readonly [number, number, number, number])[] }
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
];

export const VAULT_ASSETS = authored.map(item => ({ ...item, ...provenance }));
export type VaultAsset = typeof VAULT_ASSETS[number];

export function searchVault(query: string, kind: string, genre: string, tags: Record<string, string[]> = {}) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return VAULT_ASSETS.filter(asset => {
    if (kind && asset.recipe.type !== kind || genre && asset.genre !== genre) return false;
    const metadata = [asset.name, asset.genre, asset.instrument, asset.mood, asset.creator, asset.license, asset.pack,
      asset.bpm, asset.key, asset.recipe.type === "one-shot" ? "wav PCM 44100" : "MIDI preset JSON",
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
  if (recipe.type === "one-shot") return oneShot(recipe.drum);
  const beat = 60 / Math.max(40, Math.min(240, bpm));
  const duration = ("beats" in recipe ? recipe.beats : 2) * beat;
  const buffer = new Float32Array(Math.ceil((duration + .42) * rate));
  if (recipe.type === "drum-pattern") {
    const samples = { kick: oneShot("kick"), snare: oneShot("snare"), closedHat: oneShot("closedHat") };
    for (const [time, drum, velocity] of recipe.steps) {
      const frame = Math.round(time * beat * rate);
      samples[drum].forEach((sample, index) => { buffer[frame + index]! += sample * velocity * .76; });
    }
  } else {
    const notes = "notes" in recipe ? recipe.notes : [[0, 57, .7, .7], [.5, 64, .62, .45], [1, 69, .85, .65]] as const;
    for (const [time, midi, length, velocity] of notes) {
      const frame = Math.round(time * beat * rate);
      const held = length * beat;
      const hz = 440 * 2 ** ((midi + semitones - 69) / 12);
      const attack = recipe.type === "instrument" ? recipe.sound.attack ?? .015 : .015;
      for (let i = 0; i < (held + .25) * rate && frame + i < buffer.length; i++) {
        const t = i / rate;
        const env = Math.min(1, t / attack) * Math.min(1, (held + .25 - t) / .25) * Math.exp(-t * .65);
        const radians = hz * t * 2 * Math.PI;
        buffer[frame + i]! += (Math.sin(radians) + .19 * Math.sin(radians * 2)) * env * velocity * .19;
      }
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

export function vaultFile(asset: VaultAsset, canonical = false) {
  if (asset.recipe.type === "one-shot") return { extension: "wav", type: "audio/wav", bytes: new Uint8Array(vaultWav(oneShot(asset.recipe.drum))) };
  const clip = vaultClip(asset, "preview");
  if (clip) {
    const name = canonical ? "" : asset.name;
    const bpm = asset.bpm ?? 120;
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
