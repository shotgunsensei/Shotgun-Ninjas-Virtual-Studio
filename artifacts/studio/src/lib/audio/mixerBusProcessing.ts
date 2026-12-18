import { keySensitivity } from "./keyCompressor";
import type { MixerBus, MixerBusAutomationLane, MixerBusInsert } from "../../types";
import { MIXER_INSERTS, getMixerInsertValue, type MixerInsertParameter } from "../plugins/mixerInserts";
import { ampParameterToNative, type AmpParameter } from "./ampProcessing";
import { mixerBusAutomationKey } from "./mixerBusAutomation";
import { createMixerBusInsertChain, type MixerInsertSlot } from "./mixerBusInsertChain";
import { nativeCompressorLatencySamples } from "./mixerDelayCompensation";

type BeatOffsetTime = number | ((beats: number) => number);
type ScheduledPoint = { time: number; value: number; ramp: boolean };

// Only used on engines without native cancel-and-hold. Remember scheduled
// points so a fallback can truncate an in-flight ramp at the exact boundary.
const fallbackAutomation = new WeakMap<AudioParam, ScheduledPoint[]>();

function hold(param: AudioParam, time: number): void {
  // Holding the current ramp preserves its audio up to a pause, seek, or loop
  // boundary. cancelScheduledValues alone can erase that whole ramp segment.
  if (typeof param.cancelAndHoldAtTime === "function") {
    param.cancelAndHoldAtTime(time);
    return;
  }
  param.cancelScheduledValues(time);
  const scheduled = fallbackAutomation.get(param);
  if (!scheduled) return;
  const nextIndex = scheduled.findIndex((point) => point.time >= time);
  if (nextIndex < 0) return;
  const next = scheduled[nextIndex];
  scheduled.length = nextIndex;
  const previous = scheduled.at(-1);
  if (next.ramp && previous) {
    const portion = (time - previous.time) / (next.time - previous.time);
    const value = previous.value + portion * (next.value - previous.value);
    param.linearRampToValueAtTime(value, time);
    scheduled.push({ time, value, ramp: true });
  }
}

function target(param: AudioParam, value: number, time: number): void {
  hold(param, time);
  param.setTargetAtTime(value, time, 0.008);
}

type ParamTarget = { param: AudioParam; value: number; convert?: (value: number) => number };

function insertParams(slot: MixerInsertSlot, insert: MixerBusInsert, nyquist: number) {
  const params: Array<ParamTarget & { name: MixerInsertParameter }> = [];
  for (const descriptor of MIXER_INSERTS[insert.kind].parameters) {
    const name = descriptor.id;
    const value = getMixerInsertValue(insert, descriptor);
    if (name === "mix") {
      params.push({ name, param: slot.wet.gain, value }, { name, param: slot.dry.gain, value, convert: (value) => 1 - value });
    } else if (slot.key) {
      params.push({ name, param: slot.key.threshold, value, convert: keySensitivity });
    } else {
      const param = slot.amp ? slot.amp.params[name as AmpParameter]
        : name === "q" ? (slot.node as BiquadFilterNode).Q
        : (slot.node as unknown as Record<Exclude<MixerInsertParameter, "mix" | "q">, AudioParam>)[name];
      const max = name === "frequency" ? Math.min(descriptor.max, nyquist) : descriptor.max;
      params.push({ name, param, value, convert: (input) => {
        const bounded = Math.max(descriptor.min, Math.min(input, max));
        return slot.amp ? ampParameterToNative(name as AmpParameter, bounded) : bounded;
      } });
    }
  }
  return params;
}

function unchangedLane(a: MixerBusAutomationLane | undefined, b: MixerBusAutomationLane | undefined): boolean {
  if (a === b) return true;
  return a !== undefined && b !== undefined && a.interpolation === b.interpolation &&
    a.breakpoints.length === b.breakpoints.length && a.breakpoints.every((point, index) =>
      point.beat === b.breakpoints[index].beat && point.value === b.breakpoints[index].value,
    );
}

function laneValue(lane: MixerBusAutomationLane, beat: number, nextIndex: number): number {
  const points = lane.breakpoints;
  const previous = points[Math.max(0, nextIndex - 1)];
  if (lane.interpolation === "step" || nextIndex === 0 || nextIndex === points.length) return previous.value;
  const next = points[nextIndex];
  const fraction = (beat - previous.beat) / (next.beat - previous.beat);
  const position = lane.interpolation === "smooth" ? fraction ** 2 * (3 - 2 * fraction) : fraction;
  return previous.value + (next.value - previous.value) * position;
}

function pointAfter(points: MixerBusAutomationLane["breakpoints"], beat: number): number {
  let left = 0;
  let right = points.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (points[middle].beat <= beat) left = middle + 1;
    else right = middle;
  }
  return left;
}

function scheduleLane(
  param: AudioParam,
  lane: MixerBusAutomationLane,
  convert: ((value: number) => number) | undefined,
  startBeat: number,
  endBeat: number,
  time: number,
  seconds: BeatOffsetTime,
  now: number,
): void {
  const points = lane.breakpoints;
  let index = pointAfter(points, startBeat);
  hold(param, time);
  let scheduled = fallbackAutomation.get(param);
  if (typeof param.cancelAndHoldAtTime !== "function") {
    if (!scheduled) {
      scheduled = [];
      fallbackAutomation.set(param, scheduled);
    }
    const firstFuture = scheduled.findIndex((point) => point.time > now);
    scheduled.splice(0, Math.max(0, (firstFuture < 0 ? scheduled.length : firstFuture) - 1));
  }
  function write(value: number, at: number, ramp: boolean): void {
    const scaled = convert ? convert(value) : value;
    if (ramp) param.linearRampToValueAtTime(scaled, at);
    else param.setValueAtTime(scaled, at);
    scheduled?.push({ time: at, value: scaled, ramp });
  }
  write(laneValue(lane, startBeat, index), time, false);
  const absoluteTime = (beat: number) => time + (typeof seconds === "number"
    ? (beat - startBeat) * seconds
    : seconds(beat - startBeat));
  let cursor = startBeat;
  function writeSegment(end: number, value: number) {
    if (lane.interpolation === "smooth" && index > 0 && index < points.length) {
      for (let step = 1; step <= 8; step++) {
        const beat = cursor + (end - cursor) * step / 8;
        const at = absoluteTime(beat);
        if (Number.isFinite(at)) write(laneValue(lane, beat, index), at, true);
      }
    } else {
      const at = absoluteTime(end);
      if (Number.isFinite(at)) write(value, at, lane.interpolation === "linear");
    }
    cursor = end;
  }
  for (; index < points.length && points[index].beat <= endBeat; index++) {
    const point = points[index];
    writeSegment(point.beat, point.value);
  }
  if (lane.interpolation !== "step" && index > 0 && index < points.length && cursor < endBeat) {
    writeSegment(endBeat, laneValue(lane, endBeat, index));
  }
}

/** The same native insert order, fader, pan and breakpoint math serve both mixers. */
export function createMixerBusProcessing(context: BaseAudioContext, initial: MixerBus, liveTransitions = false) {
  const input = context.createGain();
  const fader = context.createGain();
  const output = context.createStereoPanner();
  fader.connect(output);
  const insertChain = createMixerBusInsertChain(context, input, fader, liveTransitions);
  type Binding = { lane: MixerBusAutomationLane; targets: ParamTarget[] };
  let lanes = new Map<string, MixerBusAutomationLane>();
  let bound = new Map<string, Binding>();
  let sends: ReadonlyMap<string, AudioParam> = new Map();
  let inputLatency = 0;
  let outputLatency = 0;
  let bus = initial;
  const nyquist = context.sampleRate * 0.4999;

  function resolve(lane: MixerBusAutomationLane): ParamTarget[] {
    if (lane.param === "volume") return [{ param: fader.gain, value: bus.muted ? 0 : bus.volume, convert: bus.muted ? () => 0 : undefined }];
    if (lane.param === "pan") return [{ param: output.pan, value: bus.pan }];
    if (!("targetId" in lane)) return [];
    if (lane.param === "send") {
      const param = sends.get(lane.targetId);
      return param ? [{ param, value: Object.hasOwn(bus.auxSends ?? {}, lane.targetId) ? bus.auxSends![lane.targetId] : 0 }] : [];
    }
    const insert = insertChain.activeInserts.get(lane.targetId);
    return insert ? insertParams(insert, insert.settings, nyquist).filter(({ name }) => name === lane.param) : [];
  }

  function bindLanes(): boolean {
    const next = new Map<string, Binding>();
    let changed = false;
    for (const [key, lane] of lanes) {
      const targets = resolve(lane);
      if (!targets.length) continue;
      const previous = bound.get(key);
      if (targets.length !== previous?.targets.length || targets.some(({ param }, index) => previous.targets[index].param !== param) ||
          !unchangedLane(previous?.lane, lane)) changed = true;
      next.set(key, { lane, targets });
    }
    for (const [key, previous] of bound) {
      if (next.has(key) || lanes.has(key)) continue;
      for (const base of resolve(previous.lane)) {
        if (previous.targets.some(({ param }) => param === base.param)) {
          target(base.param, base.convert ? base.convert(base.value) : base.value, context.currentTime);
        }
      }
    }
    const removed = next.size !== bound.size;
    bound = next;
    return changed || removed;
  }

  function setSettings(next: MixerBus, immediate = false): boolean {
    lanes = new Map((next.automationLanes ?? []).filter((lane) => lane.breakpoints.length > 0)
      .map((lane) => [mixerBusAutomationKey(lane), lane]));
    const volumeMuteChanged = lanes.has("volume") && bus.muted !== next.muted;
    if (immediate) {
      fader.gain.value = next.muted ? 0 : next.volume;
      output.pan.value = next.pan;
    } else {
      if (!lanes.has("volume") && (bus.muted !== next.muted || bus.volume !== next.volume)) {
        target(fader.gain, next.muted ? 0 : next.volume, context.currentTime);
      }
      if (!lanes.has("pan") && bus.pan !== next.pan) target(output.pan, next.pan, context.currentTime);
    }
    insertChain.update(next, (slot, insert, previous) => {
      const previousParams = previous ? insertParams(slot, previous, nyquist) : [];
      for (const [index, { name, param, value, convert }] of insertParams(slot, insert, nyquist).entries()) {
        const limited = convert ? convert(value) : value;
        if (!previous) param.value = limited;
        else if (value !== previousParams[index]?.value && !lanes.has(mixerBusAutomationKey({ param: name, targetId: insert.id }))) {
          target(param, limited, context.currentTime);
        }
      }
    });
    bus = next;
    return bindLanes() || volumeMuteChanged;
  }

  function schedule(startBeat: number, endBeat: number, startTime: number, secondsPerBeat: BeatOffsetTime): void {
    const now = context.currentTime;
    const insertTiming = new Map<string, number>();
    const mixTiming = new Map<string, number>();
    let latency = inputLatency;
    for (const [id, { settings }] of insertChain.activeInserts) {
      insertTiming.set(id, latency);
      if (settings.kind === "compressor") latency += nativeCompressorLatencySamples(context.sampleRate) / context.sampleRate;
      mixTiming.set(id, latency);
    }
    for (const { lane, targets } of bound.values()) {
      const timing = lane.param === "mix" ? mixTiming : insertTiming;
      const offset = "targetId" in lane && lane.param !== "send" ? timing.get(lane.targetId) ?? inputLatency : outputLatency;
      for (const { param, convert } of targets) scheduleLane(param, lane, convert, startBeat, endBeat,
        startTime + offset, secondsPerBeat, now);
    }
  }

  setSettings(initial, true);
  return {
    input,
    output,
    setSettings,
    bindKey(id: string, source: AudioNode, active: boolean) {
      for (const slot of insertChain.activeInserts.values()) {
        if (slot.settings.kind === "sidechain" && slot.settings.keyTrackId === id)
          slot.key?.bind(source,active);
      }
    },
    compressionDb(id: string) {
      const node = insertChain.activeInserts.get(id)?.node;
      return node && "reduction" in node ? node.reduction : undefined;
    },
    // Include the phase of the wet signal when summing the two parallel paths.
    filterResponse(id: string, hz: Float32Array<ArrayBuffer>, db: Float32Array<ArrayBuffer>, phase: Float32Array<ArrayBuffer>) {
      const slot = insertChain.activeInserts.get(id);
      if (!slot?.node || !("getFrequencyResponse" in slot.node)) return false;
      slot.node.getFrequencyResponse(hz, db, phase);
      const wet = slot.wet.gain.value;
      const dry = slot.dry.gain.value;
      for (let i = 0; i < hz.length; ++i) {
        const m = wet * db[i];
        const sum = Math.hypot(dry + m * Math.cos(phase[i]), m * Math.sin(phase[i]));
        db[i] = 20 * Math.log10(Math.max(1e-6, sum));
      }
      return true;
    },
    keyReduction(id:string) { return insertChain.activeInserts.get(id)?.key?.read(); },
    setTiming(input: number, output: number): boolean {
      let offset = input;
      for (const slot of insertChain.activeInserts.values()) {
        slot.key?.align(offset);
        if (slot.settings.kind === "compressor") offset += nativeCompressorLatencySamples(context.sampleRate)/context.sampleRate;
      }
      const changed = input !== inputLatency || output !== outputLatency;
      inputLatency = input;
      outputLatency = output;
      return changed && bound.size > 0;
    },
    setSendTargets(targets: ReadonlyMap<string, AudioParam>): boolean {
      sends = targets;
      return bindLanes();
    },
    schedule,
    get automated() { return bound.size > 0; },
    reset: (beat: number, time: number) => schedule(beat, beat, time, 0),
    dispose() {
      insertChain.dispose();
      input.disconnect();
      fader.disconnect();
      output.disconnect();
    },
  };
}
