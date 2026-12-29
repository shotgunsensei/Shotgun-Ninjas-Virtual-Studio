export const MIXER_EDIT_FADE_SECONDS = 0.012;

/** Let a burst of edits settle for at most one fade before a new gate becomes audible. */
export function mixerEditStart(context: BaseAudioContext): number {
  const lead = context.state === "running" && "baseLatency" in context && typeof context.baseLatency === "number"
    ? Math.min(context.baseLatency, MIXER_EDIT_FADE_SECONDS) : 0;
  return context.currentTime + lead;
}

export interface MixerFade {
  from: number;
  to: number;
  start: number;
  end: number;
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
  fade.from = from;
  fade.to = value;
  fade.start = time;
  fade.end = time + duration;
  if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(time);
  else param.cancelScheduledValues(time);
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
