import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { inspectInstrumentWave } from "../src/lib/audio/instrumentWave";
import type { VaultRecording } from "../src/lib/creative/recordingCatalog";
import { RECORDING_CATALOG_SHA256 } from "../src/lib/creative/recordingManifest";

type Source = Pick<VaultRecording, "id" | "sha256" | "creator" | "collection" | "license"> & {
  pcmSha256: string;
  sourceUrl: string;
  sourcePath: string;
  archivePath: string;
  notices: string[];
  mappings?: { key: number; take: number; velocity: number[] }[];
  rootMidi?: number;
};

const root = fileURLToPath(new URL("../public/vault/", import.meta.url));
const credits = join(root, "credits");
const catalog = readFileSync(join(root, "catalog-v1.json"));
const { version, recordings }: { version: number; recordings: VaultRecording[] } = JSON.parse(catalog.toString());
const provenance: {
  version: number;
  archiveSha256: string;
  recordings: Source[];
  notices: Record<string, { file: string; sha256: string }>;
} = JSON.parse(readFileSync(join(credits, "provenance.json"), "utf8"));

function hash(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

test("Sound Vault metadata pins exactly the reviewed 498 original WAVs and five beat-aligned loops", () => {
  assert.equal(hash(catalog), RECORDING_CATALOG_SHA256);
  assert.ok(catalog.length <= 512 * 1024);
  assert.equal(version, 1);
  assert.equal(recordings.length, 498);
  assert.equal(new Set(recordings.map(r => r.id)).size, 498);
  assert.equal(new Set(recordings.map(r => r.name)).size, 498);
  assert.equal(recordings.reduce((total, r) => total + r.bytes, 0), 218_016_153);
  // Independently pinned from the archive's Recording-index.csv, excluding its cropped previews.
  const hashes = recordings.map(r => r.sha256).sort();
  assert.equal(hash(hashes.join("\n")), "ce28735e2f37e6f6e83ab1fdc53b63a48c8b1698c67faa9eaae1da884e302ed7");
  assert.deepEqual(readdirSync(join(root, "audio")).sort(), hashes.map(h => h + ".wav"));
  const totals: Record<string, number> = {};
  const loops = [];
  for (const r of recordings) {
    assert.equal(r.id, "rec-" + r.sha256.slice(0, 16));
    assert.match(r.sha256, /^[0-9a-f]{64}$/);
    assert.equal(r.license, "CC0-1.0");
    assert.ok(r.name.trim() && r.instrument.trim() && r.creator.trim() && r.tags.length > 0);
    assert.ok(r.tags.every(t => t.trim()));
    assert.ok(r.bytes > 0 && r.bytes <= 24 * 1024 * 1024);
    totals[r.collection] = (totals[r.collection] ?? 0) + 1;
    if (r.kind === "loop") {
      assert.ok(r.bpm && r.bpm > 0);
      const beats = Math.round(r.durationSec * r.bpm / 60);
      assert.ok(r.tags.includes(beats + " beats"));
      assert.ok(Math.abs(r.durationSec - beats * 60 / r.bpm) * r.sampleRate <= 1);
      loops.push(r.name);
    } else {
      assert.equal(r.kind, "sample");
      assert.equal(r.bpm, undefined);
    }
  }
  assert.deepEqual(loops.sort(), ["Crossed", "Metalworx", "Reso beat", "Vocodiver", "Voxy beat"]);
  assert.deepEqual(totals, {
    "Spanish Classical": 38, Growlybass: 36, Emilyguitar: 52, "World Percussion": 231, Stargate: 141,
  });
});

test("every recording points to pinned notices, an upstream source and a unique audio payload", () => {
  assert.equal(provenance.version, 1);
  assert.equal(provenance.archiveSha256, "20c5ba1dcf8afc8fc6710de6e8c2519f976881407a18c21e31728d485b39787f");
  assert.equal(provenance.recordings.length, 498);
  assert.equal(new Set(provenance.recordings.map(s => s.pcmSha256)).size, 498);
  assert.equal(new Set(provenance.recordings.map(s => s.archivePath)).size, 498);
  const names = new Set<string>();
  const index = readFileSync(join(credits, "index.txt"), "utf8");
  const mappings = [];
  for (const [i, r] of recordings.entries()) {
    const source = provenance.recordings[i]!;
    for (const field of ["id", "sha256", "license", "creator", "collection"] as const) {
      assert.equal(source[field], r[field], r.id);
    }
    assert.ok(index.includes(r.collection));
    assert.equal(new URL(source.sourceUrl).protocol, "https:");
    assert.match(source.sourcePath, /\.wav$/i);
    assert.ok(source.notices.length >= 2);
    for (const notice of source.notices) {
      assert.ok(Object.hasOwn(provenance.notices, notice));
      names.add(notice);
    }
    if (r.collection === "World Percussion") mappings.push(...source.mappings!);
    if (r.collection !== "World Percussion" && r.collection !== "Stargate") {
      const root = source.rootMidi!;
      const note = "C C# D D# E F F# G G# A A# B".split(" ")[root % 12]! + (Math.floor(root / 12) - 1);
      assert.equal(r.key, note);
      assert.ok(r.name.includes(note));
    }
  }
  assert.equal(mappings.length, 235); // Four bongo takes each span two velocity layers.
  assert.equal(names.size, 12);
  assert.equal(Object.keys(provenance.notices).length, names.size);
  const files = Array.from(names, name => {
    const notice = provenance.notices[name]!;
    assert.match(notice.file, /^[a-z0-9.-]+\.(txt|md)$/);
    assert.equal(hash(readFileSync(join(credits, notice.file))), notice.sha256);
    return name + " " + notice.sha256;
  });
  assert.equal(hash(files.sort().join("\n")), "0b652d609b348d5ff347657b6044d2a2b9282a98f506ddd0f66a7ca2f9d1acdc");
});

function chunk(wav: Buffer, name: string): Buffer {
  for (let pos = 12; pos + 8 <= wav.length;) {
    const size = wav.readUInt32LE(pos + 4);
    if (wav.toString("ascii", pos, pos + 4) === name) return wav.subarray(pos + 8, pos + 8 + size);
    pos += 8 + size + (size & 1);
  }
  throw new Error("Missing RIFF chunk " + name);
}

test("all WAVs match the Studio reader, source hashes, duration and 48 normalized waveform peaks", async () => {
  for (const [i, r] of recordings.entries()) {
    const wav = readFileSync(join(root, "audio", r.sha256 + ".wav"));
    assert.equal(wav.length, r.bytes);
    assert.equal(hash(wav), r.sha256, r.id);
    const { frames, channels, sampleRate } = await inspectInstrumentWave(new Blob([wav]), r.name);
    assert.equal(sampleRate, r.sampleRate);
    assert.equal(channels, r.channels);
    assert.ok(Math.abs(r.durationSec - frames / sampleRate) < 0.000000006);
    const pcm = chunk(wav, "data");
    assert.equal(hash(pcm), provenance.recordings[i]!.pcmSha256, r.name);
    const width = pcm.length / (frames * channels);
    assert.ok([2, 3, 4].includes(width));
    assert.equal(chunk(wav, "fmt ").readUInt16LE(), width === 4 ? 3 : 1);
    const peaks: number[] = [];
    let offset = 0;
    for (let block = 1; block <= 48; block++) {
      const end = Math.floor(block * frames / 48) * width * channels;
      let peak = 0;
      for (; offset < end; offset += width) {
        const sample = width === 4 ? pcm.readFloatLE(offset) : pcm.readIntLE(offset, width);
        peak = Math.max(peak, Math.abs(sample));
      }
      peaks.push(peak);
    }
    const max = Math.max(...peaks);
    assert.ok(Number.isFinite(max) && max > 0);
    assert.equal(r.peaks.length, 48);
    assert.equal(Math.max(...r.peaks), 1);
    r.peaks.forEach((p, n) => {
      assert.ok(Number.isFinite(p) && p >= 0 && p <= 1 && Math.abs(p - peaks[n]! / max) <= 0.000501, r.id);
    });
  }
});
