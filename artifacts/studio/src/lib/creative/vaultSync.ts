import * as Tone from "tone";

/** Join the running project's beat grid after download and decode. The master
 * transport owns timing. No preview scheduler, tempo writes or speed change. */
export function startGridPreview(
  voice: Tone.Player,
  beats: number,
  bpm: number,
  signal: AbortSignal,
  finish: () => void,
): boolean {
  const transport = Tone.getTransport();
  const length = (beats * 60) / bpm;
  if (
    signal.aborted ||
    transport.state !== "started" ||
    !(length > 0) ||
    Math.abs(transport.bpm.value - bpm) > 0.001 ||
    Math.abs(voice.buffer.duration - length) > 0.001
  )
    return false;
  const start = Tone.immediate() + 0.025;
  const offset = (at: number) => {
    const seconds =
      (((transport.getTicksAtTime(at) / transport.PPQ) % beats) * 60) / bpm;
    return Math.max(0, seconds >= voice.buffer.duration ? 0 : seconds);
  };
  let origin = start - offset(start);
  function wrap(at: number) {
    if (at < start || signal.aborted) return;
    const target = offset(at);
    const distance = Math.abs(((at - origin) % voice.buffer.duration) - target);
    // Most loops meet at their original phase. Avoid an unnecessary new source.
    if (Math.min(distance, Math.abs(voice.buffer.duration - distance)) < 0.0005)
      return;
    origin = at - target;
    voice.seek(target, at);
  }
  function unbind() {
    transport.off("loopStart", wrap);
    transport.off("pause", end);
    transport.off("stop", end);
    signal.removeEventListener("abort", unbind);
  }
  function end() {
    unbind();
    if (!signal.aborted) finish();
  }
  // A seek ends the previous buffer source. It doesn't end this audition.
  voice.onstop = () => {};
  voice.start(start, start - origin);
  transport.on("loopStart", wrap);
  transport.on("pause", end);
  transport.on("stop", end);
  signal.addEventListener("abort", unbind, { once: true });
  return true;
}
