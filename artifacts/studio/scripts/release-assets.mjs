import { createHash } from "node:crypto";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const publicDirectory = fileURLToPath(new URL("../dist/public/", import.meta.url));
const bootstrapPath = new URL("./pr10-release-assets.json", import.meta.url);
const productionOrigin = "https://shotgunninjas.studio";
const assetRoot = "/assets/";
const assetNamePattern = /^[\w][\w.-]*-[\w-]{8}\.(?:js|css)$/;
const manifestName = "studio-release-assets.json";
const maxAssets = 256;
const maxAssetBytes = 8 * 1024 * 1024;
const maxReleaseBytes = 16 * 1024 * 1024;
const maxMetadataBytes = 128 * 1024;

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readEntry(html) {
  const attribute = (tag, name) =>
    tag.match(new RegExp("(?:^|\\s)" + name + "\\s*=\\s*([\"'])([^\"']+)\\1", "i"))?.[2];
  const entries = [...html.matchAll(/<script\b([^>]*)>/gi)]
    .filter(([, tag]) => attribute(tag, "type") === "module")
    .map(([, tag]) => attribute(tag, "src"))
    .filter((src) => src?.startsWith(assetRoot) && src.endsWith(".js") &&
      assetNamePattern.test(src.slice(assetRoot.length)));
  if (entries.length !== 1) throw new Error("Expected one root-scoped Studio entry script.");
  return entries[0];
}

function validateManifest(manifest, entry) {
  if (manifest?.version !== 1 || manifest.entry !== entry ||
      !Array.isArray(manifest.assets) || manifest.assets.length > maxAssets) {
    throw new Error("Invalid release asset manifest or entry mismatch.");
  }
  const entries = new Map();
  let total = 0;
  for (const asset of manifest.assets) {
    if (typeof asset?.file !== "string" || !assetNamePattern.test(asset.file) ||
        entries.has(asset.file) || !Number.isSafeInteger(asset.bytes) ||
        asset.bytes <= 0 || asset.bytes > maxAssetBytes ||
        typeof asset.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(asset.sha256)) {
      throw new Error("Invalid or duplicate release asset.");
    }
    total += asset.bytes;
    entries.set(asset.file, asset);
  }
  if (total > maxReleaseBytes || !entries.has(entry.slice(assetRoot.length))) {
    throw new Error("Release asset manifest exceeds its budget or omits the entry.");
  }
  return entries;
}

export async function writeReleaseAssetManifest(directory) {
  const entry = readEntry(await readFile(path.join(directory, "index.html"), "utf8"));
  const assetDirectory = path.join(directory, "assets");
  const files = (await readdir(assetDirectory, { withFileTypes: true }))
    .filter((file) => file.isFile() && assetNamePattern.test(file.name))
    .map((file) => file.name)
    .sort();
  if (files.length > maxAssets) throw new Error("Too many release assets.");

  const assets = [];
  let total = 0;
  for (const file of files) {
    const filename = path.join(assetDirectory, file);
    const stat = await lstat(filename);
    total += stat.size;
    if (!stat.isFile() || stat.size > maxAssetBytes || total > maxReleaseBytes) {
      throw new Error("Release assets exceed the file or total budget.");
    }
    const bytes = await readFile(filename);
    assets.push({ file, bytes: bytes.length, sha256: digest(bytes) });
  }
  const manifest = { version: 1, entry, assets };
  validateManifest(manifest, entry);
  // Vite empties the output before building. Never regenerate a manifest
  // from a directory that might already contain retained predecessor files.
  await writeFile(path.join(directory, manifestName), JSON.stringify(manifest) + "\n", { flag: "wx" });
  return manifest;
}

async function fetchBytes(origin, resource, limit, mime, deadline, optional = false) {
  const response = await fetch(new URL(resource, origin), {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([deadline, AbortSignal.timeout(15_000)]),
  });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !mime.test(type) || !response.body) {
    await response.body?.cancel();
    if (optional && response.status === 404) return null;
    throw new Error("Unexpected response for " + resource + " (" + response.status + ").");
  }

  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw new Error("Response exceeds byte limit for " + resource + ".");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

function matchAsset(bytes, asset) {
  return bytes.length === asset.bytes && digest(bytes) === asset.sha256;
}

export async function retainPreviousReleaseAssets(directory, origin = productionOrigin) {
  const deadline = AbortSignal.timeout(90_000);
  const readActiveEntry = async () => readEntry((await fetchBytes(
    origin, "/", maxMetadataBytes, /^text\/html(?:;|$)/i, deadline,
  )).toString("utf8"));
  const readActiveManifest = () => fetchBytes(
    origin, "/" + manifestName, maxMetadataBytes, /^application\/json(?:;|$)/i, deadline, true,
  );
  const [activeEntry, previousDocument] = await Promise.all([readActiveEntry(), readActiveManifest()]);
  // The first rollout can retain only the exact, previously verified PR #10
  // production build. A manifest supplied by a newer release always takes precedence.
  const previous = validateManifest(
    JSON.parse(previousDocument?.toString("utf8") ?? await readFile(bootstrapPath, "utf8")),
    activeEntry,
  );
  const current = validateManifest(
    JSON.parse(await readFile(path.join(directory, manifestName), "utf8")),
    readEntry(await readFile(path.join(directory, "index.html"), "utf8")),
  );
  const assetsDirectory = path.join(directory, "assets");
  const missing = [];
  for (const asset of previous.values()) {
    const local = current.get(asset.file);
    if (local && (local.bytes !== asset.bytes || local.sha256 !== asset.sha256)) {
      throw new Error("Release asset filename collision for " + asset.file + ".");
    }
    const filename = path.join(assetsDirectory, asset.file);
    const stat = await lstat(filename).catch((error) => {
      if (error.code === "ENOENT" && !local) return null;
      throw error;
    });
    if (stat === null) {
      missing.push(asset);
    } else if (!stat.isFile() || stat.size !== asset.bytes ||
        !matchAsset(await readFile(filename), asset)) {
      throw new Error("Release asset filename collision for " + asset.file + ".");
    }
  }

  const downloads = [];
  // Limit connection fan-out and verify the entire batch before copying files.
  for (let start = 0; start < missing.length; start += 4) {
    const group = await Promise.all(missing.slice(start, start + 4).map(async (asset) => {
      const mime = asset.file.endsWith(".js")
        ? /^(?:text|application)\/(?:java|ecma)script(?:;|$)/i
        : /^text\/css(?:;|$)/i;
      const bytes = await fetchBytes(origin, assetRoot + asset.file, asset.bytes, mime, deadline);
      if (!matchAsset(bytes, asset)) throw new Error("Release asset hash mismatch for " + asset.file + ".");
      return { file: asset.file, bytes };
    }));
    downloads.push(...group);
  }
  const [finalEntry, finalDocument] = await Promise.all([readActiveEntry(), readActiveManifest()]);
  const sameManifest = previousDocument === null
    ? finalDocument === null
    : finalDocument?.equals(previousDocument);
  if (finalEntry !== activeEntry || !sameManifest) {
    throw new Error("The active Studio release changed during asset retention. Retry the build.");
  }
  for (const { file, bytes } of downloads) {
    await writeFile(path.join(assetsDirectory, file), bytes, { flag: "wx" });
  }
  return downloads.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  const rootScoped = (process.env.BASE_PATH ?? "/") === "/";
  if (mode === "manifest") {
    if (rootScoped) await writeReleaseAssetManifest(publicDirectory);
  } else if (mode === "retain" && rootScoped) {
    const count = await retainPreviousReleaseAssets(publicDirectory);
    console.log("Retained " + count + " previous Studio build assets.");
  } else {
    throw new Error("Expected root-scoped deployment retention or manifest generation.");
  }
}
