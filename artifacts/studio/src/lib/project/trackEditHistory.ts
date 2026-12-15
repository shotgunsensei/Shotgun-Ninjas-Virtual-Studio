import type { MixerBus, Project, Track } from "../../types";

export type TimelineEdit = Partial<Pick<Project, "sections" | "bars" | "loopEndBeat" | "bpm" | "masterVolume" | "samples">>;

export interface TrackEdit {
  label: string;
  before: readonly Track[];
  after: readonly Track[];
  mixerBuses?: { before: MixerBus[] | undefined; after: MixerBus[] | undefined };
  timeline?: { before: TimelineEdit; after: TimelineEdit };
}

export function sameTrackOrder(left: readonly Track[], right: readonly Track[]): boolean {
  return left.length === right.length && left.every((track, index) => track.id === right[index].id);
}

function fieldsChanged(before: Track, after: Track): (keyof Track)[] {
  return (Object.keys({ ...before, ...after }) as (keyof Track)[]).filter(
    (key) => !Object.is(before[key], after[key]),
  );
}

/** Replay only touched fields, rejecting a command if a later edit changed them. */
export function replayTrackEdit(
  current: Track[],
  expected: readonly Track[],
  target: readonly Track[],
): Track[] | undefined {
  const structural = !sameTrackOrder(expected, target);
  if (structural && !sameTrackOrder(current, expected)) return;

  const byId = new Map(current.map((track) => [track.id, track]));
  const expectedIds = new Set(expected.map(({ id }) => id));
  const targetById = new Map(target.map((track) => [track.id, track]));

  for (const before of expected) {
    const after = targetById.get(before.id);
    const actual = byId.get(before.id);
    if (!after) {
      if (!actual || fieldsChanged(before, actual).length) return;
      byId.delete(before.id);
      continue;
    }
    const fields = fieldsChanged(before, after);
    if (fields.length === 0) continue;
    if (!actual || fields.some((field) => !Object.is(actual[field], before[field]))) return;
    byId.set(before.id, {
      ...actual,
      ...Object.fromEntries(fields.map((field) => [field, after[field]])),
    });
  }

  if (!structural) return current.map((track) => byId.get(track.id)!);
  return target.map((track) => expectedIds.has(track.id) ? byId.get(track.id)! : track);
}
