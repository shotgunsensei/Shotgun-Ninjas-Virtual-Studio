import { test } from "node:test";
import assert from "node:assert/strict";
import { cabinetsFit, readCabinetResponse, validateCabinetResponse, cabinetSummary } from "../src/lib/audio/cabinetResponse";
import { normalizeMixerInsert } from "../src/lib/plugins/mixerInserts";
import { migrateProject, projectWriteSchemaVersion } from "../src/lib/storage/migrate";
import { encodeWav, type WavBitDepth } from "../src/lib/export/wav";
import type { MixerBus, MixerBusInsert } from "../src/types";

async function fixture(bitDepth: WavBitDepth, channels = 1, frames = 4800) {
  const { blob } = await encodeWav({
    numberOfChannels: channels, length: frames, sampleRate: 48000,
    getChannelData(c: number) {
      const pcm = new Float32Array(frames);
      pcm[c] = -0.5;
      pcm[frames - 1] = -0.125;
      return pcm;
    },
  }, 0, { bitDepth, metadata: { title: "not copied" } });
  return new File([blob], "fixture.wav");
}

test("16/24-bit and float responses keep the exact stereo taps through normalization and JSON", async () => {
  for (const bits of [16, 24, 32] as const) {
    const response = await readCabinetResponse(await fixture(bits, 2));
    assert.equal(cabinetSummary(response).ms, 100);
    const bytes = Buffer.from(response.samples, "base64");
    assert.equal(bytes.byteLength, 4800 * 8);
    assert.equal(bytes.readFloatLE(0), -0.5);
    assert.equal(bytes.readFloatLE(4), 0);
    assert.equal(bytes.readFloatLE(12), -0.5);
    assert.equal(bytes.readFloatLE(bytes.length - 4), -0.125);
    assert.equal(bytes.includes("not copied"), false);
    const insert = { id: "cab", kind: "cabinet" as const, response, enabled: false, mix: 0.7 };
    assert.deepEqual(normalizeMixerInsert(JSON.parse(JSON.stringify(insert))), insert);
    assert.equal(validateCabinetResponse(response), response);
  }
});

test("invalid cabinet media fails before creating a graph", async () => {
  const file = await fixture(24);
  await assert.rejects(readCabinetResponse(new File([file.slice(0, file.size - 1)], "broken.wav")), /complete/);
  await assert.rejects(readCabinetResponse(await fixture(16, 1, 4801)), /100 ms/);
  await assert.rejects(readCabinetResponse(new File([new Uint8Array(98305)], "large.wav")), /96 KiB/);
  const valid = await readCabinetResponse(file);
  const bad = Buffer.alloc(4);
  bad.writeFloatLE(NaN);
  for (const patch of [
    { channels: 3 }, { channels: "2" }, { name: "../cab.wav" }, { sampleRate: 10 },
    { samples: "!" }, { samples: "AAAAAA==" }, { samples: bad.toString("base64") },
    { samples: valid.samples + "AAAA" }, { samples: "A".repeat(100000) },
  ]) {
    assert.throws(() => validateCabinetResponse({ ...valid, ...patch }));
  }
});

test("a bypassed cabinet still requests reader 15 and removal restores the earlier minimum", async () => {
  const response = await readCabinetResponse(await fixture(16));
  const bus: MixerBus = { id: "bus", name: "Amp", kind: "group", volume: 1, pan: 0, muted: false };
  const version = (...inserts: MixerBusInsert[]) => projectWriteSchemaVersion({ tracks: [], mixerBuses: [{ ...bus, inserts }] });
  assert.equal(version({ id: "cab", kind: "cabinet", response, enabled: false }), 15);
  assert.equal(version({ id: "duck", kind: "sidechain", threshold: -18, enabled: true }), 13);
  assert.equal(version(), 9);
  const frozenMidi = { printId: "print", bpm: 120, notes: [{
    id: "score", start: 0, length: 4, notes: [{ id: "note", note: "E3", time: 0, duration: 1, velocity: .6 }],
  }] };
  const restored = migrateProject({ schemaVersion: 14, bpm: 120, bars: 1, tracks: [{
    kind: "guitar", id: "guitar", frozenMidi, audioClips: [{ id: "print", start: 0, blobKey: "print", durationSec: 2 }],
  }] }).project;
  const track = restored.tracks[0];
  assert.deepEqual("frozenMidi" in track && track.frozenMidi, frozenMidi);
  assert.equal(projectWriteSchemaVersion(restored), 14);
  assert.equal(projectWriteSchemaVersion({ tracks: restored.tracks, mixerBuses: [{ ...bus,
    inserts: [{ kind: "cabinet", id: "cab", response, enabled: false }] }] }), 15);
});

test("an aggregate processing guard accounts for each wet path and relinkable slot", async () => {
  const response = await readCabinetResponse(await fixture(24, 2));
  const insert: MixerBusInsert = { id: "cab", kind: "cabinet", enabled: true, response };
  const bus: MixerBus = { id: "bus", name: "Bus", kind: "group", volume: 1, pan: 0, muted: false };
  const stack = (n: number) => ({ ...bus, inserts: Array.from({ length: n }, (_, i) => ({ ...insert, id: String(i) })) });
  assert.equal(cabinetsFit([stack(8)]), true);
  assert.equal(cabinetsFit([stack(25), stack(25)]), false);
  assert.equal(cabinetsFit([{ ...bus, inserts: stack(129).inserts.map(i => ({ ...i, response: null })) }]), false);
});
