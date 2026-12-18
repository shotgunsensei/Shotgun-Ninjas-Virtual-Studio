import type { NoteClip, SoundParams, Track } from "../../types";
import type { MelodicSynthRecipe } from "./sounds/types";

export function usesTuned808(track: Track | undefined) {
  return !!track && (track.kind === "bass" || track.kind === "piano") &&
    !track.sampleInstrument && (track.presetId === "bass.808" || track.presetId === "bass.short-808");
}

/** Adjust plain mono gate lengths without reordering notes or expanding rolls. */
export function shapeBassGates(clip: NoteClip, link: boolean, bpm: number): NoteClip {
  const shortestGate = 0.05 * bpm / 60;
  const order = clip.notes.map((event, index) => ({
    event, index, onset: event.time + Math.max(-shortestGate, event.microTiming ?? 0),
  })).sort((a, b) => a.onset - b.onset);
  let notes = clip.notes;
  for (let i = 0; i < order.length - 1; i++) {
    const { event, index, onset } = order[i];
    const next = order[i + 1];
    const gap = next.onset - onset;
    if (event.note === next.event.note || (event.retrigger ?? 1) > 1 ||
        (next.event.retrigger ?? 1) > 1 || gap <= shortestGate ||
        order[i - 1]?.onset === onset || order[i + 2]?.onset === next.onset) continue;
    if (link ? event.duration >= gap : event.duration < gap) continue;
    if (notes === clip.notes) notes = notes.slice();
    notes[index] = { ...event, duration: link ? gap : Math.max(shortestGate, gap * 0.75) };
  }
  return notes === clip.notes ? clip : { ...clip, notes };
}

const clamp = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;

export interface BassPitch {
  start: number;
  gate: number;
  from: number;
  target: number;
  ramp: number;
}

export function soundingPitch(note: BassPitch, time: number) {
  if (!note.ramp) return note.target;
  return note.from * (note.target / note.from) ** clamp((time - note.start) / note.ramp, 0, 1);
}

/** A pitch-linear (in semitones) slide can start partway through an earlier one.
 * Only connected pitches slide. Rests and repeated keys retrigger the pitch dive. */
export function bassPitch(
  previous: BassPitch | undefined, target: number, start: number, gate: number,
  glide: number, dive: number, sampleRate: number,
) {
  const slides = !!previous && previous.target !== target && glide > 0 &&
    start >= previous.start && start <= previous.gate + 1 / sampleRate;
  return {
    start, gate, target,
    from: slides ? soundingPitch(previous, start) : Math.min(sampleRate * 0.45, target * 2 ** (dive / 12)),
    ramp: slides ? glide : dive > 0 ? 0.09 : 0,
    slides,
  };
}

interface BassHit extends BassPitch {
  source: OscillatorNode;
  envelope: GainNode;
  duck: GainNode;
  floor: number;
  attackEnd: number;
  decayEnd: number;
  level: number;
  sustain: number;
  end: number;
}

/** Shared mono oscillator strip for the two existing 808 recipes. Chronological
 * attacks use the caller's audio context. A takeover fades the old phase for
 * four milliseconds. There is no timer, alternate clock or running idle voice. */
export class Tuned808 {
  private readonly settings: MelodicSynthRecipe;
  private current?: BassHit;
  private readonly sounding = new Set<BassHit>();
  private disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly destination: AudioNode,
    recipe: MelodicSynthRecipe,
  ) {
    this.settings = { ...recipe };
  }

  setSound(sound: Partial<SoundParams>) {
    for (const key of ["attack", "decay", "sustain", "release", "glide"] as const) {
      if (sound[key] !== undefined) this.settings[key] = sound[key];
    }
  }

  get voiceCount() { return this.sounding.size; }

  play(frequency: number, start: number, velocity: number, duration = Infinity) {
    if (this.disposed || !Number.isFinite(start) || !Number.isFinite(frequency) ||
        !(duration > 0) || !(velocity > 0)) return;
    const r = this.settings;
    start = Math.max(0, start);
    const target = clamp(frequency, 8, this.ctx.sampleRate * 0.45);
    const pitch = bassPitch(this.current, target, start, start + duration,
      clamp(r.glide, 0, 0.4), clamp(r.pitchEnv ?? 0, 0, 24), this.ctx.sampleRate);
    if (this.current) this.cut(this.current, start);

    const source = this.ctx.createOscillator();
    const envelope = this.ctx.createGain();
    const duck = this.ctx.createGain();
    const attackEnd = start + Math.max(0.004, clamp(r.attack, 0, 1) * 2);
    const decayEnd = attackEnd + Math.max(0.001, clamp(r.decay, 0, 1) * 1.5);
    const level = clamp(velocity, 0, 1) * 0.4;
    const sustain = level * clamp(r.sustain, 0, 1);
    const floor = 1 - clamp(r.sidechain ?? 0, 0, 0.95);
    const hit: BassHit = { ...pitch, source, envelope, duck, floor, attackEnd,
      decayEnd, level, sustain, end: Infinity };
    source.frequency.setValueAtTime(pitch.from, start);
    if (pitch.ramp) source.frequency.exponentialRampToValueAtTime(target, start + pitch.ramp);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(level, attackEnd);
    envelope.gain.linearRampToValueAtTime(sustain, decayEnd);
    // Preset transient duck only. A mixer key still needs a real sidechain insert.
    duck.gain.setValueAtTime(floor, start);
    duck.gain.linearRampToValueAtTime(1, start + 0.25);
    source.connect(envelope).connect(duck).connect(this.destination);
    this.current = hit;
    this.sounding.add(hit);
    source.onended = () => this.disconnect(hit);
    source.start(start);
    if (Number.isFinite(duration)) this.gateOff(hit, pitch.gate);
  }

  release(frequency: number, at: number) {
    // An older held key must never release a newer slide.
    const note = this.current;
    if (!note || note.gate !== Infinity || note.target !== clamp(frequency, 8, this.ctx.sampleRate * 0.45)) return;
    this.gateOff(note, Math.max(note.start, at));
  }

  private gateOff(hit: BassHit, at: number) {
    hit.gate = at;
    const release = Math.max(0.01, clamp(this.settings.release, 0, 1) * 3);
    hit.end = at + release;
    const { start, attackEnd, decayEnd, level, sustain } = hit;
    const held = at <= attackEnd ? level * (at - start) / (attackEnd - start)
      : level + (sustain - level) * Math.min(1, (at - attackEnd) / (decayEnd - attackEnd));
    const gain = hit.envelope.gain;
    gain.cancelScheduledValues(at);
    if (at > start && at <= decayEnd) gain.linearRampToValueAtTime(held, at);
    else gain.setValueAtTime(held, at);
    gain.linearRampToValueAtTime(0, hit.end);
    hit.source.stop(hit.end);
  }

  private cut(hit: BassHit, at: number) {
    if (at >= hit.end) return;
    const gain = hit.duck.gain;
    gain.cancelScheduledValues(at);
    const held = hit.floor + (1 - hit.floor) * Math.min(1, (at - hit.start) / 0.25);
    if (at <= hit.start) gain.setValueAtTime(0, at);
    else if (at <= hit.start + 0.25) gain.linearRampToValueAtTime(held, at);
    else gain.setValueAtTime(1, at);
    hit.end = Math.min(hit.end, at + 0.004);
    gain.linearRampToValueAtTime(0, hit.end);
    hit.source.stop(hit.end);
  }

  silence() {
    for (const hit of this.sounding) this.cut(hit, this.ctx.currentTime);
    this.current = undefined;
  }

  private disconnect(hit: BassHit) {
    this.sounding.delete(hit);
    if (this.current === hit) this.current = undefined;
    hit.source.onended = null;
    hit.source.disconnect();
    hit.envelope.disconnect();
    hit.duck.disconnect();
  }

  dispose() {
    this.disposed = true;
    for (const hit of this.sounding) {
      hit.source.stop(this.ctx.currentTime);
      this.disconnect(hit);
    }
  }
}
