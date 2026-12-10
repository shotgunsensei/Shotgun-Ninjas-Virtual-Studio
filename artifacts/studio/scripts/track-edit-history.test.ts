import assert from "node:assert/strict";
import test from "node:test";
import { recordingConstraints, readRecordingSource } from "../src/lib/audio/recordingInput";
import { replayTrackEdit } from "../src/lib/project/trackEditHistory";
import type { Track } from "../src/types";

function track(id: string): Track {
  return {
    id, name: id, kind: "piano", preset: "electric", volume: 0.8, pan: 0,
    muted: false, solo: false, armed: false, noteClips: [], audioClips: [],
    fx: { reverb: 0, delay: 0, filter: 1 },
  };
}

test("track edits undo and redo the touched field while retaining unrelated mix changes", () => {
  const keys = track("keys");
  const renamed = { ...keys, name: "Lead" };
  const changedMix = { ...renamed, volume: 0.53, muted: true };
  const undone = replayTrackEdit([changedMix], [renamed], [keys]);
  assert.deepEqual(undone, [{ ...keys, volume: 0.53, muted: true }]);
  assert.deepEqual(replayTrackEdit(undone!, [keys], [renamed]), [changedMix]);
  assert.equal(replayTrackEdit([{ ...renamed, name: "Other" }], [renamed], [keys]), undefined);
});

test("track ordering keeps current row contents and undo never removes a subsequently edited duplicate", () => {
  const keys = track("keys");
  const bass = track("bass");
  const copy = track("copy");
  const editedBass = { ...bass, volume: 0.44 };
  assert.deepEqual(replayTrackEdit([editedBass, keys], [bass, keys], [keys, bass]), [keys, editedBass]);
  assert.deepEqual(replayTrackEdit([keys, copy], [keys, copy], [keys]), [keys]);
  assert.equal(replayTrackEdit([keys, { ...copy, name: "Retake" }], [keys, copy], [keys]), undefined);
  assert.equal(replayTrackEdit([keys, copy, bass], [keys, copy], [keys]), undefined);
});

test("capture channel preferences are negotiable and metadata reflects the actual source", () => {
  assert.deepEqual(recordingConstraints(undefined, "device"), { audio: true });
  assert.deepEqual(recordingConstraints("interface", "mono"), { audio: { deviceId: { exact: "interface" }, channelCount: { ideal: 1 } } });
  assert.deepEqual(recordingConstraints(undefined, "stereo"), { audio: { channelCount: { ideal: 2 } } });
  const settings = { sampleRate: 48_000, channelCount: 1 };
  const stream = { getAudioTracks: () => [{ getSettings: () => settings }] } as unknown as MediaStream;
  assert.deepEqual(readRecordingSource(stream), { inputSampleRate: 48_000, inputChannels: 1 });
  assert.deepEqual(readRecordingSource({} as MediaStream), { inputSampleRate: undefined, inputChannels: undefined });
});
