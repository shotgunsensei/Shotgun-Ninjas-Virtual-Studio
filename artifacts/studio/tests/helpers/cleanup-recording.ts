/** Deterministic, synthetic test audio. The first 400 ms contain only a
 * steady fan-like bed. An 800 ms harmonic note carries a high-band burst. */
export function cleanupFixture(rate: number) {
  let seed = 54691;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };
  const n = Math.round(rate * 1.5);
  const clean = new Float32Array(n), noisy = new Float32Array(n);
  const envelope = (t: number, start: number, end: number) => Math.max(0, Math.min(1, (t - start) * 100, (end - t) * 100));
  for (let i = 0; i < n; i++) {
    const t = i / rate, phase = 2 * Math.PI * t;
    const body = .096 * Math.sin(200 * phase) + .032 * Math.sin(400 * phase) + .02 * Math.sin(600 * phase);
    const burst = .075 * Math.sin(6500 * phase) + .046 * Math.cos(5700 * phase) + .05 * Math.sin(7350 * phase);
    clean[i] = body * envelope(t, .45, 1.25) + burst * envelope(t, .72, .96);
    noisy[i] = clean[i] + .008 * random() + .006 * Math.sin(120 * phase);
  }
  return { clean, noisy };
}
