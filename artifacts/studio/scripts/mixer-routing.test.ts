import assert from "node:assert/strict";
import test from "node:test";
import type { MixerBus } from "../src/types";
import { isValidGroupOutput, normalizeMixerRouting } from "../src/lib/audio/mixerRouting";

function bus(id: string, kind: MixerBus["kind"] = "group", outputBusId?: string): MixerBus {
  return { id, name: id, kind, outputBusId, volume: 1, pan: 0, muted: false };
}

test("nested groups and returns keep independent dry and aux routes", () => {
  const buses = [bus("drums", "group", "band"), bus("parallel", "aux", "band"), bus("band")];
  const routing = normalizeMixerRouting(buses, [
    { id: "kit", outputBusId: "drums", auxSends: { parallel: 0.4 } },
    { id: "bass" },
  ]);
  assert.deepEqual(routing.buses, buses);
  assert.deepEqual(routing.tracks.get("kit"), { outputBusId: "drums", auxSends: { parallel: 0.4 } });
  assert.deepEqual(routing.tracks.get("bass"), { outputBusId: undefined, auxSends: {} });
  assert.equal(isValidGroupOutput(buses, "band", "drums"), false);
  assert.equal(isValidGroupOutput(buses, "band", "parallel"), false);
  assert.equal(isValidGroupOutput(buses, "drums", "band"), true);
  assert.equal(isValidGroupOutput(buses, "drums", undefined), true);
});

test("local recovery clears cyclic outputs and ignores dangling or wrong-kind sinks", () => {
  const mixer = [
    bus("upstream", "aux", "a"), bus("a", "group", "b"), bus("b", "group", "a"),
    bus("alone", "group", "alone"), bus("missing", "aux", "nonexistent"),
  ];
  const input = { id: "track", outputBusId: "upstream", auxSends: { upstream: 2, missing: -1, a: 0.4, stale: 1 } };
  const routing = normalizeMixerRouting(mixer, [input]);
  assert.deepEqual(routing.buses.map(({ outputBusId }) => outputBusId), ["a", undefined, undefined, undefined, undefined]);
  assert.deepEqual(routing.tracks.get("track"), { outputBusId: undefined, auxSends: { upstream: 1 } });
  assert.equal(mixer[1].outputBusId, "b");
});
