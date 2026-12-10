/** The largest amount a mapped note may precede its transport callback. */
export const MAX_MAPPED_ARRANGEMENT_ADVANCE_SEC = 0.05;

export function getMappedArrangementHitPattern(stepSec: number, retrigger: number | undefined) {
  const count = Math.max(1, Math.min(8, retrigger ?? 1));
  const spacing = Math.max(0, stepSec) / count;
  // Preserve the spacing and loop bound of existing fractional project values.
  return {
    count: Math.ceil(count),
    spacing,
    durationSec: count === 1 ? Math.max(0.05, stepSec) : Math.max(0.04, spacing * 0.9),
  };
}

export function mappedArrangementHitVelocity(count: number, velocity: number, hitIndex: number): number {
  return count === 1 ? velocity : Math.max(0.1, velocity * (1 - hitIndex * 0.1));
}

export function expandMappedArrangementHits(stepSec: number, retrigger: number | undefined, velocity: number) {
  const { count, spacing, durationSec } = getMappedArrangementHitPattern(stepSec, retrigger);
  return Array.from({ length: count }, (_, hitIndex) => ({
    hitIndex,
    offsetSec: spacing * hitIndex,
    durationSec,
    velocity: mappedArrangementHitVelocity(count, velocity, hitIndex),
  }));
}

export interface MappedArrangementOrder {
  time: number;
  end: boolean;
  clipIndex: number;
  noteIndex: number;
  hitIndex: number;
}

export function compareMappedArrangementEvents(left: MappedArrangementOrder, right: MappedArrangementOrder): number {
  // Sub-nanosecond accumulation can make nominally identical timestamps
  // differ. Give those events the same ordering time in both render paths.
  return compareMappedArrangementTimes(left.time, right.time)
    || Number(right.end) - Number(left.end)
    || left.clipIndex - right.clipIndex
    || left.noteIndex - right.noteIndex
    || left.hitIndex - right.hitIndex;
}

export function compareMappedArrangementTimes(left: number, right: number): number {
  return Math.round(left * 1e9) - Math.round(right * 1e9);
}
