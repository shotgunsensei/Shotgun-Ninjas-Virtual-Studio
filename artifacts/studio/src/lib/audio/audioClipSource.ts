/** Reverse decoded timeline media in playback order, leaving a shared forward source intact when required. */
export function reverseAudioClipSource(
  context: Pick<BaseAudioContext, "createBuffer">,
  source: AudioBuffer,
  preserveForward: boolean,
): AudioBuffer {
  const reversed = preserveForward
    ? context.createBuffer(source.numberOfChannels, source.length, source.sampleRate)
    : source;
  for (let channel = 0; channel < source.numberOfChannels; channel++) {
    const samples = reversed.getChannelData(channel);
    if (preserveForward) samples.set(source.getChannelData(channel));
    samples.reverse();
  }
  return reversed;
}
