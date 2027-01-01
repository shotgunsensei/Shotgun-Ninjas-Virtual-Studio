import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// Coverage is derived from the merge, including older libraries with no bank card.
// Never issue a request for an arbitrary path supplied by a manifest.
export function publicationMedia(tree, required, inventory) {
  const files = new Map();
  let recordings = 0,
    deliveredBytes = 0,
    demos = 0;
  for (const row of tree.split("\0")) {
    if (!row) continue;
    const match = /^100644 blob ([a-f0-9]{40}) +(\d+)\t(.+)$/.exec(row);
    assert(match, "Unexpected public Git object");
    const [, id, length, path] = match;
    const folder = path.split("/")[0];
    if (
      !/^(acoustic|afterglow|samples|vault|forge|shogun|hand|fret|bow|wind|keys|demos|sessions)$/.test(
        folder,
      )
    )
      continue;
    assert(
      path.split("/").every((part) => /^[\w][\w .()+-]*$/.test(part)),
      path,
    );
    assert(!files.has(path), path);
    files.set(path, { id, bytes: Number(length) });
    if (/\.(wav|flac|ogg)$/.test(path)) {
      if (folder === "demos") demos++;
      else {
        recordings++;
        deliveredBytes += Number(length);
      }
    }
  }
  for (const path of required)
    assert(files.has(path), "Not tracked at release revision: " + path);
  assert.equal(
    recordings,
    inventory.deliveredFiles,
    "Run instrument-inventory.py",
  );
  assert.equal(
    deliveredBytes,
    inventory.deliveredBytes,
    "Recording inventory changed",
  );
  return { files, recordings, deliveredBytes, demos };
}

// Text in Windows checkouts may have CRLF. Only accept normalized bytes when
// they match the release Git object exactly. Never normalize binary content.
export function releaseBytes(path, bytes, expected) {
  const matches = (data) =>
    data.length === expected.bytes &&
    createHash("sha1")
      .update("blob " + data.length + "\0")
      .update(data)
      .digest("hex") === expected.id;
  if (matches(bytes)) return bytes;
  if (!/\.(wav|flac|ogg)$/.test(path)) {
    const normalized = Buffer.from(
      bytes.toString("utf8").replaceAll("\r\n", "\n"),
    );
    if (matches(normalized)) return normalized;
  }
  throw new Error("Local file differs from release tree: " + path);
}
