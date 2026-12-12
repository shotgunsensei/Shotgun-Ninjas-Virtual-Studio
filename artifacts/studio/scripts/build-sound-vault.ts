import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { renderVaultAudio, VAULT_ASSETS, vaultFile, vaultWaveform, vaultWav } from "../src/lib/creative/vault";

const destination = process.argv[2];
if (!destination) throw new Error("Pass a directory for the versioned Sound Vault release assets.");
const root = resolve(destination);
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const seen = new Map<string, string>();
const ids = new Set<string>();
const assets = VAULT_ASSETS.map(asset => {
  if (!/^[a-z0-9-]+$/.test(asset.id) || ids.has(asset.id) || asset.license !== "CC0-1.0") throw new Error(`Invalid catalog provenance or identifier for ${asset.name}.`);
  ids.add(asset.id);
  const fingerprint = hash(vaultFile(asset, true).bytes);
  if (seen.has(fingerprint)) throw new Error(`Duplicate content in ${asset.id} and ${seen.get(fingerprint)}.`);
  seen.set(fingerprint, asset.id);
  const file = vaultFile(asset);
  const sha256 = hash(file.bytes);
  const samples = asset.recipe.type === "effect" ? undefined : renderVaultAudio(asset, asset.bpm ?? 120, 0);
  const preview = samples ? new Uint8Array(vaultWav(samples)) : undefined;
  const previewHash = preview ? hash(preview) : undefined;
  const { recipe, ...metadata } = asset;
  return { file, preview, metadata: {
    ...metadata, kind: recipe.type, fingerprint, sha256, path: `${sha256}.${file.extension}`, fileSize: file.bytes.byteLength, format: file.type,
    durationSeconds: samples ? samples.length / 44_100 : undefined,
    audioSampleRate: file.extension === "wav" ? 44_100 : undefined,
    preview: previewHash ? { sha256: previewHash, path: `${previewHash}.wav`, format: "audio/wav", sampleRate: 44_100, peaks: vaultWaveform(samples!) } : undefined,
  } };
});

await mkdir(root, { recursive: true });
for (const { file, preview, metadata } of assets) {
  await writeFile(resolve(root, metadata.path), file.bytes);
  if (preview && metadata.preview) await writeFile(resolve(root, metadata.preview.path), preview);
}
await writeFile(resolve(root, "manifest.json"), `${JSON.stringify({ version: 1, edition: "studio-originals-1.1", assets: assets.map(asset => asset.metadata) }, null, 2)}\n`);
console.log(`Built ${assets.length} distinct original assets with verified content hashes in ${root}.`);
