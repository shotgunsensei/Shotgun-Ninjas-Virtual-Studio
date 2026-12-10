import type { MixerBus, MixerBusAutomationLane, MixerBusInsert } from "../../types";

type InsertNode = BiquadFilterNode | DynamicsCompressorNode;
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

function setInsert(node: InsertNode, insert: MixerBusInsert, time?: number): void {
  const apply = (param: AudioParam, value: number) => {
    if (time === undefined) param.value = value;
    else target(param, value, time);
  };
  if (insert.kind === "compressor") {
    const compressor = node as DynamicsCompressorNode;
    apply(compressor.threshold, insert.threshold);
    apply(compressor.ratio, insert.ratio);
  } else {
    const filter = node as BiquadFilterNode;
    apply(filter.frequency, Math.min(insert.frequency, filter.context.sampleRate * 0.4999));
  }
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
  return previous.value + (next.value - previous.value) * ((beat - previous.beat) / (next.beat - previous.beat));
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
  scale: number,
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
    const scaled = value * scale;
    if (ramp) param.linearRampToValueAtTime(scaled, at);
    else param.setValueAtTime(scaled, at);
    scheduled?.push({ time: at, value: scaled, ramp });
  }
  write(laneValue(lane, startBeat, index), time, false);
  const absoluteTime = (beat: number) => time + (typeof seconds === "number"
    ? (beat - startBeat) * seconds
    : seconds(beat - startBeat));
  const linear = lane.interpolation === "linear";
  for (; index < points.length && points[index].beat <= endBeat; index++) {
    const point = points[index];
    const at = absoluteTime(point.beat);
    if (!Number.isFinite(at)) break;
    write(point.value, at, linear);
  }
  if (linear && index > 0 && index < points.length && points[index - 1].beat < endBeat) {
    const at = absoluteTime(endBeat);
    if (Number.isFinite(at)) write(laneValue(lane, endBeat, index), at, true);
  }
}

/** The same native insert order, fader, pan and breakpoint math serve both mixers. */
export function createMixerBusProcessing(context: BaseAudioContext, initial: MixerBus) {
  const input = context.createGain();
  const fader = context.createGain();
  const output = context.createStereoPanner();
  fader.connect(output);
  let inserts = new Map<string, { settings: MixerBusInsert; node: InsertNode }>();
  let volumeLane: MixerBusAutomationLane | undefined;
  let panLane: MixerBusAutomationLane | undefined;
  let bus = initial;

  function updateInserts(next: MixerBus, immediate: boolean): void {
    const enabled = next.inserts?.filter((insert) => insert.enabled) ?? [];
    const currentIds = [...inserts.keys()];
    const orderChanged = immediate || enabled.length !== currentIds.length || enabled.some((insert, index) =>
      insert.id !== currentIds[index] || insert.kind !== inserts.get(insert.id)?.settings.kind,
    );
    if (orderChanged) {
      input.disconnect();
      for (const { node } of inserts.values()) node.disconnect();
    }
    const nextInserts = new Map<string, { settings: MixerBusInsert; node: InsertNode }>();
    let previous: AudioNode = input;
    for (const insert of enabled) {
      const existing = inserts.get(insert.id);
      let node: InsertNode;
      if (existing?.settings.kind === insert.kind) {
        node = existing.node;
        const settings = existing.settings;
        const changed = insert.kind === "compressor" && settings.kind === "compressor"
          ? insert.threshold !== settings.threshold || insert.ratio !== settings.ratio
          : "frequency" in insert && "frequency" in settings && insert.frequency !== settings.frequency;
        if (changed) setInsert(node, insert, context.currentTime);
      } else if (insert.kind === "compressor") {
        const compressor = context.createDynamicsCompressor();
        compressor.attack.value = 0.003;
        compressor.release.value = 0.15;
        compressor.knee.value = 10;
        node = compressor;
        setInsert(node, insert);
      } else {
        const filter = context.createBiquadFilter();
        filter.type = insert.kind;
        // Web Audio takes high-pass and low-pass Q in dB. Use Butterworth damping.
        filter.Q.value = -10 * Math.log10(2);
        node = filter;
        setInsert(node, insert);
      }
      nextInserts.set(insert.id, { settings: insert, node });
      if (orderChanged) previous.connect(node);
      previous = node;
    }
    if (orderChanged) previous.connect(fader);
    inserts = nextInserts;
  }

  function setSettings(next: MixerBus, immediate = false): boolean {
    const nextVolume = next.automationLanes?.find((lane) => lane.param === "volume" && lane.breakpoints.length > 0);
    const nextPan = next.automationLanes?.find((lane) => lane.param === "pan" && lane.breakpoints.length > 0);
    const volumeChanged = !unchangedLane(volumeLane, nextVolume);
    const panChanged = !unchangedLane(panLane, nextPan);
    if (immediate) {
      fader.gain.value = next.muted ? 0 : next.volume;
      output.pan.value = next.pan;
    } else {
      if (!nextVolume && (volumeChanged || bus.muted !== next.muted || bus.volume !== next.volume)) {
        target(fader.gain, next.muted ? 0 : next.volume, context.currentTime);
      }
      if (!nextPan && (panChanged || bus.pan !== next.pan)) target(output.pan, next.pan, context.currentTime);
    }
    updateInserts(next, immediate);
    const needsSchedule = volumeChanged || panChanged || (nextVolume !== undefined && bus.muted !== next.muted);
    volumeLane = nextVolume;
    panLane = nextPan;
    bus = next;
    return needsSchedule;
  }

  function schedule(startBeat: number, endBeat: number, startTime: number, secondsPerBeat: BeatOffsetTime): void {
    const now = context.currentTime;
    if (volumeLane) scheduleLane(fader.gain, volumeLane, bus.muted ? 0 : 1, startBeat, endBeat, startTime, secondsPerBeat, now);
    if (panLane) scheduleLane(output.pan, panLane, 1, startBeat, endBeat, startTime, secondsPerBeat, now);
  }

  setSettings(initial, true);
  return {
    input,
    output,
    setSettings,
    schedule,
    get automated() { return volumeLane !== undefined || panLane !== undefined; },
    reset: (beat: number, time: number) => schedule(beat, beat, time, 0),
    dispose() {
      input.disconnect();
      for (const { node } of inserts.values()) node.disconnect();
      inserts.clear();
      fader.disconnect();
      output.disconnect();
    },
  };
}
