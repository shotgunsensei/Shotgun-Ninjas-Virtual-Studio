import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { publicationMedia, releaseBytes } from "./publication-media.mjs";

const id = createHash("sha1").update("blob 2\0A\n").digest("hex");
const entry = (path: string) => "100644 blob " + id + "  2\t" + path + "\0";
const inventory = { deliveredFiles: 1, deliveredBytes: 2 };
const tree = [
  "acoustic/audio/sample.wav",
  "afterglow/Ivy Audio.txt",
  "demos/riff.flac",
  "images/test.png",
]
  .map(entry)
  .join("");

test("release includes legacy media and credits but separates demos", () => {
  const result = publicationMedia(tree, ["demos/riff.flac"], inventory);
  assert.equal(result.files.size, 3);
  assert.equal(result.recordings, 1);
  assert.equal(result.demos, 1);
  assert(result.files.has("afterglow/Ivy Audio.txt"));
  assert.throws(() => publicationMedia(tree, ["vault/missing.wav"], inventory));
  assert.throws(() =>
    publicationMedia(tree + entry("vault/../test.wav"), [], inventory),
  );
  assert.throws(() =>
    publicationMedia(tree + entry("hand/file.flac"), [], inventory),
  );
  assert.throws(() =>
    publicationMedia(tree + entry("keys/attack.flac"), [], inventory),
  );
  assert.equal(publicationMedia(tree + entry("demos/preview.ogg"), [], inventory).demos, 2);
  assert.throws(() =>
    publicationMedia(tree, [], { ...inventory, deliveredBytes: 3 }),
  );
});

test("normalize Windows notices only with proof of Git byte identity", () => {
  const expected = { id, bytes: 2 };
  assert.deepEqual(
    releaseBytes("notes.txt", Buffer.from("A\r\n"), expected),
    Buffer.from("A\n"),
  );
  assert.throws(() => releaseBytes("notes.txt", Buffer.from("B\n"), expected));
  assert.throws(() => releaseBytes("test.wav", Buffer.from("A\r\n"), expected));
  assert.throws(() => releaseBytes("test.flac", Buffer.from("B\n"), expected));
});
