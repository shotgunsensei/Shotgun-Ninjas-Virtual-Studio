import assert from "node:assert/strict";
import test from "node:test";
import { editPianoRollNotes, pianoMidiToName, pianoNoteToMidi } from "../src/lib/midi/pianoRollEdits";
import type { NoteEvent } from "../src/types";

const makeNote = (note: string, time: number, duration = 0.5): NoteEvent =>
  ({ note, time, duration, velocity: 0.75 });

test("piano roll names round-trip all MIDI notes, including enharmonic octave crossings", () => {
  for (let midi = 0; midi < 128; midi++) {
    assert.equal(pianoNoteToMidi(pianoMidiToName(midi)), midi);
  }
  assert.equal(pianoMidiToName(0), "C-1");
  assert.equal(pianoMidiToName(127), "G9");
  assert.equal(pianoNoteToMidi("Db4"), 61);
  assert.equal(pianoNoteToMidi("B#3"), 60);
  assert.equal(pianoNoteToMidi("Cb4"), 59);
  assert.equal(pianoNoteToMidi("B-2"), null);
  assert.equal(pianoNoteToMidi("Ab9"), null);
  assert.equal(pianoNoteToMidi("kick"), null);
});

test("moving a subset clamps pitch and time collectively and leaves other notes untouched", () => {
  const lead = { ...makeNote("F#9", 1, 0.5), microTiming: 0.0625, retrigger: 3, probability: 0.5 };
  const bass = makeNote("C-1", 0.25);
  const bystander = makeNote("Db4", 1.5);
  const clip = { length: 2, notes: [lead, bass, bystander] };
  const result = editPianoRollNotes(clip, [0, 1, 0, 4, -1], 0.25, { kind: "move", beats: 1, semitones: 12 });
  assert.deepEqual(result.indices, [0, 1]);
  assert.deepEqual(result.notes[0], { ...lead, time: 1.4375, note: "G9" });
  assert.deepEqual(result.notes[1], { ...bass, time: 0.6875, note: "C#-1" });
  assert.strictEqual(result.notes[2], bystander);
  assert.strictEqual(editPianoRollNotes(clip, [], 0.25, { kind: "delete" }).notes, clip.notes);
});

test("duplication keeps relative timing and selected notes, and leaves a tight clip intact", () => {
  const lead = makeNote("C4", 0, 0.25);
  const bass = { ...makeNote("E4", 0.5, 0.25), probability: 0.75 };
  const bystander = makeNote("B3", 3);
  const clip = { length: 4, notes: [lead, bass, bystander] };
  const duplicate = editPianoRollNotes(clip, [0, 1], 0.25, { kind: "duplicate" });
  assert.deepEqual(duplicate.indices, [3, 4]);
  assert.deepEqual(duplicate.notes, [
    lead, bass, bystander, { ...lead, time: 0.75 }, { ...bass, time: 1.25 },
  ]);
  assert.strictEqual(editPianoRollNotes(clip, [0, 2], 0.25, { kind: "duplicate" }).notes, clip.notes);
  assert.deepEqual(editPianoRollNotes(clip, [1], 0.25, { kind: "delete" }), { notes: [lead, bystander], indices: [] });
});

test("inversion, strumming, arpeggiation, and legato keep chord and phrase boundaries", () => {
  const clip = {
    length: 4,
    notes: [makeNote("G4", 0), makeNote("C4", 0), makeNote("E4", 0), makeNote("D4", 1), makeNote("A4", 2)],
  };
  const inversion = editPianoRollNotes(clip, [0, 1, 2, 3], 0.25, { kind: "invert", direction: 1 });
  assert.deepEqual(inversion.notes.map(({ note }) => note), ["G4", "C5", "E4", "D4", "A4"]);
  const down = editPianoRollNotes(clip, [0, 1, 2], 0.25, { kind: "invert", direction: -1 });
  assert.deepEqual(down.notes.map(({ note }) => note), ["G3", "C4", "E4", "D4", "A4"]);
  const strum = editPianoRollNotes(clip, [0, 1, 2], 0.25, { kind: "strum", direction: 1 });
  assert.deepEqual(strum.notes.map(({ time }) => time), [2 / 48, 0, 1 / 48, 1, 2]);
  assert.deepEqual(strum.notes.map(({ time, duration }) => time + duration), [0.5, 0.5, 0.5, 1.5, 2.5]);
  const arpeggio = editPianoRollNotes(clip, [0, 1, 2, 3], 0.25, { kind: "arpeggiate" });
  assert.deepEqual(arpeggio.notes.map(({ time }) => time), [0.5, 0, 0.25, 1, 2]);
  assert.deepEqual(arpeggio.notes.map(({ duration }) => duration), [0.25, 0.25, 0.25, 0.5, 0.5]);
  const legato = editPianoRollNotes(clip, [0, 1, 2, 3], 0.25, { kind: "legato" });
  assert.deepEqual(legato.notes.map(({ duration }) => duration), [1, 1, 1, 0.5, 0.5]);
  assert.strictEqual(legato.notes[4], clip.notes[4]);
});

test("quantization commits effective timing, swing is idempotent, and humanization is bounded", () => {
  const input = { ...makeNote("Db4", 0.17), microTiming: 0.02, probability: 0.5, accent: true };
  const tail = makeNote("G4", 0.875, 0.25);
  const clip = { length: 1, notes: [input, tail] };
  const quantized = editPianoRollNotes(clip, [0, 1], 0.25, { kind: "quantize" });
  assert.deepEqual(quantized.notes[0], { ...input, time: 0.25, microTiming: undefined });
  assert.ok(quantized.notes[1].time < 1 && quantized.notes[1].time + quantized.notes[1].duration <= 1);
  const scale = editPianoRollNotes(clip, [0], 0.25, { kind: "scale", root: 0, scale: "major" });
  assert.deepEqual(scale.notes[0], { ...input, note: "C4" });
  const swung = editPianoRollNotes({ ...clip, notes: quantized.notes }, [0], 0.25, { kind: "swing", amount: 0.14 });
  assert.equal(swung.notes[0].microTiming, 0.25 * 0.14);
  assert.strictEqual(editPianoRollNotes({ ...clip, notes: swung.notes }, [0], 0.25, { kind: "swing", amount: 0.14 }).notes, swung.notes);
  const humanized = editPianoRollNotes(clip, [0, 1], 0.25, { kind: "humanize", seed: 42 });
  assert.deepEqual(humanized, editPianoRollNotes(clip, [0, 1], 0.25, { kind: "humanize", seed: 42 }));
  for (const note of humanized.notes) {
    assert.ok(note.time + (note.microTiming ?? 0) >= 0 && note.time + (note.microTiming ?? 0) < 1);
    assert.ok(note.velocity > 0 && note.velocity <= 1);
  }
  const probability = editPianoRollNotes(clip, [0], 0.25, { kind: "probability", probability: 0 });
  assert.deepEqual(probability.notes[0], { ...input, probability: 0 });
  assert.strictEqual(probability.notes[1], tail);
});
