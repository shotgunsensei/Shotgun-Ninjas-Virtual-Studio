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
});

test("melodic previews change tempo and pitch, and drum steps use playable MIDI voices", () => {
  const melody = VAULT_ASSETS.find(asset => asset.id === "bluelight-motif")!;
  assert.ok(renderVaultAudio(melody, 80, 0).length > renderVaultAudio(melody, 160, 0).length);
  assert.notDeepEqual(renderVaultAudio(melody, 108, 0).slice(0, 1000), renderVaultAudio(melody, 108, 7).slice(0, 1000));
  assert.equal(vaultClip(melody, "test", 2, 7)?.notes[0]?.note, "E5");
  const pattern = VAULT_ASSETS.find(asset => asset.id === "back-room")!;
  assert.ok(vaultClip(pattern, "test")?.notes.some(note => note.note === "hat"));
});
