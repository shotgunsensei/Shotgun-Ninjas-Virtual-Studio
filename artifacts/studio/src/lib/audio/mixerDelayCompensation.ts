import type { MixerBus } from "../../types";
import type { MixerRouting } from "./mixerRouting";

interface MixerDelayCompensation {
  masterLatencySamples: number;
  trackDelay(destinationBusId?: string): number;
  busDelay(busId: string, destinationBusId?: string): number;
  busInputLatency(busId: string): number;
  busOutputLatency(busId: string): number;
}

const NO_COMPENSATION: MixerDelayCompensation = {
  masterLatencySamples: 0,
  trackDelay: () => 0,
  busDelay: () => 0,
  busInputLatency: () => 0,
  busOutputLatency: () => 0,
};

/** Web Audio specifies 6 ms lookahead. The native compressor ring stores
 * whole frames, up to 1023 in the browser kernel. */
export function nativeCompressorLatencySamples(sampleRate: number): number {
  return Math.min(Math.floor(0.006 * sampleRate), 1023);
}

export function busCompressorLatencySamples(bus: Pick<MixerBus, "inserts">, sampleRate: number): number {
  const compressorCount = bus.inserts?.filter((insert) => insert.kind === "compressor" && insert.enabled).length ?? 0;
  return compressorCount * nativeCompressorLatencySamples(sampleRate);
}

function targets(dryEnabled: boolean, outputBusId?: string, sends?: Record<string, number>): string[] {
  const ids = Object.keys(sends ?? {});
  if (dryEnabled && outputBusId !== undefined) ids.push(outputBusId);
  return ids;
}

/** Align each summing point to its latest incoming path in the projected DAG.
 * Keep muted routes in the plan so a fader move cannot change latency. Only
 * reachable insert chains contribute, and only faster edges receive a delay. */
export function planMixerDelayCompensation(routing: MixerRouting, sampleRate: number): MixerDelayCompensation {
  if (!routing.buses.some((bus) => bus.inserts?.some((insert) => insert.kind === "compressor" && insert.enabled))) {
    return NO_COMPENSATION;
  }

  const buses = new Map(routing.buses.map((bus) => [bus.id, bus]));
  const reachable = new Set<string>();
  for (const track of routing.tracks.values()) {
    for (const id of targets(track.dryEnabled, track.outputBusId, track.auxSends)) reachable.add(id);
  }

  const edges = new Map<string, string[]>();
  const incoming = new Map<string, number>();
  for (const id of reachable) {
    const bus = buses.get(id)!;
    const downstream = targets(routing.busDryEnabled.has(id), bus.outputBusId, bus.auxSends);
    edges.set(id, downstream);
    for (const target of downstream) {
      reachable.add(target);
      incoming.set(target, (incoming.get(target) ?? 0) + 1);
    }
  }

  const start = [...reachable].filter((id) => !incoming.has(id));
  const arrival = new Map<string, number>();
  const departure = new Map<string, number>();
  let masterLatencySamples = 0;
  for (let index = 0; index < start.length; index++) {
    const id = start[index];
    const bus = buses.get(id)!;
    const time = (arrival.get(id) ?? 0) + busCompressorLatencySamples(bus, sampleRate);
    departure.set(id, time);
    if (routing.busDryEnabled.has(id) && bus.outputBusId === undefined) {
      masterLatencySamples = Math.max(masterLatencySamples, time);
    }
    for (const target of edges.get(id)!) {
      arrival.set(target, Math.max(arrival.get(target) ?? 0, time));
      const remaining = incoming.get(target)! - 1;
      incoming.set(target, remaining);
      if (remaining === 0) start.push(target);
    }
  }

  const targetArrival = (id: string | undefined) => id === undefined ? masterLatencySamples : arrival.get(id) ?? 0;
  return {
    masterLatencySamples,
    trackDelay: (destinationBusId) => targetArrival(destinationBusId) / sampleRate,
    busDelay: (busId, destinationBusId) => Math.max(0, targetArrival(destinationBusId) - (departure.get(busId) ?? 0)) / sampleRate,
    busInputLatency: (busId) => targetArrival(busId) / sampleRate,
    busOutputLatency: (busId) => (departure.get(busId) ?? 0) / sampleRate,
  };
}
