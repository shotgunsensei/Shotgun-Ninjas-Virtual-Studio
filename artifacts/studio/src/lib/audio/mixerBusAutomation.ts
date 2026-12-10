import type { MixerBusAutomationTarget, MixerBusInsert } from "../../types";

export const BUS_AUTOMATION_RANGES = {
  volume: [0, 1], pan: [-1, 1], send: [0, 1],
  frequency: [20, 20_000], threshold: [-100, 0], ratio: [1, 20],
} as const;

export function mixerBusAutomationKey(target: MixerBusAutomationTarget): string {
  return "targetId" in target ? `${target.param}:${target.targetId}` : target.param;
}

export function busAutomationTarget(param: unknown, targetId: unknown): MixerBusAutomationTarget | undefined {
  if (param === "volume" || param === "pan") return { param };
  if ((param === "send" || param === "frequency" || param === "threshold" || param === "ratio") &&
      typeof targetId === "string" && targetId.trim()) return { param, targetId };
  return undefined;
}

export function supportsBusAutomationTarget(
  target: MixerBusAutomationTarget,
  inserts: ReadonlyMap<string, MixerBusInsert>,
): boolean {
  if (!("targetId" in target) || target.param === "send") return true;
  const insert = inserts.get(target.targetId);
  return target.param === "frequency" ? insert?.kind === "highpass" || insert?.kind === "lowpass" : insert?.kind === "compressor";
}
