import type { InstrumentZone, MultisampleDefinition } from "./multisampleDefinition";

interface LayerVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  zone: InstrumentZone;
  started: number;
  attackEnd: number;
  decayEnd: number;
  peak: number;
  sustain: number;
  naturalEnd: number;
  releaseAt: number;
  releaseLevel: number;
  end: number;
}

export interface DirectSink {
  inputTime?(): number;
  send(event: DirectEvent): void;
  stop(): void;
  active(): number;
}

export type DirectEvent =
  | { type: "on"; time: number; id: number; key: number; velocity: number; zone: number; attack: number; decay?: number; sustain?: number; release: number; limit: number }
  | { type: "off" | "cancel"; time: number; id: number }
  | { type: "bend" | "mod"; time: number; value: number };

interface PlayedNote {
  directId?: number;
  midi: number;
  velocity: number;
  voices?: LayerVoice[];
  released: boolean;
  switchNote?: number;
  stateOnly: boolean;
}

const MIN_FADE_SEC = 0.005;
const INSTRUMENT_GAIN = 10 ** (-8 / 20);

export function defaultMultisampleRelease(definition?: MultisampleDefinition): number {
  return definition?.source === "sfz" ? 0.001 : 0.6;
}

function midiVelocity(velocity: number): number {
  return Math.max(1, Math.round(velocity * 127));
}

/** Shared live/offline node scheduler. All timestamps use the owning context. */
export class MultisamplePlayback {
  private ordinal = 0;
  private readonly voices = new Set<LayerVoice>();
  private readonly keyZones = Array.from({ length: 128 }, () => [] as InstrumentZone[]);
  private readonly sequence = new Map<InstrumentZone, number>();
  private readonly held = new Map<number, PlayedNote>();
  private readonly sustained = new Set<PlayedNote>();
  private pedal = false;
  private bendCents = 0;
  private vibrato?: { oscillator: OscillatorNode; depth: GainNode };
  private polyphony: number;
  private switchNote?: number;
  attack = 0.002;
  decay = 0;
  sustain = 1;
  release: number;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly destination: AudioNode,
    private readonly definition: MultisampleDefinition,
    private readonly buffers: ReadonlyMap<string, AudioBuffer>,
    private readonly planning = false,
    private readonly direct?: DirectSink,
  ) {
    this.polyphony = definition.polyphony;
    this.release = defaultMultisampleRelease(definition);
    this.switchNote = definition.keyswitch?.initial;
    for (const zone of definition.zones) {
      for (let key = zone.lowKey; key <= zone.highKey; key++) this.keyZones[key].push(zone);
    }
  }

  setPolyphony(value: number): void {
    if (!Number.isInteger(value) || value < 1 || value > 64) throw RangeError("Invalid voice limit");
    this.polyphony = value;
  }

  /** A selection checkpoint, never a snapshot of running nodes. Rebuild held
   * notes, pedal and automation by replaying the performance on the owner clock. */
  selection() {
    return {
      version: 1 as const, instrument: this.definition.id, switchNote: this.switchNote,
      sequence: this.definition.zones.map(zone => this.sequence.get(zone) ?? 0),
    };
  }

  restoreSelection(state: ReturnType<MultisamplePlayback["selection"]>) {
    const { keyswitch, zones } = this.definition;
    const key = state.switchNote;
    if (this.voices.size || this.held.size || this.sustained.size || this.pedal ||
        state.version !== 1 || state.instrument !== this.definition.id ||
        (keyswitch ? key === undefined || !Number.isInteger(key) || key < keyswitch.low || key > keyswitch.high : key !== undefined) ||
        !Array.isArray(state.sequence) || state.sequence.length !== zones.length ||
        zones.some((zone, i) => !Number.isInteger(state.sequence[i]) || state.sequence[i] < 0 ||
          state.sequence[i] >= (zone.sequence?.length ?? 1))) throw Error("Incompatible or active instrument selection");
    this.switchNote = key;
    this.sequence.clear();
    zones.forEach((zone, i) => { if (zone.sequence) this.sequence.set(zone, state.sequence[i]); });
  }

  /** State-only events restore export history without starting or choking audio. */
  noteOn(midi: number, velocity: number, time: number, stateOnly = false): PlayedNote | undefined {
    if (!Number.isInteger(midi) || midi < 0 || midi > 127 ||
        !Number.isFinite(time) || !Number.isFinite(velocity) || velocity <= 0) return;
    if (this.definition.keyswitch && midi >= this.definition.keyswitch.low && midi <= this.definition.keyswitch.high) {
      this.switchNote = midi;
      return;
    }
    const note: PlayedNote = {
      midi,
      velocity: Math.min(1, velocity),
      voices: stateOnly ? undefined : [],
      released: false,
      switchNote: this.switchNote,
      stateOnly,
    };
    if (this.direct && !stateOnly) note.directId = ++this.ordinal;
    this.playRegions(note, time, false);
    return note;
  }

  noteOff(note: PlayedNote, time: number): void {
    if (note.released) return;
    note.released = true;
    if (note.directId) this.direct?.send({ type: "off", time, id: note.directId });
    if (note.voices) {
      for (const voice of note.voices) {
        if (voice.zone.trigger !== "one-shot") {
          this.fade(voice, time, voice.zone.envelope?.release ?? this.release);
        }
      }
    }
    this.playRegions(note, time, true);
  }

  cancelNote(note: PlayedNote): void {
    if (note.directId) this.direct?.send({ type: "cancel", time: this.direct.inputTime?.() ?? this.context.currentTime, id: note.directId });
    note.released = true;
    if (!note.voices) return;
    for (const voice of note.voices) {
      if (!this.voices.has(voice)) continue;
      if (voice.started > this.context.currentTime) this.remove(voice, true);
      else this.fade(voice, this.context.currentTime, MIN_FADE_SEC);
    }
  }

  keyDown(midi: number, velocity: number, time: number): void {
    this.keyUp(midi, time);
    const note = this.noteOn(midi, velocity, time);
    if (note) this.held.set(midi, note);
  }

  keyUp(midi: number, time: number): void {
    const note = this.held.get(midi);
    if (!note) return;
    this.held.delete(midi);
    if (!this.pedal) { this.noteOff(note, time); return; }
    if (this.sustained.size >= 128) {
      const oldest = this.sustained.values().next().value;
      if (oldest) { this.sustained.delete(oldest); this.noteOff(oldest, time); }
    }
    this.sustained.add(note);
  }

  setSustain(down: boolean, time: number): void {
    if (this.pedal === down) return;
    this.pedal = down;
    if (down) return;
    for (const note of this.sustained) this.noteOff(note, time);
    this.sustained.clear();
  }

  setPitchBend(value: number, time: number): void {
    if (!Number.isFinite(value)) return;
    if (this.direct) return this.direct.send({ type: "bend", value, time });
    this.bendCents = Math.min(1, Math.max(-1, value)) * 200;
    for (const voice of this.voices) {
      if (voice.end > time) {
        voice.source.detune.setTargetAtTime((voice.zone.tuneCents ?? 0) + this.bendCents, time, 0.003);
      }
    }
  }

  setModWheel(value: number, time: number): void {
    if (!Number.isFinite(value)) return;
    if (this.direct) return this.direct.send({ type: "mod", value, time });
    const cents = Math.min(1, Math.max(0, value)) * 35;
    if (!this.vibrato) {
      if (cents === 0) return;
      const oscillator = this.context.createOscillator();
      const depth = this.context.createGain();
      oscillator.frequency.value = 5;
      depth.gain.value = 0;
      oscillator.connect(depth);
      for (const voice of this.voices) depth.connect(voice.source.detune);
      oscillator.start(time);
      this.vibrato = { oscillator, depth };
    }
    this.vibrato.depth.gain.setTargetAtTime(cents, time, 0.01);
  }

  releaseKeys(time: number): void {
    this.setSustain(false, time);
    for (const midi of this.held.keys()) this.keyUp(midi, time);
    this.setPitchBend(0, time);
    this.setModWheel(0, time);
  }

  stopAll(): void {
    this.direct?.stop();
    for (const voice of this.voices) this.remove(voice, true);
    this.held.clear();
    this.sustained.clear();
    this.sequence.clear();
    this.pedal = false;
    this.bendCents = 0;
    this.switchNote = this.definition.keyswitch?.initial;
    if (this.vibrato) {
      this.vibrato.oscillator.stop();
      this.vibrato.oscillator.disconnect();
      this.vibrato.depth.disconnect();
      this.vibrato = undefined;
    }
  }

  snapshot() {
    return {
      activeSources: this.direct?.active() ?? this.voices.size,
      playbackRates: Array.from(this.voices, ({ source }) => source.playbackRate.value),
    };
  }

  private playRegions(note: PlayedNote, time: number, releasing: boolean): void {
    const velocity = midiVelocity(note.velocity);
    let selected: InstrumentZone[] | undefined;
    for (const zone of this.keyZones[note.midi]) {
      if ((note.stateOnly && !zone.sequence) ||
          (zone.trigger === "release") !== releasing ||
          velocity < zone.lowVelocity || velocity > zone.highVelocity ||
          (zone.switchNote !== undefined && zone.switchNote !== note.switchNote)) continue;
      if (zone.sequence) {
        const position = (this.sequence.get(zone) ?? 0) + 1;
        this.sequence.set(zone, position % zone.sequence.length);
        if (position !== zone.sequence.position) continue;
      }
      if (!note.stateOnly) (selected ??= []).push(zone);
    }
    if (!selected?.length) return;
    if (this.direct && note.directId) {
      for (const zone of selected) this.direct.send({
        type: "on", time, id: note.directId, key: note.midi, velocity,
        zone: this.definition.zones.indexOf(zone), limit: this.polyphony,
        attack: zone.envelope?.attack ?? this.attack, release: zone.envelope?.release ?? this.release,
        decay: zone.envelope?.decay ?? this.decay, sustain: zone.envelope?.sustain ?? this.sustain,
      });
      return;
    }
    const groups = new Set(selected.map((zone) => zone.group));
    for (const voice of this.voices) {
      if (this.planning && voice.end <= time) this.voices.delete(voice);
      else if (voice.started <= time && voice.zone.offBy !== undefined && groups.has(voice.zone.offBy)) {
        this.fade(voice, time, MIN_FADE_SEC);
      }
    }
    for (const zone of selected) {
      const voice = this.start(zone, note, time);
      if (voice && !releasing) note.voices?.push(voice);
    }
  }

  private start(zone: InstrumentZone, note: PlayedNote, started: number): LayerVoice | undefined {
    const buffer = this.buffers.get(zone.sampleId);
    if (!buffer) return;
    const playing = Array.from(this.voices).filter((voice) => voice.started <= started && voice.end > started && voice.releaseAt > started);
    if (playing.length >= this.polyphony) {
      playing.sort((a, b) => a.started - b.started);
      for (const voice of playing.slice(0, playing.length - this.polyphony + 1)) this.fade(voice, started, MIN_FADE_SEC);
    }
    if (!this.planning && this.voices.size >= this.polyphony * 2) {
      const now = this.context.currentTime;
      const discard = Array.from(this.voices).find((voice) =>
        voice.end <= now || (voice.releaseAt <= now && voice.started <= now));
      if (!discard) return;
      this.remove(discard, true);
    }
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((note.midi - zone.rootNote) / 12);
    source.detune.value = (zone.tuneCents ?? 0) + this.bendCents;
    if (zone.loop) {
      source.loop = true;
      source.loopStart = zone.loop.start;
      source.loopEnd = zone.loop.end;
    }
    const pitch = source.playbackRate.value * 2 ** (source.detune.value / 1200);
    const naturalEnd = zone.loop ? Infinity : started + buffer.duration / pitch;
    const attackEnd = started + Math.max(0.002, zone.envelope?.attack ?? this.attack);
    const decayEnd = attackEnd + (zone.envelope?.decay ?? this.decay);
    const velocityGain = this.definition.source === "sfz"
      ? (midiVelocity(note.velocity) / 127) ** 2
      : note.velocity;
    const peak = velocityGain * INSTRUMENT_GAIN * 10 ** ((zone.gainDb ?? 0) / 20);
    const sustain = peak * (zone.envelope?.sustain ?? this.sustain);
    gain.gain.setValueAtTime(0, started);
    gain.gain.linearRampToValueAtTime(peak, attackEnd);
    if (decayEnd > attackEnd) gain.gain.linearRampToValueAtTime(sustain, decayEnd);
    else if (sustain !== peak) gain.gain.setValueAtTime(sustain, attackEnd + 1 / this.context.sampleRate);
    const voice: LayerVoice = {
      source, gain, zone, started, attackEnd, decayEnd, peak, sustain,
      naturalEnd, releaseAt: Infinity, releaseLevel: 0, end: naturalEnd,
    };
    source.connect(gain).connect(this.destination);
    this.vibrato?.depth.connect(source.detune);
    source.onended = () => this.remove(voice);
    this.voices.add(voice);
    try {
      source.start(started);
    } catch (error) {
      this.remove(voice);
      throw error;
    }
    return voice;
  }

  private fade(voice: LayerVoice, requestedTime: number, release: number): void {
    const at = Math.max(voice.started, requestedTime, this.context.currentTime);
    if (at >= voice.end) return;
    const end = Math.min(voice.naturalEnd, at + Math.max(MIN_FADE_SEC, release));
    if (voice.releaseAt <= at && end >= voice.end) return;
    const value = at >= voice.releaseAt
      ? voice.releaseLevel * (voice.end - at) / (voice.end - voice.releaseAt)
      : at < voice.attackEnd
        ? voice.peak * (at - voice.started) / (voice.attackEnd - voice.started)
        : at < voice.decayEnd
          ? voice.peak + (voice.sustain - voice.peak) * (at - voice.attackEnd) / (voice.decayEnd - voice.attackEnd)
          : voice.sustain;
    const param = voice.gain.gain;
    param.cancelScheduledValues(at);
    if (at > voice.started && (at <= voice.decayEnd || at > voice.releaseAt)) param.linearRampToValueAtTime(value, at);
    else param.setValueAtTime(value, at);
    param.linearRampToValueAtTime(0, end);
    voice.releaseAt = at;
    voice.releaseLevel = value;
    voice.end = end;
    voice.source.stop(end);
  }

  private remove(voice: LayerVoice, stop = false): void {
    voice.source.onended = null;
    if (stop) {
      try { voice.source.stop(); } catch { /* A native source may have already ended. */ }
    }
    this.vibrato?.depth.disconnect(voice.source.detune);
    voice.source.disconnect();
    voice.gain.disconnect();
    this.voices.delete(voice);
  }
}
