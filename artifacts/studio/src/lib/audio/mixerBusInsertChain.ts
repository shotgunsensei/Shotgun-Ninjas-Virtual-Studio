import { createCabinet } from "./cabinetResponse";
import { createKeyCompressor } from "./keyCompressor";
import type { MixerBus, MixerBusInsert } from "../../types";
import { createAmpProcessing, type AmpProcessing } from "./ampProcessing";
import { busCompressorLatencySamples, nativeCompressorLatencySamples } from "./mixerDelayCompensation";
import { createMixerFade, mixerConnectionMargin, mixerEditStart, mixerFadeValue, scheduleMixerCleanup, setMixerFade, type MixerFade } from "./mixerTransitions";

type MixerInsertNode = BiquadFilterNode | DynamicsCompressorNode | ConvolverNode;
export type MixerInsertSlot = {
  settings: MixerBusInsert;
  node?: MixerInsertNode;
  amp?: AmpProcessing;
  key?: ReturnType<typeof createKeyCompressor>;
  entry: GainNode;
  output: GainNode;
  dry: GainNode;
  wet: GainNode;
  dryDelay?: DelayNode;
};
type InsertSettings = (slot: MixerInsertSlot, next: MixerBusInsert, previous?: MixerBusInsert) => void;

interface Branch {
  inserts: Map<string, MixerInsertSlot>;
  gate?: GainNode;
  fade: MixerFade;
  readyAt: number;
  cancelRetirement?: () => void;
}

/** Give live insert edits independent serial branches. Offline renders use one serial path. */
export function createMixerBusInsertChain(
  context: BaseAudioContext, input: GainNode, output: GainNode, liveTransitions: boolean,
) {
  const branches = new Set<Branch>();
  let current: Branch | undefined;

  function disposeBranch(branch: Branch): void {
    branch.cancelRetirement?.();
    const head = branch.inserts.values().next().value?.entry ?? branch.gate ?? output;
    input.disconnect(head);
    for (const slot of branch.inserts.values()) {
      for (const node of [slot.entry, slot.node, slot.dry, slot.wet, slot.output, slot.dryDelay]) node?.disconnect();
      slot.amp?.dispose();
      slot.key?.dispose();
    }
    branch.gate?.disconnect();
    branches.delete(branch);
  }

  function build(bus: MixerBus, enabled: readonly MixerBusInsert[], level: number, apply: InsertSettings): Branch {
    const lookahead = busCompressorLatencySamples(bus, context.sampleRate) / context.sampleRate;
    let history = 0;
    const branch: Branch = {
      inserts: new Map(),
      fade: createMixerFade(level),
      readyAt: 0,
    };
    let previous: AudioNode = input;
    for (const insert of enabled) {
      let node: MixerInsertNode | undefined;
      const key = insert.kind === "sidechain" ? createKeyCompressor(context) : undefined;
      const amp = insert.kind === "amp" ? createAmpProcessing(context) : undefined;
      if (insert.kind === "cabinet") {
        node = createCabinet(context, insert.response!);
        // Let a replacement impulse hear a full block of history before
        // switching the live branch. No lookahead on the playback path.
        if (liveTransitions && level === 0) history += node.buffer!.duration;
      } else if (insert.kind === "compressor") {
        const compressor = context.createDynamicsCompressor();
        compressor.attack.value = 0.003;
        compressor.release.value = 0.15;
        compressor.knee.value = 10;
        node = compressor;
      } else if (insert.kind !== "amp" && insert.kind !== "sidechain") {
        const filter = context.createBiquadFilter();
        filter.type = insert.kind;
        node = filter;
      }
      const entry = context.createGain();
      const exit = context.createGain();
      const wet = context.createGain();
      const dry = context.createGain();
      let dryDelay: DelayNode | undefined;
      if (insert.kind === "compressor") {
        const delaySeconds = nativeCompressorLatencySamples(context.sampleRate) / context.sampleRate;
        dryDelay = context.createDelay(delaySeconds + 1 / context.sampleRate);
        dryDelay.delayTime.value = delaySeconds;
        dryDelay.connect(dry);
      }
      entry.connect(dryDelay ?? dry);
      entry.connect(amp?.input ?? key?.signal ?? node!);
      (amp?.output ?? key?.signal ?? node!).connect(wet);
      wet.connect(exit);
      dry.connect(exit);
      const slot = { settings: insert, node, amp, key, entry, output: exit, dry, wet, dryDelay };
      apply(slot, insert);
      previous.connect(entry);
      previous = exit;
      branch.inserts.set(insert.id, slot);
    }
    if (liveTransitions) {
      const gate = context.createGain();
      gate.gain.value = level;
      previous.connect(gate);
      previous = branch.gate = gate;
    }
    previous.connect(output);
    // Count lookahead only after the chain is connected. Even at zero wet mix
    // the dry taps pass through the compressor compensation delays.
    branch.readyAt = context.currentTime + lookahead + history;
    if (liveTransitions && level === 0 && lookahead > 0) branch.readyAt += mixerConnectionMargin(context);
    branches.add(branch);
    return branch;
  }

  return {
    update(bus: MixerBus, apply: InsertSettings): boolean {
      const enabled = bus.inserts?.filter(insert => insert.enabled && (insert.kind !== "cabinet" || insert.response)) ?? [];
      const currentIds = current && [...current.inserts.keys()];
      if (current && currentIds!.length === enabled.length && enabled.every((insert, index) =>
        insert.id === currentIds![index] && insert.kind === current!.inserts.get(insert.id)?.settings.kind &&
        (insert.kind !== "cabinet" || insert.response === (current!.inserts.get(insert.id)?.settings as typeof insert).response) &&
        (insert.kind !== "sidechain" || insert.keyTrackId === (current!.inserts.get(insert.id)?.settings as typeof insert).keyTrackId),
      )) {
        for (const insert of enabled) {
          const slot = current.inserts.get(insert.id)!;
          apply(slot, insert, slot.settings);
          slot.settings = insert;
        }
        return false;
      }

      const hot = liveTransitions && current !== undefined && context.state === "running";
      if (!hot) for (const branch of branches) disposeBranch(branch);
      const next = build(bus, enabled, hot ? 0 : 1, apply);
      current = next;
      if (hot) {
        const now = context.currentTime;
        // Feed the new branch through its compressor lookahead before crossfading.
        const time = Math.max(mixerEditStart(context), next.readyAt);
        setMixerFade(next.gate!.gain, next.fade, 1, time);
        for (const branch of branches) {
          if (branch === next) continue;
          if (mixerFadeValue(branch.fade, now) === 0) {
            disposeBranch(branch);
          } else {
            branch.cancelRetirement?.();
            // Preserve old gains until the new path has signal. Freeze any
            // interrupted ramp at its current gain instead of letting it die early.
            const level = mixerFadeValue(branch.fade, now);
            setMixerFade(branch.gate!.gain, branch.fade, level, now, 0);
            setMixerFade(branch.gate!.gain, branch.fade, 0, time);
            branch.cancelRetirement = scheduleMixerCleanup(context, branch.fade.end, () => {
              branch.cancelRetirement = undefined;
              disposeBranch(branch);
            });
          }
        }
      }
      return true;
    },
    get activeInserts(): ReadonlyMap<string, MixerInsertSlot> { return current!.inserts; },
    dispose() {
      for (const branch of branches) disposeBranch(branch);
      current = undefined;
    },
  };
}
