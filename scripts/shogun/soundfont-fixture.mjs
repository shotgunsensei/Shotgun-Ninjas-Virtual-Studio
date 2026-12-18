import assert from "node:assert/strict";
import { makeBank } from "../../artifacts/studio/tests/helpers/soundFontFixture.ts";
export const rate = 48000;
export const bank = makeBank({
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
