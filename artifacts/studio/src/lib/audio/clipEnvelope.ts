import type { AudioClip } from "../../types";

export interface ClipEnvelope {
  gainDb: number;
  inSec: number;
  outSec: number;
  /** Start within an original envelope, when splitting a region. */
  skipSec: number;
  spanSec: number;
}
const finite = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

export function clipEnvelope(
  clip: Pick<AudioClip, "durationSec" | "envelope">,
): ClipEnvelope {
  const raw = clip.envelope;
  const length = Math.max(0, finite(clip.durationSec));
  const spanSec = Math.max(length, finite(raw?.spanSec));
  const skipSec = Math.min(spanSec - length, Math.max(0, finite(raw?.skipSec)));
  const inSec = Math.min(spanSec, Math.max(0, finite(raw?.inSec)));
  return {
    gainDb: Math.max(-60, Math.min(18, finite(raw?.gainDb))),
    inSec,
    outSec: Math.min(spanSec - inSec, Math.max(0, finite(raw?.outSec))),
    skipSec,
    spanSec,
  };
}

export function amplitude(env: ClipEnvelope, elapsed: number) {
  const t = env.skipSec + elapsed;
  const multiplier = 10 ** (env.gainDb / 20);
  return (
    multiplier *
    Math.max(
      0,
      Math.min(
        1,
        env.inSec ? t / env.inSec : 1,
        env.outSec ? (env.spanSec - t) / env.outSec : 1,
      ),
    )
  );
}

// Shared sample-accurate piecewise-linear automation. A partial render starts
// at the envelope value of its source position, including a seek inside a fade.
export function connectClip(
  source: AudioBufferSourceNode,
  destination: AudioNode,
  env: ClipEnvelope | undefined,
  time: number,
  elapsed: number,
  length: number,
) {
  if (!env || (!env.inSec && !env.outSec && !env.gainDb)) {
    source.connect(destination);
    return;
  }
  const stage = destination.context.createGain();
  const gain = stage.gain;
  gain.setValueAtTime(amplitude(env, elapsed), time);
  const end = elapsed + length;
  for (const boundary of [env.inSec, env.spanSec - env.outSec]) {
    const point = boundary - env.skipSec;
    if (point > elapsed && point < end)
      gain.linearRampToValueAtTime(
        amplitude(env, point),
        time + point - elapsed,
      );
  }
  gain.linearRampToValueAtTime(amplitude(env, end), time + length);
  source.connect(stage);
  stage.connect(destination);
  return stage;
}
