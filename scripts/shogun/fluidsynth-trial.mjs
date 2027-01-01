// Optional lab only. No installer, browser bundle, audio device, project input or remote IO.
// Use Node 24 with the reviewed js-synthesizer package directory supplied explicitly.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { bank, rate } from "./soundfont-fixture.mjs";
import { instrumentTimeline } from "../../artifacts/studio/src/lib/audio/instrumentEvents.ts";

const require = createRequire(import.meta.url);
const dir = resolve(process.argv[2]);
assert.equal(require(join(dir, "package.json")).version, "1.13.0");
const binary = join(dir, "externals", "libfluidsynth-2.4.6.js");
assert.equal(
  createHash("sha256").update(readFileSync(binary)).digest("hex"),
  "42ece3b53ef3289a3b30e0e1ebb4951e9da9987ae6ca975c57a0aabc91237f66",
);
// A sibling package.json can shadow a directory called "package".
const wrapper = join(dir, "dist", "js-synthesizer.min.js");
assert.equal(
  createHash("sha256").update(readFileSync(wrapper)).digest("hex"),
  "ea3932ef941246960064817bced92ab80a17d9c9e8404cc59fee6cacd1acb6d7",
);
const js = require(wrapper);
js.Synthesizer.initializeWithFluidSynthModule(require(binary));
await js.waitForReady();
async function run(velocity, offset = 0) {
  const synth = new js.Synthesizer();
  synth.init(rate, { polyphony: 16, reverbActive: false, chorusActive: false });
  try {
    const id = await synth.loadSFont(bank.slice(0));
    synth.midiProgramSelect(0, id, 0, 0);
    const out = new Float32Array(rate);
    const channels = [new Float32Array(128), new Float32Array(128)];
    // Independent software rendering can split a block at any event. Do
    // not assume the worklet's immediate messages have equivalent timing.
    const timeline = instrumentTimeline([
      { kind: "on", key: 69, velocity, at: (1280 + offset) / rate },
      { kind: "control", control: "sustain", value: 1, at: 23040 / rate },
      { kind: "off", key: 69, at: (24105 + offset) / rate },
      { kind: "control", control: "sustain", value: 0, at: 25600 / rate },
    ], rate);
    let next = 0;
    const started = performance.now();
    for (let frame = 0; frame < rate;) {
      while (timeline[next]?.frame === frame) {
        const { event } = timeline[next++];
        if (event.kind === "on") synth.midiNoteOn(0, event.key, event.velocity);
        else if (event.kind === "off") synth.midiNoteOff(0, event.key);
        else if (event.control === "sustain") synth.midiControl(0, 64, Math.round(event.value * 127));
        else throw Error("Unsupported event");
      }
      const count = Math.min(128, (timeline[next]?.frame ?? rate) - frame);
      const block = count === 128 ? channels : channels.map(ch => ch.subarray(0, count));
      synth.render(block);
      out.set(block[0], frame);
      frame += count;
    }
    assert.equal(next, timeline.length);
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
    assert.ok(out.slice(24800, 25500).some(x => Math.abs(x) > .0001));
    return {
      velocity,
      requested: 1280 + offset,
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
const shifted = await run(110, 37);
// Check differential timing so the generated fixture's own attack cancels.
const shiftErrorFrames = (shifted.onset - hard.onset) - (shifted.requested - hard.requested);
console.log(JSON.stringify({ soft, hard, repeat, shifted, shiftErrorFrames,
  meetsOneFrameTolerance: Math.abs(shiftErrorFrames) <= 1 }, null, 2));
