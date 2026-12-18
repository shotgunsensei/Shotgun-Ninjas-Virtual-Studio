import assert from "node:assert/strict";
import test from "node:test";
import {
  CURRENT_SCHEMA_VERSION,
  migrateProject,
} from "../src/lib/storage/migrate";

function legacyProject(overrides: Record<string, unknown> = {}) {
  return {
    id: "migration-fixture",
    name: "Migration fixture",
    bpm: 96,
    bars: 8,
    loopEnabled: true,
    loopStartBeat: 4,
    loopEndBeat: 28,
    metronome: false,
    countIn: true,
    masterVolume: 0.75,
    tracks: [],
    midiMappings: [],
    updatedAt: 1234,
    schemaVersion: 4,
    ...overrides,
  };
}

test("v5 migration preserves sound-pack, performance, and Chop Lab state", () => {
  const sampleBlob = new Blob(["chop-audio"], { type: "audio/wav" });
  const performance = {
    open: true,
    inputSource: "gamepad",
    scaleLock: true,
    scaleRoot: 9,
    scaleId: "harmonic_minor",
    chordMode: true,
    chordType: "minor7",
    basslineMode: true,
    basslinePatternId: "walking",
    gamepadMappings: [{ buttonIndex: 0, note: 48, label: "Root" }],
  };
  const chopLab = {
    markers: [0.25, 0.5],
    sliceSettings: [],
    sensitivity: 0.72,
    sampleName: "break.wav",
    sampleBlobKey: "migration-fixture:chop",
    sampleBlob,
  };

  const result = migrateProject(
    legacyProject({
      soundPackId: "pack.neon",
      performance,
      chopLab,
    }),
  );

  assert.equal(result.fromVersion, 4);
  assert.equal(result.toVersion, CURRENT_SCHEMA_VERSION);
  assert.equal(result.migrated, true);
  assert.equal(result.project.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.equal(result.project.soundPackId, "pack.neon");
  assert.deepEqual(result.project.performance, performance);
  assert.deepEqual(result.project.chopLab?.markers, chopLab.markers);
  assert.equal(result.project.chopLab?.sampleBlobKey, chopLab.sampleBlobKey);
  assert.equal(result.project.chopLab?.sampleBlob, sampleBlob);
});

test("v6 migration preserves drum-pad sample-library assignments", () => {
  const input = legacyProject({
    schemaVersion: 5,
    tracks: [
      {
        ...legacyProject().tracks[0],
        kind: "drums",
        preset: "trap",
        padSamples: {
          kick: "project:sample:kick",
          snare: "project:sample:snare",
        },
      },
    ],
  });

  const result = migrateProject(input);

  assert.deepEqual(result.project.tracks[0]?.padSamples, {
    kick: "project:sample:kick",
    snare: "project:sample:snare",
  });
  assert.equal(result.toVersion, CURRENT_SCHEMA_VERSION);
});

test("migration rejects invalid and future schema versions without downgrading", () => {
  assert.throws(
    () => migrateProject(legacyProject({ schemaVersion: 0 })),
    /Invalid project schema version/,
  );
  assert.throws(
    () =>
      migrateProject(
        legacyProject({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 }),
      ),
    /Update the studio before opening it/,
  );
});

test("v7 preserves custom roots across all MIDI octaves and creates a relink entry for a missing source", () => {
  for (const rootNote of [0, 48, 60, 127]) {
    const { project } = migrateProject(legacyProject({
      schemaVersion: 6,
      tracks: [{ id: "keys", name: "Custom keys", sampleInstrument: { blobKey: "source", rootNote } }],
    }));
    assert.deepEqual(project.tracks[0].sampleInstrument, { blobKey: "source", rootNote });
    assert.equal(project.samples?.[0].blobKey, "source");
    assert.equal(project.samples?.[0].name, "Custom keys instrument source");
    assert.equal(migrateProject(project).project.samples?.length, 1);
  }
});

test("migration rejects malformed custom instruments rather than substituting a factory sound", () => {
  for (const sampleInstrument of [
    null, [], "sample", {},
    { blobKey: "", rootNote: 60 },
    { blobKey: " ", rootNote: 60 },
    { blobKey: 7, rootNote: 60 },
    ...[-1, 128, 60.5, NaN, Infinity, "60", undefined].map((rootNote) => ({ blobKey: "source", rootNote })),
  ]) {
    assert.throws(() => migrateProject(legacyProject({ tracks: [{ sampleInstrument }] })), /Invalid custom instrument/);
  }
});

test("older and partial master settings reopen with safe defaults and retain valid values", () => {
  const old = { width: 0, glueEnabled: false, oversample: true };
  const normal = migrateProject(legacyProject()).project.masterBus!;
  const reopened = migrateProject(legacyProject({ masterBus: old })).project;
  assert.deepEqual(reopened.masterBus, { ...normal, ...old });
  assert.equal(reopened.masterBus!.limiterThresholdDb.toFixed(1), "-0.6");
  assert.deepEqual(migrateProject(reopened).project.masterBus, reopened.masterBus);
  assert.deepEqual(Object.keys(old), ["width", "glueEnabled", "oversample"]);
  const damaged = migrateProject(legacyProject({
    masterBus: { width: Infinity, limiterThresholdDb: "0", glueRatio: -1, softClip: "true", limiterGainDb: 98, glueRelease: NaN }
  })).project.masterBus;
  assert.deepEqual(damaged, { ...normal, glueRatio: 1, limiterGainDb: 12 });
});
