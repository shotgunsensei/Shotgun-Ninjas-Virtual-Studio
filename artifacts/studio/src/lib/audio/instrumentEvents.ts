/** Absolute seconds on the owner clock. MIDI notes and attack velocities
 * are integers. Bend is bipolar, other controller values are normalized. */
export type Control = "bend" | "sustain" | "modulation" | "expression";
export type InstrumentEvent =
  | { at: number; kind: "on"; key: number; velocity: number }
  | { at: number; kind: "off" | "switch"; key: number }
  | { at: number; kind: "control"; control: Control; value: number }
  | { at: number; kind: "parameter"; id: string; value: number };

export interface InstrumentPort<State> {
  engine: "native" | "tone" | "fluidsynth" | "sfizz" | `wasm:${string}`;
  mode: "live" | "offline";
  assets: "borrowed" | "owned";
  voiceLimit: number;
  // Return false for unsupported commands. A caller must not silently
  // reinterpret unsupported switches as playable notes.
  send(event: InstrumentEvent): boolean;
  serialize(): State;
  dispose(): void;
}

/** Boundary shared with external engines. No transport, timers or event loop. */
export function checkedEvent(event: InstrumentEvent): InstrumentEvent {
  if (!Number.isFinite(event.at) || event.at < 0)
    throw RangeError("Invalid audio time");
  if (event.kind === "control" || event.kind === "parameter") {
    if (!Number.isFinite(event.value))
      throw RangeError("Invalid parameter value");
    if (
      event.kind === "control" &&
      (event.value > 1 || event.value < (event.control === "bend" ? -1 : 0))
    )
      throw RangeError("Invalid controller range");
    return event;
  }
  if (!Number.isInteger(event.key) || event.key < 0 || event.key > 127)
    throw RangeError("Invalid MIDI key");
  if (event.kind === "on") {
    if (
      !Number.isInteger(event.velocity) ||
      event.velocity < 0 ||
      event.velocity > 127
    )
      throw RangeError("Invalid MIDI velocity");
    if (event.velocity === 0)
      return { kind: "off", key: event.key, at: event.at };
  }
  return event;
}

/** Validate chronological order before dispatch. Equal times retain input
 * order, including a switch immediately followed by its first attack. */
export function instrumentTimeline(
  events: readonly InstrumentEvent[],
  sampleRate: number,
) {
  if (!Number.isInteger(sampleRate) || sampleRate <= 0)
    throw RangeError("Invalid render rate");
  let last = 0;
  return events.map((input) => {
    const event = checkedEvent(input);
    const frame = Math.round(event.at * sampleRate);
    if (event.at < last || !Number.isSafeInteger(frame))
      throw RangeError("Invalid event order or frame");
    last = event.at;
    return { event, frame };
  });
}
