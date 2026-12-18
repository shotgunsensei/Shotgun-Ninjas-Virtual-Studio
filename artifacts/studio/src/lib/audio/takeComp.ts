import type { AudioClip } from "../../types";

export interface TakeRange {
  startBeat: number;
  endBeat: number;
}

/** Keep the region in playback order. Both envelope skip and source offset
 * advance on a left trim, including when the underlying file is reversed.
 */
export function sliceTake(
  clip: AudioClip,
  { startBeat, endBeat }: TakeRange,
  bpm: number,
  id: string,
): AudioClip | null {
  const skip = ((startBeat - clip.start) * 60) / bpm;
  const durationSec = ((endBeat - startBeat) * 60) / bpm;
  if (
    !Number.isFinite(skip) ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0 ||
    skip < -1e-7 ||
    durationSec + skip > clip.durationSec + 1e-7
  )
    return null;
  return {
    ...clip,
    id,
    start: startBeat,
    durationSec,
    offsetSec: (clip.offsetSec ?? 0) + Math.max(skip, 0),
    sourceDurationSec:
      clip.sourceDurationSec ?? (clip.offsetSec ?? 0) + clip.durationSec,
    envelope: clip.envelope && {
      ...clip.envelope,
      skipSec: clip.envelope.skipSec + Math.max(0, skip),
    },
  };
}

/** Split existing regions around the new take. Archive entire displaced
 * clips so the original edit remains recoverable outside the undo window.
 */
export function compTake(
  current: AudioClip[],
  replacement: AudioClip,
  bpm: number,
  newId: () => string,
) {
  const audible: AudioClip[] = [];
  const displaced: AudioClip[] = [];
  const start = replacement.start;
  const end = start + (replacement.durationSec * bpm) / 60;
  const tolerance = bpm / (60 * 192_000); // Ignore floating point round-off at shared edges.
  for (const clip of current) {
    const tail = clip.start + (clip.durationSec * bpm) / 60;
    if (tail <= start + tolerance || clip.start >= end - tolerance) {
      audible.push(clip);
      continue;
    }
    displaced.push({ ...clip, id: newId() });
    if (clip.start < start - tolerance) {
      const left = sliceTake(
        clip,
        { startBeat: clip.start, endBeat: start },
        bpm,
        clip.id,
      );
      if (left) audible.push(left);
    }
    if (tail > end + tolerance) {
      const right = sliceTake(
        clip,
        { startBeat: end, endBeat: tail },
        bpm,
        newId(),
      );
      if (right) audible.push(right);
    }
  }
  audible.push(replacement);
  return { audible, displaced };
}
