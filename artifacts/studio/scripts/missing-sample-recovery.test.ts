import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMissingSampleRecoveryPatch,
  buildMissingSampleSkipPatch,
  isMissingSampleRecovered,
  missingSampleEntryKey,
  preflightMappedSampleRecovery,
  type MissingSampleEntry,
} from "../src/lib/audio/missingSampleRecovery";
import type { AudioClip, Project, Track } from "../src/types";
import { instrumentWave } from "../tests/helpers/instrumentWaveFixture";
import { projectHasUnembeddableSamples } from "../src/lib/storage/db";

function audioClip(id: string, blobKey: string): AudioClip {
  return {
    id,
    blobKey,
    name: id,
    start: 0,
    durationSec: 4,
  };
}

function track(
  id: string,
  kind: Track["kind"],
  clips: AudioClip[] = [],
): Track {
  return {
    id,
    name: id,
    kind,
    preset: kind === "drums" ? "trap" : "keys",
    volume: 0.8,
    pan: 0,
    muted: false,
    solo: false,
    armed: false,
    noteClips: [],
    audioClips: clips,
    fx: { reverb: 0, delay: 0, filter: 1 },
  };
}

function project(): Project {
  const drums = track("drums", "drums");
  drums.padSamples = { kick: "blob:library-target" };
  return {
    id: "recovery-project",
    name: "Recovery fixture",
    bpm: 100,
    bars: 8,
    loopEnabled: true,
    loopStartBeat: 0,
    loopEndBeat: 32,
    metronome: false,
    countIn: false,
    masterVolume: 0.8,
    midiMappings: [],
    tracks: [
      drums,
      track("vocals-a", "vocals", [audioClip("duplicate-id", "blob:clip-a")]),
      track("vocals-b", "vocals", [audioClip("duplicate-id", "blob:clip-b")]),
    ],
    samples: [
      {
        id: "duplicate-id",
        name: "Target sample",
        blobKey: "blob:library-target",
        durationSec: 1,
        createdAt: 1,
      },
      {
        id: "duplicate-id",
        name: "Different sample",
        blobKey: "blob:library-other",
        durationSec: 1,
        createdAt: 2,
      },
    ],
    updatedAt: 1,
  };
}

test("mapped relink checks format and loop bounds across every track sharing the asset", async () => {
  const source = project();
  const blobKey = "blob:library-target";
  const entry = { kind: "library", sampleId: "duplicate-id", blobKey, name: "shared.wav" } as const;
  for (const [name, end] of [["Lead A", 0.1], ["Lead B", 0.4]] as const) {
    const owner = track(name, "piano");
    owner.sampleInstrument = {
      blobKey, rootNote: 60, definition: {
        id: name, name, family: "imported", version: 1, source: "sfz", license: "user-provided", polyphony: 8,
        assets: [{ id: name, path: "shared.wav", blobKey, bytes: 96_044 }],
        zones: [{ sampleId: name, lowKey: 60, highKey: 60, lowVelocity: 1, highVelocity: 127, rootNote: 60,
          loop: { start: 0.02, end } }],
      },
    };
    source.tracks.push(owner);
  }

  await assert.rejects(preflightMappedSampleRecovery(source, entry, new Blob(["not PCM"])), /complete mono or stereo PCM WAV/);
  await assert.rejects(preflightMappedSampleRecovery(source, entry, instrumentWave("short.wav", 0.25)), /0.400 s.*Lead B/);
  await preflightMappedSampleRecovery(source, entry, instrumentWave("good.wav", 0.4));
  assert.equal(source.samples?.[0]?.blob, undefined);

  const plain = { ...source, tracks: source.tracks.filter((item) => !item.sampleInstrument) };
  await preflightMappedSampleRecovery(plain, entry, new Blob(["checked by the browser’s existing decoder"]));
});

test("portable backup warning includes missing keyed recording and Chop Lab audio", () => {
  const source = project();
  source.samples = [];
  source.chopLab = {
    sampleName: "missing-chop.wav", sampleBlobKey: "blob:chop",
    markers: [], sliceSettings: [], sensitivity: 0.5,
  };
  source.tracks[1].audioClips[0].blob = instrumentWave("recovered-recording.wav", 0.1);
  assert.deepEqual(projectHasUnembeddableSamples(source), {
    hasMissing: true,
    missingNames: ["vocals-b clip", "Chop Lab: missing-chop.wav"],
  });
});

test("library recovery hydrates only the exact id/blob-key owner", () => {
  const source = project();
  const blob = new Blob(["library audio"], { type: "audio/wav" });
  const entry: MissingSampleEntry = {
    kind: "library",
    sampleId: "duplicate-id",
    blobKey: "blob:library-target",
    name: "Target sample",
  };

  const patch = buildMissingSampleRecoveryPatch(source, entry, blob, 2.5);
  assert.equal(patch.kind, "library");
  if (patch.kind !== "library") return;
  const recovered = { ...source, samples: patch.samples };

  assert.equal(patch.samples[0]?.blob, blob);
  assert.equal(patch.samples[0]?.durationSec, 2.5);
  assert.equal(patch.samples[1]?.blob, undefined);
  assert.equal(source.samples?.[0]?.blob, undefined);
  assert.equal(isMissingSampleRecovered(recovered, entry, blob), true);
});

test("skipping a missing custom source mutes every instrument that uses it", () => {
  const source = project();
  source.tracks[1].sampleInstrument = { blobKey: "blob:library-target", rootNote: 60 };
  const patch = buildMissingSampleSkipPatch(source, {
    kind: "library", sampleId: "duplicate-id", blobKey: "blob:library-target", name: "Target sample",
  });
  assert.equal(patch.action, "muted");
  assert.deepEqual(patch.tracks!.map((track) => track.muted), [true, true, false]);
  assert.equal(patch.tracks![1].sampleInstrument?.rootNote, 60);
});

test("clip recovery hydrates only the exact track/id/blob-key tuple", () => {
  const source = project();
  const blob = new Blob(["clip audio"], { type: "audio/wav" });
  const entry: MissingSampleEntry = {
    kind: "clip",
    sampleId: "duplicate-id",
    blobKey: "blob:clip-b",
    name: "duplicate-id",
    trackId: "vocals-b",
    trackName: "vocals-b",
  };

  const patch = buildMissingSampleRecoveryPatch(source, entry, blob, 3.25);
  assert.equal(patch.kind, "clip");
  if (patch.kind !== "clip") return;
  const recovered = { ...source, tracks: patch.tracks };

  assert.equal(patch.tracks[1]?.audioClips[0]?.blob, undefined);
  assert.equal(patch.tracks[2]?.audioClips[0]?.blob, blob);
  assert.equal(patch.tracks[2]?.audioClips[0]?.sourceDurationSec, 3.25);
  assert.equal(source.tracks[2]?.audioClips[0]?.blob, undefined);
  assert.equal(isMissingSampleRecovered(recovered, entry, blob), true);
  assert.notEqual(
    missingSampleEntryKey(entry),
    missingSampleEntryKey({
      kind: "library",
      sampleId: entry.sampleId,
      blobKey: entry.blobKey,
      name: entry.name,
    }),
  );
});

test("skip mutes only the exact clip owner and assigned sample owners", () => {
  const source = project();
  const clipEntry: MissingSampleEntry = {
    kind: "clip",
    sampleId: "duplicate-id",
    blobKey: "blob:clip-b",
    name: "duplicate-id",
    trackId: "vocals-b",
    trackName: "vocals-b",
  };
  const clipPatch = buildMissingSampleSkipPatch(source, clipEntry);
  assert.equal(clipPatch.action, "muted");
  assert.equal(clipPatch.tracks?.[1]?.muted, false);
  assert.equal(clipPatch.tracks?.[2]?.muted, true);

  const libraryPatch = buildMissingSampleSkipPatch(source, {
    kind: "library",
    sampleId: "duplicate-id",
    blobKey: "blob:library-target",
    name: "Target sample",
  });
  assert.equal(libraryPatch.action, "muted");
  assert.equal(libraryPatch.tracks?.[0]?.muted, true);
  assert.equal(libraryPatch.tracks?.[1]?.muted, false);
});

test("recovery rejects stale targets and invalid decoded audio", () => {
  const source = project();
  const stale: MissingSampleEntry = {
    kind: "clip",
    sampleId: "duplicate-id",
    blobKey: "blob:no-longer-current",
    name: "Stale clip",
    trackId: "vocals-b",
    trackName: "vocals-b",
  };
  const blob = new Blob(["audio"], { type: "audio/wav" });

  assert.throws(
    () => buildMissingSampleRecoveryPatch(source, stale, blob, 1),
    /no longer the missing clip/,
  );
  assert.throws(
    () =>
      buildMissingSampleRecoveryPatch(
        source,
        {
          kind: "library",
          sampleId: "duplicate-id",
          blobKey: "blob:library-target",
          name: "Target sample",
        },
        blob,
        Number.NaN,
      ),
    /does not contain playable audio/,
  );
});
