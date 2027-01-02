import type { Track } from "../../types";

// A frozen print keeps its original program for thawing without a live worker.
export function usesDirectInstrument(
  track: Pick<Track, "sampleInstrument" | "frozenMidi" | "noteClips">,
) {
  return Boolean(
    track.sampleInstrument?.definition?.direct &&
    (!track.frozenMidi || track.noteClips.length),
  );
}

// A WebKit MessagePort round trip can span several output callbacks even
// with a small reported baseLatency. Reserve that time for both the stream
// and Tone's scheduling horizon. Other hosts keep the shorter measured path.
export const directMargins = { minimum: 0.01, unavailable: 0.02, apple: 0.064 };

export function directDeviceLatency(context: BaseAudioContext) {
  const floor = globalThis.navigator?.vendor?.startsWith("Apple")
    ? directMargins.apple
    : directMargins.minimum;
  return Math.max(
    floor,
    (context as AudioContext).baseLatency || directMargins.unavailable,
  );
}
