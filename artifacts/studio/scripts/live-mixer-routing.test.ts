import assert from "node:assert/strict";
import { test } from "node:test";
import { LiveMixerRouting } from "../src/lib/audio/liveMixerRouting";
import { MIXER_EDIT_FADE_SECONDS } from "../src/lib/audio/mixerTransitions";
import type { MixerBus, Track } from "../src/types";

class MockParam {
  value = 0;
  lastRampEnd?: number;
  cancelScheduledValues() {}
  linearRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.lastRampEnd = time;
  }
  setTargetAtTime(value: number) { this.value = value; }
  setValueAtTime(value: number) { this.value = value; }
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

  onlyOutput(): MockNode {
    assert.equal(this.outputs.size, 1);
    return this.outputs.values().next().value!;
  }
}

class MockGain extends MockNode { readonly gain = new MockParam(); }
class MockPanner extends MockNode { readonly pan = new MockParam(); }
class MockDelay extends MockNode { readonly delayTime = new MockParam(); }
class MockContext {
  currentTime = 1;
  baseLatency = 0.01;
  sampleRate = 48_000;
  renderQuantumSize?: number;
  state = "suspended";
  readonly gains: MockGain[] = [];
  readonly panners: MockPanner[] = [];
  readonly alarms = new Set<{ onended: (() => void) | null; time: number }>();

  createConstantSource() {
    const alarm = {
      onended: null as (() => void) | null,
      time: Infinity,
      start() {},
      stop: (time: number) => {
        alarm.time = time;
        this.alarms.add(alarm);
      },
    };
    return alarm;
  }

  deliverAlarms() {
    for (const alarm of this.alarms) {
      if (alarm.time > this.currentTime) continue;
      this.alarms.delete(alarm);
      alarm.onended?.();
    }
  }

  createGain() {
    const gain = new MockGain(this);
    this.gains.push(gain);
    return gain;
  }

  createDelay() { return new MockDelay(this); }

  createDynamicsCompressor() {
    return Object.assign(new MockNode(this), {
      threshold: new MockParam(), ratio: new MockParam(), attack: new MockParam(),
      release: new MockParam(), knee: new MockParam(),
    });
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
  const originalGate = context.gains[4];
  assert.deepEqual(source.outputs, new Set([meter, fixedSend, originalGate]));
  assert.equal(originalGate.onlyOutput(), master);
  assert.equal(context.gains.length, 5, "direct output uses one gate available for the first live route edit");

  const parent: MixerBus = { id: "parent", name: "Parent", kind: "group", volume: 0.5, pan: 0, muted: false };
  const child: MixerBus = { ...parent, id: "child", outputBusId: "parent" };
  const aux: MixerBus = { ...parent, id: "toString", kind: "aux", outputBusId: "parent" };
  router.configure([parent, child, aux], [track]);
  const [parentInput, parentFader, , childInput, childFader, , auxInput, auxFader] = context.gains.slice(5);
  const [parentPan, childPan, auxPan] = context.panners;
  const [trackDry, customSend] = [...source.outputs].filter((output) => output !== meter && output !== fixedSend);
  assert.equal(trackDry.onlyOutput(), childInput);
  assert.equal(customSend.onlyOutput().onlyOutput(), auxInput);
  assert.equal((customSend as MockGain).gain.value, 0.3);
  assert.equal(childPan.onlyOutput().onlyOutput(), parentInput);
  assert.equal(auxPan.onlyOutput().onlyOutput(), parentInput);
  assert.equal(parentPan.onlyOutput().onlyOutput(), master);

  // Reversing the group edge would make a transient cycle if new output
  // wiring were installed before the previous child-to-parent edge broke.
  router.configure([
    { ...parent, outputBusId: "child", muted: true, pan: 0.6 },
    { ...child, outputBusId: undefined },
    aux,
  ], [{ ...track, auxSends: undefined }]);
  assert.equal(parentFader.gain.value, 0);
  assert.equal(parentPan.pan.value, 0.6);
  assert.equal(parentPan.onlyOutput().onlyOutput(), childInput);
  assert.equal(childPan.onlyOutput().onlyOutput(), master);
  assert.deepEqual(source.outputs, new Set([meter, fixedSend, trackDry]));
  assert.equal(customSend.outputs.size, 0);

  router.configure([], [track]);
  const restoredGate = [...source.outputs].find((output) => output !== meter && output !== fixedSend)!;
  assert.deepEqual(source.outputs, new Set([meter, fixedSend, restoredGate]));
  assert.equal(restoredGate.onlyOutput(), master);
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
  const [groupInput, , , auxInput] = context.gains.slice(3);
  const [groupPan, auxPan] = context.panners;
  assert.equal(source.onlyOutput().onlyOutput(), groupInput);
  const send = groupPan.onlyOutput() as MockGain;
  assert.equal(send.onlyOutput().onlyOutput(), auxInput, "solo suppresses the dry bypass");
  assert.equal(send.gain.value, 0.25);
  assert.equal(auxPan.onlyOutput().onlyOutput(), master);
  assert.equal(unrelated.outputs.size, 0);

  router.configure([group, { ...aux, outputBusId: group.id }], [groupedTrack, unrelatedTrack]);
  assert.equal(groupPan.onlyOutput().onlyOutput(), master);
  assert.equal(auxPan.onlyOutput().onlyOutput(), groupInput);
  assert.equal(send.outputs.size, 0);
  assert.equal(unrelated.onlyOutput().onlyOutput(), master);
  router.dispose();
  assert.equal(groupPan.outputs.size, 0);
  assert.equal(auxPan.outputs.size, 0);
});

for (const indirect of [false, true]) {
  test(`a running ${indirect ? "multi-hop" : "direct"} reversal connects before the old fade callback`, () => {
    const context = new MockContext();
    const master = context.createGain();
    const source = context.createGain();
    const router = new LiveMixerRouting(() => master.asAudioNode());
    const group: MixerBus = { id: "group", name: "Group", kind: "group", volume: 1, pan: -1, muted: false };
    const aux: MixerBus = { ...group, id: "aux", kind: "aux", pan: 1 };
    const middle = { ...group, id: "middle", auxSends: { aux: 0.5 } };
    const track = { id: "source", outputBusId: group.id } as Track;
    const sent = { ...track, auxSends: { aux: 0.5 } };
    const initial = indirect ? [{ ...group, outputBusId: middle.id }, middle, aux]
      : [{ ...group, auxSends: { aux: 0.5 } }, aux];
    const next = [group, { ...aux, outputBusId: group.id }];
    router.configure(initial, [track]);
    router.attach(track, source.asAudioNode());
    const originalDry = source.onlyOutput();
    const groupPan = context.panners[0];
    const previousAux = context.panners.at(-1)!;
    context.state = "running";
    context.currentTime += 1;
    router.configure(next, [sent]);

    // The audio thread can run several buffers before the main thread
    // dispatches ended. The new send must already reach the group.
    const send = [...source.outputs].find(node => node !== originalDry && node.reaches(groupPan));
    assert.ok(send, "the reversed path must not wait for a main-thread event");
    assert.ok(previousAux.reaches(master), "keep the previous tail through its fade");
    assert.ok(context.alarms.size > 0);
    context.currentTime += 0.125;
    context.deliverAlarms();
    assert.equal(previousAux.outputs.size, 0);
    assert.equal(source.outputs.size, 2);
    for (const output of source.outputs) assert.ok(output.reaches(groupPan));
    const count = context.panners.length;
    router.configure(next, [sent]);
    assert.equal(context.panners.length, count, "a stable graph needs no new bus");
    router.dispose();
    assert.equal(source.outputs.size, 0);
    for (const pan of context.panners) assert.equal(pan.outputs.size, 0);
  });
}

test("rapid running reversals retire every superseded bus even when cleanup is late", () => {
  const context = new MockContext();
  const master = context.createGain();
  const source = context.createGain();
  const router = new LiveMixerRouting(() => master.asAudioNode());
  const group: MixerBus = { id: "group", name: "Group", kind: "group", volume: 1, pan: 0, muted: false };
  const aux: MixerBus = { ...group, id: "aux", kind: "aux" };
  const track = { id: "source", outputBusId: group.id } as Track;
  const forward = [{ ...group, auxSends: { aux: 0.5 } }, aux];
  const reverse = [group, { ...aux, outputBusId: group.id }];
  router.configure(forward, [track]);
  router.attach(track, source.asAudioNode());
  context.state = "running";
  for (let step = 0; step < 20; step++) {
    context.currentTime += 0.004;
    router.configure(step % 2 ? forward : reverse, [track]);
  }
  context.currentTime += 0.125;
  context.deliverAlarms();
  assert.ok(source.onlyOutput().reaches(master));
  assert.equal(context.panners.filter(pan => pan.reaches(master)).length, 2);
  context.currentTime += 0.1;
  router.configure(reverse, [track]);
  router.dispose();
  context.currentTime += 1;
  context.deliverAlarms();
  assert.equal(source.outputs.size, 0);
  for (const pan of context.panners) assert.equal(pan.outputs.size, 0);
});

for (const reverseSend of [false, true]) {
  test(`a running automated ${reverseSend ? "send" : "output"} reuses its source and replaces only a plain destination`, () => {
    const context = new MockContext();
    const master = context.createGain();
    const router = new LiveMixerRouting(() => master.asAudioNode());
    const group: MixerBus = { id: "group", name: "Group", kind: "group", volume: 1, pan: 0, muted: false };
    const aux: MixerBus = { ...group, id: "aux", kind: "aux" };
    const source = reverseSend ? group : aux;
    source.automationLanes = [
      { param: "pan", interpolation: "linear", breakpoints: [{ beat: 0, value: -0.5 }, { beat: 1, value: 0.5 }] },
    ];
    const send = [{ ...group, auxSends: { aux: 0.5 } }, aux];
    const output = [group, { ...aux, outputBusId: group.id }];
    const next = reverseSend ? send : output;
    router.configure(reverseSend ? output : send, []);
    const original = context.panners[reverseSend ? 0 : 1];
    const oldTarget = context.panners[reverseSend ? 1 : 0];
    context.state = "running";
    context.currentTime += 1;
    router.configure(next, []);
    assert.equal(context.panners.length, 3);
    const replacement = context.panners[2];
    assert.ok(original.reaches(replacement), "do not wait for the previous route's cleanup");
    assert.ok(oldTarget.reaches(original), "keep the previous tail");
    router.scheduleAutomation(0, 1, context.currentTime, 0.5);
    assert.equal(original.pan.value, 0.5);
    context.currentTime += 0.125;
    context.deliverAlarms();
    assert.equal(oldTarget.outputs.size, 0);
    assert.ok(original.reaches(replacement));
    router.configure(next, []);
    assert.equal(context.panners.length, 3);
    router.dispose();
    for (const pan of context.panners) assert.equal(pan.outputs.size, 0);
  });
}

test("reversing between two automated buses preserves both processors and waits for safe disconnection", () => {
  const context = new MockContext();
  const master = context.createGain();
  const router = new LiveMixerRouting(() => master.asAudioNode());
  const group: MixerBus = { id: "group", name: "Group", kind: "group", volume: 1, pan: 0, muted: false };
  const aux: MixerBus = { ...group, id: "aux", kind: "aux", automationLanes: [
    { param: "volume", interpolation: "linear", breakpoints: [{ beat: 0, value: 0.7 }] },
  ] };
  group.automationLanes = [{ param: "pan", interpolation: "linear", breakpoints: [{ beat: 0, value: 0.2 }] }];
  router.configure([{ ...group, auxSends: { aux: 0.5 } }, aux], []);
  const [groupPan, auxPan] = context.panners;
  context.state = "running";
  context.currentTime += 1;
  router.configure([group, { ...aux, outputBusId: group.id }], []);
  assert.equal(context.panners.length, 2);
  assert.equal(router.hasAutomation, true);
  assert.ok(groupPan.reaches(auxPan));
  context.currentTime += 0.125;
  context.deliverAlarms();
  assert.ok(auxPan.reaches(groupPan));
  router.dispose();
});

for (const [quantum, baseLatency, lead] of [
  [undefined, 0.25, MIXER_EDIT_FADE_SECONDS],
  [128, 0, 0.024],
  [128, 0.01, 0.01],
  [768, 0, 0.032],
  [768, 0.08, 0.032],
  [768, 0.01, 0.01],
] as const) {
  test(`initial output is immediate and both live gates wait ${lead}s at ${quantum ?? "default"} frames`, () => {
    const context = new MockContext();
    context.state = "running";
    context.baseLatency = baseLatency;
    context.renderQuantumSize = quantum;
    const master = context.createGain();
    const source = context.createGain();
    const router = new LiveMixerRouting(() => master.asAudioNode());
    const track = { id: "source" } as Track;
    const group: MixerBus = { id: "group", name: "Group", kind: "group", volume: 1, pan: 0, muted: false };
    router.attach(track, source.asAudioNode());
    const original = source.onlyOutput() as MockGain;
    assert.equal(original.gain.value, 1);
    assert.equal(original.gain.lastRampEnd, undefined);
    router.configure([group], [{ ...track, outputBusId: group.id }]);
    assert.equal(source.outputs.size, 2);
    const end = context.currentTime + lead + MIXER_EDIT_FADE_SECONDS;
    for (const output of source.outputs) {
      assert.equal((output as MockGain).gain.lastRampEnd, end);
    }
    context.currentTime = end - 0.001;
    context.deliverAlarms();
    assert.ok(original.reaches(master));
    context.currentTime = end + 0.001;
    context.deliverAlarms();
    assert.equal(original.outputs.size, 0);
    assert.equal(source.outputs.size, 1);
    router.dispose();
  });
}

for (const quantum of [undefined, 768]) {
  test(`compensation holds the dry gate through lookahead and one ${quantum ?? "default"} render block`, () => {
    checkCompensationTiming(quantum);
  });
}

test("zero reported latency reserves connection time before filling a new delay", () => {
  checkCompensationTiming(128, 0);
});

function checkCompensationTiming(quantum?: number, baseLatency = 0.01) {
  const context = new MockContext();
  context.baseLatency = baseLatency;
  const lead = baseLatency || 0.024;
  context.renderQuantumSize = quantum;
  context.state = "running";
  const master = context.createGain();
  const source = context.createGain();
  const router = new LiveMixerRouting(() => master.asAudioNode());
  const dry = { id: "dry" } as Track;
  const group: MixerBus = { id: "bus", name: "Bus", kind: "group", volume: 1, pan: 0, muted: false };
  const other = { id: "parallel", outputBusId: group.id } as Track;
  const plan = (count: number) => router.configure([{ ...group, inserts: Array.from({ length: count }, (_, i) =>
    ({ id: String(i), kind: "compressor" as const, enabled: true, threshold: -24, ratio: 4 })) }], [dry, other]);
  router.attach(dry, source.asAudioNode());
  const original = source.onlyOutput() as MockGain;
  plan(4);
  const delayed = [...source.outputs].find(node => node instanceof MockDelay)!;
  const incoming = delayed.onlyOutput() as MockGain;
  const connectionTime = baseLatency === 0 ? 0.024 : (quantum ?? 128) / context.sampleRate;
  const end = 1 + 4 * 0.006 + connectionTime + MIXER_EDIT_FADE_SECONDS;
  assert.equal(incoming.gain.lastRampEnd, end);
  assert.equal(original.gain.lastRampEnd, end);
  context.currentTime += 0.005;
  plan(4);
  assert.equal(incoming.gain.lastRampEnd, end, "an unchanged plan must not restart the fade");
  assert.equal(source.outputs.size, 2);
  context.currentTime = end - 0.001;
  context.deliverAlarms();
  assert.ok(original.reaches(master));
  context.currentTime = end + 0.001;
  context.deliverAlarms();
  assert.equal(source.onlyOutput(), delayed);
  assert.equal(original.outputs.size, 0);

  // Undo a second edit before the next delay has filled.
  plan(1);
  context.currentTime += 0.005;
  plan(4);
  context.currentTime += 0.1;
  context.deliverAlarms();
  assert.equal(source.onlyOutput(), delayed);
  assert.equal(incoming.gain.value, 1);

  // At the midpoint both delays contribute. Reverse them and deliver the
  // original cleanup alarm late, before the new crossfade has ended.
  plan(1);
  context.currentTime += Math.max(lead, 0.006 + connectionTime) + MIXER_EDIT_FADE_SECONDS / 2;
  plan(4);
  const undoEnd = context.currentTime + lead + MIXER_EDIT_FADE_SECONDS;
  assert.equal(incoming.gain.lastRampEnd, undoEnd);
  assert.equal(source.outputs.size, 2);
  context.currentTime = undoEnd - 0.001;
  context.deliverAlarms();
  assert.equal(source.outputs.size, 2);
  context.currentTime = undoEnd + 0.001;
  context.deliverAlarms();
  assert.equal(source.onlyOutput(), delayed);
  plan(0);
  const direct = [...source.outputs].find(node => node instanceof MockGain) as MockGain;
  const directEnd = context.currentTime + Math.max(lead, connectionTime) + MIXER_EDIT_FADE_SECONDS;
  assert.equal(direct.gain.lastRampEnd, directEnd);
  assert.equal(incoming.gain.lastRampEnd, directEnd);
  router.dispose();
  assert.equal(source.outputs.size, 0);
  assert.equal(delayed.outputs.size, 0);
}
