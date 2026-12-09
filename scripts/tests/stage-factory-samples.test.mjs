import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

const exec = promisify(execFile);
const cli = fileURLToPath(
  new URL("../stage-factory-samples.mjs", import.meta.url),
);
const hash = (buffer) => createHash("sha256").update(buffer).digest("hex");
const mockDownload = `
import dns from "node:dns";
import { EventEmitter } from "node:events";
import { appendFileSync } from "node:fs";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
const fixture = JSON.parse(process.env.STUDIO_MOCK_DOWNLOAD);
dns.lookup = (_, options, callback) => {
  if (!options.all) throw new Error("Expected explicit DNS address validation");
  callback(null, [{ address: fixture.address, family: fixture.family ?? 4 }]);
};
syncBuiltinESMExports();
https.get = (url, options, receive) => {
  if (!options.signal || !options.rejectUnauthorized || options.agent !== false ||
    options.headers["Accept-Encoding"] !== "identity") throw new Error("Unsafe request options");
  appendFileSync(fixture.log, url + "\\n");
  const request = new EventEmitter();
  queueMicrotask(() => options.lookup(new URL(url).hostname, { all: true }, (error) => {
    if (error) request.emit("error", error);
    else receive(Object.assign(Readable.from(fixture.chunks.map(chunk => Buffer.from(chunk, "base64"))), {
      headers: fixture.headers, statusCode: fixture.status,
    }));
  }));
  return request;
};
`;

function wave(frames, withMetadata = false) {
  const pcm = Buffer.alloc(frames.length * 2);
  frames.forEach((sample, index) => pcm.writeInt16LE(sample, index * 2));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length + (withMetadata ? 10 : 0), 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(44_100, 24);
  header.writeUInt32LE(88_200, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  if (!withMetadata) return Buffer.concat([header, pcm]);
  const metadata = Buffer.alloc(10);
  metadata.write("JUNK");
  metadata.writeUInt32LE(2, 4);
  return Buffer.concat([header, pcm, metadata]);
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "sn-factory-stage-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "source.json");
  const stage = join(root, "stage");
  const soft = wave([0, 500, -700]);
  const loud = wave([0, 5000, -7000]);
  const evidence = Buffer.from(
    "Creative Commons Legal Code\nCC0 1.0 Universal\nTest fixture only.\n",
  );
  await writeFile(join(root, "soft.wav"), soft);
  await writeFile(join(root, "loud.wav"), loud);
  await writeFile(join(root, "LICENSE.txt"), evidence);
  const spec = {
    schemaVersion: 1,
    source: {
      id: "fixture-source",
      name: "Fixture Source",
      url: "https://example.invalid/sound",
      revision: "fixture-v1",
    },
    licenses: [
      {
        id: "fixture-cc0",
        spdx: "CC0-1.0",
        review: "approved",
        commercialUse: true,
        sampleRedistribution: true,
        adaptation: true,
        creator: "Fixture creator",
        attribution: "Test fixture only",
        scope: "Fixture soft and loud recordings",
        evidencePath: "LICENSE.txt",
        evidenceUrl: "https://example.invalid/license",
        evidenceSha256: hash(evidence),
      },
    ],
    samples: [
      {
        sourcePath: "soft.wav",
        sha256: hash(soft),
        lowVelocity: 1,
        highVelocity: 63,
      },
      {
        sourcePath: "loud.wav",
        sha256: hash(loud),
        lowVelocity: 64,
        highVelocity: 127,
      },
    ].map((sample) => ({
      ...sample,
      licenseId: "fixture-cc0",
      instrument: "fixture-piano",
      articulation: "sustain",
      rootMidi: 60,
      lowMidi: 59,
      highMidi: 61,
    })),
  };
  return {
    root,
    path,
    stage,
    spec,
    soft,
    loud,
    evidence,
    async run(output = stage, { fetchMissing = false, network } = {}) {
      await writeFile(path, JSON.stringify(spec));
      const args = [];
      const env = { ...process.env };
      if (network) {
        const preload = join(root, "mock-download.mjs");
        const scratch = join(root, "downloads");
        await mkdir(scratch, { recursive: true });
        await writeFile(preload, mockDownload);
        args.push("--import", pathToFileURL(preload).href);
        env.TMP = env.TEMP = env.TMPDIR = scratch;
        env.STUDIO_MOCK_DOWNLOAD = JSON.stringify({
          log: join(root, "requests.txt"),
          status: 200,
          address: "8.8.8.8",
          headers: {},
          chunks: [soft.toString("base64")],
          ...network,
        });
      }
      args.push(cli);
      if (fetchMissing) args.push("--fetch-missing");
      args.push(path);
      if (output) args.push(output);
      return exec(process.execPath, args, { env });
    },
  };
}

async function expectRejected(f, error) {
  await assert.rejects(
    f.run(),
    (result) => result.code === 1 && error.test(result.stderr),
  );
  await assert.rejects(stat(f.stage), { code: "ENOENT" });
}

test("stages deterministic metadata, evidence and unchanged audio", async (t) => {
  const f = await fixture(t);
  assert.match((await f.run(null)).stdout, /Verified 2 WAV files/);
  await assert.rejects(stat(f.stage), { code: "ENOENT" });
  assert.match((await f.run()).stdout, /Staged 2 WAV files/);
  const bytes = await readFile(join(f.stage, "MANIFEST.json"));
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.disposition, "staging");
  assert.equal(manifest.totalBytes, f.soft.length + f.loud.length);
  for (const sample of manifest.samples) {
    assert.equal(sample.rootMidi, 60);
    assert.equal(sample.roundRobin, 1);
    assert.equal(sample.licenseId, manifest.licenses[0].id);
    assert.equal(sample.frames, 3);
    const correct = sample.lowVelocity === 1 ? f.soft : f.loud;
    assert.deepEqual(await readFile(join(f.stage, sample.file)), correct);
  }
  assert.deepEqual(
    await readFile(join(f.stage, manifest.licenses[0].evidenceFile)),
    f.evidence,
  );
  assert.match(
    await readFile(join(f.stage, "ATTRIBUTION.txt"), "utf8"),
    /Fixture creator/,
  );
  const second = join(f.root, "second");
  f.spec.samples.reverse();
  await f.run(second);
  assert.deepEqual(await readFile(join(second, "MANIFEST.json")), bytes);
});

test("rejects unreviewed or restricted rights and mismatched evidence", async (t) => {
  const f = await fixture(t);
  const license = f.spec.licenses[0];
  license.sampleRedistribution = false;
  await expectRejected(f, /explicit rights review/);
  license.sampleRedistribution = true;
  license.spdx = "CC-BY-NC-4.0";
  await expectRejected(f, /outside the factory intake allowlist/);
  license.spdx = "CC0-1.0";
  await writeFile(join(f.root, "LICENSE.txt"), "Unexpected replacement");
  await expectRejected(f, /SHA-256 does not match/);
  const restrictive = Buffer.from(
    "CC0 1.0 Universal\nSample redistribution is prohibited.\n",
  );
  await writeFile(join(f.root, "LICENSE.txt"), restrictive);
  license.evidenceSha256 = hash(restrictive);
  await expectRejected(f, /restrictive license notice/);
});

test("rejects unmatched license records, path traversal and unpinned audio", async (t) => {
  const f = await fixture(t);
  const sample = f.spec.samples[0];
  sample.licenseId = "missing";
  await expectRejected(f, /no reviewed license record/);
  sample.licenseId = "fixture-cc0";
  sample.sourcePath = "../outside.wav";
  await expectRejected(f, /portable relative path/);
  sample.sourcePath = "soft.wav";
  sample.sha256 = hash(f.loud);
  await expectRejected(f, /SHA-256 does not match/);
});

test("rejects a source link that resolves outside the reviewed directory", async (t) => {
  const f = await fixture(t);
  const outside = await mkdtemp(join(tmpdir(), "sn-factory-outside-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, "soft.wav"), f.soft);
  await symlink(outside, join(f.root, "redirect"), "junction");
  f.spec.samples[0].sourcePath = "redirect/soft.wav";
  await expectRejected(f, /resolves outside the source directory/);
});

test("rejects duplicate PCM wrapped in different WAV metadata", async (t) => {
  const f = await fixture(t);
  const sameAudio = wave([0, 500, -700], true);
  assert.notEqual(hash(sameAudio), hash(f.soft));
  await writeFile(join(f.root, "loud.wav"), sameAudio);
  f.spec.samples[1].sha256 = hash(sameAudio);
  await expectRejected(f, /duplicates another recording's PCM/);
});

test("rejects overlapping zones, invalid WAV data and an existing stage", async (t) => {
  const f = await fixture(t);
  f.spec.samples[1].lowVelocity = 63;
  await expectRejected(f, /overlaps another key\/velocity zone/);
  f.spec.samples[1].lowVelocity = 64;
  const invalid = Buffer.from(f.soft);
  invalid.writeUInt32LE(80_000, 40);
  await writeFile(join(f.root, "soft.wav"), invalid);
  f.spec.samples[0].sha256 = hash(invalid);
  await expectRejected(f, /truncated data chunk/);
  await writeFile(join(f.root, "soft.wav"), f.soft);
  f.spec.samples[0].sha256 = hash(f.soft);
  await mkdir(f.stage);
  await writeFile(join(f.stage, "marker"), "keep existing stage");
  await assert.rejects(
    f.run(),
    (error) => error.code === 1 && /EEXIST/.test(error.stderr),
  );
  assert.equal(
    await readFile(join(f.stage, "marker"), "utf8"),
    "keep existing stage",
  );
  await assert.rejects(stat(join(f.stage, "MANIFEST.json")), {
    code: "ENOENT",
  });
});

async function offerDownload(f) {
  const url = "https://example.invalid/soft.wav";
  f.spec.samples[0].download = { url, bytes: f.soft.length };
  await rm(join(f.root, "soft.wav"));
  return url;
}

test("network acquisition is explicit and keeps verified downloaded bytes out of the source directory", async (t) => {
  const f = await fixture(t);
  const url = await offerDownload(f);
  const requests = join(f.root, "requests.txt");
  await assert.rejects(
    f.run(f.stage, { network: {} }),
    /Missing local soft\.wav/,
  );
  await assert.rejects(stat(requests), { code: "ENOENT" });
  await f.run(f.stage, { fetchMissing: true, network: {} });
  assert.equal(await readFile(requests, "utf8"), `${url}\n`);
  await assert.rejects(stat(join(f.root, "soft.wav")), { code: "ENOENT" });
  const manifest = JSON.parse(await readFile(join(f.stage, "MANIFEST.json")));
  const sample = manifest.samples.find(
    (entry) => entry.sourcePath === "soft.wav",
  );
  assert.equal(sample.downloadUrl, url);
  assert.deepEqual(await readFile(join(f.stage, sample.file)), f.soft);
  assert.deepEqual(await readdir(join(f.root, "downloads")), []);
});

test("verifies every evidence and local input before opening network connections", async (t) => {
  const f = await fixture(t);
  await offerDownload(f);
  const opts = { fetchMissing: true, network: {} };
  f.spec.samples[1].licenseId = "missing-license";
  await assert.rejects(f.run(f.stage, opts), /no reviewed license record/);
  f.spec.samples[1].licenseId = f.spec.licenses[0].id;
  await writeFile(join(f.root, "LICENSE.txt"), "Conflicting source license");
  await assert.rejects(f.run(f.stage, opts), /SHA-256 does not match/);
  await writeFile(join(f.root, "LICENSE.txt"), f.evidence);
  await writeFile(join(f.root, "loud.wav"), f.soft);
  await assert.rejects(f.run(f.stage, opts), /SHA-256 does not match/);
  await assert.rejects(stat(join(f.root, "requests.txt")), { code: "ENOENT" });
  await assert.rejects(stat(f.stage), { code: "ENOENT" });
});

test("rejects unsafe outbound targets, redirects, response size errors and wrong audio hashes", async (t) => {
  const f = await fixture(t);
  const url = await offerDownload(f);
  const download = f.spec.samples[0].download;
  async function reject(network, message) {
    await assert.rejects(
      f.run(f.stage, { fetchMissing: true, network }),
      message,
    );
    await assert.rejects(stat(f.stage), { code: "ENOENT" });
  }
  download.url = "http://example.invalid/soft.wav";
  await reject({}, /requires a public HTTPS reference/);
  download.url = "https://127.0.0.1/soft.wav";
  await reject({}, /direct public HTTPS hostname/);
  download.url = url;
  await reject({ address: "192.168.0.1" }, /non-public address/);
  await reject({ address: "::1", family: 6 }, /non-public address/);
  await reject(
    { status: 302, headers: { location: "https://other.invalid/soft.wav" } },
    /HTTP 302/,
  );
  await reject(
    { headers: { "content-length": String(f.soft.length + 1) } },
    /download size does not match/,
  );
  await reject(
    { chunks: [f.soft.toString("base64"), "AA=="] },
    /exceeded the reviewed download size/,
  );
  await reject(
    { chunks: [f.soft.subarray(0, 8).toString("base64")] },
    /shorter than the reviewed byte count/,
  );
  await reject(
    { chunks: [f.loud.toString("base64")] },
    /SHA-256 does not match/,
  );
  const requests = await readFile(join(f.root, "requests.txt"), "utf8");
  assert.ok(
    requests
      .trim()
      .split("\n")
      .every((target) => target === url),
  );
  assert.deepEqual(await readdir(join(f.root, "downloads")), []);
});
