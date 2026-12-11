import type { MixerBusAutomationTarget, MixerBusInsert } from "../../types";
import { MIXER_INSERTS } from "../plugins/mixerInserts";

export const BUS_AUTOMATION_RANGES = {
  volume: [0, 1], pan: [-1, 1], send: [0, 1],
  frequency: [20, 20_000], threshold: [-100, 0], ratio: [1, 20],
  q: [-18, 24], gain: [-18, 18], mix: [0, 1],
  drive: [0, 36], bass: [-12, 12], presence: [-12, 12],
} as const;

export function mixerBusAutomationKey(target: MixerBusAutomationTarget): string {
  return "targetId" in target ? `${target.param}:${target.targetId}` : target.param;
}

export function busAutomationTarget(param: unknown, targetId: unknown): MixerBusAutomationTarget | undefined {
  if (param === "volume" || param === "pan") return { param };
  if (typeof param === "string" && Object.hasOwn(BUS_AUTOMATION_RANGES, param) &&
      typeof targetId === "string" && targetId.trim()) return { param: param as Exclude<MixerBusAutomationTarget["param"], "volume" | "pan">, targetId };
  return undefined;
}

export function supportsBusAutomationTarget(
  target: MixerBusAutomationTarget,
  inserts: ReadonlyMap<string, MixerBusInsert>,
): boolean {
  if (!("targetId" in target) || target.param === "send") return true;
  const insert = inserts.get(target.targetId);
  return Boolean(insert && MIXER_INSERTS[insert.kind].parameters.some(({ id, automatable }) => id === target.param && automatable));
}

export function mixerBusAutomationBounds(target: MixerBusAutomationTarget, inserts: ReadonlyMap<string, MixerBusInsert>): readonly [number, number] {
  const insert = "targetId" in target ? inserts.get(target.targetId) : undefined;
  const parameter = insert && MIXER_INSERTS[insert.kind].parameters.find(({ id }) => id === target.param);
  return parameter ? [parameter.min, parameter.max] : BUS_AUTOMATION_RANGES[target.param];
}
