// Linked-channel waveform similarity overlap-add. Input and output positions
// are absolute frame counts, so local alignment corrections cannot accumulate.
export function timeStretch(
  input: Float32Array[],
  rate: number,
  length: number,
): Float32Array[] {
  const frames = input[0]?.length ?? 0;
  if (
    !Number.isInteger(rate) ||
    rate < 8000 ||
    rate > 96000 ||
    input.length < 1 ||
    input.length > 2 ||
    input.some((c) => c.length !== frames) ||
    frames < rate * 0.1 ||
    !Number.isSafeInteger(length) ||
    length < frames / 2 ||
    length > frames * 2 ||
    Math.max(frames, length) * input.length > 6_000_000
  )
    throw new Error(
      "Use 0.1 seconds or more, 50–200% length and up to 6 million channel samples per take.",
    );
  if (length === frames) return input.map((c) => c.slice());
  // Narrow, isolated percussion can fall entirely between analysis grains.
  // Move these attacks on their own grid, then align the remaining bed.
  const attacks = isolatedAttacks(input, rate);
  const source = input;
  if (attacks.length) {
    input = source.map((channel) => channel.slice());
    for (const attack of attacks)
      for (let c = 0; c < input.length; c++) {
        for (let i = attack.start; i < attack.end; i++)
          input[c][i] *= 1 - attack.gain(i);
      }
  }
  const hop = Math.round(rate * 0.022);
  const search = Math.round(rate * 0.012);
  const step = Math.max(1, Math.floor(rate / 10000));
  const window = Float32Array.from(
    { length: hop },
    (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / (hop - 1)),
  );
  const out = input.map((c) => {
    const dst = new Float32Array(length);
    dst.set(c.subarray(0, 2 * hop));
    return dst;
  });

  for (let at = hop; at + hop < length; at += hop) {
    const count = Math.min(2 * hop, length - at);
    const target = Math.round((at * frames) / length);
    const hi = Math.min(frames - count, target + search);
    const lo = Math.min(hi, Math.max(0, target - search));
    let best = Math.max(lo, Math.min(hi, target));
    let score = -Infinity;
    // Sum correlations, not channels. Identical and inverted stereo pairs
    // should follow the same alignment, including on side-only signals.
    function compare(pos: number) {
      let xy = 0,
        xx = 0,
        yy = 0;
      for (let c = 0; c < input.length; c++) {
        const x = out[c],
          y = input[c];
        for (let i = 0; i < hop; i += step) {
          const a = x[at + i],
            b = y[pos + i];
          xy += a * b;
          xx += a * a;
          yy += b * b;
        }
      }
      const distance = (pos - target) / search;
      const value = (2 * xy) / (xx + yy + 1e-10) - 0.015 * distance * distance;
      if (value > score) {
        score = value;
        best = pos;
      }
    }
    compare(best);
    for (let pos = lo; pos <= hi; pos += step) compare(pos);
    const peak = best;
    for (
      let pos = Math.max(lo, peak - step + 1);
      pos <= Math.min(hi, peak + step - 1);
      pos++
    )
      compare(pos);
    for (let c = 0; c < input.length; c++) {
      const dst = out[c],
        src = input[c];
      for (let i = 0; i < hop; i++)
        dst[at + i] += (src[best + i] - dst[at + i]) * window[i];
      dst.set(src.subarray(best + hop, best + count), at + hop);
    }
  }
  for (let c = 0; c < out.length; c++) {
    // Keep the original last 2 ms at loop boundaries while avoiding a hard splice.
    const tail = Math.round(rate * 0.006);
    for (let i = 0; i < tail; i++) {
      const a = length - 1 - i,
        b = frames - 1 - i;
      const mix = Math.min(1, (tail - i) / (tail * 0.67));
      out[c][a] += (input[c][b] - out[c][a]) * mix;
    }
    for (const attack of attacks) {
      const shift = Math.round((attack.at * length) / frames) - attack.at;
      for (let i = attack.start; i < attack.end; i++) {
        const dst = i + shift;
        if (dst >= 0 && dst < length)
          out[c][dst] += (source[c][i] - out[c][dst]) * attack.gain(i);
      }
    }
  }
  return out;
}

function isolatedAttacks(channels: Float32Array[], rate: number) {
  const n = Math.round(rate * 0.001);
  const frames = channels[0].length;
  const peaks = new Float32Array(Math.ceil(frames / n));
  for (let index = 0; index < peaks.length; index++) {
    let peak = 0;
    for (const ch of channels)
      for (let i = index * n; i < Math.min(frames, (index + 1) * n); i++)
        peak = Math.max(peak, Math.abs(ch[i]));
    peaks[index] = peak;
  }
  const hits = [];
  for (let index = 0; index < peaks.length - 24; index++) {
    const level = peaks[index];
    if (level < 0.02) continue;
    let noise = 0;
    for (let k = 1; k <= 12; k++)
      noise = Math.max(noise, peaks[index - k] ?? 0, peaks[index + 12 + k]);
    if (noise > level * 0.1) continue;
    const at = index * n,
      start = Math.max(0, at - n),
      end = at + 16 * n;
    hits.push({
      at,
      start,
      end,
      gain: (i: number) => Math.min(1, (i - at + n) / n, (end - i) / (4 * n)),
    });
    index += 32;
  }
  return hits;
}
