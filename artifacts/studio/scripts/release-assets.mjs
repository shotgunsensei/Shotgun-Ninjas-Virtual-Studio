import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const publicDirectory = fileURLToPath(new URL("../dist/public/", import.meta.url));
const bootstrapPath = new URL("./pr10-release-assets.json", import.meta.url);
const productionOrigin = "https://shotgunninjas.studio";
const assetRoot = "/assets/";
const assetNamePattern = /^[\w][\w.-]*-[\w-]{8}\.(?:js|css)$/;
const manifestName = "studio-release-assets.json";
const retainedManifestName = "studio-retained-release-assets.json";
const firstPr11Entry = "/assets/index-Yq2zrrT3.js";
const maxAssets = 256;
const maxAssetBytes = 8 * 1024 * 1024;
const maxReleaseBytes = 16 * 1024 * 1024;
const maxMetadataBytes = 128 * 1024;

export { digest, readEntry, validateManifest, fetchBytes, matchAsset, productionOrigin };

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

export async function retainPreviousReleaseAssets(directory, origin = productionOrigin, recoverPredecessor) {
  let deadline = AbortSignal.timeout(90_000);
  const readActiveEntry = async () => readEntry((await fetchBytes(
    origin, "/", maxMetadataBytes, /^text\/html(?:;|$)/i, deadline,
  )).toString("utf8"));
  const readManifest = (name) => fetchBytes(
    origin, "/" + name, maxMetadataBytes, /^application\/json(?:;|$)/i, deadline, true,
  );
  const [activeEntry, activeDocument] = await Promise.all([readActiveEntry(), readManifest(manifestName)]);
  // The first rollout can retain only the exact, previously verified PR #10
  // production build. A manifest supplied by a newer release always takes precedence.
  const activeManifest = JSON.parse(activeDocument?.toString("utf8") ?? await readFile(bootstrapPath, "utf8"));
  validateManifest(activeManifest, activeEntry);
  const currentEntry = readEntry(await readFile(path.join(directory, "index.html"), "utf8"));
  const current = validateManifest(JSON.parse(await readFile(path.join(directory, manifestName), "utf8")), currentEntry);
  const republishing = activeEntry === currentEntry;
  let previousManifest = activeManifest;
  let retainedDocument;
  let recovery;
  if (republishing) {
    retainedDocument = await readManifest(retainedManifestName);
    if (retainedDocument) {
      previousManifest = JSON.parse(retainedDocument.toString("utf8"));
    } else {
      recovery = await recoverPredecessor?.(activeEntry);
      if (!recovery) return 0;
      previousManifest = recovery.manifest;
      deadline = AbortSignal.timeout(90_000);
    }
    if (previousManifest?.entry === activeEntry) throw new Error("Expected a distinct retained Studio release.");
  }
  if (typeof previousManifest?.entry !== "string" || !previousManifest.entry.startsWith(assetRoot)) {
    throw new Error("Invalid retained Studio entry.");
  }
  const previous = validateManifest(previousManifest, previousManifest.entry);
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
      const bytes = recovery
        ? recovery.assets.get(asset.file)
        : await fetchBytes(origin, assetRoot + asset.file, asset.bytes, mime, deadline);
      if (!bytes || !matchAsset(bytes, asset)) throw new Error("Release asset hash mismatch for " + asset.file + ".");
      return { file: asset.file, bytes };
    }));
    downloads.push(...group);
  }
  const [finalEntry, finalDocument, finalRetained] = await Promise.all([
    readActiveEntry(), readManifest(manifestName), republishing ? readManifest(retainedManifestName) : undefined,
  ]);
  const sameDocument = (before, after) => before ? after?.equals(before) : after === before;
  if (finalEntry !== activeEntry || !sameDocument(activeDocument, finalDocument) ||
      !sameDocument(retainedDocument, finalRetained)) {
    throw new Error("The active Studio release changed during asset retention. Retry the build.");
  }
  for (const { file, bytes } of downloads) {
    await writeFile(path.join(assetsDirectory, file), bytes, { flag: "wx" });
  }
  await writeFile(path.join(directory, retainedManifestName), JSON.stringify(previousManifest) + "\n", { flag: "wx" });
  return downloads.length;
}

async function recoverInitialPredecessor(activeEntry) {
  // The initial PR #11 publication rebuilt the output after asset retention.
  // Only recover this known deployment, from the pinned and verified PR #10 source.
  if (activeEntry !== firstPr11Entry) return undefined;
  const predecessorCommit = "5a70d04ff9edda9e0c549c9a08439c92e25eedde";
  const repository = "https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio.git";
  const manifest = JSON.parse(await readFile(bootstrapPath, "utf8"));
  const expected = validateManifest(manifest, "/assets/index-D6OHJTDt.js");
  const pnpm = process.env.npm_execpath;
  if (!pnpm || !/pnpm/i.test(path.basename(pnpm))) throw new Error("Use the Studio pnpm deploy build to recover PR #10.");
  const scratchRoot = path.resolve(tmpdir());
  const source = await mkdtemp(path.join(scratchRoot, "studio-pr10-rebuild-"));
  const options = {
    cwd: source,
    env: { ...process.env, CI: "true", NODE_ENV: "production", BASE_PATH: "/", GIT_TERMINAL_PROMPT: "0" },
    stdio: "inherit",
    timeout: 240_000,
  };
  try {
    execFileSync("git", ["init", "--quiet"], options);
    execFileSync("git", ["fetch", "--quiet", "--depth=1", repository, predecessorCommit], options);
    execFileSync("git", ["checkout", "--quiet", "--detach", predecessorCommit], options);
    execFileSync(process.execPath, [pnpm, "install", "--frozen-lockfile", "--prod=false"], options);
    execFileSync(process.execPath, [pnpm, "--filter", "@workspace/studio", "run", "build"], options);
    const assets = new Map();
    const assetsDirectory = path.join(source, "artifacts/studio/dist/public/assets");
    for (const asset of expected.values()) {
      const filename = path.join(assetsDirectory, asset.file);
      const stat = await lstat(filename);
      if (!stat.isFile() || stat.size !== asset.bytes) throw new Error("Unexpected PR #10 file: " + asset.file);
      const bytes = await readFile(filename);
      if (!matchAsset(bytes, asset)) throw new Error("PR #10 recovery hash mismatch for " + asset.file);
      assets.set(asset.file, bytes);
    }
    return { manifest, assets };
  } finally {
    if (path.dirname(source) === scratchRoot) await rm(source, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  const rootScoped = (process.env.BASE_PATH ?? "/") === "/";
  if (mode === "manifest") {
    if (rootScoped) await writeReleaseAssetManifest(publicDirectory);
  } else if (mode === "retain" && rootScoped) {
    const count = await retainPreviousReleaseAssets(publicDirectory, productionOrigin, recoverInitialPredecessor);
    console.log("Retained " + count + " previous Studio build assets.");
  } else {
    throw new Error("Expected root-scoped deployment retention or manifest generation.");
  }
}
