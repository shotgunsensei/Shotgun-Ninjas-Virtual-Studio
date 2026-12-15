import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { oneShot, renderVaultAudio, searchVault, VAULT_ASSETS, vaultClip, vaultFile, vaultWaveform } from "../src/lib/creative/vault";
import { resolveConfig } from "vite";
import { checkCloudBuildConfig } from "./cloud-build-config";

test("cloud browser builds reject privileged auth keys before bundling", async () => {
  const name = "VITE_STUDIO_CLOUD_AUTH_PUBLIC_KEY";
  const original = process.env[name];
  process.env[name] = "sb_secret_fixture_only";
  try {
    await assert.rejects(resolveConfig({ configFile: false, plugins: [checkCloudBuildConfig()] }, "build"), /Privileged keys must stay server-side/);
  } finally {
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  }
});

test("original Vault assets have unique content, deterministic downloads and explicit provenance", () => {
  assert.equal(VAULT_ASSETS.length, 49);
  assert.equal(new Set(VAULT_ASSETS.map((asset) => asset.id)).size, VAULT_ASSETS.length);
  const hashes = new Set<string>();
  for (const asset of VAULT_ASSETS) {
    assert.equal(asset.license, "CC0-1.0");
    assert.ok(asset.creator && asset.pack);
    const file = vaultFile(asset);
    assert.deepEqual(vaultFile(asset).bytes, file.bytes);
    const hash = createHash("sha256").update(vaultFile(asset, true).bytes).digest("hex");
    assert.ok(!hashes.has(hash), asset.id);
    hashes.add(hash);
    if (file.extension === "mid") assert.equal(Buffer.from(file.bytes.subarray(0, 4)).toString(), "MThd");
  }
  assert.deepEqual(searchVault("90 swing CC0", "drum-pattern", "Hip-hop").map(asset => asset.id), ["back-room"]);
  assert.deepEqual(searchVault("personal", "", "", { "short-hat": ["Personal"] }).map(asset => asset.id), ["short-hat"]);
});

test("original synthesized hits have distinct, finite waveforms with clean endpoints", () => {
  const signatures = ["kick", "snare", "closedHat"] as const;
  const lengths = new Set<number>();
  for (const drum of signatures) {
    const a = oneShot(drum);
    assert.equal(a[0], 0);
    assert.equal(Math.abs(a[a.length - 1]!), 0);
    assert.ok(a.every(value => Number.isFinite(value) && Math.abs(value) < 1));
    assert.ok(Math.max(...vaultWaveform(a)) > .12);
    lengths.add(a.length);
  }
  assert.equal(lengths.size, 3);
  const hits = VAULT_ASSETS.filter((asset) => asset.recipe.type === "one-shot");
  assert.equal(hits.length, 10);
  for (const hit of hits) {
    const a = renderVaultAudio(hit, 120, 0);
    assert.ok(Math.abs(a[0]!) === 0 && Math.abs(a.at(-1)!) === 0);
    assert.ok(a.every(value => Number.isFinite(value) && Math.abs(value) < 1));
    assert.ok(Math.max(...vaultWaveform(a)) > .12);
    assert.equal(vaultClip(hit, "test", 0, 0, true), undefined);
  }
});

test("melodic previews change tempo and pitch, and drum steps use playable MIDI voices", () => {
  const melody = VAULT_ASSETS.find(asset => asset.id === "bluelight-motif")!;
  assert.ok(renderVaultAudio(melody, 80, 0).length > renderVaultAudio(melody, 160, 0).length);
  assert.notDeepEqual(renderVaultAudio(melody, 108, 0).slice(0, 1000), renderVaultAudio(melody, 108, 7).slice(0, 1000));
  assert.equal(vaultClip(melody, "test", 2, 7)?.notes[0]?.note, "E5");
  const pattern = VAULT_ASSETS.find(asset => asset.id === "back-room")!;
  assert.ok(vaultClip(pattern, "test")?.notes.some(note => note.note === "hat"));
});

test("audio loops render whole bars at source and project BPM, with no clipped samples or wrap discontinuity", () => {
  const loops = VAULT_ASSETS.filter(asset => asset.recipe.type === "audio-loop");
  assert.equal(loops.length, 27);
  for (const [group, voice] of [
    ["porch", "Synth keys"], ["relay", "Synth keys"], ["copper", "Synth guitar"],
    ["velvet", "Synth tines"], ["quarry", "Synth bells"], ["summit", "Synth strings"], ["estuary","Synth guitar"], ["ember","Synth tines"],
  ] as const) {
    const parts = searchVault(group, "audio-loop", "");
    assert.deepEqual(parts.map(asset => asset.instrument), ["Drums", "Synth bass", voice]);
    assert.equal(new Set(parts.map(asset => asset.bpm)).size, 1);
    assert.equal(new Set(parts.map(asset => asset.key).filter(Boolean)).size, 1);
    for (const bpm of [parts[0]!.bpm!, 76, 128, 172]) {
      const stems = parts.map(asset => renderVaultAudio(asset, bpm, 0));
      assert.equal(new Set(stems.map(stem => stem.length)).size, 1);
      assert.ok(stems[0]!.every((value, i) => Math.abs(value + stems[1]![i]! + stems[2]![i]!) < 1), group + " at " + bpm);
    }
  }
  for (const asset of loops) {
    if (asset.recipe.type !== "audio-loop") throw new Error("Expected an audio loop.");
    for (const bpm of new Set([asset.bpm!, 76, 128, 172])) {
      const pcm = renderVaultAudio(asset, bpm, 0);
      assert.equal(pcm.length, Math.round((60 / bpm) * asset.recipe.beats * 44100));
      assert.equal(Math.abs(pcm[0]!), 0);
      assert.equal(Math.abs(pcm.at(-1)!), 0);
      assert.ok(pcm.every(sample => Number.isFinite(sample) && Math.abs(sample) < 1));
      assert.ok(vaultWaveform(pcm).some(peak => peak > .1));
    }
    const wav = vaultFile(asset);
    assert.equal(wav.extension, "wav");
    assert.equal(wav.bytes.byteLength, 44 + Math.round((60 / asset.bpm!) * asset.recipe.beats * 44100) * 2);
    assert.equal(vaultClip(asset, "test"), undefined);
  }
  const bass = loops.find(asset => asset.id === "neon-conduit")!;
  assert.notDeepEqual(renderVaultAudio(bass, 132, 0).slice(0, 2500), renderVaultAudio(bass, 132, 5).slice(0, 2500));
  const drums = loops.find(asset => asset.id === "switchyard-break")!;
  assert.deepEqual(vaultFile(drums, false, 132, 0).bytes, vaultFile(drums, false, 132, 5).bytes);
});

test("all original audio loops also expose editable scores without changing WAV download identity", () => {
  const loops = searchVault("editable midi", "audio-loop", "");
  assert.equal(loops.length, 27);
  for (const asset of loops) {
    const { recipe } = asset;
    assert.equal(recipe.type, "audio-loop");
    if (recipe.type !== "audio-loop") throw new Error(asset.id);
    const clip = vaultClip(asset, "test", 3.5, 0, true)!;
    const raised = vaultClip(asset, "other", 3.5, 12, true)!;
    assert.equal(clip.start, 3.5);
    assert.equal(clip.length, recipe.beats);
    assert.equal(clip.notes.length, "steps" in recipe ? recipe.steps.length : recipe.notes.length);
    assert.ok(clip.notes.every((n) => n.time >= 0 && n.duration > 0 && n.time + n.duration <= clip.length &&
      n.velocity > 0 && n.velocity <= 1));
    if ("steps" in recipe) assert.deepEqual(clip.notes, raised.notes);
    else {
      for (const [i, note] of clip.notes.entries()) {
        assert.equal(raised.notes[i]!.note, note.note.slice(0, -1) + (Number(note.note.at(-1)) + 1));
      }
    }
    assert.equal(vaultFile(asset).extension, "wav");
  }
});
