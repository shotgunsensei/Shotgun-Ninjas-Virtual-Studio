export const MIXER_EDIT_FADE_SECONDS = 0.012;

// Firefox can report zero base latency even when graph edits span several blocks.
const UNREPORTED_BUFFER_SECONDS = 2 * MIXER_EDIT_FADE_SECONDS;

export function mixerConnectionMargin(context: BaseAudioContext): number {
  const frames = (context as BaseAudioContext & { renderQuantumSize?: number }).renderQuantumSize ?? 128;
  const block = frames / context.sampleRate;
  return "baseLatency" in context && context.baseLatency === 0 ? Math.max(block, UNREPORTED_BUFFER_SECONDS) : block;
}

/** Publish both gates together even when a large-block render advances during the edit. */
export function mixerEditStart(context: BaseAudioContext): number {
  // Dense Mix can advance two 768-frame blocks while a replacement bus
  // connects. Keep the ordinary 12 ms cap for default and older contexts.
  const frames = (context as BaseAudioContext & { renderQuantumSize?: number }).renderQuantumSize ?? 128;
  const limit = frames > 128
    ? Math.max(MIXER_EDIT_FADE_SECONDS, 2 * frames / context.sampleRate)
    : MIXER_EDIT_FADE_SECONDS;
  if (context.state !== "running" || !("baseLatency" in context)) return context.currentTime;
  const latency = context.baseLatency;
  const lead = latency === 0 ? Math.max(limit, UNREPORTED_BUFFER_SECONDS)
    : typeof latency === "number" ? Math.min(latency, limit) : 0;
  return context.currentTime + lead;
}

export interface MixerFade {
  from: number;
  to: number;
  start: number;
  end: number;
  /** Truncated ramp endpoint to restore if another edit targets this exact start. */
  rampAtStart?: number;
}

export function createMixerFade(value: number): MixerFade {
  return { from: value, to: value, start: 0, end: 0 };
}

export function mixerFadeValue(fade: MixerFade, time: number): number {
  if (time >= fade.end) return fade.to;
  const fraction = Math.max(0, (time - fade.start) / (fade.end - fade.start));
  return fade.from + (fade.to - fade.from) * fraction;
}

export function setMixerFade(
  param: AudioParam, fade: MixerFade, value: number, time: number, duration = MIXER_EDIT_FADE_SECONDS,
): void {
  const from = mixerFadeValue(fade, time);
  if (typeof param.cancelAndHoldAtTime === "function") {
    param.cancelAndHoldAtTime(time);
  } else {
    // Cancelling a future ramp endpoint also removes its slope before the edit.
    // Preserve that part of the ramp, including a reversal exactly at its end.
    param.cancelScheduledValues(time);
    if (time !== fade.start) {
      fade.rampAtStart = time > fade.start && time <= fade.end ? from : undefined;
    }
    if (fade.rampAtStart !== undefined) param.linearRampToValueAtTime(fade.rampAtStart, time);
  }
  fade.from = from;
  fade.to = value;
  fade.start = time;
  fade.end = time + duration;
  param.setValueAtTime(duration > 0 ? from : value, time);
  if (duration > 0) param.linearRampToValueAtTime(value, fade.end);
}

/** Release silent native paths on the audio clock even when UI timers are throttled. */
export function scheduleMixerCleanup(context: BaseAudioContext, time: number, cleanup: () => void): () => void {
  const alarm = context.createConstantSource();
  alarm.onended = () => {
    alarm.onended = null;
    cleanup();
  };
  alarm.start();
  alarm.stop(time);
  return () => {
    alarm.onended = null;
    alarm.stop(context.currentTime);
  };
}
