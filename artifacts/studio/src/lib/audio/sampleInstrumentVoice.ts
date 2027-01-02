import * as Tone from "tone";
import {
  connectToneCompatible,
  resolveNativeAudioContext,
} from "./toneConnection";
import { instrumentPcm, type InstrumentLease } from "./instrumentPcm";
import { MAX_INSTRUMENT_PCM_BYTES, type MultisampleDefinition } from "./multisampleDefinition";
import { openMappedInstrument, validateInstrumentBank, type MappedInstrument, type MappedToken } from "./instrumentBackend";
import { defaultMultisampleRelease } from "./multisamplePlayback";
import { inspectInstrumentWave, instrumentPcmBytes, instrumentRate } from "./instrumentWave";
import {
  scheduleSampleEnvelope,
  releaseSampleEnvelope,
  type SampleEnvelope,
} from "./sampleEnvelope";

export const MAX_SAMPLE_INSTRUMENT_VOICES = 32;
export type SampleInstrumentStatus = "loading" | "ready" | "missing" | "error";
export type MappedArrangementNote = MappedToken;

interface PlayingSample {
  source: AudioBufferSourceNode;
  gain: GainNode;
  midi: number;
  started: number;
  envelope: SampleEnvelope;
}

/** One decoded recording supplies every key. Short-lived native sources keep
 * chord/retrigger work off Tone's permanent-node graph and bound polyphony. */
export class SampleInstrumentVoice {
  private readonly output: GainNode;
  private buffer: AudioBuffer | null = null;
  private readonly active = new Set<PlayingSample>();
  private disposed = false;
  private rootNote: number;
  private status: SampleInstrumentStatus;
  private error?: string;
  private attackSec = 0.002;
  private releaseSec: number;
  private mapped?: MappedInstrument;
  private direct?: import("./directInstrument").LiveStream;
  private readonly abort = new AbortController();

  directStats() { return this.direct?.stats(); }
  private pcmBytes = 0;
  private readonly leases: InstrumentLease[] = [];

  private async acquire(blob: Blob): Promise<AudioBuffer | null> {
    const lease = await instrumentPcm(this.context).acquire(blob, () => !this.disposed);
    if (!lease || this.disposed) {
      lease?.release();
      return null;
    }
    this.leases.push(lease);
    return lease.buffer;
  }

  private releasePcm(): void {
    for (const lease of this.leases) lease.release();
    this.leases.length = 0;
  }
  private polyphony?: number;
  readonly ready: Promise<void>;

  constructor(
    rootNote: number,
    blob?: Blob,
    private readonly context: BaseAudioContext = resolveNativeAudioContext(),
    private readonly instrument?: {
      definition: MultisampleDefinition;
      files: readonly (Blob | undefined)[];
    },
  ) {
    this.output = this.context.createGain();
    this.rootNote = rootNote;
    this.releaseSec = defaultMultisampleRelease(instrument?.definition);
    this.output.gain.value = Math.pow(10, -8 / 20);
    const missing = instrument?.files.findIndex((file) => !file) ?? -1;
    this.status = missing >= 0 || (!instrument && !blob) ? "missing" : "loading";
    if (missing >= 0) this.error = `Missing instrument sample: ${instrument?.definition.assets[missing].path}.`;
    this.notify();
    this.ready = this.status === "missing" ? Promise.resolve() : instrument
      ? this.decodeMapped(instrument.definition, instrument.files)
      : this.decode(blob!);
  }

  get attack() { return this.attackSec; }
  set attack(value: number) {
    this.attackSec = value;
    if (this.mapped) this.mapped.attack = value;
  }
  get release() { return this.releaseSec; }
  set release(value: number) {
    this.releaseSec = value;
    if (this.mapped) this.mapped.release = value;
  }

  private async decodeMapped(definition: MultisampleDefinition, files: readonly (Blob | undefined)[]): Promise<void> {
    try {
      const buffers = new Map<string, AudioBuffer>();
      if (definition.direct) {
        const { liveDirect } = await import("./directInstrument");
        if (this.disposed) return;
        const stream = await liveDirect(this.context, this.output, definition, files as Blob[], this.abort.signal, message => {
          this.error = message;
          this.status = "error";
          this.notify();
        });
        if (this.disposed) { stream.dispose(); return; }
        this.direct = stream;
        this.mapped = openMappedInstrument(this.context, this.output, { definition, buffers }, "live", stream);
        this.mapped.attack = this.attack;
        this.mapped.release = this.release;
        this.output.gain.value = 1;
        this.status = "ready";
        this.notify();
        return;
      }
      let bytes = 0;
      let estimatedBytes = 0;
      for (const [index, asset] of definition.assets.entries()) {
        const info = await inspectInstrumentWave(files[index]!, asset.path);
        if (this.disposed) return;
        estimatedBytes += instrumentPcmBytes(info, instrumentRate(info.sampleRate, this.context.sampleRate));
        if (estimatedBytes > MAX_INSTRUMENT_PCM_BYTES) throw new Error("Decoded instrument exceeds the 96 MiB browser memory budget.");
      }
      for (const [index, asset] of definition.assets.entries()) {
        const buffer = await this.acquire(files[index]!);
        if (!buffer || this.disposed) return;
        bytes += buffer.length * buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
        if (bytes > MAX_INSTRUMENT_PCM_BYTES) throw new Error("Decoded instrument exceeds the 96 MiB browser memory budget.");
        buffers.set(asset.id, buffer);
      }
      const bank = { definition, buffers };
      validateInstrumentBank(bank);
      this.mapped = openMappedInstrument(this.context, this.output, bank, "live");
      if (this.polyphony !== undefined) this.mapped.setPolyphony(this.polyphony);
      this.mapped.attack = this.attack;
      this.mapped.release = this.release;
      this.output.gain.value = 1;
      this.pcmBytes = bytes;
      this.status = "ready";
    } catch (error) {
      if (this.disposed) return;
      this.releasePcm();
      this.status = "error";
      this.error = error instanceof Error ? error.message : "The instrument samples could not be decoded.";
    }
    this.notify();
  }

  setSustain(down: boolean, at = this.toTime()): void {
    this.mapped?.setSustain(down, at);
  }

  setPitchBend(value: number, at = this.toTime()): void {
    this.mapped?.setPitchBend(value, at);
  }

  setModWheel(value: number, at = this.toTime()): void { this.mapped?.setModWheel(value, at); }

  setExpression(value: number, at = this.toTime()): void {
    if (!this.mapped || !Number.isFinite(value)) return;
    this.output.gain.setTargetAtTime(Math.max(0, Math.min(1, value)), at, 0.008);
  }

  releasePerformanceKeys(): void {
    this.mapped?.releaseKeys(this.toTime());
    this.setExpression(1);
  }

  setPolyphony(value: number): void {
    this.polyphony = value;
    this.mapped?.setPolyphony(value);
  }

  get isMappedInstrument(): boolean { return this.instrument !== undefined; }

  beginMappedArrangementNote(note: Tone.Unit.Frequency, time: number, velocity: number): MappedArrangementNote | undefined {
    return this.mapped?.noteOn(Tone.Frequency(note).toMidi(), velocity, this.toTime(time));
  }

  endMappedArrangementNote(note: MappedArrangementNote, time: number): void {
    this.mapped?.noteOff(note, this.toTime(time));
  }

  cancelMappedArrangementNote(note: MappedArrangementNote): void { this.mapped?.cancelNote(note); }

  private async decode(blob: Blob): Promise<void> {
    try {
      const buffer = await this.acquire(blob);
      // Disposal/project replacement wins even when browser decoding cannot
      // be canceled; stale completions never publish audio or create sources.
      if (this.disposed || !buffer) return;
      this.buffer = buffer;
      this.pcmBytes = buffer.length * buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
      this.status = "ready";
    } catch (error) {
      if (this.disposed) return;
      this.status = "error";
      this.error =
        error instanceof Error
          ? error.message
          : "The audio sample could not be decoded.";
    }
    this.notify();
  }

  setRootNote(rootNote: number): void {
    if (rootNote === this.rootNote) return;
    this.releaseAll();
    this.rootNote = rootNote;
    this.notify();
  }

  connect(destination: Tone.InputNode) {
    connectToneCompatible(this.output, destination);
    return this;
  }

  disconnect() {
    this.output.disconnect();
    return this;
  }

  triggerAttack(
    note: Tone.Unit.Frequency,
    time?: Tone.Unit.Time,
    velocity = 0.9,
  ) {
    if (this.mapped) this.mapped.keyDown(Tone.Frequency(note).toMidi(), velocity, this.toTime(time));
    else this.play(note, time, velocity);
    return this;
  }

  triggerAttackRelease(
    note: Tone.Unit.Frequency,
    duration: Tone.Unit.Time,
    time?: Tone.Unit.Time,
    velocity = 0.9,
  ) {
    if (this.mapped) {
      const at = this.toTime(time);
      const played = this.mapped.noteOn(Tone.Frequency(note).toMidi(), velocity, at);
      if (played) this.mapped.noteOff(played, at + Math.max(0, Tone.Time(duration).toSeconds()));
      return this;
    }
    const playing = this.play(note, time, velocity);
    if (playing)
      this.releaseSource(
        playing,
        playing.started + Math.max(0, Tone.Time(duration).toSeconds()),
      );
    return this;
  }

  triggerRelease(note: Tone.Unit.Frequency, time?: Tone.Unit.Time) {
    const midi = Tone.Frequency(note).toMidi();
    const at = this.toTime(time);
    if (this.mapped) {
      this.mapped.keyUp(midi, at);
      return this;
    }
    for (const playing of this.active) {
      // A key-up belongs only to notes which have begun. A future same-pitch
      // note may already exist in the scheduler's look-ahead window.
      if (playing.midi === midi && playing.started <= at)
        this.releaseSource(playing, at);
    }
    return this;
  }

  /** Stop also cancels sources already scheduled in the look-ahead window. */
  releaseAll() {
    this.mapped?.stopAll();
    if (this.mapped) this.output.gain.cancelScheduledValues(this.context.currentTime);
    this.setExpression(1);
    for (const playing of Array.from(this.active)) this.disposeSource(playing);
    return this;
  }

  snapshot() {
    return {
      status: this.status,
      error: this.error,
      rootNote: this.rootNote,
      activeSources: this.active.size,
      playbackRates: Array.from(
        this.active,
        ({ source }) => source.playbackRate.value,
      ),
      decodedPcmBytes: this.pcmBytes,
      ...this.mapped?.snapshot(),
    };
  }

  dispose() {
    if (this.disposed) return this;
    this.disposed = true;
    this.releaseAll();
    this.abort.abort();
    this.direct?.dispose();
    this.direct = undefined;
    this.mapped = undefined;
    this.pcmBytes = 0;
    this.buffer = null;
    this.releasePcm();
    this.output.disconnect();
    return this;
  }

  private toTime(time?: Tone.Unit.Time): number {
    return time === undefined
      ? this.direct?.inputTime() ?? this.context.currentTime
      : Math.max(this.context.currentTime, Tone.Time(time).toSeconds());
  }

  private play(
    note: Tone.Unit.Frequency,
    time: Tone.Unit.Time | undefined,
    velocity: number,
  ): PlayingSample | null {
    if (
      this.disposed ||
      !this.buffer ||
      !Number.isFinite(velocity) ||
      velocity <= 0
    )
      return null;
    const midi = Tone.Frequency(note).toMidi();
    if (!Number.isFinite(midi) || midi < 0 || midi > 127) return null;
    while (this.active.size >= MAX_SAMPLE_INSTRUMENT_VOICES) {
      const oldest = this.active.values().next().value;
      if (oldest) this.disposeSource(oldest);
    }
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    const started = this.toTime(time);
    const playbackRate = Math.pow(2, (midi - this.rootNote) / 12);
    const envelope = scheduleSampleEnvelope(
      gain.gain,
      started,
      this.buffer.duration / playbackRate,
      this.attack,
      Math.min(1, velocity),
    );
    const playing: PlayingSample = { source, gain, midi, started, envelope };
    try {
      source.buffer = this.buffer;
      source.playbackRate.value = playbackRate;
      source.connect(gain);
      gain.connect(this.output);
      source.onended = () => this.disposeSource(playing);
      this.active.add(playing);
      source.start(playing.started);
      source.stop(envelope.end);
      return playing;
    } catch (error) {
      this.disposeSource(playing);
      throw error;
    }
  }

  private releaseSource(playing: PlayingSample, requestedTime: number): void {
    const previousEnd = playing.envelope.end;
    const end = releaseSampleEnvelope(
      playing.gain.gain,
      playing.envelope,
      requestedTime,
      this.release,
    );
    if (end < previousEnd) playing.source.stop(end);
  }

  private disposeSource(playing: PlayingSample): void {
    playing.source.onended = null;
    try {
      playing.source.stop();
    } catch {
      /* already ended */
    }
    playing.source.disconnect();
    playing.gain.disconnect();
    this.active.delete(playing);
  }

  private notify(): void {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("studio:sample-instruments-changed"),
      );
    }
  }
}
