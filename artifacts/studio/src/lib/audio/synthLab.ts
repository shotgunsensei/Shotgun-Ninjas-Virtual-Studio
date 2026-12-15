import type { Engine, Recipe } from "./synthRecipe";

export const voices: Record<Engine, [string, string, string, number, number, number, number]> = {
  Subtractive: ["Hollow brass", "Filter cutoff", "Pulse width", .46, .41, .09, .5],
  Wavetable: ["Prism choir", "Table position", "Upper partials", .5, .25, .41, .24],
  FM: ["Arcade mallet", "Modulation index", "Operator ratio", .43, .24, 0, .8],
  Granular: ["Firefly", "Grain size", "Pitch scatter", .6, .48, .23, .34],
  "Plucked string": ["Copper wire", "Brightness", "Feedback", .73, .68, 0, .21],
};
export function preset(engine: Engine): Recipe {
  const [,,,color, shape, attack, decay] = voices[engine];
  return { engine, color, shape, attack, decay, rate: .16, depth: .13, target: "color" };
}

const tau = Math.PI * 2;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const rate = 44100;
const tables = [0, 1, 2].map(t => Float32Array.from({ length: 2048 }, (_, i) => {
  const p = tau * i / 2048;
  return t === 0 ? Math.sin(p) : t === 1 ? .68 * Math.sin(p) + .32 * Math.sin(3*p)
    : .52 * Math.sin(p) + .23 * Math.sin(2*p) + .15 * Math.sin(5*p) + .1 * Math.sin(8*p);
}));

// Render a finite multisample, outside the live scheduling path. All excitation
// signals are original. The same project media is used by live and offline voices.
export function renderVoice(r: Recipe, midi: number) {
  const freq = 440 * 2 ** ((midi - 69) / 12);
  const size = Math.floor(rate * 2.4);
  const out = new Float32Array(size);
  let seed = midi + 71237;
  const noise = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) / 2147483648);
  const delay = Float32Array.from({ length: Math.round(rate / freq - .5) }, noise);
  let pole = 0, pole2 = 0, last = 0;
  let nextGrain = 0;
  const grains: { start: number; length: number; f: number; phase: number }[] = [];
  for (let i = 0; i < size; ++i) {
    const t = i / rate, phase = (t * freq) % 1;
    const mod = r.depth * Math.sin(tau * (.15 + r.rate * 9) * t);
    const a = clamp(r.color + (r.target === "color" ? mod : 0));
    const b = clamp(r.shape + (r.target === "shape" ? mod : 0));
    let v = 0;
    switch (r.engine) {
      case "Subtractive": {
        const k = 1 - Math.exp(-tau * (100 + a*a*9500) / rate);
        const width = .1 + .8*b;
        const raw = (phase < width ? 1 : 0) - width + .28*(phase*2-1);
        pole += k * (raw - pole);
        pole2 += k * (pole - pole2);
        v = pole2;
        break;
      }
      case "Wavetable": {
        const index = Math.floor(phase*2048), table = a < .5 ? 0 : 1;
        const from = tables[table][index], to = tables[table+1][index];
        v = (from + (to-from)*(2*a-table)) * (1-.42*b) + .42*b*tables[2][2*index % 2048];
        break;
      }
      case "FM": {
        const ratio = .5 + b * 6;
        v = Math.sin(tau*phase + 6*a*Math.exp(-2*t)*Math.sin(tau*freq*ratio*t));
        break;
      }
      case "Granular": {
        if (i >= nextGrain) {
          const length = Math.round(rate * (.03 + .18*a));
          grains.push({ start: i, length, f: freq * 2 ** (noise()*b/15), phase: noise() });
          nextGrain += Math.ceil(length/3);
        }
        for (let j = grains.length-1; j >= 0; j--) {
          const g = grains[j], offset = i-g.start;
          if (offset >= g.length) { grains.splice(j, 1); continue; }
          const p = tau*(g.phase + offset*g.f/rate);
          v += (.72*Math.sin(p)+.28*Math.sin(2*p))*(1-Math.cos(tau*offset/g.length)) / 3;
        }
        break;
      }
      case "Plucked string": {
        const pos = i % delay.length, current = delay[pos];
        const mix = (current + last) * .5;
        pole += (.15 + .85*a) * (mix-pole);
        delay[pos] = pole * (.962 + .037*b);
        last = current;
        v = current;
        break;
      }
    }
    const envelope = Math.min(1, t/(.002+r.attack*.5),(size-i)/1200) * Math.exp(-t*(.25+3*r.decay));
    out[i] = .6*v*envelope*(r.target === "level" ? (1+mod)/(1+r.depth) : 1);
  }
  return out;
}

export const roots = [36, 43, 50, 57, 64, 71, 78, 85];
export function mapping() {
  return roots.map((key, index) =>
    `<region> sample=voice-${key}.wav lokey=${index ? key-3 : 0} hikey=${index === roots.length-1 ? 127 : key+3} pitch_keycenter=${key} ampeg_release=0.2`
  ).join("\n");
}
