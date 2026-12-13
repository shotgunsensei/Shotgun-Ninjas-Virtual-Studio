/** Offline review of the three staged guitar mappings against the two existing collections. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("./", import.meta.url));
const [stage, acoustic] = process.argv.slice(2);
if (!stage || !acoustic) throw new Error("Usage: node verify.mjs <guitar stage parent> <VSCO stage>");
const factory = join(here, "../../../artifacts/studio/public/samples/factory/vcsl");
const samples = file => JSON.parse(readFileSync(file, "utf8")).samples;
const pcmHashes = new Set();

function inspect(file, expected) {
  assert.ok(statSync(file).size <= 20 * 1024 * 1024);
  const wav = readFileSync(file);
  assert.equal(createHash("sha256").update(wav).digest("hex"), expected, file);
  // Use the same PCM identity as the intake so metadata changes cannot mask overlap.
  let format;
  for (let pos = 12; pos + 8 <= wav.length;) {
    const name = wav.toString("ascii", pos, pos + 4);
    const size = wav.readUInt32LE(pos + 4);
    pos += 8;
    assert.ok(pos + size <= wav.length);
    if (name === "fmt ") {
      assert.equal(wav.readUInt16LE(pos), 1);
      format = { channels: wav.readUInt16LE(pos + 2), rate: wav.readUInt32LE(pos + 4), bits: wav.readUInt16LE(pos + 14) };
    }
    if (name === "data") {
      assert.ok(format);
      const data = wav.subarray(pos, pos + size);
      const hash = createHash("sha256").update(`${format.channels}:${format.rate}:${format.bits}\0`).update(data).digest("hex");
      assert.ok(!pcmHashes.has(hash), `Duplicate PCM in ${file}`);
      pcmHashes.add(hash);
      return { ...format, data };
    }
    pos += size + size % 2;
  }
  throw new Error(`Missing PCM in ${file}`);
}

// Compare periodicity near the declared concert root. This checks tuning after
// the attack, it cannot establish whether two takes came from different players.
function pitch(signal, midi, start) {
  const period = 44100 / (440 * 2 ** ((midi - 69) / 12));
  const scores = [];
  let peak = -1;
  let lag = 0;
  for (let n = Math.floor(period * 0.94); n <= Math.ceil(period * 1.06); n++) {
    let cross = 0, left = 0, right = 0;
    for (let frame = start; frame < start + 11025; frame += 3) {
      const a = signal[frame], b = signal[frame + n];
      cross += a * b;
      left += a * a;
      right += b * b;
    }
    scores[n] = cross / Math.sqrt(left * right);
    if (scores[n] > peak) { peak = scores[n]; lag = n; }
  }
  const offset = (scores[lag - 1] - scores[lag + 1]) / (2 * (scores[lag - 1] - 2 * peak + scores[lag + 1]));
  return { cents: 1200 * Math.log2(period / (lag + offset)), correlation: peak };
}

const builtIn = samples(join(factory, "SOURCES.json"));
const vsco = samples(join(here, "../vsco-ce-acoustic/reviewed-source.json"));
for (const entry of builtIn) inspect(join(factory, entry.file), entry.sha256);
for (const entry of vsco) inspect(join(acoustic, "audio", entry.sha256 + ".wav"), entry.sha256);

const summary = [];
for (const [name, folder, spec, first, last, count, takes] of [
  ["spanish-classical", "freepats-stage", "reviewed-spanish.json", 40, 83, 38, 1],
  ["growlybass", "karoryfer-stage", "reviewed-source.json", 25, 63, 36, 2],
  ["emilyguitar", "karoryfer-stage", "reviewed-source.json", 37, 86, 52, 2],
]) {
  const entries = samples(join(here, spec)).filter(s => s.instrument === name);
  assert.equal(entries.length, count);
  const checks = [];
  for (const entry of entries) {
    assert.equal(entry.licenseId, name + "-cc0");
    const { channels, rate, bits, data } = inspect(join(stage, folder, "audio", entry.sha256 + ".wav"), entry.sha256);
    assert.ok(channels === 1 && rate === 44100 && [16, 24].includes(bits));
    const width = bits / 8;
    const signal = Float64Array.from({ length: 28000 }, (_, frame) => data.readIntLE(frame * width, width));
    for (const start of [4410, 15435]) {
      const result = pitch(signal, entry.rootMidi, start);
      assert.ok(Math.abs(result.cents) <= 25 && result.correlation >= 0.85, entry.sourcePath);
      checks.push(result);
    }
  }
  for (let key = first; key <= last; key++) {
    const covering = entries.filter(e => e.lowMidi <= key && key <= e.highMidi);
    for (let velocity = 1; velocity <= 127; velocity++) {
      const zones = covering.filter(e => e.lowVelocity <= velocity && velocity <= e.highVelocity);
      assert.deepEqual(zones.map(e => e.roundRobin).sort(), takes === 1 ? [1] : [1, 2]);
      assert.ok(zones.every(e => e.rootMidi === zones[0].rootMidi && Math.abs(e.rootMidi - key) <= 3));
    }
  }
  summary.push({ name, count, pitchWindows: checks.length, maxAbsoluteCents: Math.max(...checks.map(r => Math.abs(r.cents))),
    minimumCorrelation: Math.min(...checks.map(r => r.correlation)) });
}
console.log(JSON.stringify({ builtIn: builtIn.length, vsco: vsco.length, distinctPcm: pcmHashes.size, summary }, null, 2));
