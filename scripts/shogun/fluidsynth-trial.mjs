// Optional lab only. No installer, browser bundle, audio device, project input or remote IO.
// Use Node 24 with the reviewed js-synthesizer package directory supplied explicitly.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { makeBank } from "../../artifacts/studio/tests/helpers/soundFontFixture.ts";

const require = createRequire(import.meta.url);
const dir = resolve(process.argv[2]);
assert.equal(require(join(dir, "package.json")).version, "1.13.0");
const binary = join(dir, "externals", "libfluidsynth-2.4.6.js");
assert.equal(
  createHash("sha256").update(readFileSync(binary)).digest("hex"),
  "42ece3b53ef3289a3b30e0e1ebb4951e9da9987ae6ca975c57a0aabc91237f66",
);
const js = require(dir);
js.Synthesizer.initializeWithFluidSynthModule(require(binary));
await js.waitForReady();
const rate = 48000;
const bank = makeBank({
  samples: [
    {
      name: "A4",
      pcm: Array.from({ length: rate }, (_, i) =>
        Math.round(16000 * Math.sin((2 * Math.PI * 440 * i) / rate)),
      ),
      root: 69,
      rate,
    },
  ],
  instruments: [{ name: "Test", zones: [{ generators: [[53, 0]] }] }],
  presets: [
    { name: "Sine", bank: 0, program: 0, zones: [{ generators: [[41, 0]] }] },
  ],
});
// FluidSynth requires an even INAM chunk. Include the existing pad in its size.
const info = Buffer.from(bank);
const inam = info.indexOf("INAM") + 4;
assert.equal(info.readUInt32LE(inam), 5);
info.writeUInt32LE(6, inam);
async function run(velocity) {
  const synth = new js.Synthesizer();
  synth.init(rate, { polyphony: 16, reverbActive: false, chorusActive: false });
  try {
    const id = await synth.loadSFont(bank.slice(0));
    synth.midiProgramSelect(0, id, 0, 0);
    const out = new Float32Array(rate);
    const channels = [new Float32Array(128), new Float32Array(128)];
    const started = performance.now();
    for (let frame = 0; frame < rate; frame += 128) {
      if (frame === 1280) synth.midiNoteOn(0, 69, velocity);
      if (frame === 25600) synth.midiNoteOff(0, 69);
      synth.render(channels);
      out.set(channels[0], frame);
    }
    const ms = performance.now() - started;
    const onset = out.findIndex((x) => Math.abs(x) > 0.00001);
    const rms = Math.sqrt(out.reduce((s, x) => s + x * x, 0) / rate);
    const frequency =
      (out
        .slice(3000, 23000)
        .reduce((n, x, i) => n + Number(x >= 0 && out[i + 2999] < 0), 0) *
        rate) /
      20000;
    assert.ok(
      onset >= 1280 &&
        onset < 1600 &&
        rms > 0.0001 &&
        Math.abs(frequency - 440) < 4,
    );
    assert.ok(out.slice(-1024).every((x) => Math.abs(x) < 0.00001));
    return {
      velocity,
      onset,
      rms,
      frequency,
      ms,
      hash: createHash("sha256").update(out).digest("hex"),
    };
  } finally {
    synth.close();
  }
}
const soft = await run(48),
  hard = await run(110),
  repeat = await run(110);
assert.ok(hard.rms > soft.rms);
assert.equal(repeat.hash, hard.hash);
console.log(JSON.stringify({ soft, hard, repeat }, null, 2));
