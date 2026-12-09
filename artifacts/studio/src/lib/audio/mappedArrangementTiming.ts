/** The largest amount a mapped note may precede its transport callback. */
export const MAX_MAPPED_ARRANGEMENT_ADVANCE_SEC = 0.05;

export function expandMappedArrangementHits(stepSec: number, retrigger: number | undefined, velocity: number) {
  const count = Math.max(1, Math.min(8, retrigger ?? 1));
  const spacing = Math.max(0, stepSec) / count;
  // Preserve the spacing and loop bound of existing fractional project values.
  return Array.from({ length: Math.ceil(count) }, (_, hitIndex) => ({
    hitIndex,
    offsetSec: spacing * hitIndex,
    durationSec: count === 1 ? Math.max(0.05, stepSec) : Math.max(0.04, spacing * 0.9),
    velocity: count === 1 ? velocity : Math.max(0.1, velocity * (1 - hitIndex * 0.1)),
  }));
}

export interface MappedArrangementOrder {
  time: number;
  end: boolean;
  clipId: string;
  noteIndex: number;
  hitIndex: number;
}

export function compareMappedArrangementEvents(left: MappedArrangementOrder, right: MappedArrangementOrder): number {
  // Sub-nanosecond accumulation can make nominally identical timestamps
  // differ. Give those events the same ordering time in both render paths.
  return Math.round(left.time * 1e9) - Math.round(right.time * 1e9)
    || Number(right.end) - Number(left.end)
    || (left.clipId < right.clipId ? -1 : left.clipId > right.clipId ? 1 : 0)
    || left.noteIndex - right.noteIndex
    || left.hitIndex - right.hitIndex;
}
