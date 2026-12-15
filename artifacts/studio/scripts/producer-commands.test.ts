import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCommands, planChanges, portableBackupBytes, type Permission, type Host } from "../src/lib/producer/commands";
import { MAX_JSON_IMPORT_BYTES } from "../src/lib/storage/importValidation";
import { compactBackupPlan } from "../src/lib/storage/projectEnvelope";
import { projectToJson } from "../src/lib/storage/db";
import { fixFor, segment, transcribe, uniqueFixes } from "../src/lib/producer/suggestions";
import type { SignalReport } from "../src/lib/producer/analysis";
import type { Project, Track } from "../src/types";
let counter = 0;
const id = () => "id-" + counter++;
const host: Host = {
  id,
  create: (kind, name, preset) => ({
    id: id(),
    kind,
    name,
    preset,
    volume: 0.6,
    pan: 0,
    muted: false,
    solo: false,
    armed: false,
    fx: { reverb: 0.1, delay: 0, filter: 1 },
    noteClips: [],
    audioClips: [],
  }),
  supports: () => false,
};
const track = { ...host.create("piano", "Keys", "grand"), id: "keys" };
const project = {
  id: "song",
  bpm: 120,
  bars: 4,
  masterVolume: 0.7,
  loopEnabled: true,
  loopEndBeat: 16,
  tracks: [track],
} as Project;
const edit: Permission = { mode: "edit", projectId: project.id, editableIds: new Set(["keys"]) };
const add = { op: "track", id: "np-new", name: "New", kind: "bass" };
const mix = { op: "adjust", track: "keys", param: "pan", value: -0.5 };
test("Producer accepts only bounded data operations and rejects malformed nested settings", () => {
  for (const op of [
    { op: "execute", source: "alert(1)" },
    { ...mix, path: "__proto__" },
    { ...mix, value: Infinity },
    { ...mix, value: NaN },
    { op: "tempo", bpm: 0 },
    { op: "master", value: 1.01 },
    { op: "effect", effect: "compressor", track: "keys", amount: 1, code: "" },
    {
      op: "midi",
      track: "keys",
      start: 0,
      name: "Part",
      length: 2,
      notes: [{ time: 0, note: "A4", duration: 1, velocity: 1, url: "unknown" }],
    },
    {
      op: "automation",
      track: "keys",
      param: "pitch",
      points: [
        { beat: 0, value: 1 },
        { beat: 1, value: 0 },
      ],
    },
    { ...add, id: "__proto__" },
  ])
    assert.throws(() => parseCommands([op]));
  assert.throws(() => parseCommands(Array(65).fill(add)));
});
test("Producer plans isolate the source, validate rights and reject an entire invalid group", () => {
  const snapshot = structuredClone(project);
  const plan = (ops: unknown[], permission = edit) => planChanges(project, ops, permission, host);
  assert.equal(plan([add], { ...edit, mode: "preview" }).allowed, false);
  assert.equal(plan([add], { ...edit, mode: "add" }).allowed, true);
  assert.equal(plan([add, mix], { ...edit, mode: "add" }).allowed, false);
  assert.throws(() => plan([add, mix], { ...edit, editableIds: new Set() }));
  assert.throws(() => plan([add], { ...edit, projectId: "elsewhere" }));
  assert.throws(() => planChanges({ ...project, tracks: [{ ...track, reference: true }] }, [mix], edit, host));
  assert.throws(() => plan([mix, { ...mix, value: 1.01 }]));
  assert.throws(() => plan([add, add]));
  assert.throws(() => plan([add, { op: "instrument", track: "np-new", preset: "finger", presetId: "untrusted" }]));
  assert.throws(() =>
    plan([
      {
        op: "automation",
        track: "keys",
        param: "volume",
        points: [
          { beat: 3, value: 1 },
          { beat: 1, value: 0 },
        ],
      },
    ]),
  );
  const candidate = plan([add, mix, { op: "section", bar: 6, label: "New section" }]);
  assert.equal(candidate.project.tracks[0].pan, -0.5);
  assert.equal(candidate.project.loopEndBeat, 28);
  assert.deepEqual(project, snapshot);
});
test("Backup preview matches the v2 writer including UTF-8, sample and Chop Lab media", async () => {
  const blob = new Blob(["audio"], { type: "audio/wav" });
  const song = {
    ...project,
    name: "Pianó 🎹",
    tracks: [{ ...track, audioClips: [{ id: "a", start: 0, durationSec: 1, blob }] }],
    samples: [{ id: "s", blobKey: "sample", name: "Kit", blob }],
    chopLab: { markers: [0], sensitivity: 0.5, sliceSettings: [], sampleBlob: new Blob(["ab"]) },
  } as Project;
  const estimate = portableBackupBytes(song);
  assert.equal(estimate, Buffer.byteLength(await projectToJson(song, "project-with-samples")));
});

test("Split review counts UTF-8 project details and offers compact export beyond the v2 limit", () => {
  const size = (MAX_JSON_IMPORT_BYTES / 32 - 1) * 3;
  const blob = { size, type: "audio/wav" } as Blob;
  const take = { ...track, audioClips: [{ id: "take", start: 0, durationSec: 4, blob }] };
  const source = { ...project, name: "Introducción 🎹", tracks: [take] };
  const split = { op: "split", clip: "take", track: track.id, seconds: [0.5, 1, 1.5, 2, 2.5, 3, 3.5] };
  assert.equal(MAX_JSON_IMPORT_BYTES - 8 * 4 * Math.ceil(size / 3), 32);
  const compact = planChanges(source, [split], edit, host);
  assert.ok(portableBackupBytes(compact.project) > MAX_JSON_IMPORT_BYTES);
  assert.match(compact.summaries.join(" "), /Compact backup.*v2.*150 MiB/);
  assert.ok(compactBackupPlan(compact.project).bytes < MAX_JSON_IMPORT_BYTES);
  const incomplete = { ...source, samples: [{ id: "s", blobKey: "missing", durationSec: 2, name: "Snare", createdAt: 1 }] };
  const partial = planChanges(incomplete, [{ ...split, seconds: [1] }], edit, host);
  assert.match(partial.summaries.join(" "), /Relink missing audio/);
  const almostFull = { ...take.audioClips[0], blob: { size: (MAX_JSON_IMPORT_BYTES / 4 - 1) * 3, type: "audio/wav" } as Blob };
  const tooLarge = { ...source, tracks: [{ ...take, audioClips: [almostFull] }] };
  assert.throws(() => planChanges(tooLarge, [split], edit, host), /150 MiB/);
  const safe = planChanges(source, [{ ...split, seconds: [1, 2, 3] }], edit, host);
  assert.ok(portableBackupBytes(safe.project) < MAX_JSON_IMPORT_BYTES);
  assert.equal(source.tracks[0].audioClips.length, 1);
});

test("Audio region splits preserve original offsets, reversed media, blobs and other metadata", () => {
  const blob = new Blob(["original"]);
  const t: Track = {
    ...track,
    kind: "vocals",
    audioClips: [
      { id: "take", start: 2, offsetSec: 1, durationSec: 4, sourceDurationSec: 6, reversed: true, blob },
    ],
  };
  const split = segment(t, { regions: [{ start: 0 }, { start: 1 }] } as SignalReport, 120, 4)!;
  const result = planChanges({ ...project, tracks: [t] }, [split], edit, host);
  const parts = result.project.tracks[0].audioClips;
  assert.deepEqual(
    parts.map((c) => c.blobKey),
    ["song:keys:take", "song:keys:take"],
  );
  assert.match(result.summaries.join(" "), /portable backup/);
  const large = { ...t, audioClips: [{ ...t.audioClips[0], blob: { size: 120 * 1024 * 1024 } as Blob }] };
  assert.throws(
    () => planChanges({ ...project, tracks: [large] }, [{ ...split, seconds: [0.3, 0.6, 1, 1.5, 2] }], edit, host),
    /150 MiB/,
  );
  assert.deepEqual(
    parts.map((c) => [c.start, c.offsetSec, c.durationSec]),
    [
      [2, 1, 2],
      [6, 3, 2],
    ],
  );
  assert.ok(parts.every((c) => c.blob === blob && c.reversed));
  assert.equal(t.audioClips.length, 1);
  assert.throws(() => planChanges({ ...project, tracks: [t] }, [{ ...split, seconds: [3, 2] }], edit, host));
});
test("Measured recommendations deduplicate and note estimates stay editable without replacing the source", () => {
  const fix = fixFor(
    { kind: "low", title: "", evidence: "", advice: "", trackId: "keys", action: "low", amount: -2 },
    project,
  )!;
  const duo = uniqueFixes([fix, fix]);
  assert.equal(duo.length, 1);
  const idea = transcribe(
    { duration: 1, notes: [{ time: 1.9, duration: 0.5, note: "A4", velocity: 0.6 }] } as SignalReport,
    120,
    4,
    false,
  );
  const result = planChanges(project, [...duo, ...idea], edit, host).project;
  assert.equal(result.tracks[0].eq?.low, -2);
  assert.equal(result.tracks[1].noteClips[0].start, 4);
  assert.equal(result.tracks[1].noteClips[0].notes[0].note, "A4");
  assert.equal(project.tracks.length, 1);
});
