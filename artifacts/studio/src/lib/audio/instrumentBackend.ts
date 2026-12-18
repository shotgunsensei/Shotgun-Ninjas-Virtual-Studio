import type { Unit } from "tone";
import {
  MAX_INSTRUMENT_PCM_BYTES,
  type MultisampleDefinition,
} from "./multisampleDefinition";
import { MultisamplePlayback } from "./multisamplePlayback";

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

export type PerformanceControl =
  | "bend"
  | "sustain"
  | "modulation"
  | "expression";
export interface PerformanceInput {
  setPitchBend(value: number): void;
  setSustain(down: boolean): void;
  setModWheel(value: number): void;
  setExpression(value: number): void;
}

export function performControl(
  input: PerformanceInput,
  control: PerformanceControl,
  value: number,
) {
  if (!Number.isFinite(value)) return;
  const unit = Math.min(1, Math.max(0, value));
  switch (control) {
    case "bend":
      input.setPitchBend(Math.max(-1, Math.min(1, value)));
      break;
    case "sustain":
      input.setSustain(unit >= 0.5);
      break;
    case "expression":
      input.setExpression(unit);
      break;
    case "modulation":
      input.setModWheel(unit);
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
) {
  return new MultisamplePlayback(
    context,
    destination,
    bank.definition,
    bank.buffers,
    mode === "offline",
  );
}

export type MappedInstrument = ReturnType<typeof openMappedInstrument>;
export type MappedToken = NonNullable<ReturnType<MappedInstrument["noteOn"]>>;
