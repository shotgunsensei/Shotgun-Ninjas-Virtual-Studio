/** Original synthetic voice-like harmonics, two short pauses, no microphone. */
export function pitchFixture(rate: number) {
  return Float32Array.from({ length: rate * 2 }, (_, i) => {
    const t = i / rate;
    const freq = t < .6 ? 220 : t >= .7 && t < 1.3 ? 261.625565 : t >= 1.4 ? 196 : 0;
    if (!freq) return 0;
    const pos = t - (t < .6 ? 0 : t < 1.3 ? .7 : 1.4);
    const fade = Math.min(1, pos * 80, (.6 - pos) * 80);
    const phase = 2 * Math.PI * freq * pos + .25 * Math.sin(10 * Math.PI * pos);
    return fade * (.26 * Math.sin(phase) + .07 * Math.sin(phase * 2) + .045 * Math.sin(phase * 3));
  });
}

/** Independent linear-interpolated positive zero crossings. */
export function measurePitches(data: Float32Array, rate: number) {
  return [.2, .9, 1.6].map(start => {
    const hits: number[] = [];
    for (let i = Math.round(start * rate); i < Math.round((start + .2) * rate); i++) {
      if (data[i] <= 0 && data[i + 1] > 0) hits.push(i - data[i] / (data[i + 1] - data[i]));
    }
    if (hits.length < 2) throw new Error("No measurable signal");
    return (hits.length - 1) * rate / (hits.at(-1)! - hits[0]);
  });
}
