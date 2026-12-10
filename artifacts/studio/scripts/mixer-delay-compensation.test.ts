import assert from "node:assert/strict";
import { test } from "node:test";
import type { MixerBus, MixerBusInsert } from "../src/types";
import { planMixerDelayCompensation } from "../src/lib/audio/mixerDelayCompensation";
import { normalizeMixerRouting, soloMixerRouting } from "../src/lib/audio/mixerRouting";

const compressor: MixerBusInsert = { id: "comp", kind: "compressor", enabled: true, threshold: -24, ratio: 4 };

function bus(id: string, patch: Partial<MixerBus> = {}): MixerBus {
  return { id, name: id, kind: "group", volume: 1, pan: 0, muted: false, ...patch };
}

test("mixer delay compensation aligns every input in a nested dry and aux graph", () => {
  // Declare buses in reverse signal order so a linear scan cannot take a
  // shortcut around the graph's longest paths.
  const routing = normalizeMixerRouting([
    bus("mix", { inserts: [compressor] }),
    bus("parallel", { kind: "aux", outputBusId: "mix", inserts: [compressor] }),
    bus("source", { outputBusId: "mix", auxSends: { parallel: 0.5 }, inserts: [compressor] }),
    bus("empty", { inserts: ["a", "b", "c", "d"].map((id) => ({ ...compressor, id })) }),
  ], [
    { id: "track", outputBusId: "source", auxSends: { parallel: 0.4 } },
    { id: "parallel dry", outputBusId: "mix" },
    { id: "master dry" },
  ]);
  for (const [sampleRate, lookahead] of [[44_100, 264], [48_000, 288], [96_000, 576], [192_000, 1023]]) {
    const plan = planMixerDelayCompensation(routing, sampleRate);
    const seconds = (count: number) => (count * lookahead) / sampleRate;
    assert.equal(plan.trackDelay("source"), 0);
    assert.equal(plan.trackDelay("parallel"), seconds(1));
    assert.equal(plan.busDelay("source", "parallel"), 0);
    assert.equal(plan.busDelay("source", "mix"), seconds(1));
    assert.equal(plan.busDelay("parallel", "mix"), 0);
    assert.equal(plan.trackDelay("mix"), seconds(2));
    assert.equal(plan.busInputLatency("mix"), seconds(2));
    assert.equal(plan.busInputLatency("empty"), 0);
    assert.equal(plan.busOutputLatency("mix"), seconds(3));
    assert.equal(plan.busDelay("mix"), 0);
    assert.equal(plan.trackDelay(), seconds(3));
    assert.equal(plan.masterLatencySamples, lookahead * 3);
  }
});

test("solo and disabled inserts remove absent latency while automated zero sends keep their path", () => {
  const source = bus("source", { inserts: [{ ...compressor, enabled: false }] });
  const returned = bus("return", { kind: "aux", inserts: [compressor] });
  const tracks = [{ id: "track", outputBusId: "source" }];
  const routing = normalizeMixerRouting([source, returned], tracks);
  assert.equal(planMixerDelayCompensation(routing, 48_000).masterLatencySamples, 0);

  // A normalized automated send keeps its graph edge while its base gain is
  // zero. Its delay needs to remain ready before the first nonzero point.
  const projected = soloMixerRouting(normalizeMixerRouting([{
    ...source,
    solo: true,
    automationLanes: [{ param: "send", targetId: "return", interpolation: "step", breakpoints: [{ beat: 2, value: 0.6 }] }],
  }, returned], tracks));
  assert.deepEqual(projected.buses[0].auxSends, { return: 0 });
  assert.equal(planMixerDelayCompensation(projected, 48_000).masterLatencySamples, 288, "a soloed source retains its downstream aux path");
});
