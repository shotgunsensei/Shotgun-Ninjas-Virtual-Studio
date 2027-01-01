import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { publicationMedia, releaseBytes } from "./publication-media.mjs";
import {
  digest,
  readEntry,
  validateManifest,
  fetchBytes,
  matchAsset,
  productionOrigin,
} from "./release-assets.mjs";

const [version, githubMerge, replitRevision, retainedSha256] =
  process.argv.slice(2);
assert.match(version, /^\d+\.\d+\.\d+[\w.-]*$/);
for (const sha of [githubMerge, replitRevision])
  assert.match(sha, /^[0-9a-f]{40}$/);
assert.match(retainedSha256, /^[0-9a-f]{64}$/);
const githubTree = execFileSync("git", ["rev-parse", githubMerge + "^{tree}"], {
  encoding: "utf8",
}).trim();
const deadline = AbortSignal.timeout(420000);
const get = (url, max = 131072, mime = /^application\/json(?:;|$)/i) =>
  fetchBytes(productionOrigin, url, max, mime, deadline);
const stamp = await get("/studio-build.json");
const build = JSON.parse(stamp);
assert.equal(build.revision, replitRevision);
assert.equal(build.version, version);
assert.equal(new Date(build.builtAt).toISOString(), build.builtAt);
const entry = readEntry(String(await get("/", 131072, /^text\/html/i)));
const current = await get("/studio-release-assets.json"),
  old = await get("/studio-retained-release-assets.json");
assert.equal(digest(old), retainedSha256);
const active = validateManifest(JSON.parse(current), entry);
const prior = JSON.parse(old);
assert.match(prior.entry, /^\/assets\//);
assert.notEqual(prior.entry, entry);
const retained = validateManifest(prior, prior.entry);
const unique = new Map(active);
for (const [file, asset] of retained) {
  if (unique.has(file)) assert.deepEqual(asset, unique.get(file));
  unique.set(file, asset);
}
const work = [...unique.values()].map((asset) => async () => {
  const mime = asset.file.endsWith(".css")
    ? /^text\/css(?:;|$)/i
    : /^(?:text|application)\/(?:java|ecma)script(?:;|$)/i;
  assert(
    matchAsset(await get("/assets/" + asset.file, asset.bytes, mime), asset),
    asset.file,
  );
});
const publicFile = (path) =>
  readFile(new URL("../public/" + path, import.meta.url));
const piano = JSON.parse(await publicFile("shogun/manifest.json"));
const drums = JSON.parse(await publicFile("forge/manifest.json"));
const { sessions } = JSON.parse(
  await readFile(new URL("../src/lib/creative/sessions.json", import.meta.url)),
);
assert.equal(sessions.length, 7);
for (const session of sessions) {
  const bytes = await publicFile("sessions/" + session.file);
  assert.equal(bytes.length, session.bytes);
  assert.equal(digest(bytes), session.sha256);
}
const instruments = new Map();
for (const [pack, expected, banks, notice] of [
  ["hand", 48, 1, /^(?:LICENSE|README)\.txt$/],
  ["keys", 112, 1, /^(?:LICENSE|README\.md)$/],
  ["fret", 240, 4, /^[a-z0-9-]+\.txt$/],
  ["wind", 282, 5, /^(?:LICENSE|Readme\.txt|README\.md)$/],
  ["bow", 307, 4, /^(?:LICENSE|Readme\.txt|README\.md)$/],
]) {
  const manifest = JSON.parse(await publicFile(pack + "/manifest.json"));
  assert.equal(manifest.assets.length, expected);
  const add = (file, hash) => {
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert(!instruments.has(file), "Repeated pack file " + file);
    instruments.set(file, hash);
  };
  for (const item of manifest.assets)
    add(pack + "/" + item.sha256 + ".flac", item.sha256);
  for (const [name, hash] of Object.entries(manifest.notices)) {
    assert.match(name, notice);
    add(pack + "/" + name, hash);
  }
  assert.equal(Object.keys(manifest.previews).length, banks);
  for (const pair of Object.values(manifest.previews)) {
    for (const preview of [pair.dry, pair.mixed]) {
      assert.match(preview.file, /^[a-z-]+\.flac$/);
      assert(preview.file.startsWith(pack + "-"));
      add("demos/" + preview.file, preview.sha256);
      for (const alt of Object.values(preview.alternates ?? {})) {
        assert.match(alt.file, /^keys-neon-(dry|mixed)-(opus|vorbis)\.ogg$/);
        add("demos/" + alt.file, alt.sha256);
      }
    }
  }
}
const media = [
  "keys/manifest.json",
  "fret/manifest.json",
  "bow/manifest.json",
  "wind/manifest.json",
  "hand/manifest.json",
  ...instruments.keys(),
  ...sessions.map((item) => "sessions/" + item.file),
  "forge/manifest.json",
  "forge/LICENSE.txt",
  "forge/README.txt",
  ...drums.assets.map((item) => {
    assert.match(item.sha256, /^[0-9a-f]{64}$/);
    return "forge/" + item.sha256 + ".flac";
  }),
  "vault/catalog-v1.json",
  "demos/steinway.wav",
  "demos/piano-dry.flac",
  "demos/piano-mixed.flac",
  "demos/drums-dry.flac",
  "demos/drums-mixed.flac",
  "demos/shogun.wav",
  "shogun/manifest.json",
  "shogun/LICENSE",
  "shogun/README.md",
  ...piano.assets.map((item) => {
    assert.match(item.sha256, /^[a-f0-9]{64}$/);
    return "shogun/" + item.sha256 + ".flac";
  }),
];
const inventory = JSON.parse(
  await readFile(
    new URL(
      "../../../docs/evidence/qualification/inventory.json",
      import.meta.url,
    ),
  ),
);
const tree = execFileSync(
  "git",
  ["ls-tree", "--full-tree", "-r", "-l", "-z", githubMerge + ":artifacts/studio/public"],
  { encoding: "utf8" },
);
const { files, recordings, deliveredBytes, demos } = publicationMedia(
  tree,
  media,
  inventory,
);
for (const [path, expected] of files)
  work.push(async () => {
    const bytes = releaseBytes(path, await publicFile(path), expected);
    if (instruments.has(path))
      assert.equal(digest(bytes), instruments.get(path), path);
    assert.equal(
      digest(await get("/" + path, bytes.length, /.*/)),
      digest(bytes),
      path,
    );
  });
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (work.length) await work.shift()();
  }),
);
assert.deepEqual(
  await get("/studio-build.json"),
  stamp,
  "Release changed while checking",
);
console.log(
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      origin: productionOrigin,
      githubMerge,
      githubTree,
      build,
      entry,
      active: active.size,
      activeSha256: digest(current),
      retained: retained.size,
      retainedSha256,
      uniqueBundles: unique.size,
      mediaAndMetadata: files.size,
      libraryAudioFiles: recordings,
      deliveredBytes,
      demos,
    },
    null,
    2,
  ),
);
