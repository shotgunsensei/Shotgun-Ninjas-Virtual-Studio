import assert from "node:assert/strict";
import test from "node:test";
import type { InstrumentKind, NoteEvent, Project, Track } from "../src/types";
import { compose, examples, inspectMidi } from "../src/lib/producer/composition";
import { planChanges, type Host } from "../src/lib/producer/commands";
import { extractGroove, tonalEvidence } from "../src/lib/producer/musicTheory";
import { pianoNoteToMidi } from "../src/lib/midi/pianoRollEdits";
import { isMidiInCreativeScale } from "../src/lib/creative/creativeCompass";

function event(note: string, time: number, velocity = 0.75): NoteEvent {
  return { note, time, velocity, duration: 0.45 };
}
function track(kind: InstrumentKind, notes: NoteEvent[] = []): Track {
  return {
    id: kind,
    kind,
    name: kind,
    preset: "clean",
    volume: 0.75,
    pan: 0,
    muted: false,
    armed: false,
    solo: false,
    noteClips: notes.length ? [{ id: "c-" + kind, start: 0, length: 8, notes }] : [],
    audioClips: [],
    fx: { delay: 0, reverb: 0, filter: 1 },
  };
}
function fixture(): Project {
  return {
    id: "producer",
    name: "Test",
    bpm: 112,
    bars: 4,
    loopEnabled: true,
    loopStartBeat: 0,
    loopEndBeat: 16,
    masterVolume: 0.8,
    metronome: false,
    countIn: false,
    updatedAt: 1,
    midiMappings: [],
    tracks: [
      track(
        "piano",
        ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5"].map((note, i) => event(note, i)),
      ),
      track("drums", [event("kick", 0), event("snare", 1.04), event("kick", 2), event("snare", 3.04)]),
      track("bass", [event("C2", 0), event("G2", 2)]),
      track("vocals"),
    ],
  };
}

function projectFor(
  prompt: string,
  options: { project?: Project; selected?: string; start?: number; variant?: number } = {},
) {
  const { project = fixture(), selected = "piano", start = 0, variant = 0 } = options;
  let cursor = 0;
  const id = () => "new-" + ++cursor;
  const host: Host = {
    id,
    create: (kind, name, preset) => ({ ...track(kind), name, id: id(), preset }),
    supports: (kind, presetId) =>
      (
        ({
          piano: ["pad.dark", "keys.grand-piano", "brass.cinematic", "lead.silk"],
          guitar: ["guitar.crunch"],
          bass: ["bass.808", "bass.finger"],
          drums: [],
          vocals: [],
        }) as Record<InstrumentKind, string[]>
      )[kind].includes(presetId),
  };
  const permission = {
    projectId: project.id,
    mode: "edit" as const,
    editableIds: new Set(project.tracks.map((t) => t.id)),
  };
  const plan = compose(project, selected, prompt, start, variant);
  const result = planChanges(project, plan.commands, permission, host);
  assert.ok(result.allowed);
  return { ...result, plan, added: result.project.tracks.slice(project.tracks.length) };
}

test("all 16 example plans are deterministic, validate as transactions, and leave input unchanged", () => {
  const project = fixture();
  const before = structuredClone(project);
  assert.equal(examples.length, 16);
  for (const prompt of examples) {
    const a = projectFor(prompt, { project });
    assert.deepEqual(a.plan, projectFor(prompt, { project }).plan);
    assert.notDeepEqual(a.project, before);
    assert.deepEqual(project, before);
    assert.ok(a.summaries.length);
  }
});

test("trap request creates an editable half-time beat, pitched F minor backing and tempo change", () => {
  const { project, added } = projectFor(examples[0], { start: 8 });
  assert.equal(project.bpm, 145);
  assert.deepEqual(
    added.map((t) => t.kind),
    ["drums", "bass", "piano"],
  );
  assert.equal(added[0].kitId, "trap");
  assert.equal(added[1].presetId, "bass.808");
  for (const t of added) {
    const clip = t.noteClips[0];
    assert.equal(clip.start, 8);
    assert.equal(clip.length, 16);
    if (t.kind === "drums")
      assert.deepEqual(
        clip.notes.filter((n) => n.note === "snare" && n.velocity > 0.5).map((n) => n.time),
        [2, 6, 10, 14],
      );
    else for (const n of clip.notes) assert.ok(isMidiInCreativeScale(pianoNoteToMidi(n.note)!, 5, "minor"));
  }
});

test("orchestration places the crescendo and metal entry at requested bars, preserving markers", () => {
  const project = fixture();
  project.sections = [{ id: "existing", bar: 2, label: "Scene" }];
  const a = projectFor(examples[5], { project, start: 8 });
  assert.deepEqual(
    a.project.sections?.map((s) => [s.bar, s.label]),
    [
      [2, "Scene"],
      [6, "Metal"],
    ],
  );
  assert.equal(a.added[0].presetId, "brass.cinematic");
  assert.equal(a.added[0].noteClips[0].start, 8);
  assert.equal(a.added[0].automationLanes?.[0].breakpoints[0].beat, 8);
  assert.ok(a.added[1].fxRack?.saturation?.enabled);
  assert.equal(a.added[1].noteClips[0].start, 24);
  assert.equal(a.added[2].kitId, "demontruck");
  assert.equal(a.project.bars, 10);
});

test("vocal style uses a channel preset and bass automation follows real MIDI kicks", () => {
  const v = projectFor(examples[1]);
  assert.equal(v.project.tracks[3].eq?.hpfHz, 85);
  assert.equal(v.project.tracks[3].fxRack?.compressor?.amount, 0.58);
  const a = projectFor(examples[4]);
  const points = a.project.tracks[2].automationLanes![0].breakpoints;
  assert.deepEqual(
    points.filter((p) => p.value < 0.75).map((p) => p.beat),
    [0, 2],
  );
  assert.equal(points.at(-1)?.value, 0.75);
  assert.throws(() => projectFor(examples[4], { project: a.project }), /automation/);
  assert.throws(() => projectFor(examples[4], { start: 32 }), /MIDI kicks/);
});

test("major and minor scale suggestions need tonal evidence, chords require a complete exact attack", () => {
  const p = fixture();
  p.tracks = p.tracks.slice(0, 1);
  const c = p.tracks[0].noteClips[0];
  assert.match(inspectMidi(p, null).join(" "), /C major pentatonic/);
  c.notes = ["A3", "B3", "C4", "D4", "E4", "F4", "G4", "A4"].map((n, i) => event(n, i));
  assert.match(inspectMidi(p, null).join(" "), /A minor pentatonic/);
  c.notes = [event("E4", 0), event("G4", 0), event("C5", 0.01), event("G4", 0)];
  assert.deepEqual(tonalEvidence(p).chords, ["C major"]);
  assert.equal(tonalEvidence(p).key, undefined);
  c.notes.push(event("A4", 0));
  assert.deepEqual(tonalEvidence(p).chords, []);
  p.tracks[0].reference = true;
  assert.equal(tonalEvidence(p).count, 0);
});

test("distinct grooves for seven genres, including an editable country-rock build", () => {
  const genres = ["trap", "hip hop", "house", "pop", "rock", "country rock", "metal"];
  const kicks = genres.map((g) =>
    projectFor(g + " drums")
      .added[0].noteClips[0].notes.filter((n) => n.note === "kick")
      .map((n) => n.time)
      .join(","),
  );
  assert.equal(new Set(kicks).size, genres.length);
  const arrangement = projectFor(examples[3]);
  assert.equal(arrangement.added.length, 1);
  assert.equal(arrangement.added[0].kitId, "southerndirt");
  assert.equal(arrangement.added[0].noteClips[0].length, 32);
  assert.equal(arrangement.project.sections?.length, 2);
});

test("groove extraction uses robust sixteenth-note timing and MIDI humanization is repeatable", () => {
  const p = fixture();
  p.tracks[1].noteClips[0].notes.push(event("snare", 5.04), event("hat", 5.11));
  const feel = extractGroove(p.tracks[1].noteClips[0]);
  assert.ok(Math.abs(feel[4]!.offset - 0.04) < 1e-6);
  const drum = projectFor("groove", { project: p, selected: "drums" }).added[0];
  assert.ok(drum.noteClips[0].notes.some((n) => Math.abs(n.time - 1.04) < 1e-6));
  const hum = projectFor("humanize", { project: p }).added[0].noteClips[0].notes;
  assert.deepEqual(
    hum.map((n) => n.note),
    p.tracks[0].noteClips[0].notes.map((n) => n.note),
  );
  assert.notDeepEqual(
    hum.map((n) => n.time),
    p.tracks[0].noteClips[0].notes.map((n) => n.time),
  );
  assert.notDeepEqual(hum, projectFor("humanize", { project: p, variant: 2 }).added[0].noteClips[0].notes);
});

test("a syncopation between hits is carried into the new hat pattern", () => {
  const p = fixture();
  p.tracks = [track("piano", [event("D4", 0.27)])];
  const groove = projectFor("extract groove", { project: p }).added[0].noteClips[0].notes;
  assert.ok(groove.some((n) => n.note === "hat" && Math.abs(n.time - 0.27) < 1e-6));
});

test("every major and minor root produces complete, in-scale melodic parts and valid durations", () => {
  const roots = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  for (const mode of ["major", "minor"] as const) {
    for (const [root, name] of roots.entries()) {
      const a = projectFor("cinematic piano chords melody and bassline in " + name + " " + mode, {
        variant: root % 3,
      });
      assert.equal(a.added.length, 3);
      for (const t of a.added) {
        const clip = t.noteClips[0];
        for (const n of clip.notes) {
          assert.ok(isMidiInCreativeScale(pianoNoteToMidi(n.note)!, root, mode));
          assert.ok(n.duration > 0 && n.time >= 0 && n.time + n.duration <= clip.length);
        }
      }
    }
  }
});

test("harmony and counterline follow the input line with distinct editable pitches and timing", () => {
  const a = projectFor("harmony in C major").added[0].noteClips[0];
  const b = projectFor("countermelody in C major").added[0].noteClips[0];
  assert.equal(a.notes[0].note, "E4");
  assert.equal(b.notes[0].time, 0.5);
  assert.ok(pianoNoteToMidi(b.notes[1].note)! < pianoNoteToMidi(b.notes[0].note)!);
  assert.notDeepEqual(a.notes, b.notes);
});

test("key estimates follow all 24 generated scale roots in three different progressions", () => {
  const roots = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  for (const mode of ["major", "minor"]) {
    for (const [root, name] of roots.entries()) {
      for (let variant = 0; variant < 3; variant++) {
        const { project, added } = projectFor("chords in " + name + " " + mode, { variant });
        const { key } = tonalEvidence({ ...project, tracks: added });
        assert.equal(key?.root, root);
        assert.equal(key?.mode, mode);
      }
    }
  }
});

test("MIDI copies retain the source factory instrument and existing accents", () => {
  const project = fixture();
  project.tracks[0].presetId = "pad.dark";
  project.tracks[0].noteClips[0].notes[0].accent = true;
  const track = projectFor("humanize", { project }).added[0];
  assert.equal(track.presetId, "pad.dark");
  assert.equal(track.noteClips[0].notes[0].accent, true);
  const piano = projectFor("I am looking for a piano melody in D major");
  assert.equal(piano.added.length, 1);
  assert.equal(piano.added[0].presetId, "keys.grand-piano");
});

test("planner rejects unsafe or malformed intents and honors flat spellings, variants and bounds", () => {
  for (const bad of [
    "",
    "erase all track data",
    "run code with piano",
    "house beat at 900 bpm",
    "0 bar melody",
    "beat at 120 bpm and 150 BPM",
    "melody in B minor or C major",
    "9-bar drum pattern",
    "chords in H minor",
    "clone this vocal",
    "make my vocal sound like a famous rap artist",
    "send email",
  ])
    assert.throws(() => projectFor(bad), bad);
  assert.throws(() => projectFor("beat", { variant: -1 }));
  assert.throws(() => projectFor("beat", { start: 1 }));
  const a = projectFor("2 bar piano chords in B♭ major").added[0].noteClips[0];
  assert.equal(a.length, 8);
  for (const n of a.notes) assert.ok(isMidiInCreativeScale(pianoNoteToMidi(n.note)!, 10, "major"));
  assert.notDeepEqual(projectFor("melody", { variant: 1 }).added, projectFor("melody", { variant: 2 }).added);
});
