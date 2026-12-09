import { createHash } from "node:crypto";
import { lookup } from "node:dns";
import { createWriteStream } from "node:fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const MiB = 1024 * 1024;
const MAX_PACK_BYTES = 128 * MiB;
const MAX_DECODED_INSTRUMENT_BYTES = 40 * MiB;
const MAX_SAMPLE_BYTES = 20 * MiB;
const MAX_PREVIEW_BYTES = 16 * MiB;
const MAX_PREVIEW_START_MS = Math.floor(
  (MAX_SAMPLE_BYTES * 1000) / (22_050 * 2),
);
const PREVIEW_FADE_MS = 5;
const PREVIEW_PROCESSING = "Cropped PCM with short linear fades at both ends.";
const DOWNLOAD_TIMEOUT_MS = 30_000;
const STUDIO = fileURLToPath(new URL("../artifacts/studio/", import.meta.url));
const LICENSES = {
  "CC0-1.0": {
    url: "https://creativecommons.org/publicdomain/zero/1.0/",
    heading: /\bCC0\s+1\.0\s+Universal\b/iu,
  },
  "CC-BY-3.0": {
    url: "https://creativecommons.org/licenses/by/3.0/",
    heading: /\bAttribution\s+3\.0\s+Unported\b/iu,
  },
  "CC-BY-4.0": {
    url: "https://creativecommons.org/licenses/by/4.0/",
    heading: /\bAttribution\s+4\.0\s+International\b/iu,
  },
};
const RESTRICTIVE_NOTICE =
  /\bBY[-\s]+(?:NC|ND|SA)\b|\bAttribution[-\s]+(?:NonCommercial|NoDerivatives|ShareAlike)\b|\bnon[-\s]?commercial use only\b|\bredistribution (?:is )?prohibited\b/iu;
const NONPUBLIC_V4 = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
])
  NONPUBLIC_V4.addSubnet(address, prefix);

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function text(value, field) {
  requireValue(
    typeof value === "string" &&
      value.trim().length > 0 &&
      value.length <= 2048 &&
      !/[\u0000-\u001f\u007f]/u.test(value),
    `${field} must be a nonempty single line.`,
  );
  return value.trim();
}

function slug(value, field) {
  requireValue(
    typeof value === "string" &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value) &&
      value.length <= 64,
    `${field} must be a lowercase identifier of letters, digits and hyphens.`,
  );
  return value;
}

function httpsUrl(value, field) {
  const url = new URL(text(value, field));
  requireValue(
    url.protocol === "https:" && !url.username && !url.password,
    `${field} requires a public HTTPS reference.`,
  );
  return url.href;
}

function integer(value, min, max, field) {
  requireValue(
    Number.isInteger(value) && value >= min && value <= max,
    `${field} must be an integer from ${min} to ${max}.`,
  );
  return value;
}

function inside(root, path) {
  const key = relative(root, path);
  return !isAbsolute(key) && key !== ".." && !key.startsWith(`..${sep}`);
}

function portablePath(value, field) {
  const name = text(value, field);
  const parts = name.split("/");
  requireValue(
    parts.every(
      (part) =>
        part &&
        part !== "." &&
        part !== ".." &&
        !/[\\:<>"|?*]|[. ]$/u.test(part) &&
        !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part),
    ),
    `${field} must be a portable relative path inside the source directory.`,
  );
  return name;
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function readBounded(path, maxBytes) {
  requireValue(
    (await stat(path)).isFile(),
    `${basename(path)} must be a regular file.`,
  );
  const handle = await open(path, "r");
  try {
    const file = await handle.stat();
    const { size } = file;
    requireValue(
      file.isFile() && size > 0 && size <= maxBytes,
      `${basename(path)} must have between 1 and ${maxBytes} bytes.`,
    );
    const data = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await handle.read(
        data,
        offset,
        size - offset,
        offset,
      );
      requireValue(bytesRead > 0, `${basename(path)} changed while reading.`);
      offset += bytesRead;
    }
    requireValue(
      (await handle.stat()).size === size,
      `${basename(path)} changed while reading.`,
    );
    return data;
  } finally {
    await handle.close();
  }
}

function requireHash(sourcePath, expectedHash) {
  requireValue(
    typeof expectedHash === "string" && /^[a-f0-9]{64}$/u.test(expectedHash),
    `${sourcePath} requires a pinned SHA-256.`,
  );
}

function verifyHash(buffer, sourcePath, expectedHash) {
  requireValue(
    sha256(buffer) === expectedHash,
    `${sourcePath} SHA-256 does not match the reviewed input.`,
  );
  return buffer;
}

async function locateSource(root, sourcePath) {
  const candidate = resolve(root, sourcePath);
  for (
    let current = candidate;
    inside(root, current);
    current = dirname(current)
  ) {
    const entry = await lstat(current).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!entry && current !== root) continue;
    // Resolve the nearest existing ancestor too, so a missing file under a
    // link pointing outside the source directory is not eligible to fetch.
    const actual = await realpath(current);
    requireValue(
      inside(root, actual),
      `${sourcePath} resolves outside the source directory.`,
    );
    return current === candidate ? actual : null;
  }
  throw new Error(`${sourcePath} resolves outside the source directory.`);
}

function reviewedDownload(download, sourcePath) {
  if (download === undefined) return null;
  const url = new URL(httpsUrl(download?.url, `${sourcePath} download URL`));
  const host = url.hostname.replace(/\.$/u, "");
  requireValue(
    !url.port &&
      !url.hash &&
      host.includes(".") &&
      !isIP(host) &&
      !/\.(?:localhost|local|internal)$/iu.test(host),
    `${sourcePath} download needs a direct public HTTPS hostname on port 443.`,
  );
  return {
    url: url.href,
    bytes: integer(
      download.bytes,
      44,
      MAX_SAMPLE_BYTES,
      `${sourcePath} approved download bytes`,
    ),
  };
}

function lookupPublic(host, options, callback) {
  lookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const usable = addresses.filter(({ address, family }) =>
      family === 4
        ? !NONPUBLIC_V4.check(address)
        : /^[23][0-9a-f]{3}:/iu.test(address) &&
          !/^2001:(?:db8|2):/iu.test(address),
    );
    if (usable.length !== addresses.length || usable.length === 0) {
      return callback(
        new Error("Sample download resolved to a non-public address."),
      );
    }
    if (options.all) return callback(null, usable);
    return callback(null, usable[0].address, usable[0].family);
  });
}

async function downloadSample({ download, sourcePath, expectedHash }) {
  const scratch = await mkdtemp(join(tmpdir(), "sn-factory-fetch-"));
  const tempFile = join(scratch, "sample.wav");
  try {
    const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
    const response = await new Promise((resolve, reject) => {
      const request = https.get(
        download.url,
        {
          signal,
          lookup: lookupPublic,
          agent: false,
          rejectUnauthorized: true,
          headers: { "Accept-Encoding": "identity" },
        },
        resolve,
      );
      request.once("error", reject);
    });
    try {
      requireValue(
        response.statusCode === 200,
        `${sourcePath} download returned HTTP ${response.statusCode}. Use a reviewed direct URL without redirects.`,
      );
      const length = response.headers["content-length"];
      requireValue(
        length === undefined || length === String(download.bytes),
        `${sourcePath} download size does not match the reviewed byte count.`,
      );
      const encoding = response.headers["content-encoding"];
      requireValue(
        encoding === undefined || encoding === "identity",
        `${sourcePath} download must provide the original WAV bytes.`,
      );
      let received = 0;
      const limit = new Transform({
        transform(bytes, _encoding, next) {
          received += bytes.length;
          if (received > download.bytes)
            next(
              new Error(`${sourcePath} exceeded the reviewed download size.`),
            );
          else next(null, bytes);
        },
      });
      await pipeline(
        response,
        limit,
        createWriteStream(tempFile, { flags: "wx" }),
        { signal },
      );
      requireValue(
        received === download.bytes,
        `${sourcePath} download was shorter than the reviewed byte count.`,
      );
      return verifyHash(
        await readBounded(tempFile, download.bytes),
        sourcePath,
        expectedHash,
      );
    } finally {
      response.destroy();
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

function inspectPcmWave(buffer, label) {
  requireValue(
    buffer.length >= 44 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WAVE",
    `${label} must be a PCM RIFF/WAVE file.`,
  );
  const riffEnd = buffer.readUInt32LE(4) + 8;
  requireValue(riffEnd === buffer.length, `${label} has an invalid RIFF size.`);
  let format;
  let pcm;
  for (let offset = 12; offset < riffEnd; ) {
    requireValue(
      offset + 8 <= riffEnd,
      `${label} has a truncated chunk header.`,
    );
    const id = buffer.toString("ascii", offset, offset + 4);
    const end = offset + 8 + buffer.readUInt32LE(offset + 4);
    requireValue(end <= riffEnd, `${label} has a truncated ${id} chunk.`);
    const start = offset + 8;
    if (id === "fmt ") {
      requireValue(
        !format && end - start >= 16 && buffer.readUInt16LE(start) === 1,
        `${label} must use standard integer PCM.`,
      );
      format = {
        channels: integer(
          buffer.readUInt16LE(start + 2),
          1,
          2,
          `${label} channels`,
        ),
        sampleRate: integer(
          buffer.readUInt32LE(start + 4),
          22_050,
          192_000,
          `${label} sample rate`,
        ),
        bitsPerSample: buffer.readUInt16LE(start + 14),
      };
      requireValue(
        [16, 24, 32].includes(format.bitsPerSample),
        `${label} must use 16-, 24- or 32-bit integer PCM.`,
      );
      format.frameBytes = (format.channels * format.bitsPerSample) / 8;
      requireValue(
        buffer.readUInt16LE(start + 12) === format.frameBytes &&
          buffer.readUInt32LE(start + 8) ===
            format.sampleRate * format.frameBytes,
        `${label} PCM frame layout is inconsistent.`,
      );
    }
    if (id === "data") {
      requireValue(!pcm, `${label} contains multiple PCM data chunks.`);
      pcm = buffer.subarray(start, end);
    }
    // Some legacy WAVs omit the last padding byte. There is no subsequent
    // chunk to misalign when the complete payload ends at the RIFF boundary.
    offset = end === riffEnd ? end : end + ((end - start) % 2);
  }
  requireValue(
    format && pcm?.length > 0 && pcm.length % format.frameBytes === 0,
    `${label} contains no complete PCM frames.`,
  );
  // Include the playback format in the audio identity so metadata-only copies
  // collide without treating the same bytes at a different rate as equivalent.
  const { channels, sampleRate, bitsPerSample, frameBytes } = format;
  const pcmSha256 = createHash("sha256")
    .update(`${channels}:${sampleRate}:${bitsPerSample}\0`)
    .update(pcm)
    .digest("hex");
  return {
    channels,
    sampleRate,
    bitsPerSample,
    frames: pcm.length / frameBytes,
    pcmSha256,
    pcmData: pcm,
  };
}

function previewWindow(preview, sourcePath) {
  if (preview === undefined) return undefined;
  requireValue(
    preview && typeof preview === "object" && !Array.isArray(preview),
    `${sourcePath} preview requires startMs and durationMs.`,
  );
  return {
    startMs: integer(preview.startMs, 0, MAX_PREVIEW_START_MS, "Preview start"),
    durationMs: integer(preview.durationMs, 100, 3000, "Preview duration"),
  };
}

function renderPreview(
  { sourcePath, mapping, licenseId, expectedHash, preview },
  pcm,
  remainingBytes,
) {
  const { channels, sampleRate, bitsPerSample, pcmData } = pcm;
  const startFrame = Math.floor((preview.startMs * sampleRate) / 1000);
  const frames = Math.floor((preview.durationMs * sampleRate) / 1000);
  const fadeFrames = Math.round((PREVIEW_FADE_MS * sampleRate) / 1000);
  const sampleBytes = bitsPerSample / 8;
  const frameBytes = channels * sampleBytes;
  const dataBytes = frames * frameBytes;
  const bytes = 44 + dataBytes + (dataBytes % 2);
  requireValue(
    startFrame + frames <= pcm.frames,
    `${sourcePath} preview exceeds the source duration.`,
  );
  requireValue(
    bytes <= remainingBytes,
    "The reviewed batch exceeds the preview WAV budget.",
  );

  const buffer = Buffer.alloc(bytes);
  buffer.write("RIFF");
  buffer.writeUInt32LE(bytes - 8, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * frameBytes, 28);
  buffer.writeUInt16LE(frameBytes, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataBytes, 40);
  pcmData.copy(
    buffer,
    44,
    startFrame * frameBytes,
    (startFrame + frames) * frameBytes,
  );

  for (let frame = 0; frame < fadeFrames; frame++) {
    const gain = frame / (fadeFrames - 1);
    for (let channel = 0; channel < channels; channel++) {
      const head = 44 + frame * frameBytes + channel * sampleBytes;
      const tail =
        44 + (frames - 1 - frame) * frameBytes + channel * sampleBytes;
      buffer.writeIntLE(
        Math.round(buffer.readIntLE(head, sampleBytes) * gain),
        head,
        sampleBytes,
      );
      buffer.writeIntLE(
        Math.round(buffer.readIntLE(tail, sampleBytes) * gain),
        tail,
        sampleBytes,
      );
    }
  }

  const digest = sha256(buffer);
  return {
    buffer,
    entry: {
      instrument: mapping.instrument,
      sourcePath,
      sourceSha256: expectedHash,
      licenseId,
      startFrame,
      frames,
      fadeFrames,
      channels,
      sampleRate,
      bitsPerSample,
      processing: PREVIEW_PROCESSING,
      bytes,
      sha256: digest,
      file: `previews/${mapping.instrument}-${digest}.wav`,
    },
  };
}

function zone(sample) {
  const rootMidi = integer(sample.rootMidi, 0, 127, "Root pitch");
  const lowMidi = integer(sample.lowMidi, 0, rootMidi, "Lowest key");
  const highMidi = integer(sample.highMidi, rootMidi, 127, "Highest key");
  const lowVelocity = integer(sample.lowVelocity, 1, 127, "Lowest velocity");
  const highVelocity = integer(
    sample.highVelocity,
    lowVelocity,
    127,
    "Highest velocity",
  );
  return {
    instrument: slug(sample.instrument, "Instrument"),
    articulation: slug(sample.articulation, "Articulation"),
    rootMidi,
    lowMidi,
    highMidi,
    lowVelocity,
    highVelocity,
    roundRobin: integer(sample.roundRobin ?? 1, 1, 64, "Round robin"),
  };
}

async function verifyPack(specPath, fetchMissing) {
  const root = await realpath(dirname(specPath));
  const spec = JSON.parse(await readBounded(specPath, MiB));
  requireValue(
    spec?.schemaVersion === 1 &&
      Array.isArray(spec.licenses) &&
      Array.isArray(spec.samples),
    "Use schemaVersion 1 with source, licenses and samples.",
  );
  const source = {
    id: slug(spec.source?.id, "Source ID"),
    name: text(spec.source?.name, "Source name"),
    url: httpsUrl(spec.source?.url, "Source URL"),
    revision: text(spec.source?.revision, "Pinned source revision or edition"),
  };
  requireValue(
    spec.licenses.length > 0 && spec.licenses.length <= 32,
    "Provide one to 32 reviewed license records.",
  );
  const licenses = new Map();
  for (const license of spec.licenses) {
    const id = slug(license.id, "License record ID");
    requireValue(!licenses.has(id), `Duplicate license record ${id}.`);
    const spdx = text(license.spdx, "License identifier");
    requireValue(
      Object.hasOwn(LICENSES, spdx),
      `License ${spdx} is outside the factory intake allowlist.`,
    );
    requireValue(
      license.review === "approved" &&
        license.commercialUse === true &&
        license.sampleRedistribution === true &&
        license.adaptation === true,
      `${id} needs an explicit rights review covering commercial use, sample redistribution and adaptation.`,
    );
    const sourcePath = portablePath(
      license.evidencePath,
      "License evidence path",
    );
    requireHash(sourcePath, license.evidenceSha256);
    const local = await locateSource(root, sourcePath);
    requireValue(local, `Missing local license evidence ${sourcePath}.`);
    const buffer = verifyHash(
      await readBounded(local, 128 * 1024),
      sourcePath,
      license.evidenceSha256,
    );
    const evidence = buffer.toString("utf8");
    requireValue(
      LICENSES[spdx].heading.test(evidence),
      `${sourcePath} does not contain the declared ${spdx} license heading.`,
    );
    requireValue(
      !RESTRICTIVE_NOTICE.test(evidence),
      `${sourcePath} contains a restrictive license notice.`,
    );
    licenses.set(id, {
      buffer,
      entry: {
        id,
        spdx,
        licenseUrl: LICENSES[spdx].url,
        review: license.review,
        commercialUse: license.commercialUse,
        sampleRedistribution: license.sampleRedistribution,
        adaptation: license.adaptation,
        creator: text(license.creator, "Creator"),
        attribution: text(license.attribution, "Required attribution"),
        scope: text(
          license.scope,
          "Reviewed recordings covered by the license",
        ),
        evidenceUrl: httpsUrl(license.evidenceUrl, "License evidence URL"),
        evidenceSourcePath: sourcePath,
        evidenceSha256: license.evidenceSha256,
        evidenceFile: `licenses/${id}.txt`,
      },
    });
  }

  requireValue(
    spec.samples.length > 0 && spec.samples.length <= 2048,
    "Provide one to 2048 WAV assets per staging batch.",
  );
  const usedLicenses = new Set();
  const previewInstruments = new Set();
  const mappings = new Map();
  const plan = [];
  let totalBytes = 0;
  for (const sample of spec.samples) {
    const sourcePath = portablePath(sample.sourcePath, "Sample path");
    requireValue(
      sourcePath.toLowerCase().endsWith(".wav"),
      `${sourcePath} is unsupported. Supply a standard PCM WAV.`,
    );
    const licenseId = slug(sample.licenseId, "Sample license record ID");
    requireValue(
      licenses.has(licenseId),
      `${sourcePath} has no reviewed license record.`,
    );
    usedLicenses.add(licenseId);
    requireHash(sourcePath, sample.sha256);
    const download = reviewedDownload(sample.download, sourcePath);
    const mapping = zone(sample);
    const preview = previewWindow(sample.preview, sourcePath);
    if (preview) {
      requireValue(
        !previewInstruments.has(mapping.instrument),
        `Choose only one preview sample for ${mapping.instrument}.`,
      );
      previewInstruments.add(mapping.instrument);
    }
    const key = `${mapping.instrument}/${mapping.articulation}/${mapping.roundRobin}`;
    const siblings = mappings.get(key) ?? [];
    requireValue(
      !siblings.some(
        (other) =>
          mapping.lowMidi <= other.highMidi &&
          other.lowMidi <= mapping.highMidi &&
          mapping.lowVelocity <= other.highVelocity &&
          other.lowVelocity <= mapping.highVelocity,
      ),
      `${sourcePath} overlaps another key/velocity zone in ${key}.`,
    );
    siblings.push(mapping);
    mappings.set(key, siblings);
    const local = await locateSource(root, sourcePath);
    let bytes;
    if (local) {
      const file = await stat(local);
      requireValue(file.isFile(), `${sourcePath} must be a regular file.`);
      bytes = integer(
        file.size,
        1,
        MAX_SAMPLE_BYTES,
        `${sourcePath} source bytes`,
      );
      requireValue(
        !download || download.bytes === bytes,
        `${sourcePath} local byte count does not match the reviewed download.`,
      );
    } else {
      requireValue(
        fetchMissing && download,
        `Missing local ${sourcePath}. A reviewed download and --fetch-missing are required.`,
      );
      bytes = download.bytes;
    }
    totalBytes += bytes;
    requireValue(
      totalBytes <= MAX_PACK_BYTES,
      "The reviewed batch exceeds the source WAV budget.",
    );
    plan.push({
      local,
      download,
      sourcePath,
      expectedHash: sample.sha256,
      licenseId,
      mapping,
      preview,
      bytes,
    });
  }
  requireValue(
    usedLicenses.size === licenses.size,
    "Every reviewed license record must be referenced by at least one sample.",
  );

  const audioHashes = new Set();
  const decodedByInstrument = new Map();
  const samples = [];
  const previews = [];
  let previewBytes = 0;
  // Validate all present inputs before using the network for any missing WAV.
  for (const item of [
    ...plan.filter((item) => item.local),
    ...plan.filter((item) => !item.local),
  ]) {
    const {
      local,
      download,
      sourcePath,
      expectedHash,
      licenseId,
      mapping,
      bytes,
    } = item;
    const buffer = local
      ? verifyHash(await readBounded(local, bytes), sourcePath, expectedHash)
      : await downloadSample(item);
    requireValue(
      buffer.length === bytes,
      `${sourcePath} changed while reading.`,
    );
    const { pcmData, ...pcm } = inspectPcmWave(buffer, sourcePath);
    requireValue(
      !audioHashes.has(pcm.pcmSha256),
      `${sourcePath} duplicates another recording's PCM.`,
    );
    audioHashes.add(pcm.pcmSha256);
    const decodedBytes =
      (decodedByInstrument.get(mapping.instrument) ?? 0) +
      pcm.frames * pcm.channels * 4;
    requireValue(
      decodedBytes <= MAX_DECODED_INSTRUMENT_BYTES,
      `${mapping.instrument} exceeds the decoded source PCM budget.`,
    );
    decodedByInstrument.set(mapping.instrument, decodedBytes);
    if (item.preview) {
      const rendered = renderPreview(
        item,
        { ...pcm, pcmData },
        MAX_PREVIEW_BYTES - previewBytes,
      );
      previews.push(rendered);
      previewBytes += rendered.entry.bytes;
    }
    samples.push({
      buffer,
      entry: {
        ...mapping,
        ...pcm,
        sourcePath,
        licenseId,
        bytes,
        sha256: expectedHash,
        file: `audio/${expectedHash}.wav`,
        ...(download ? { downloadUrl: download.url } : {}),
      },
    });
  }

  const orderedLicenses = [...licenses.values()].sort((a, b) =>
    compare(a.entry.id, b.entry.id),
  );
  samples.sort((a, b) => compare(a.entry.file, b.entry.file));
  previews.sort((a, b) => compare(a.entry.instrument, b.entry.instrument));
  const manifest = {
    schemaVersion: 1,
    source,
    disposition: "staging",
    processing:
      "Original verified WAV bytes, without gain changes or format conversion.",
    totalBytes,
    licenses: orderedLicenses.map(({ entry }) => entry),
    samples: samples.map(({ entry }) => entry),
    ...(previews.length && {
      previewBytes,
      previews: previews.map(({ entry }) => entry),
    }),
  };
  return { manifest, licenses: orderedLicenses, samples, previews };
}

function compare(a, b) {
  return a < b ? -1 : Number(a > b);
}

async function stageDestination(destination) {
  const root = join(
    await realpath(dirname(destination)),
    basename(destination),
  );
  for (const folder of ["public", "dist"]) {
    const protectedPath = join(STUDIO, folder);
    const resolvedPath = await realpath(protectedPath).catch((error) => {
      if (error.code === "ENOENT") return protectedPath;
      throw error;
    });
    requireValue(
      !inside(protectedPath, root) && !inside(resolvedPath, root),
      "Stage outside Studio's public and build directories.",
    );
  }
  const existing = await lstat(root).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  requireValue(!existing, `EEXIST: stage directory already exists: ${root}`);
  return root;
}

async function writeStage(root, pack) {
  await mkdir(root);
  await mkdir(join(root, "audio"));
  await mkdir(join(root, "licenses"));
  for (const { entry, buffer } of pack.samples) {
    await writeFile(join(root, entry.file), buffer, { flag: "wx" });
  }
  for (const { entry, buffer } of pack.licenses) {
    await writeFile(join(root, entry.evidenceFile), buffer, { flag: "wx" });
  }
  if (pack.previews.length) {
    await mkdir(join(root, "previews"));
    for (const { entry, buffer } of pack.previews) {
      await writeFile(join(root, entry.file), buffer, { flag: "wx" });
    }
  }
  const attribution = pack.manifest.licenses.map(
    (license) =>
      `${license.id} — ${license.spdx}\nCreator: ${license.creator}\n${license.attribution}\n` +
      `Covered recordings: ${license.scope}\nSource terms: ${license.evidenceUrl}\nLicense: ${license.licenseUrl}\n`,
  );
  const previewAttribution = pack.previews.map(
    ({ entry }) =>
      `${entry.file}\nSource: ${entry.sourcePath} (${entry.licenseId})\nChanges: ${entry.processing}\n`,
  );
  await writeFile(
    join(root, "ATTRIBUTION.txt"),
    pack.previews.length
      ? `${attribution.join("\n")}\nSource audio files are unmodified.\n\n${previewAttribution.join("\n")}`
      : `${attribution.join("\n")}\nAudio files are unmodified.\n`,
    { flag: "wx" },
  );
  // A directory containing an interrupted write has no completed manifest.
  const pendingManifest = join(root, "MANIFEST.pending.json");
  await writeFile(
    pendingManifest,
    `${JSON.stringify(pack.manifest, null, 2)}\n`,
    { flag: "wx" },
  );
  await rename(pendingManifest, join(root, "MANIFEST.json"));
}

try {
  const { values, positionals } = parseArgs({
    options: { "fetch-missing": { type: "boolean" } },
    allowPositionals: true,
  });
  const [spec, output, ...extra] = positionals;
  requireValue(
    spec && extra.length === 0,
    "Usage: node scripts/stage-factory-samples.mjs [--fetch-missing] <reviewed-source.json> [new-stage-directory]",
  );
  const destination = output ? await stageDestination(resolve(output)) : null;
  const pack = await verifyPack(resolve(spec), values["fetch-missing"]);
  if (destination) await writeStage(destination, pack);
  process.stdout.write(
    `${output ? "Staged" : "Verified"} ${pack.manifest.samples.length} WAV files (${pack.manifest.totalBytes} bytes).\n`,
  );
} catch (error) {
  process.stderr.write(`Factory sample intake failed: ${error.message}\n`);
  process.exitCode = 1;
}
