import type { MasteringAnalysis } from "./masteringAnalysis";
import { createMixerFade, setMixerFade } from "./mixerTransitions";

export type AuditionSource = "mix" | "reference";

export function masteringComparisonGains(mix: MasteringAnalysis, reference: MasteringAnalysis) {
  if (mix.integratedLufs == null || mix.truePeakDbtp == null || reference.integratedLufs == null || reference.truePeakDbtp == null) return null;
  const target = Math.min(mix.integratedLufs, reference.integratedLufs);
  // A mono sample copied to both output channels would add 3 LU if we left
  // each copy at full gain. Preserve the measured mono programme energy.
  const monoPad = 10 * Math.log10(2);
  const mixGain = target - mix.integratedLufs - (mix.channelCount === 1 ? monoPad : 0);
  const referenceGain = target - reference.integratedLufs - (reference.channelCount === 1 ? monoPad : 0);
  const safety = Math.min(0, -3 - Math.max(mix.truePeakDbtp + mixGain, reference.truePeakDbtp + referenceGain));
  return { mix: mixGain + safety, reference: referenceGain + safety };
}

export function masteringExcerpt(source: AudioBuffer, firstFrame: number): AudioBuffer {
  const length = Math.min(source.length - firstFrame, Math.floor(source.sampleRate * 12), 12 * 96_000);
  const buffer = new AudioBuffer({ sampleRate: source.sampleRate, numberOfChannels: source.numberOfChannels, length });
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    buffer.getChannelData(channel).set(source.getChannelData(channel).subarray(firstFrame, firstFrame + length));
  }
  return buffer;
}

/** Routes mastered excerpts to the shared context's output without applying the master chain twice. */
export function startMasteringAudition(
  context: AudioContext,
  excerpts: Record<AuditionSource, AudioBuffer>,
  adjustment: Record<AuditionSource, number>,
  initial: AuditionSource,
  onEnd: () => void,
) {
  if (context.state !== "running") throw new Error("The shared audio output is unavailable.");
  const names = ["mix", "reference"] as const;
  const duration = Math.min(excerpts.mix.duration, excerpts.reference.duration);
  const fade = Math.min(0.015, duration / 2);
  const when = context.currentTime + 0.015;
  const endpoint = when + duration;
  const envelope = context.createGain();
  const paths = names.map((name) => {
    const source = context.createBufferSource();
    source.buffer = excerpts[name];
    const gain = context.createGain();
    gain.channelCount = 2;
    gain.channelCountMode = "explicit";
    const amplitude = 10 ** (adjustment[name] / 20);
    gain.gain.value = name === initial ? amplitude : 0;
    source.connect(gain).connect(envelope);
    return { name, source, gain, amplitude, fade: createMixerFade(gain.gain.value) };
  });
  envelope.connect(context.destination);
  envelope.gain.setValueAtTime(0, when);
  envelope.gain.linearRampToValueAtTime(1, when + fade);
  envelope.gain.setValueAtTime(1, endpoint - fade);
  envelope.gain.linearRampToValueAtTime(0, endpoint);

  let closed = false;
  let stopping = false;
  function cleanup() {
    if (closed) return;
    closed = true;
    for (const { source, gain } of paths) {
      source.onended = null;
      source.disconnect();
      gain.disconnect();
    }
    envelope.disconnect();
    onEnd();
  }
  paths[0].source.onended = cleanup;
  for (const { source } of paths) source.start(when, 0, duration);

  return {
    select(name: AuditionSource) {
      const start = Math.max(when, context.currentTime);
      for (const path of paths) {
        setMixerFade(path.gain.gain, path.fade, path.name === name ? path.amplitude : 0, start);
      }
    },
    stop() {
      if (closed || stopping) return;
      stopping = true;
      const now = context.currentTime;
      const held = Math.max(0, Math.min(1, (now - when) / fade, (endpoint - now) / fade));
      if (typeof envelope.gain.cancelAndHoldAtTime === "function") envelope.gain.cancelAndHoldAtTime(now);
      else envelope.gain.cancelScheduledValues(now);
      envelope.gain.setValueAtTime(held, now);
      envelope.gain.linearRampToValueAtTime(0, now + 0.015);
      for (const { source } of paths) source.stop(now + 0.015);
      if (context.state !== "running") cleanup();
    },
  };
}
