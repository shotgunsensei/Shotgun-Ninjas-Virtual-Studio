import assert from "node:assert/strict";
import test from "node:test";
import {
  instrumentPort,
  openMappedInstrument,
} from "../src/lib/audio/instrumentBackend";
import { instrumentTimeline } from "../src/lib/audio/instrumentEvents";
import { instrumentRate } from "../src/lib/audio/instrumentWave";

test("absolute events preserve same-frame switches, zero velocity, automation and disposal", () => {
  const events: unknown[] = [];
  const voice = {
    triggerAttack(...values: unknown[]) {
      events.push(values);
    },
    triggerRelease(...values: unknown[]) {
      events.push(values);
    },
    triggerAttackRelease() {},
    releaseAll() {},
    dispose() {
      events.push("closed");
    },
  };
  for (const engine of ["native", "tone"] as const) {
    const port = instrumentPort({
      engine,
      voice,
      mode: "live",
      noteName: String,
      voiceLimit: 8,
      assets: engine === "tone" ? "borrowed" : "owned",
      switches:
        engine === "native" ? { low: 12, high: 13, initial: 12 } : undefined,
      serialize: () => ({ engine }),
      automate: (id, value, at) => {
        events.push([id, value, at]);
        return true;
      },
    });
    const timeline = instrumentTimeline(
      [
        { kind: "switch", key: 13, at: 0.1 },
        { kind: "on", key: 60, velocity: 127, at: 0.1 },
        { kind: "parameter", id: "gain", value: 0.5, at: 0.2 },
        { kind: "on", key: 60, velocity: 0, at: 0.3 },
      ],
      48000,
    );
    assert.deepEqual(
      timeline.map((row) => row.frame),
      [4800, 4800, 9600, 14400],
    );
    assert.equal(port.send(timeline[0].event), engine === "native");
    for (const { event } of timeline.slice(1))
      assert.equal(port.send(event), true);
    assert.deepEqual(port.serialize(), { engine });
    assert.equal(
      port.send({ kind: "control", control: "bend", value: 0.5, at: 0.5 }),
      false,
    );
    assert.throws(() =>
      instrumentTimeline(
        timeline.reverse().map((x) => x.event),
        48000,
      ),
    );
    assert.throws(() =>
      port.send({ kind: "on", key: 60, velocity: 128, at: 0.2 }),
    );
    port.dispose();
    port.dispose();
    assert.equal(port.send(timeline[0].event), false);
  }
  const standard = [
    ["60", 0.1, 1],
    ["gain", 0.5, 0.2],
    ["60", 0.3],
  ];
  assert.deepEqual(events, [
    ["13", 0.1, 1],
    ...standard,
    "closed",
    ...standard,
  ]);
});

test("independent schedulers can restore validated switch and round-robin selection without starting a source", () => {
  const create = () =>
    openMappedInstrument(
      {} as BaseAudioContext,
      {} as AudioNode,
      {
        definition: {
          id: "mapped",
          name: "mapped",
          family: "imported",
          license: "user-provided",
          version: 1,
          source: "sfz",
          keyswitch: { low: 12, high: 13, initial: 12 },
          polyphony: 8,
          assets: [],
          zones: [1, 2].map((position) => ({
            sampleId: String(position),
            lowKey: 60,
            highKey: 60,
            lowVelocity: 1,
            highVelocity: 127,
            rootNote: 60,
            switchNote: 13,
            sequence: { length: 2, position },
          })),
        },
        buffers: new Map(),
      },
      "offline",
    );
  const a = create(),
    b = create();
  a.noteOn(13, 1, 0, true);
  a.noteOn(60, 0.5, 0.1, true);
  const state = JSON.parse(JSON.stringify(a.selection()));
  assert.deepEqual(state.sequence, [1, 1]);
  assert.equal(b.selection().switchNote, 12);
  b.restoreSelection(state);
  b.noteOn(60, 0.5, 0.2, true);
  assert.deepEqual(b.selection().sequence, [0, 0]);
  assert.deepEqual(a.selection(), state);
  for (const invalid of [
    { sequence: [2, 0] },
    { instrument: "other" },
    { switchNote: 11 },
  ])
    assert.throws(() => b.restoreSelection({ ...state, ...invalid }));
  assert.equal(instrumentRate(48000, 96000), 48000);
  assert.equal(instrumentRate(44100, 96000), 48000);
  assert.equal(instrumentRate(96000, 96000), 96000);
  assert.equal(instrumentRate(48000, 44100), 44100);
});
