import type { Unit } from "tone";
import {
  MAX_INSTRUMENT_PCM_BYTES,
  type MultisampleDefinition,
} from "./multisampleDefinition";
import { MultisamplePlayback } from "./multisamplePlayback";
import {
  checkedEvent,
  type Control,
  type InstrumentPort,
} from "./instrumentEvents";

/** The existing Tone and native voices implement this port directly.
 * Times are absolute seconds on the Studio clock. Undefined means play now. */
export interface LiveInstrument {
  triggerAttack(note: string, at?: number, velocity?: number): unknown;
  triggerRelease(note: string, at?: number): unknown;
  triggerAttackRelease(
    note: string,
    duration: number,
    at?: number,
    velocity?: number,
  ): unknown;
  releaseAll(): unknown;
  dispose(): unknown;
}

export type PerformanceControl = Control;
export interface PerformanceInput {
  setPitchBend(value: number, at?: number): void;
  setSustain(down: boolean, at?: number): void;
  setModWheel(value: number, at?: number): void;
  setExpression(value: number, at?: number): void;
}

export function performControl(
  input: PerformanceInput,
  control: PerformanceControl,
  value: number,
  at?: number,
) {
  if (
    !Number.isFinite(value) ||
    (at !== undefined && (!Number.isFinite(at) || at < 0))
  )
    return;
  const unit = Math.min(1, Math.max(0, value));
  switch (control) {
    case "bend":
      input.setPitchBend(Math.max(-1, Math.min(1, value)), at);
      break;
    case "sustain":
      input.setSustain(unit >= 0.5, at);
      break;
    case "expression":
      input.setExpression(unit, at);
      break;
    case "modulation":
      input.setModWheel(unit, at);
      break;
  }
}

export function sampleAttack(normalized: number) {
  return Math.max(0.002, normalized * 0.4);
}
export function sampleRelease(normalized: number) {
  return Math.max(0.08, normalized * 2);
}
export function applySampleControls(
  target: { attack: Unit.Time; release: Unit.Time },
  sound?: { attack?: number; release?: number },
) {
  if (sound?.attack !== undefined) target.attack = sampleAttack(sound.attack);
  if (sound?.release !== undefined)
    target.release = sampleRelease(sound.release);
}

export interface InstrumentBank {
  definition: MultisampleDefinition;
  buffers: ReadonlyMap<string, AudioBuffer>;
}

/** The serialized project definition is the authority for the zone map.
 * Buffers belong to the caller. Validation is identical at both render rates. */
export function validateInstrumentBank({
  definition,
  buffers,
}: InstrumentBank) {
  let bytes = 0;
  for (const asset of definition.assets) {
    const buffer = buffers.get(asset.id);
    if (!buffer) throw new Error("Missing instrument sample: " + asset.path);
    bytes +=
      buffer.length * buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
    if (bytes > MAX_INSTRUMENT_PCM_BYTES)
      throw new Error(
        "Decoded instrument exceeds the 96 MiB browser memory budget.",
      );
  }
  for (const zone of definition.zones) {
    const buffer = buffers.get(zone.sampleId);
    if (!buffer) throw new Error("Missing mapped instrument region.");
    if (zone.loop && zone.loop.end > buffer.duration + 1 / buffer.sampleRate)
      throw new Error("A loop point falls outside its decoded audio sample.");
  }
  return bytes;
}

/** A fresh scheduler owns its held notes, round-robin counters and switches.
 * Never share these across tracks even when the underlying PCM is shared. */
export function openMappedInstrument(
  context: BaseAudioContext,
  destination: AudioNode,
  bank: InstrumentBank,
  mode: "live" | "offline",
  direct?: import("./multisamplePlayback").DirectSink,
) {
  return new MultisamplePlayback(
    context,
    destination,
    bank.definition,
    bank.buffers,
    mode === "offline",
    direct,
  );
}

export type MappedInstrument = ReturnType<typeof openMappedInstrument>;
export type MappedToken = NonNullable<ReturnType<MappedInstrument["noteOn"]>>;

/** Adapt an existing voice, never instantiate a parallel sampler. Tone presets
 * retain their own offline recipes. The owner supplies serialization and any
 * supported processor parameters, including CC11 on mapped voices. */
export function instrumentPort<State>(options: {
  engine: "native" | "tone";
  mode: "live" | "offline";
  voice: LiveInstrument;
  voiceLimit: number;
  noteName(key: number): string;
  serialize(): State;
  assets: "owned" | "borrowed";
  switches?: MultisampleDefinition["keyswitch"];
  controls?: PerformanceInput;
  automate?(id: string, value: number, at: number): boolean;
}): InstrumentPort<State> {
  const { voice, switches, controls, assets } = options;
  let disposed = false;
  return {
    engine: options.engine,
    mode: options.mode,
    assets,
    voiceLimit: options.voiceLimit,
    serialize: options.serialize,
    send(input) {
      if (disposed) return false;
      const event = checkedEvent(input);
      if (event.kind === "control") {
        if (!controls) return false;
        performControl(controls, event.control, event.value, event.at);
      } else if (event.kind === "parameter") {
        return options.automate?.(event.id, event.value, event.at) ?? false;
      } else {
        const { key, at } = event;
        if (
          event.kind === "switch" &&
          (!switches || key < switches.low || key > switches.high)
        )
          return false;
        const name = options.noteName(key);
        if (event.kind === "off") voice.triggerRelease(name, at);
        else
          voice.triggerAttack(
            name,
            at,
            event.kind === "on" ? event.velocity / 127 : 1,
          );
      }
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (assets === "owned") voice.dispose();
    },
  };
}
