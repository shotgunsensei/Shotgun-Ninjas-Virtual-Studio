import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { retainPreviousReleaseAssets, writeReleaseAssetManifest } from "./release-assets.mjs";
import { createStaticReleaseHandler } from "./static-release-server.mjs";

const manifestFilename = "studio-release-assets.json";
const retainedManifestFilename = "studio-retained-release-assets.json";
const oldEntry = "index-11111111.js";
const oldPanel = "Panel-11111111.js";
const oldCss = "Panel-11111111.css";
const middleEntry = "index-22222222.js";
const middlePanel = "Panel-22222222.js";
const currentEntry = "index-33333333.js";

async function makeRelease(t: TestContext, entry: string, files: Record<string, string>) {
  const directory = await mkdtemp(path.join(tmpdir(), "studio-release-assets-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const assets = path.join(directory, "assets");
  await mkdir(assets);
  await writeFile(path.join(directory, "index.html"), '<script crossorigin src="/assets/' +
    entry + '" type="module"></script>');
  for (const [filename, value] of Object.entries({ [entry]: "console.log('entry');", ...files })) {
    await writeFile(path.join(assets, filename), value);
  }
  const manifest = await writeReleaseAssetManifest(directory);
  return { directory, assets, manifest };
}

async function serveRelease(t: TestContext, publicDir: string, beforeRequest?: (url?: string) => Promise<void>) {
  const serve = createStaticReleaseHandler({ publicDir, rewrites: [] });
  const server = createServer(async (request, response) => {
    await beforeRequest?.(request.url);
    await serve(request, response);
  });
  t.after(async () => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return "http://127.0.0.1:" + address.port;
}

test("an uncached old panel and stylesheet survive one fresh static deployment", async (t) => {
  const old = await makeRelease(t, oldEntry, {
    [oldPanel]: "export default 'old panel';",
    [oldCss]: ".test-panel { display: grid; }",
    "diagnostic-11111111.js.map": "excluded map",
  });
  assert.deepEqual(old.manifest.assets.map((asset) => asset.file), [oldCss, oldPanel, oldEntry].sort());
  const middle = await makeRelease(t, middleEntry, { [middlePanel]: "export default 'middle panel';" });
  const current = await makeRelease(t, currentEntry, {});

  assert.equal(await retainPreviousReleaseAssets(middle.directory, await serveRelease(t, old.directory)), 3);
  const middleOrigin = await serveRelease(t, middle.directory);
  assert.equal(await (await fetch(middleOrigin + "/assets/" + oldPanel)).text(), "export default 'old panel';");
  assert.equal(await (await fetch(middleOrigin + "/assets/" + oldCss)).text(), ".test-panel { display: grid; }");
  assert.equal((await fetch(middleOrigin + "/assets/diagnostic-11111111.js.map")).status, 404);
  assert.deepEqual(await (await fetch(middleOrigin + "/" + manifestFilename)).json(), middle.manifest);
  await assert.rejects(writeReleaseAssetManifest(middle.directory), { code: "EEXIST" });

  const republish = await makeRelease(t, middleEntry, { [middlePanel]: "export default 'middle panel';" });
  assert.equal(await retainPreviousReleaseAssets(republish.directory, middleOrigin), 3);
  assert.deepEqual(JSON.parse(await readFile(path.join(republish.directory, retainedManifestFilename), "utf8")), old.manifest);
  assert.equal(await readFile(path.join(republish.assets, oldPanel), "utf8"), "export default 'old panel';");

  assert.equal(await retainPreviousReleaseAssets(current.directory, middleOrigin), 2);
  const currentOrigin = await serveRelease(t, current.directory);
  assert.equal(await (await fetch(currentOrigin + "/assets/" + middlePanel)).text(), "export default 'middle panel';");
  assert.equal((await fetch(currentOrigin + "/assets/" + oldPanel)).status, 404);
  assert.equal((await fetch(currentOrigin + "/assets/" + oldCss)).status, 404);
  assert.deepEqual(await (await fetch(currentOrigin + "/" + manifestFilename)).json(), current.manifest);
});

test("a same-release repair restores a hash-verified archived build after the published files are lost", async (t) => {
  const old = await makeRelease(t, oldEntry, { [oldPanel]: "archived panel" });
  const live = await makeRelease(t, middleEntry, {});
  const candidate = await makeRelease(t, middleEntry, {});
  const origin = await serveRelease(t, live.directory);
  const assets = new Map(await Promise.all(old.manifest.assets.map(async ({ file }) =>
    [file, await readFile(path.join(old.assets, file))] as const,
  )));
  const recover = async (entry: string) => {
    assert.equal(entry, live.manifest.entry);
    return { manifest: old.manifest, assets };
  };

  assert.equal((await fetch(origin + "/assets/" + oldPanel)).status, 404);
  assets.set(oldPanel, Buffer.from("tampered"));
  await assert.rejects(retainPreviousReleaseAssets(candidate.directory, origin, recover), /hash mismatch/);
  await assert.rejects(readFile(path.join(candidate.assets, oldEntry)), { code: "ENOENT" });
  assets.set(oldPanel, Buffer.from("archived panel"));
  assert.equal(await retainPreviousReleaseAssets(candidate.directory, origin, recover), 2);
  assert.equal(await readFile(path.join(candidate.assets, oldPanel), "utf8"), "archived panel");
  assert.deepEqual(JSON.parse(await readFile(path.join(candidate.directory, retainedManifestFilename), "utf8")), old.manifest);
});

test("rejects malformed, duplicate, and wrong-release manifests before copying", async (t) => {
  const old = await makeRelease(t, oldEntry, { [oldPanel]: "original" });
  const current = await makeRelease(t, currentEntry, {});
  const origin = await serveRelease(t, old.directory);
  const manifestFile = path.join(old.directory, manifestFilename);
  const candidateAsset = old.manifest.assets[0];
  const malformed = [
    { ...old.manifest, entry: "/assets/" + middleEntry },
    { ...old.manifest, assets: [...old.manifest.assets, candidateAsset] },
    { ...old.manifest, assets: [...old.manifest.assets, { ...candidateAsset, file: "../" + oldPanel }] },
    { ...old.manifest, assets: [...old.manifest.assets, { ...candidateAsset, file: "Huge-12345678.js", bytes: 99_999_999 }] },
  ];
  for (const badManifest of malformed) {
    await writeFile(manifestFile, JSON.stringify(badManifest));
    await assert.rejects(retainPreviousReleaseAssets(current.directory, origin), /Invalid/);
    await assert.rejects(readFile(path.join(current.assets, oldPanel)), { code: "ENOENT" });
  }
});

test("rejects a changed asset and leaves its validated siblings uncopied", async (t) => {
  const old = await makeRelease(t, oldEntry, { [oldPanel]: "original", [oldCss]: ".class{}" });
  const current = await makeRelease(t, currentEntry, {});
  await writeFile(path.join(old.assets, oldPanel), "tampered");
  await assert.rejects(retainPreviousReleaseAssets(current.directory, await serveRelease(t, old.directory)), /hash mismatch/);
  await assert.rejects(readFile(path.join(current.assets, oldCss)), { code: "ENOENT" });
  await assert.rejects(readFile(path.join(current.assets, oldEntry)), { code: "ENOENT" });
  await assert.rejects(readFile(path.join(current.assets, oldPanel)), { code: "ENOENT" });
});

test("rejects a filename collision without overwriting the new build", async (t) => {
  const old = await makeRelease(t, oldEntry, { [oldPanel]: "earlier content" });
  const current = await makeRelease(t, currentEntry, { [oldPanel]: "different content" });
  await assert.rejects(retainPreviousReleaseAssets(current.directory, await serveRelease(t, old.directory)), /filename collision/);
  assert.equal(await readFile(path.join(current.assets, oldPanel), "utf8"), "different content");
  await assert.rejects(readFile(path.join(current.assets, oldEntry)), { code: "ENOENT" });
});

test("does not copy a predecessor if its manifest changes during staging", async (t) => {
  const old = await makeRelease(t, oldEntry, { [oldPanel]: "original" });
  const current = await makeRelease(t, currentEntry, {});
  const newerManifest = { ...old.manifest, assets: old.manifest.assets.filter((asset) => asset.file !== oldPanel) };
  let manifestRequests = 0;
  const origin = await serveRelease(t, old.directory, async (url) => {
    if (url === "/" + manifestFilename && ++manifestRequests === 2) {
      await writeFile(path.join(old.directory, manifestFilename), JSON.stringify(newerManifest));
    }
  });
  await assert.rejects(retainPreviousReleaseAssets(current.directory, origin), /release changed/);
  await assert.rejects(readFile(path.join(current.assets, oldPanel)), { code: "ENOENT" });
});
