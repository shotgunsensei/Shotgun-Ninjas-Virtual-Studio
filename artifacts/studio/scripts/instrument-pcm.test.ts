import { test } from "node:test";
import assert from "node:assert/strict";
import {
  InstrumentPcmPool,
  instrumentPcm,
} from "../src/lib/audio/instrumentPcm";
import {
  applySampleControls,
  performControl,
} from "../src/lib/audio/instrumentBackend";

function fakeContext() {
  let calls = 0;
  const ctx = {
    async decodeAudioData() {
      calls++;
      return { length: 8, numberOfChannels: 2 };
    },
  } as unknown as BaseAudioContext;
  return { ctx, count: () => calls };
}

const live = () => true;
test("PCM pins are idempotent and count shared bytes once even when the idle budget is exhausted", async () => {
  const { ctx, count } = fakeContext();
  const pool = new InstrumentPcmPool(ctx, 48);
  const wav = new Blob(["recording"]);
  const [a, b] = await Promise.all([
    pool.acquire(wav, live),
    pool.acquire(wav, live),
  ]);
  assert.ok(a && b);
  assert.equal(a.buffer, b.buffer);
  assert.equal(count(), 1);
  a.release();
  a.release();
  pool.clearIdle();
  assert.equal(pool.snapshot().pinnedBytes, 64);
  const c = await pool.acquire(wav, live);
  assert.equal(c?.buffer, b.buffer);
  b.release();
  c?.release();
  assert.equal(pool.snapshot().evictions, 1);
  assert.equal(pool.snapshot().idleBytes, 0);
  assert.equal(pool.snapshot().pinnedBytes, 0);
});

test("LRU favors recent decodes, respects project replacement and keeps contexts isolated", async () => {
  const { ctx, count } = fakeContext();
  const pool = new InstrumentPcmPool(ctx, 128);
  const [a, b, c] = [1, 2, 3].map(() => new Blob(["same-name"]));
  for (const file of [a, b, a, c, a])
    (await pool.acquire(file, live))!.release();
  assert.equal(count(), 3);
  assert.equal(pool.snapshot().idleBytes, 128);
  const active = (await pool.acquire(b, live))!;
  assert.equal(count(), 4);
  pool.retain(new Set());
  assert.equal(pool.snapshot().idleFiles, 0);
  assert.equal(pool.snapshot().pinnedFiles, 1);
  active.release();
  assert.equal(pool.snapshot().idleFiles, 0);
  assert.equal(instrumentPcm(ctx), instrumentPcm(ctx));
  assert.notEqual(instrumentPcm(ctx), instrumentPcm(fakeContext().ctx));
});

test("stale instrument never takes a PCM pin after decoding", async () => {
  let current = true;
  const ctx = {
    async decodeAudioData() {
      current = false;
      return { length: 8, numberOfChannels: 1 };
    },
  } as unknown as BaseAudioContext;
  const pool = instrumentPcm(ctx);
  assert.equal(await pool.acquire(new Blob(["deleted"]), () => current), null);
  assert.equal(pool.snapshot().pinnedBytes, 0);
  assert.equal(pool.snapshot().idleFiles, 0);
});

test("shared envelope and control port preserve defaults, clamp performance input and ignore invalid values", () => {
  const recorded: unknown[] = [];
  const input = {
    setPitchBend(v: number) {
      recorded.push(v);
    },
    setExpression(v: number) {
      recorded.push(v);
    },
    setSustain(v: boolean) {
      recorded.push(v);
    },
    setModWheel(v: number) {
      recorded.push(v);
    },
  };
  performControl(input, "expression", NaN);
  performControl(input, "bend", -3);
  performControl(input, "modulation", 2);
  performControl(input, "expression", 0.3);
  performControl(input, "sustain", 64 / 127);
  assert.deepEqual(recorded, [-1, 1, 0.3, true]);
  const envelope = { attack: 1, release: 1 };
  applySampleControls(envelope, { attack: 0 });
  assert.deepEqual(envelope, { attack: 0.002, release: 1 });
  applySampleControls(envelope, { attack: 0.25, release: 0 });
  assert.deepEqual(envelope, { attack: 0.1, release: 0.08 });
});
