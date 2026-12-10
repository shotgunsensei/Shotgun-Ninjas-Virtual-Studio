import type { MixerBus, MixerBusInsert } from "../../types";
import { busCompressorLatencySamples } from "./mixerDelayCompensation";
import { createMixerFade, mixerFadeValue, scheduleMixerCleanup, setMixerFade, type MixerFade } from "./mixerTransitions";

export type MixerInsertNode = BiquadFilterNode | DynamicsCompressorNode;
type Slot = { settings: MixerBusInsert; node: MixerInsertNode };
type InsertSettings = (node: MixerInsertNode, next: MixerBusInsert, previous?: MixerBusInsert) => void;

interface Branch {
  inserts: Map<string, Slot>;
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
    const head = branch.inserts.values().next().value?.node ?? branch.gate ?? output;
    input.disconnect(head);
    for (const { node } of branch.inserts.values()) node.disconnect();
    branch.gate?.disconnect();
    branches.delete(branch);
  }

  function build(bus: MixerBus, enabled: readonly MixerBusInsert[], level: number, apply: InsertSettings): Branch {
    const branch: Branch = {
      inserts: new Map(),
      fade: createMixerFade(level),
      readyAt: context.currentTime + busCompressorLatencySamples(bus, context.sampleRate) / context.sampleRate,
    };
    let previous: AudioNode = input;
    for (const insert of enabled) {
      let node: MixerInsertNode;
      if (insert.kind === "compressor") {
        const compressor = context.createDynamicsCompressor();
        compressor.attack.value = 0.003;
        compressor.release.value = 0.15;
        compressor.knee.value = 10;
        node = compressor;
      } else {
        const filter = context.createBiquadFilter();
        filter.type = insert.kind;
        // Web Audio takes high-pass and low-pass Q in dB. Use Butterworth damping.
        filter.Q.value = -10 * Math.log10(2);
        node = filter;
      }
      apply(node, insert);
      previous.connect(node);
      previous = node;
      branch.inserts.set(insert.id, { settings: insert, node });
    }
    if (liveTransitions) {
      const gate = context.createGain();
      gate.gain.value = level;
      previous.connect(gate);
      previous = branch.gate = gate;
    }
    previous.connect(output);
    branches.add(branch);
    return branch;
  }

  return {
    update(bus: MixerBus, apply: InsertSettings): boolean {
      const enabled = bus.inserts?.filter((insert) => insert.enabled) ?? [];
      const currentIds = current && [...current.inserts.keys()];
      if (current && currentIds!.length === enabled.length && enabled.every((insert, index) =>
        insert.id === currentIds![index] && insert.kind === current!.inserts.get(insert.id)?.settings.kind,
      )) {
        for (const insert of enabled) {
          const slot = current.inserts.get(insert.id)!;
          apply(slot.node, insert, slot.settings);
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
        const time = Math.max(now, next.readyAt);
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
    get activeInserts(): ReadonlyMap<string, Slot> { return current!.inserts; },
    dispose() {
      for (const branch of branches) disposeBranch(branch);
      current = undefined;
    },
  };
}
