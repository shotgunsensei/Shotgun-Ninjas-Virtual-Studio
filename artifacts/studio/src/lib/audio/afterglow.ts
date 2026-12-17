import type { Study } from "./synthRecipe";

// The standalone editor snaps its stored cutoff to its 25 Hz slider grid.
export const studies = [
  { name: "Glass corridor", values: [0,1,.61,2,5,4100,.52,12,1,3.6,.33,.021,.47,.32,2.7,1.1] },
  { name: "Gravity bass", values: [1,2,.28,1,0,775,.47,-12,2,4.4,.14,.009,.19,.64,2.1,.28] },
  { name: "Lantern strings", values: [2,1,.41,3,9,1800,.35,0,0,.37,.28,.48,.7,.71,4.3,.9] },
  { name: "Late train", values: [2,0,.42,3,13,2400,.24,0,3,5.9,.18,.17,.83,.62,5.6,1.2] },
];

// Same finite oscillator, filter and envelope as scripts/afterglow/Afterglow.html.
export function renderStudy(study: Study, m: number): ArrayBuffer {
  const [a,b,mix,uni,detune,cut,q,glide,to,rate,depth,attack,decay,sustain,hold,release] = study.values;
  const p = { a,b,mix,uni,detune,cut,q,glide,to,rate,depth,attack,decay,sustain,hold,release };
  const sr = 44100,
    tau = 2 * Math.PI,
    N = Math.round((p.attack + p.decay + p.hold + p.release) * sr),
    buf = new ArrayBuffer(44 + N * 2),
    v = new DataView(buf);
  function txt(i: number, s: string) {
    for (const c of s) v.setUint8(i++, c.charCodeAt(0));
  }
  txt(0, "RIFF");
  v.setUint32(4, 36 + N * 2, true);
  txt(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  txt(36, "data");
  v.setUint32(40, N * 2, true);
  const phase = new Float64Array(8),
    freq = 440 * 2 ** ((m - 69) / 12),
    drift = Array.from(
      { length: p.uni },
      (_, i) => 2 ** (((i - (p.uni - 1) * 0.5) * p.detune) / 1200),
    );
  function osc(kind: number, k: number, d: number) {
    const x = phase[k];
    phase[k] = (x + d) % 1;
    if (kind === 0) return Math.sin(x * tau);
    if (kind === 1) return 1 - 4 * Math.abs(x - 0.5);
    let y = 2 * x - 1;
    if (x < d) y -= ((2 - x / d) * x) / d - 1;
    else if (x > 1 - d) y -= ((x - 1) / d + 1) ** 2;
    return y;
  }
  let low = 0,
    band = 0;
  for (let n = 0; n < N; n++) {
    const t = n / sr,
      mod = p.depth * Math.sin(tau * t * p.rate),
      b = Math.max(0, Math.min(1, p.mix + (p.to === 1 ? mod * 0.5 : 0)));
    const f =
      (freq / sr) *
      2 **
        ((p.glide * Math.exp(-t / 0.068) + (p.to === 2 ? mod * 0.6 : 0)) /
          12);
    let y = 0;
    for (let j = 0; j < p.uni; j++)
      y +=
        ((1 - b) * osc(p.a, j, f * drift[j]) +
          b * osc(p.b, j + 4, f * drift[j] * 1.003)) /
        p.uni;
    const g = Math.tan(
        (Math.PI *
          Math.min(14000, p.cut * (p.to === 0 ? 2 ** (2 * mod) : 1))) /
          sr,
      ),
      r = 2 - 1.81 * p.q;
    const hp = (y - (r + g) * band - low) / (1 + r * g + g * g),
      bp = g * hp + band,
      lp = g * bp + low;
    band = 2 * bp - band;
    low = 2 * lp - low;
    const e =
      t < p.attack
        ? t / p.attack
        : t < p.attack + p.decay
          ? 1 - ((1 - p.sustain) * (t - p.attack)) / p.decay
          : p.sustain * Math.min(1, (N - 1 - n) / sr / p.release);
    v.setInt16(
      44 + n * 2,
      Math.round(
        20480 *
          Math.tanh(lp) *
          e *
          (p.to === 3 ? (1 + mod) / (1 + p.depth) : 1),
      ),
      true,
    );
  }
  return buf;
}
