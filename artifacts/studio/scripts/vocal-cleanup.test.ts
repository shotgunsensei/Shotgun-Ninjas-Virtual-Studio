import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { renderVocalCleanup } from "../src/lib/audio/vocalCleanup";
import { encodeWav } from "../src/lib/export/wav";
import { cleanupFixture } from "../tests/helpers/cleanup-recording";

const deess = { kind: "deess", centerHz: 6500, thresholdDb: -10, depthDb: 9, mix: 1 } as const;
const denoise = { kind: "denoise", startSec: 0, durationSec: .4, depthDb: 9, mix: 1 } as const;
const rate = 48000;
const db = (ratio: number) => 20 * Math.log10(ratio);
const evidence = process.env.STUDIO_CLEANUP_EVIDENCE;
if (evidence) mkdirSync(evidence, { recursive: true });

async function save(name: string, pcm: Float32Array) {
  if (!evidence) return;
  const { blob } = await encodeWav({
    numberOfChannels: 1, sampleRate: rate, length: pcm.length, getChannelData: () => pcm,
  }, 0, { bitDepth: 16, normalize: false, dither: false });
  writeFileSync(join(evidence, name + ".wav"), new Uint8Array(await blob.arrayBuffer()));
}

function rms(pcm: Float32Array, start: number, end: number, reference?: Float32Array) {
  let energy = 0;
  for (let i = start; i < end; i++) energy += (pcm[i] - (reference?.[i] ?? 0)) ** 2;
  return Math.sqrt(energy / (end - start));
}

// Direct quadrature measurement, independent of the processor's FFT.
function amplitude(pcm: Float32Array, hz: number, sampleRate: number, start = .76, end = .92) {
  let x = 0, y = 0;
  const first = Math.round(start * sampleRate), last = Math.round(end * sampleRate);
  for (let i = first; i < last; i++) {
    const phase = 2 * Math.PI * hz * i / sampleRate;
    x += pcm[i] * Math.cos(phase);
    y += pcm[i] * Math.sin(phase);
  }
  return 2 * Math.hypot(x, y) / (last - first);
}

test("de-esser follows selected band, threshold and depth without broadband pumping", async () => {
  for (const sampleRate of [24000, 44100, 48000, 96000]) {
    const { clean } = cleanupFixture(sampleRate);
    const { output: [wet], report } = renderVocalCleanup([clean], sampleRate, deess);
    const change = (hz: number) => db(amplitude(wet, hz, sampleRate) / amplitude(clean, hz, sampleRate));
    const body = change(200), consonant = change(6500);
    assert.ok(Math.abs(body) < .01 && Math.abs(consonant + 7.5) < .7, JSON.stringify({ sampleRate, body, consonant }));
    assert.ok(report.activeSec > .23 && report.activeSec < .5);
    assert.equal(wet.length, clean.length);
    if (sampleRate === rate) {
      const quiet = renderVocalCleanup([clean], rate, { ...deess, thresholdDb: 6 });
      const lower = renderVocalCleanup([clean], rate, { ...deess, centerHz: 4500 });
      const shallow = renderVocalCleanup([clean], rate, { ...deess, depthDb: 3 });
      assert.ok(quiet.report.maxCutDb < 1);
      assert.ok(amplitude(lower.output[0], 6500, rate) > 1.25 * amplitude(wet, 6500, rate));
      assert.ok(Math.abs(db(amplitude(shallow.output[0], 6500, rate) / amplitude(clean, 6500, rate)) + 3) < .02);
      await save("burst", clean);
      await save("de-essed", wet);
      if (evidence) writeFileSync(join(evidence, "deess.json"), JSON.stringify({ rate, body, consonant, ...report }, null, 2) + "\n");
    }
  }
});

test("profiled steady-noise reduction lowers the bed and improves signal error during a note", async () => {
  const { clean, noisy } = cleanupFixture(rate);
  const { output: [wet], report } = renderVocalCleanup([noisy], rate, denoise);
  const bed = db(rms(wet, 2200, 17000) / rms(noisy, 2200, 17000));
  const error = db(rms(wet, 24000, 57000, clean) / rms(noisy, 24000, 57000, clean));
  const body = db(amplitude(wet, 200, rate) / amplitude(noisy, 200, rate));
  const shallow = renderVocalCleanup([noisy], rate, { ...denoise, depthDb: 2 });
  assert.ok(bed < -5 && error < -3 && Math.abs(body) < .03);
  assert.ok(rms(shallow.output[0], 2200, 17000) > 1.4 * rms(wet, 2200, 17000));
  assert.ok(report.profileDbfs! < -40 && report.profileDbfs! > -50);
  assert.throws(() => renderVocalCleanup([clean], rate, denoise), /silent/);
  assert.throws(() => renderVocalCleanup([noisy], rate, { ...denoise, startSec: .25 }), /changes too much/);
  assert.throws(() => renderVocalCleanup([noisy], rate, { ...denoise, startSec: 1.25 }), /inside/);
  await save("room", noisy);
  await save("reduced", wet);
  if (evidence) writeFileSync(join(evidence, "denoise.json"), JSON.stringify({ rate, bed, error, body, ...report }, null, 2) + "\n");
});

test("bypass is exact, mix is linear, inverse stereo stays linked and latency is zero", () => {
  const { noisy } = cleanupFixture(rate);
  const original = noisy.slice();
  for (const recipe of [deess, denoise]) {
    const stereo = [noisy, noisy.map(v => -v)];
    assert.equal(renderVocalCleanup(stereo, rate, { ...recipe, mix: 0 }).output, stereo);
    assert.equal(renderVocalCleanup(stereo, rate, { ...recipe, depthDb: 0 }).output, stereo);
    const wet = renderVocalCleanup(stereo, rate, recipe).output;
    const half = renderVocalCleanup(stereo, rate, { ...recipe, mix: .5 }).output;
    assert.equal(wet[0].length, noisy.length);
    let residual = 0, mid = 0;
    for (let i = 0; i < noisy.length; i++) {
      residual = Math.max(residual, Math.abs(half[0][i] - (wet[0][i] + noisy[i]) * .5));
      mid = Math.max(mid, Math.abs(wet[0][i] + wet[1][i]));
    }
    assert.ok(residual < 1e-6 && mid === 0);
    const impulse = noisy.slice();
    impulse[36000] = .93;
    const signal = renderVocalCleanup([impulse], rate, recipe).output[0];
    assert.equal(signal.indexOf(signal.reduce((a, b) => Math.max(a, b), 0)), 36000);
    assert.deepEqual(noisy, original);
    assert.throws(() => renderVocalCleanup(stereo, rate, { ...recipe, mix: NaN }), /wet mix/);
  }
  const invalid = noisy.slice();
  invalid[100] = NaN;
  assert.throws(() => renderVocalCleanup([invalid], rate, denoise), /invalid PCM/);
  const hot = noisy.map(v => v * 12);
  const trimmed = renderVocalCleanup([hot], rate, deess);
  assert.ok(trimmed.report.peakTrimDb > 0);
  assert.ok(trimmed.output[0].every(v => Math.abs(v) <= 1));
  const long = new Float32Array(3000001);
  assert.throws(() => renderVocalCleanup([long, long], rate, denoise), /channel samples/);
});

test("the approved CC0 clarinet stays intact while measured noise on that recording falls", () => {
  const root = new URL("../public/acoustic/", import.meta.url);
  const read = (path: string) => readFileSync(new URL(path, root));
  const sha = (file: string) => createHash("sha256").update(read(file)).digest("hex");
  const manifest = JSON.parse(read("MANIFEST.json").toString());
  const digest = "0941d8e0b631b7b587d0203a81279f1c840848579fc103d1bacc68a7971ea1ec";
  const entry = manifest.samples.find((row: { sha256: string }) => row.sha256 === digest);
  const license = manifest.licenses.find((row: { id: string }) => row.id === entry.licenseId);
  assert.equal(entry.licenseId, license.id);
  assert.equal(license.spdx, "CC0-1.0");
  assert.equal(license.review, "approved");
  assert.equal(sha(license.evidenceFile), license.evidenceSha256);
  assert.equal(sha(entry.file), entry.sha256);
  const wave = read(entry.file);
  assert.equal(wave.toString("ascii", 36, 40), "data");
  const sr = wave.readUInt32LE(24);
  const clean = new Float32Array(Math.round(sr * 1.5));
  for (let i = 0; i < entry.frames; i++) clean[sr / 2 + i] = wave.readInt16LE(44 + i * 4) / 32768;
  const dry = renderVocalCleanup([clean], sr, deess);
  const { noisy, clean: tone } = cleanupFixture(sr);
  const corrupted = clean.map((v, i) => v + noisy[i] - tone[i]);
  const wet = renderVocalCleanup([corrupted], sr, denoise);
  const start = sr / 2, end = start + entry.frames;
  const error = db(rms(wet.output[0], start, end, clean) / rms(corrupted, start, end, clean));
  const change = db(rms(dry.output[0], start, end) / rms(clean, start, end));
  if (evidence) writeFileSync(join(evidence, "clarinet.json"), JSON.stringify({
    inputSha256: digest, rate: sr, error, change, activeSec: dry.report.activeSec,
  }, null, 2) + "\n");
  assert.ok(error < -2 && Math.abs(change) < .1);
});
