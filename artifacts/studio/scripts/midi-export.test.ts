import assert from "node:assert/strict";
import test from "node:test";
import { encodeDrumPatternMidi, encodeSingleTrackMidi, noteNameToMidi } from "../src/lib/export/midi";
import { parseMidiFile } from "../src/lib/import/midi";
import type { Project, Track } from "../src/types";

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] * 0x1000000 +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readVlq(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let value = 0;
  let cursor = offset;
  for (let count = 0; count < 4; count++) {
    const byte = bytes[cursor++];
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return { value, next: cursor };
  }
  throw new Error("Invalid VLQ");
}

function fixture(track: Track): Project {
  return {
    id: "midi-fixture",
    name: "MIDI fixture",
    bpm: 120,
    bars: 4,
    tracks: [track],
  } as Project;
}

function trackData(bytes: Uint8Array): Uint8Array {
  const tempoLength = readU32(bytes, 18);
  const trackStart = 22 + tempoLength;
  assert.equal(new TextDecoder().decode(bytes.slice(trackStart, trackStart + 4)), "MTrk");
  const length = readU32(bytes, trackStart + 4);
  return bytes.slice(trackStart + 8, trackStart + 8 + length);
}

test("note parser handles lowercase, flats, and MIDI range clamping", () => {
  assert.equal(noteNameToMidi("c4"), 60);
  assert.equal(noteNameToMidi("Db4"), 61);
  assert.equal(noteNameToMidi("Cb4"), 59);
  assert.equal(noteNameToMidi("B#3"), 60);
  assert.equal(noteNameToMidi("C20"), 127);
});

test("a cropped MIDI roundtrip preserves clip-relative nudges and rejects notes outside the clip or range", () => {
  const track = {
    id: "keys",
    name: "Nudged",
    kind: "piano",
    noteClips: [{
      id: "clip", start: 4, length: 2, notes: [
        { note: "C-1", time: 0.25, microTiming: -0.125, duration: 0.25, velocity: 64 / 127 },
        { note: "G9", time: 0.5, microTiming: 0.125, duration: 0.25, velocity: 96 / 127 },
        { note: "D4", time: 0.3, microTiming: -0.2, duration: 0.25, velocity: 0.5 },
        { note: "E4", time: 0.6, microTiming: 0.3, duration: 0.25, velocity: 0.5 },
        { note: "F4", time: 2, microTiming: -1.5, duration: 0.25, velocity: 0.5 },
      ],
    }],
  } as Track;
  const encoded = encodeSingleTrackMidi(fixture(track), track, { startBeat: 4.125, endBeat: 4.875 });
  const imported = parseMidiFile(Uint8Array.from(encoded).buffer);
  assert.deepEqual(imported.tracks[0].notes, [
    { note: "C-1", startBeat: 0, durationBeats: 0.25, velocity: 64 / 127 },
    { note: "G9", startBeat: 0.5, durationBeats: 0.25, velocity: 96 / 127 },
  ]);
});

test("MIDI track names use UTF-8 with a VLQ byte length", () => {
  const track = {
    id: "keys",
    name: "Ninja 鍵盤 🎹",
    kind: "piano",
    noteClips: [],
  } as Track;
  const data = trackData(encodeSingleTrackMidi(fixture(track), track));
  let cursor = 0;
  const delta = readVlq(data, cursor);
  cursor = delta.next;
  assert.equal(delta.value, 0);
  assert.deepEqual(Array.from(data.slice(cursor, cursor + 2)), [0xff, 0x03]);
  cursor += 2;
  const length = readVlq(data, cursor);
  const decoded = new TextDecoder().decode(data.slice(length.next, length.next + length.value));
  assert.equal(decoded, track.name);
});

test("same-note overlaps are shortened and note-off sorts before retrigger", () => {
  const track = {
    id: "keys",
    name: "Overlap",
    kind: "piano",
    noteClips: [
      {
        id: "clip",
        start: 0,
        notes: [
          { note: "C4", time: 0, duration: 2, velocity: 0.8 },
          { note: "C4", time: 1, duration: 1, velocity: 0.7 },
        ],
      },
    ],
  } as Track;
  const data = trackData(encodeSingleTrackMidi(fixture(track), track));

  let cursor = 0;
  let tick = 0;
  const noteEvents: Array<{ tick: number; status: number; note: number }> = [];
  while (cursor < data.length) {
    const delta = readVlq(data, cursor);
    tick += delta.value;
    cursor = delta.next;
    const status = data[cursor++];
    if (status === 0xff) {
      const type = data[cursor++];
      const length = readVlq(data, cursor);
      cursor = length.next + length.value;
      if (type === 0x2f) break;
      continue;
    }
    const note = data[cursor++];
    cursor++; // velocity
    noteEvents.push({ tick, status: status & 0xf0, note });
  }

  assert.deepEqual(noteEvents, [
    { tick: 0, status: 0x90, note: 60 },
    { tick: 480, status: 0x80, note: 60 },
    { tick: 480, status: 0x90, note: 60 },
    { tick: 960, status: 0x80, note: 60 },
  ]);
});

test("drum-pattern MIDI rebases and preserves nudges, flams, and ratchets", () => {
  const data = trackData(encodeDrumPatternMidi(120, "Kit", {
    id: "selected", start: 10, length: 4, name: "Selected pattern",
    notes: [
      { note: "kick", time: 0.5, microTiming: 0.125, duration: 0.25, velocity: 0.8, accent: true, retrigger: 4, probability: 0.35 },
      { note: "snare", time: 0.25, duration: 0.125, velocity: 0.8, flam: true },
      { note: "hat", time: 0.25, duration: 0.25, velocity: 0.8, probability: 0 },
      { note: "ohat", time: 0, microTiming: -0.04, duration: 0.125, velocity: 0.5 },
      { note: "clap", time: 3.9, microTiming: 0.15, duration: 0.25, velocity: 0.8 },
    ],
  }));
  const attacks: number[][] = [];
  let cursor = 0;
  let tick = 0;
  let endTick = -1;
  while (cursor < data.length) {
    const delta = readVlq(data, cursor);
    tick += delta.value;
    cursor = delta.next;
    const status = data[cursor++];
    if (status === 0xff) {
      const type = data[cursor++];
      const length = readVlq(data, cursor);
      cursor = length.next + length.value;
      if (type === 0x2f) endTick = tick;
    } else {
      const note = data[cursor++];
      const velocity = data[cursor++];
      if ((status & 0xf0) === 0x90) attacks.push([tick, status, note, velocity]);
    }
  }
  assert.deepEqual(attacks, [
    [0, 0x99, 46, 64],
    [96, 0x99, 38, 46],
    [120, 0x99, 38, 102],
    [300, 0x99, 36, 127],
    [330, 0x99, 36, 108],
    [360, 0x99, 36, 89],
    [390, 0x99, 36, 70],
  ]);
  assert.equal(endTick, 1920);
});
