import assert from "node:assert/strict";
import test from "node:test";
import type { MixerBus } from "../src/types";
import { isValidAuxSend, isValidGroupOutput, normalizeMixerRouting, scopeMixerRouting, soloMixerRouting } from "../src/lib/audio/mixerRouting";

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
  assert.deepEqual(routing.tracks.get("kit"), { outputBusId: "drums", auxSends: { parallel: 0.4 }, dryEnabled: true });
  assert.deepEqual(routing.tracks.get("bass"), { outputBusId: undefined, auxSends: {}, dryEnabled: true });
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
  assert.deepEqual(routing.tracks.get("track"), { outputBusId: undefined, auxSends: { upstream: 1 }, dryEnabled: true });
  assert.equal(mixer[1].outputBusId, "b");
});

test("output and send validation share one graph and recovery removes only cyclic edges", () => {
  const group = bus("g");
  const a = { ...bus("a", "aux", "g"), auxSends: { b: 0.5 } };
  const b = bus("b", "aux");
  assert.equal(isValidAuxSend([group, a, b], "g", "a"), false);
  assert.equal(isValidAuxSend([group, a, b], "b", "a"), false);
  assert.equal(isValidAuxSend([group, a, b], "a", "a"), false);
  assert.equal(isValidAuxSend([group, a, b], "g", "b"), true);
  assert.equal(isValidGroupOutput([{ ...group, auxSends: { b: 0.3 } }, a, b], "b", "g"), false);

  const invalid = [{ ...group, auxSends: { a: 1 } }, a, b];
  for (const order of [invalid, [...invalid].reverse()]) {
    const recovered = new Map(normalizeMixerRouting(order, []).buses.map((bus) => [bus.id, bus]));
    assert.equal(recovered.get("a")?.outputBusId, undefined);
    assert.equal(recovered.get("g")?.auxSends, undefined);
    assert.deepEqual(recovered.get("a")?.auxSends, { b: 0.5 });
  }
});

test("solo retains feeder and return paths while excluding bypasses and unrelated group arrivals", () => {
  const buses = [
    { ...bus("drums", "group", "band"), auxSends: { color: 0.4, unrelated: 0.6 } },
    { ...bus("color", "aux", "band"), solo: true, auxSends: { parallel: 0.3 } },
    bus("band"), bus("parallel", "aux"), bus("unrelated", "aux"),
  ];
  const routing = normalizeMixerRouting(buses, [
    { id: "kit", outputBusId: "drums" },
    { id: "keys", outputBusId: "band", auxSends: { parallel: 0.2 } },
    { id: "bass", auxSends: { color: 0.5 } },
  ]);
  const solo = soloMixerRouting(routing);
  assert.deepEqual([...solo.busDryEnabled], ["color", "band", "parallel"]);
  assert.deepEqual(solo.buses[0].auxSends, { color: 0.4 });
  assert.deepEqual(solo.buses[1].auxSends, { parallel: 0.3 });
  assert.equal(solo.tracks.get("kit")?.dryEnabled, true);
  assert.equal(solo.tracks.get("keys")?.dryEnabled, false);
  assert.deepEqual(solo.tracks.get("keys")?.auxSends, {});
  assert.equal(solo.tracks.get("bass")?.dryEnabled, false);
  assert.deepEqual(solo.tracks.get("bass")?.auxSends, { color: 0.5 });

  const stem = scopeMixerRouting(solo, new Set(["color"]), false);
  assert.deepEqual([...stem.busDryEnabled], ["color", "band"]);
  assert.deepEqual(stem.buses[0].auxSends, { color: 0.4 });
  assert.equal(stem.buses[1].auxSends, undefined);
});

test("automation alone keeps a zero-base send routable and subject to feedback checks", () => {
  const send = { param: "send", targetId: "aux", interpolation: "linear", breakpoints: [{ beat: 1, value: 0.5 }] } as const;
  const lanes: NonNullable<MixerBus["automationLanes"]> = [{ ...send, breakpoints: [...send.breakpoints] }];
  const group = { ...bus("group"), automationLanes: lanes };
  const aux = bus("aux", "aux");
  const routing = normalizeMixerRouting([group, aux], [{ id: "track", outputBusId: "group" }]);
  assert.deepEqual(routing.buses[0].auxSends, { aux: 0 });
  assert.deepEqual(scopeMixerRouting(routing, new Set(["aux"])).buses[0].automationLanes, lanes);
  assert.equal(isValidGroupOutput([group, aux], "aux", "group"), false);
  const recovered = normalizeMixerRouting([group, { ...aux, outputBusId: "group" }], []);
  assert.equal(recovered.buses[0].auxSends, undefined);
  assert.equal(recovered.buses[0].automationLanes, undefined);
  assert.equal(recovered.buses[1].outputBusId, undefined);
});
