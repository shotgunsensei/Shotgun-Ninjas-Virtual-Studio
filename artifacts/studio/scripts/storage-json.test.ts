import assert from "node:assert/strict";
import test from "node:test";
import { buildInstrumentImport } from "../src/lib/audio/instrumentImportData";
import type { Project } from "../src/types";
import { compactBackupPlan } from "../src/lib/storage/projectEnvelope";
import {
  parseProjectJson,
  projectToJson,
  summarizeProjectJson,
} from "../src/lib/storage/db";

function projectFixture(): Project {
  const clipBlob = new Blob(["clip-audio"], { type: "audio/wav" });
  const sampleBlob = new Blob(["library-audio"], { type: "audio/wav" });
  const chopBlob = new Blob(["chop-audio"], { type: "audio/wav" });
  return {
    id: "json-fixture",
    name: "JSON fixture",
    bpm: 104,
    bars: 8,
    loopEnabled: false,
    loopStartBeat: 0,
    loopEndBeat: 32,
    metronome: false,
    countIn: false,
    masterVolume: 0.8,
    midiMappings: [],
    updatedAt: 1234,
    tracks: [
      {
        id: "vocal-track",
        name: "Voice",
        kind: "vocals",
        preset: "clean",
        volume: 0.8,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        noteClips: [],
        audioClips: [
          {
            id: "clip-one",
            start: 2,
            durationSec: 1.25,
            offsetSec: 0.1,
            sourceDurationSec: 1.5,
            reversed: true,
            name: "Hook take",
            color: "#ff0044",
            blobKey: "json-fixture:vocal-track:clip-one",
            blob: clipBlob,
          },
        ],
        fx: { reverb: 0, delay: 0, filter: 1 },
      },
      {
        id: "drum-track",
        name: "Drums",
        kind: "drums",
        preset: "acoustic",
        volume: 0.8,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        noteClips: [],
        audioClips: [],
        padSamples: {
          kick: "json-fixture:sample:sample-one",
        },
        fx: { reverb: 0, delay: 0, filter: 1 },
      },
    ],
    samples: [
      {
        id: "sample-one",
        name: "Library hit",
        blobKey: "json-fixture:sample:sample-one",
        durationSec: 0.5,
        createdAt: 1234,
        blob: sampleBlob,
      },
    ],
    chopLab: {
      markers: [0.25],
      sliceSettings: [],
      sensitivity: 0.6,
      sampleName: "break.wav",
      sampleBlobKey: "json-fixture:chop",
      sampleBlob: chopBlob,
    },
  };
}

test("portable JSON preserves clip metadata and all three audio blob classes", async () => {
  const json = await projectToJson(projectFixture(), "project-with-samples");
  const imported = parseProjectJson(json);
  const clip = imported.tracks[0].audioClips[0];

  assert.equal(clip.reversed, true);
  assert.equal(clip.name, "Hook take");
  assert.equal(clip.color, "#ff0044");
  assert.equal(await clip.blob?.text(), "clip-audio");
  assert.match(clip.blobKey ?? "", /:vocal-track:clip-one$/);
  assert.equal(await imported.samples?.[0].blob?.text(), "library-audio");
  assert.equal(
    imported.tracks[1].padSamples?.kick,
    imported.samples?.[0].blobKey,
  );
  assert.equal(await imported.chopLab?.sampleBlob?.text(), "chop-audio");
  assert.match(imported.chopLab?.sampleBlobKey ?? "", /:choplab$/);
});

test("project-only import reports missing audio and retains destination-owned relink keys", async () => {
  const json = await projectToJson(projectFixture(), "project-only");
  const summary = summarizeProjectJson(json);
  const imported = parseProjectJson(json);

  assert.deepEqual(summary.missingSampleNames.sort(), [
    "Chop Lab: break.wav",
    "Library hit",
    "Voice clip",
  ]);
  assert.equal(imported.tracks[0].audioClips[0].blob, undefined);
  assert.match(
    imported.tracks[0].audioClips[0].blobKey ?? "",
    /:vocal-track:clip-one$/,
  );
  assert.match(imported.samples?.[0].blobKey ?? "", /:sample:sample-one$/);
  assert.equal(
    imported.tracks[1].padSamples?.kick,
    imported.samples?.[0].blobKey,
  );
  assert.match(imported.chopLab?.sampleBlobKey ?? "", /:choplab$/);
  assert.notEqual(
    imported.samples?.[0].blobKey,
    "json-fixture:sample:sample-one",
  );
});

test("portable and project-only imports preserve the custom root and remap its source", async () => {
  for (const mode of ["project-with-samples", "project-only"] as const) {
    const project = projectFixture();
    project.tracks[0].sampleInstrument = {
      blobKey: project.samples![0].blobKey,
      rootNote: 57,
    };
    const imported = parseProjectJson(await projectToJson(project, mode));
    assert.deepEqual(imported.tracks[0].sampleInstrument, {
      blobKey: imported.samples![0].blobKey,
      rootNote: 57,
    });
    assert.notEqual(imported.samples![0].blobKey, project.samples![0].blobKey);
    assert.equal(await imported.samples![0].blob?.text(), mode === "project-with-samples" ? "library-audio" : undefined);
  }
});

test("a dangling custom source remains recoverable after portable import", async () => {
  const project = projectFixture();
  project.tracks[0].sampleInstrument = { blobKey: "removed-source", rootNote: 60 };
  const json = await projectToJson(project);
  const imported = parseProjectJson(json);
  const recoveredEntry = imported.samples!.find((sample) => sample.blobKey === imported.tracks[0].sampleInstrument?.blobKey);
  assert.equal(recoveredEntry?.name, "Voice instrument source");
  assert.equal(recoveredEntry?.blob, undefined);
  assert.match(recoveredEntry!.blobKey, new RegExp(`^${imported.id}:sample:`));
  assert.ok(summarizeProjectJson(json).missingSampleNames.includes("Voice instrument source"));
});

test("JSON import rejects invalid custom configuration before accepting the project", async () => {
  const project = projectFixture();
  const envelope = JSON.parse(await projectToJson(project));
  envelope.project.tracks[0].sampleInstrument = { blobKey: project.samples![0].blobKey, rootNote: "60" };
  assert.throws(() => parseProjectJson(JSON.stringify(envelope)), /Invalid custom instrument/);
});

test("portable export rejects oversized embedded data before reading it", async () => {
  const project = projectFixture();
  const tooLarge = new Blob();
  Object.defineProperty(tooLarge, "size", { value: 150 * 1024 * 1024 });
  tooLarge.arrayBuffer = async () => { throw new Error("Oversized media must not be read"); };
  project.samples![0].blob = tooLarge;
  await assert.rejects(projectToJson(project, "project-with-samples"), /150 MiB import limit/);
  await assert.rejects(projectToJson(project, "project-compact"), /150 MiB import limit/);
  assert.equal(parseProjectJson(await projectToJson(project, "project-only")).samples![0].blob, undefined);
});

test("compact backups predict UTF-8 bytes, retain named media and isolate imported owners", async () => {
  const project = projectFixture();
  project.name = "Música 🎶";
  const voice = project.tracks[0];
  const first = voice.audioClips[0];
  voice.audioClips.push({ ...first, id: "second", blob: new Blob(["other-take"], { type: "audio/wav" }) });
  project.tracks[1].audioClips.push({ ...first });
  project.chopLab!.sampleBlob = project.samples![0].blob;
  const json = await projectToJson(project, "project-compact");
  const envelope = JSON.parse(json);
  assert.equal(new Blob([json]).size, compactBackupPlan(project).bytes);
  assert.equal(envelope.sources.length, 3);
  assert.equal(envelope.project.schemaVersion, JSON.parse(await projectToJson(project)).project.schemaVersion);
  const summary = summarizeProjectJson(json);
  assert.deepEqual(summary.missingSampleNames, []);
  assert.equal(summary.project.tracks[0].audioClips[0].blob, undefined);
  const restored = parseProjectJson(json);
  const [a, b] = restored.tracks[0].audioClips;
  assert.equal(await a.blob?.text(), "clip-audio");
  assert.equal(await b.blob?.text(), "other-take");
  assert.notEqual(a.blobKey, b.blobKey);
  assert.equal(a.blob, restored.tracks[1].audioClips[0].blob);
  assert.notEqual(a.blobKey, restored.tracks[1].audioClips[0].blobKey);
  assert.equal(await restored.chopLab?.sampleBlob?.text(), "library-audio");
  assert.equal(restored.chopLab?.sampleBlob, restored.samples![0].blob);
  assert.notEqual(restored.chopLab?.sampleBlobKey, restored.samples![0].blobKey);
  assert.equal(restored.tracks[1].padSamples?.kick, restored.samples![0].blobKey);
});

test("compact backups reject malformed sources, missing links and corrupt bytes before replacing a project", async () => {
  const project = projectFixture();
  const text = await projectToJson(project, "project-compact");
  for (const change of [
    (data: any) => { delete data.sources; },
    (data: any) => { data.sources.push(data.sources[0]); },
    (data: any) => { data.sources[0].bytes++; },
    (data: any) => { data.sources[0].base64 = "A" + data.sources[0].base64.slice(1); },
    (data: any) => { data.sources[0].base64 = "//?="; },
    (data: any) => { data.sources[0].mimeType = "audio/mp3"; },
    (data: any) => { data.project.tracks[0].audioClips[0].mediaIndex = "0"; },
    (data: any) => { data.project.samples[0].mediaIndex = -1; },
    (data: any) => { data.project.chopLab.mediaIndex = 0.5; },
    (data: any) => { data.project.samples[0].mediaIndex = 10; },
    (data: any) => { delete data.project.samples[0].mediaIndex; },
    (data: any) => { data.project.chopLab.base64 = ""; },
    (data: any) => { data.version = 2; },
  ]) {
    const data = JSON.parse(text);
    change(data);
    const malformed = JSON.stringify(data);
    assert.throws(() => summarizeProjectJson(malformed), /Invalid project file/);
    assert.throws(() => parseProjectJson(malformed), /Invalid project file/);
  }
  project.samples![0].blob = undefined;
  await assert.rejects(projectToJson(project, "project-compact"), /Relink missing/);
  const old = JSON.parse(await projectToJson(project));
  old.version = 1;
  delete old.brand;
  assert.equal(await parseProjectJson(JSON.stringify(old)).tracks[0].audioClips[0].blob?.text(), "clip-audio");
});

test("compact imports reject excessive owner copies even with a small valid source table", async () => {
  const project = projectFixture();
  const blob = new Blob([new Uint8Array(1024 * 1024)], { type: "audio/wav" });
  project.samples![0].blob = blob;
  const valid = JSON.parse(await projectToJson(project, "project-compact"));
  const copies = Array.from({ length: 151 }, (_, i) => ({ id: "s" + i, blobKey: "key" + i }));
  valid.project.samples = copies.map((fields) => ({ ...valid.project.samples[0], ...fields }));
  const amplified = JSON.stringify(valid);
  assert.throws(() => summarizeProjectJson(amplified), /150 MiB of local audio/);
  assert.throws(() => parseProjectJson(amplified), /150 MiB of local audio/);
  project.samples = copies.map((fields) => ({ ...project.samples![0], ...fields }));
  blob.arrayBuffer = async () => { throw new Error("Excessive media must not be read"); };
  await assert.rejects(projectToJson(project, "project-compact"), /150 MiB of local audio/);
});

test("multisample JSON uses v8 and reowns all media while legacy exports stay at v7", async () => {
  const project = projectFixture();
  const legacy = JSON.parse(await projectToJson(project, "project-only"));
  assert.equal(legacy.project.schemaVersion, 7);
  assert.equal(legacy.brand.schemaVersion, 7);

  const source = { lowKey: 60, highKey: 60, rootNote: 60 };
  const imported = buildInstrumentImport("sfz", "Layers", [
    { ...source, sampleId: "low", lowVelocity: 1, highVelocity: 58 },
    { ...source, sampleId: "high", lowVelocity: 59, highVelocity: 127 },
  ], [
    { id: "low", name: "low.wav", blob: new Blob(["low-source-bytes"], { type: "audio/wav" }), durationSec: .02 },
    { id: "high", name: "high.wav", blob: new Blob(["high-source-bytes"], { type: "audio/wav" }), durationSec: .02 },
  ]);
  project.tracks[0] = { ...project.tracks[0], kind: "piano", preset: "grand", sampleInstrument: imported.instrument };
  project.samples!.push(...imported.samples);
  const text = await projectToJson(project, "project-with-samples");
  const envelope = JSON.parse(text);
  assert.equal(envelope.project.schemaVersion, 8);
  assert.equal(envelope.brand.schemaVersion, 8);
  const restored = parseProjectJson(text);
  const definition = restored.tracks[0].sampleInstrument!.definition!;
  assert.deepEqual(definition.zones, imported.instrument.definition!.zones);
  assert.equal(definition.assets[0].blobKey, restored.tracks[0].sampleInstrument!.blobKey);
  for (const [index, asset] of definition.assets.entries()) {
    assert.notEqual(asset.blobKey, imported.samples[index].blobKey);
    const sample = restored.samples!.find((item) => item.blobKey === asset.blobKey);
    assert.ok(sample?.blob);
    assert.equal(sample.blob.size, imported.samples[index].blob!.size);
  }

  envelope.project.samples = envelope.project.samples.filter((sample: NonNullable<Project["samples"]>[number]) =>
    sample.blobKey !== imported.samples[1].blobKey);
  const missing = summarizeProjectJson(JSON.stringify(envelope));
  assert.ok(missing.missingSampleNames.includes("high.wav"));
});

test("custom routes use v9 and portable exports retain track media and both bus types", async () => {
  const project = projectFixture();
  project.mixerBuses = [
    { id: "group", name: "Music", kind: "group", volume: 0.7, pan: 0, muted: false },
    { id: "aux", name: "Parallel", kind: "aux", volume: 0.5, pan: -0.25, muted: true, outputBusId: "group" },
  ];
  Object.assign(project.tracks[0], { outputBusId: "group", auxSends: { aux: 0.4 } });
  const text = await projectToJson(project, "project-with-samples");
  const envelope = JSON.parse(text);
  assert.equal(envelope.project.schemaVersion, 9);
  assert.equal(envelope.brand.schemaVersion, 9);
  const restored = parseProjectJson(text);
  assert.equal(restored.tracks[0].outputBusId, "group");
  assert.deepEqual(restored.tracks[0].auxSends, { aux: 0.4 });
  assert.equal(restored.mixerBuses?.[1].outputBusId, "group");
  assert.equal(restored.mixerBuses?.[1].muted, true);
  assert.equal(await restored.tracks[0].audioClips[0].blob?.text(), await project.tracks[0].audioClips[0].blob?.text());
});

test("advanced bus projects use v10 and can write an editable v9 compatibility copy", async () => {
  const project = projectFixture();
  const aux = { id: "aux", name: "Parallel", kind: "aux" as const, volume: 0.5, pan: 0, muted: false };
  const group = { id: "group", name: "Music", kind: "group" as const, volume: 0.7, pan: 0, muted: false };
  project.mixerBuses = [{
    ...group, solo: true, auxSends: { aux: 0.25 },
    inserts: [
      { id: "high", kind: "highpass", frequency: 220, enabled: true },
      { id: "comp", kind: "compressor", threshold: -24, ratio: 4, enabled: false },
    ],
    automationLanes: [{ param: "pan", interpolation: "linear", breakpoints: [{ beat: 2.5, value: -1 }, { beat: 5, value: 1 }] }],
  }, aux];
  project.tracks[0].outputBusId = "group";
  const text = await projectToJson(project, "project-with-samples");
  const envelope = JSON.parse(text);
  assert.equal(envelope.project.schemaVersion, 10);
  assert.equal(envelope.brand.schemaVersion, 10);
  const restored = parseProjectJson(text);
  for (const key of ["inserts", "solo", "auxSends", "automationLanes"] as const) {
    assert.deepEqual(restored.mixerBuses?.[0][key], project.mixerBuses[0][key]);
  }
  restored.mixerBuses = [group, aux];
  const compatibilityText = await projectToJson(restored, "project-with-samples");
  assert.equal(JSON.parse(compatibilityText).project.schemaVersion, 9);
  const compatibility = parseProjectJson(compatibilityText);
  assert.equal(compatibility.tracks[0].outputBusId, "group");
  assert.equal(await compatibility.tracks[0].audioClips[0].blob?.text(), await project.tracks[0].audioClips[0].blob?.text());
});

test("targeted automation writes v11, round-trips with media and supports an editable v10 copy", async () => {
  const project = projectFixture();
  project.mixerBuses = [
    {
      id: "group", name: "Music", kind: "group", volume: 0.8, pan: 0, muted: false,
      inserts: [{ id: "filter", kind: "lowpass", enabled: true, frequency: 800 }],
      automationLanes: [
        { param: "frequency", targetId: "filter", interpolation: "linear", breakpoints: [{ beat: 0, value: 220 }, { beat: 3, value: 2_000 }] },
        { param: "send", targetId: "return", interpolation: "step", breakpoints: [{ beat: 0, value: 0 }, { beat: 4, value: 0.7 }] },
      ],
    },
    { id: "return", name: "Parallel", kind: "aux", volume: 1, pan: 0.5, muted: false },
  ];
  project.tracks[0].outputBusId = "group";
  const json = await projectToJson(project);
  assert.equal(JSON.parse(json).brand.schemaVersion, 11);
  const restored = parseProjectJson(json);
  assert.deepEqual(restored.mixerBuses?.[0].automationLanes, project.mixerBuses[0].automationLanes);
  assert.deepEqual(restored.mixerBuses?.[0].auxSends, { return: 0 });
  restored.mixerBuses![0].automationLanes = undefined;
  const compatible = await projectToJson(restored);
  assert.equal(JSON.parse(compatible).project.schemaVersion, 10);
  const prior = parseProjectJson(compatible);
  assert.equal(prior.tracks[0].outputBusId, "group");
  assert.deepEqual(prior.mixerBuses?.[0].inserts, project.mixerBuses[0].inserts);
  assert.equal(await prior.tracks[0].audioClips[0].blob?.text(), await project.tracks[0].audioClips[0].blob?.text());
});

test("channel trim, pre-fader taps and versioned mixer effects keep their state in a portable project", async () => {
  const project = projectFixture();
  const track = project.tracks[0];
  track.auxSends = { ret: 0.35 };
  track.preFaderAuxSends = ["ret"];
  track.trimDb = -3.5;
  track.polarityInverted = true;
  project.mixerBuses = [{ id: "ret", kind: "aux", name: "Return", volume: 1, pan: 0, muted: false,
    inserts: [{ id: "eq", kind: "peaking", frequency: 2_000, gain: -3, q: 2, mix: 0.7, enabled: true, parameterVersion: 1 }],
    automationLanes: [{ param: "mix", targetId: "eq", interpolation: "smooth",
      breakpoints: [{ beat: 0, value: 0.7 }, { beat: 3, value: 1 }] }],
  }];
  const json = await projectToJson(project);
  assert.equal(JSON.parse(json).project.schemaVersion, 12);
  const restored = parseProjectJson(json);
  const roundTripTrack = restored.tracks[0];
  assert.equal(roundTripTrack.trimDb, -3.5);
  assert.equal(roundTripTrack.polarityInverted, true);
  assert.deepEqual(roundTripTrack.auxSends, { ret: 0.35 });
  assert.deepEqual(roundTripTrack.preFaderAuxSends, ["ret"]);
  assert.deepEqual(restored.mixerBuses?.[0].inserts, project.mixerBuses[0].inserts);
  assert.deepEqual(restored.mixerBuses?.[0].automationLanes, project.mixerBuses[0].automationLanes);
  const unsupported = JSON.parse(json);
  unsupported.project.mixerBuses[0].inserts[0].parameterVersion = 2;
  assert.throws(() => parseProjectJson(JSON.stringify(unsupported)), /parameterVersion.*unsupported/);
});
