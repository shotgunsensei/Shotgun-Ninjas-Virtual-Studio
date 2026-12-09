/** Musical calculations use quarter-note units regardless of the displayed meter. */
export const DEFAULT_PPQ = 192;

export interface TempoChange {
  tick: number;
  bpm: number;
}

export interface MeterChange {
  tick: number;
  numerator: number;
  denominator: number;
}

/** All three fields are zero-based. The tick is relative to the meter beat. */
export interface MusicalPosition {
  bar: number;
  beat: number;
  tick: number;
}

function validatePpq(ppq: number): void {
  if (!Number.isSafeInteger(ppq) || ppq <= 0) {
    throw new RangeError("PPQ must be a positive integer.");
  }
}

/** Preserve fractional ticks so old clips retain their original timing. */
export function quarterNotesToTicks(quarterNotes: number, ppq = DEFAULT_PPQ): number {
  validatePpq(ppq);
  return quarterNotes * ppq;
}

export function ticksToQuarterNotes(ticks: number, ppq = DEFAULT_PPQ): number {
  validatePpq(ppq);
  return ticks / ppq;
}

/** Duration at a constant quarter-note tempo. Negative durations can express nudges. */
export function quarterNotesToSeconds(quarterNotes: number, bpm: number): number {
  return (quarterNotes * 60) / bpm;
}

interface TempoSegment extends TempoChange {
  seconds: number;
  secondsPerTick: number;
}

interface MeterSegment extends MeterChange {
  bar: number;
  ticksPerBeat: number;
  ticksPerBar: number;
}

interface MusicalTimeOptions {
  ppq?: number;
  tempo?: readonly TempoChange[];
  meter?: readonly MeterChange[];
}

function validateCoordinate(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite and non-negative.`);
  }
}

function validateChanges(changes: readonly { tick: number }[], label: string): void {
  if (changes[0]?.tick !== 0) throw new RangeError(`${label} must start at tick zero.`);
  let previousTick = -1;
  for (const { tick } of changes) {
    validateCoordinate(tick, `${label} tick`);
    if (tick <= previousTick) throw new RangeError(`${label} ticks must be strictly increasing.`);
    previousTick = tick;
  }
}

function segmentAt<K extends string, T extends Record<K, number>>(
  segments: readonly T[],
  key: K,
  coordinate: number,
): T {
  let left = 0;
  let right = segments.length;
  while (left + 1 < right) {
    const middle = Math.floor((left + right) / 2);
    if (segments[middle][key] <= coordinate) left = middle;
    else right = middle;
  }
  return segments[left];
}

/** Clock-independent timing. Tone and offline renderers consume musical positions separately. */
export class MusicalTimeMap {
  readonly ppq: number;
  private readonly tempo: readonly TempoSegment[];
  private readonly meter: readonly MeterSegment[];

  constructor({
    ppq = DEFAULT_PPQ,
    tempo = [{ tick: 0, bpm: 120 }],
    meter = [{ tick: 0, numerator: 4, denominator: 4 }],
  }: MusicalTimeOptions = {}) {
    validatePpq(ppq);
    validateChanges(tempo, "Tempo map");
    validateChanges(meter, "Meter map");
    this.ppq = ppq;

    const tempoSegments: TempoSegment[] = [];
    for (const change of tempo) {
      const secondsPerTick = quarterNotesToSeconds(1 / ppq, change.bpm);
      if (!Number.isFinite(change.bpm) || secondsPerTick <= 0 || !Number.isFinite(secondsPerTick)) {
        throw new RangeError("Tempo must be a finite, positive BPM.");
      }
      const previous = tempoSegments.at(-1);
      const seconds = previous
        ? previous.seconds + (change.tick - previous.tick) * previous.secondsPerTick
        : 0;
      validateCoordinate(seconds, "Tempo change time");
      tempoSegments.push({ ...change, seconds, secondsPerTick });
    }
    this.tempo = tempoSegments;

    const meterSegments: MeterSegment[] = [];
    for (const change of meter) {
      const { numerator, denominator, tick } = change;
      if (!Number.isSafeInteger(numerator) || numerator <= 0 ||
        !Number.isSafeInteger(denominator) || !Number.isInteger(Math.log2(denominator))) {
        throw new RangeError("Meter requires a positive numerator and a power-of-two denominator.");
      }
      const previous = meterSegments.at(-1);
      const barsAfterPrevious = previous ? (tick - previous.tick) / previous.ticksPerBar : 0;
      const bar = (previous?.bar ?? 0) + barsAfterPrevious;
      if (!Number.isSafeInteger(bar)) throw new RangeError("Meter changes must start at a bar boundary.");
      const ticksPerBeat = (4 * ppq) / denominator;
      meterSegments.push({ ...change, bar, ticksPerBeat, ticksPerBar: ticksPerBeat * numerator });
    }
    this.meter = meterSegments;
  }

  secondsAtTick(tick: number): number {
    validateCoordinate(tick, "Tick");
    const segment = segmentAt(this.tempo, "tick", tick);
    return segment.seconds + (tick - segment.tick) * segment.secondsPerTick;
  }

  tickAtSeconds(seconds: number): number {
    validateCoordinate(seconds, "Time");
    const segment = segmentAt(this.tempo, "seconds", seconds);
    return segment.tick + (seconds - segment.seconds) / segment.secondsPerTick;
  }

  bpmAtTick(tick: number): number {
    validateCoordinate(tick, "Tick");
    return segmentAt(this.tempo, "tick", tick).bpm;
  }

  positionAtTick(tick: number): MusicalPosition {
    validateCoordinate(tick, "Tick");
    const segment = segmentAt(this.meter, "tick", tick);
    const elapsed = tick - segment.tick;
    const bars = Math.floor(elapsed / segment.ticksPerBar);
    const elapsedInBar = elapsed - bars * segment.ticksPerBar;
    const beat = Math.floor(elapsedInBar / segment.ticksPerBeat);
    return { bar: segment.bar + bars, beat, tick: elapsedInBar - beat * segment.ticksPerBeat };
  }

  tickAtPosition({ bar, beat, tick }: MusicalPosition): number {
    if (!Number.isSafeInteger(bar) || bar < 0 || !Number.isSafeInteger(beat) || beat < 0) {
      throw new RangeError("Bar and beat must be non-negative integers.");
    }
    validateCoordinate(tick, "Tick within beat");
    const segment = segmentAt(this.meter, "bar", bar);
    if (beat >= segment.numerator || tick >= segment.ticksPerBeat) {
      throw new RangeError("The beat or tick lies outside the meter at this bar.");
    }
    return segment.tick + (bar - segment.bar) * segment.ticksPerBar + beat * segment.ticksPerBeat + tick;
  }
}
