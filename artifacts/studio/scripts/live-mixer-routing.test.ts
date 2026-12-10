import assert from "node:assert/strict";
import { test } from "node:test";
import { LiveMixerRouting } from "../src/lib/audio/liveMixerRouting";
import type { MixerBus, Track } from "../src/types";

class MockParam {
  value = 0;
  cancelScheduledValues() {}
  setTargetAtTime(value: number) { this.value = value; }
}

class MockNode {
  readonly outputs = new Set<MockNode>();

  constructor(readonly context: MockContext) {}

  connect(target: MockNode) {
    assert.ok(!target.reaches(this), "a transient audio cycle was connected");
    this.outputs.add(target);
  }

  disconnect(target?: MockNode) {
    if (target) this.outputs.delete(target);
    else this.outputs.clear();
  }

  reaches(target: MockNode): boolean {
    return this === target || [...this.outputs].some((output) => output.reaches(target));
  }

  asAudioNode(): AudioNode { return this as unknown as AudioNode; }
}

class MockGain extends MockNode { readonly gain = new MockParam(); }
class MockPanner extends MockNode { readonly pan = new MockParam(); }
class MockContext {
  currentTime = 1;
  readonly gains: MockGain[] = [];
  readonly panners: MockPanner[] = [];

  createGain() {
    const gain = new MockGain(this);
    this.gains.push(gain);
    return gain;
  }

  createStereoPanner() {
    const pan = new MockPanner(this);
    this.panners.push(pan);
    return pan;
  }
}

test("live mixer owns only its dry and aux edges across rerouting and disposal", () => {
  const context = new MockContext();
  const master = context.createGain();
  const source = context.createGain();
  const meter = context.createGain();
  const fixedSend = context.createGain();
  source.connect(meter);
  source.connect(fixedSend);
  const router = new LiveMixerRouting(() => master.asAudioNode());
  const track = { id: "source", outputBusId: "child", auxSends: { toString: 0.3 } } as Track;
  const detach = router.attach(track, source.asAudioNode());
  assert.deepEqual(source.outputs, new Set([meter, fixedSend, master]));
  assert.equal(context.gains.length, 4, "legacy direct output needs no extra processing nodes");

  const parent: MixerBus = { id: "parent", name: "Parent", kind: "group", volume: 0.5, pan: 0, muted: false };
  const child: MixerBus = { ...parent, id: "child", outputBusId: "parent" };
  const aux: MixerBus = { ...parent, id: "toString", kind: "aux", outputBusId: "parent" };
  router.configure([parent, child, aux], [track]);
  const [parentInput, parentFader, childInput, childFader, auxInput, auxFader, customSend] = context.gains.slice(4);
  const [parentPan, childPan, auxPan] = context.panners;
  assert.deepEqual(source.outputs, new Set([meter, fixedSend, childInput, customSend]));
  assert.deepEqual(customSend.outputs, new Set([auxInput]));
  assert.equal(customSend.gain.value, 0.3);
  assert.deepEqual(childPan.outputs, new Set([parentInput]));
  assert.deepEqual(auxPan.outputs, new Set([parentInput]));
  assert.deepEqual(parentPan.outputs, new Set([master]));

  // Reversing the group edge would make a transient cycle if new output
  // wiring were installed before the previous child-to-parent edge broke.
  router.configure([
    { ...parent, outputBusId: "child", muted: true, pan: 0.6 },
    { ...child, outputBusId: undefined },
    aux,
  ], [{ ...track, auxSends: undefined }]);
  assert.equal(parentFader.gain.value, 0);
  assert.equal(parentPan.pan.value, 0.6);
  assert.deepEqual(parentPan.outputs, new Set([childInput]));
  assert.deepEqual(childPan.outputs, new Set([master]));
  assert.deepEqual(source.outputs, new Set([meter, fixedSend, childInput]));
  assert.equal(customSend.outputs.size, 0);

  router.configure([], [track]);
  assert.deepEqual(source.outputs, new Set([meter, fixedSend, master]));
  for (const node of [parentInput, childInput, auxInput, parentFader, childFader, auxFader, parentPan, childPan, auxPan]) {
    assert.equal(node.outputs.size, 0);
  }
  detach();
  detach();
  router.dispose();
  assert.deepEqual(source.outputs, new Set([meter, fixedSend]));
});

test("live bus sends use post-pan audio and are disconnected before reversing a route", () => {
  const context = new MockContext();
  const master = context.createGain();
  const source = context.createGain();
  const unrelated = context.createGain();
  const router = new LiveMixerRouting(() => master.asAudioNode());
  const group: MixerBus = { id: "group", name: "Group", kind: "group", volume: 1, pan: 0, muted: false };
  const aux: MixerBus = { ...group, id: "aux", kind: "aux" };
  const groupedTrack = { id: "track", outputBusId: group.id } as Track;
  const unrelatedTrack = { id: "unrelated" } as Track;
  router.configure([{ ...group, auxSends: { aux: 0.25 } }, { ...aux, solo: true }], [groupedTrack, unrelatedTrack]);
  router.attach(groupedTrack, source.asAudioNode());
  router.attach(unrelatedTrack, unrelated.asAudioNode());
  const [groupInput, , auxInput, , send] = context.gains.slice(3);
  const [groupPan, auxPan] = context.panners;
  assert.deepEqual(source.outputs, new Set([groupInput]));
  assert.deepEqual(groupPan.outputs, new Set([send]), "solo suppresses the dry bypass");
  assert.deepEqual(send.outputs, new Set([auxInput]));
  assert.equal(send.gain.value, 0.25);
  assert.deepEqual(auxPan.outputs, new Set([master]));
  assert.equal(unrelated.outputs.size, 0);

  router.configure([group, { ...aux, outputBusId: group.id }], [groupedTrack, unrelatedTrack]);
  assert.deepEqual(groupPan.outputs, new Set([master]));
  assert.deepEqual(auxPan.outputs, new Set([groupInput]));
  assert.equal(send.outputs.size, 0);
  assert.deepEqual(unrelated.outputs, new Set([master]));
  router.dispose();
  assert.equal(groupPan.outputs.size, 0);
  assert.equal(auxPan.outputs.size, 0);
});
