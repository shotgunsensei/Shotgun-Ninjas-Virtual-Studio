import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { fetchRecording, readVaultBytes, verifiedDuration } from "../src/lib/creative/recordingAudio";
import type { VaultRecording } from "../src/lib/creative/recordingCatalog";
import { vaultWav } from "../src/lib/creative/vault";

function fixture(seed: number, frames = 1000) {
  const data = new Uint8Array(44 + frames * 2);
  data.set(new Uint8Array(vaultWav(new Float32Array([0]))));
  const header = new DataView(data.buffer);
  header.setUint32(4, data.length - 8, true);
  header.setUint32(40, data.length - 44, true);
  header.setInt16(44, seed, true);
  const item: VaultRecording = {
    id: String(seed), name: "Test recording", creator: "Studio", collection: "Fixture", license: "CC0-1.0",
    instrument: "Test", kind: "sample", sampleRate: 44100, channels: 1, tags: [], peaks: [],
    durationSec: Number((frames / 44100).toFixed(3)), bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
  return { item, data };
}

const signal = () => new AbortController().signal;

test("a progressing WAV can exceed 30 seconds but a stalled body times out", async t => {
  const { item, data } = fixture(850);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(controller) { stream = controller; },
  })));
  const pending = fetchRecording(item, signal());
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(25_000);
  stream.enqueue(data.slice(0, 1024));
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(25_000);
  stream.enqueue(data.slice(1024));
  stream.close();
  assert.equal((await pending).size, data.length);
  const stalled = fetchRecording(fixture(851).item, signal());
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(30_001);
  await assert.rejects(stalled, /stalled/);
});

test("invalid recording identities, unsupported formats, oversized and cancelled requests do not fetch", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected fetch"); });
  const { item } = fixture(1);
  for (const patch of [
    { sha256: "../unsafe" }, { bytes: 24 * 1024 * 1024 + 1 }, { bytes: -1 }, { bytes: NaN },
    { durationSec: Infinity }, { channels: 3 }, { sampleRate: 0 },
  ]) await assert.rejects(fetchRecording({ ...item, ...patch }, signal()), /catalog/);
  await assert.rejects(fetchRecording(item, AbortSignal.abort()), { name: "AbortError" });
  assert.equal(network.mock.callCount(), 0);
});

test("bounded reads support compressed and chunked responses and cancel oversized and abandoned bodies", async () => {
  const data = new Uint8Array([2, 3, 5]);
  const compressed = new Response(data, { headers: { "Content-Length": "99", "Content-Encoding": "gzip" } });
  assert.deepEqual(await readVaultBytes(compressed, 4, signal()), data);
  await assert.rejects(readVaultBytes(new Response(data), 4, signal(), true), /incomplete/);
  await assert.rejects(readVaultBytes(new Response(data, { status: 206 }), 4, signal()), /unavailable/);
  let cancelled = 0;
  const streaming = () => new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(data); },
    cancel() { cancelled++; },
  });
  await assert.rejects(readVaultBytes(new Response(streaming(), { headers: { "Content-Length": "5" } }), 4, signal()), /unavailable/);
  await assert.rejects(readVaultBytes(new Response(streaming()), 2, signal()), /exceeds/);
  const abort = new AbortController();
  const reading = readVaultBytes(new Response(streaming()), 4, abort.signal);
  abort.abort();
  await assert.rejects(reading, { name: "AbortError" });
  assert.equal(cancelled, 3);
});

test("only verified complete WAVs can be reused, and source frames win over rounded catalog duration", async (t) => {
  const { item, data } = fixture(2);
  const corrupt = data.slice();
  corrupt[0] = 0;
  let body = corrupt;
  const network = t.mock.method(globalThis, "fetch", async () => new Response(body));
  await assert.rejects(fetchRecording(item, signal()), /integrity/);
  const badHash = createHash("sha256").update(corrupt).digest("hex");
  await assert.rejects(fetchRecording({ ...item, sha256: badHash }, signal()), /PCM WAV/);
  body = data;
  await assert.rejects(fetchRecording({ ...item, sampleRate: 48000 }, signal()), /does not match/);
  const blob = await fetchRecording(item, signal());
  assert.equal(blob.type, "audio/wav");
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), data);
  assert.equal(verifiedDuration(item, blob), 1000 / 44100);
  assert.throws(() => verifiedDuration(item, new Blob([data])), /verify/);
  assert.throws(() => verifiedDuration({ ...item, sha256: badHash }, blob), /verify/);
  await assert.rejects(fetchRecording({ ...item, durationSec: 2 }, signal()), /does not match/);
  assert.equal(await fetchRecording(item, signal()), blob);
  assert.equal(network.mock.callCount(), 4);
});

test("preview and insertion share one same-origin GET, while cancellation stays local to each user", async (t) => {
  const { item, data } = fixture(3);
  const response = Promise.withResolvers<Response>();
  const network = t.mock.method(globalThis, "fetch", async () => response.promise);
  const preview = new AbortController();
  const first = fetchRecording(item, preview.signal);
  const second = fetchRecording(item, signal());
  const [url, options] = network.mock.calls[0]!.arguments;
  assert.equal(url, `/vault/audio/${item.sha256}.wav`);
  assert.equal(options?.mode, "same-origin");
  assert.equal(options?.credentials, "omit");
  assert.equal(options?.redirect, "error");
  preview.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(options?.signal?.aborted, false);
  response.resolve(new Response(data));
  const blob = await second;
  assert.equal(await fetchRecording(item, signal()), blob);
  await assert.rejects(fetchRecording(item, preview.signal), { name: "AbortError" });
  assert.equal(network.mock.callCount(), 1);
});

test("a cancelled transfer cannot poison an immediate retry or start cancelled queued requests", async (t) => {
  const [a, b, queued] = [4, 5, 6].map(seed => fixture(seed));
  const slow = Promise.withResolvers<Response>();
  const network = t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes(b.item.sha256)) return new Response(b.data);
    if (url.includes(a.item.sha256) && network.mock.callCount() > 1) return new Response(a.data);
    return slow.promise;
  });
  const abort = new AbortController();
  const stale = fetchRecording(a.item, abort.signal);
  const other = fetchRecording(b.item, signal());
  const skipped = fetchRecording(queued.item, abort.signal);
  assert.equal(network.mock.callCount(), 2);
  abort.abort();
  const retry = fetchRecording(a.item, signal());
  slow.resolve(new Response(a.data));
  await assert.rejects(stale, { name: "AbortError" });
  await assert.rejects(skipped, { name: "AbortError" });
  await other;
  const good = await retry;
  assert.equal(good, await fetchRecording(a.item, signal()));
  assert.equal(network.mock.callCount(), 3);
});

test("recording reuse respects count and byte budgets without invalidating a project-owned blob", async (t) => {
  let current = fixture(7);
  const network = t.mock.method(globalThis, "fetch", async () => new Response(current.data));
  const original = current;
  const first = await fetchRecording(original.item, signal());
  for (let seed = 8; seed < 16; seed++) {
    current = fixture(seed);
    await fetchRecording(current.item, signal());
  }
  current = original;
  assert.notEqual(await fetchRecording(original.item, signal()), first);
  assert.equal(verifiedDuration(original.item, first), 1000 / 44100);
  for (let seed = 16; seed <= 18; seed++) {
    current = fixture(seed, 4 * 1024 * 1024);
    await fetchRecording(current.item, signal());
  }
  current = fixture(16, 4 * 1024 * 1024);
  await fetchRecording(current.item, signal());
  assert.equal(network.mock.callCount(), 14);
});
