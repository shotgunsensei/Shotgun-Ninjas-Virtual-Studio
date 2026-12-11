import type { MixerBus, MixerBusAutomationLane, MixerBusInsert, Track } from "../../types";
import { busAutomationTarget, mixerBusAutomationBounds, mixerBusAutomationKey, supportsBusAutomationTarget } from "./mixerBusAutomation";
import { normalizeMixerInsert } from "../plugins/mixerInserts";

type TrackRouting = Pick<Track, "id" | "outputBusId" | "auxSends" | "preFaderAuxSends">;
type Route = { outputBusId?: string; auxSends: Record<string, number>; preFaderAuxSends?: string[]; dryEnabled: boolean };

export interface MixerRouting {
  buses: MixerBus[];
  tracks: Map<string, Route>;
  busDryEnabled: ReadonlySet<string>;
}

function busEdges(bus: MixerBus, dryEnabled = true, includeSends = true): string[] {
  const destinations = dryEnabled && bus.outputBusId !== undefined ? [bus.outputBusId] : [];
  if (includeSends) destinations.push(...busSendDestinations(bus));
  return destinations;
}

export function busSendDestinations(bus: Pick<MixerBus, "auxSends" | "automationLanes">): Set<string> {
  const ids = new Set<string>();
  for (const [id, value] of Object.entries(bus.auxSends ?? {})) if (value > 0) ids.add(id);
  for (const lane of bus.automationLanes ?? []) {
    if (lane.param === "send" && "targetId" in lane && lane.breakpoints.length > 0) ids.add(lane.targetId);
  }
  return ids;
}

function canConnect(buses: readonly MixerBus[], sourceId: string, targetId: string, kind: MixerBus["kind"]): boolean {
  const byId = new Map(buses.map((bus) => [bus.id, bus]));
  if (!byId.has(sourceId) || byId.get(targetId)?.kind !== kind) return false;
  const destinations = new Set([targetId]);
  for (const id of destinations) {
    if (id === sourceId) return false;
    const bus = byId.get(id);
    if (bus) for (const next of busEdges(bus)) destinations.add(next);
  }
  return true;
}

export function isValidGroupOutput(buses: readonly MixerBus[], sourceId: string, outputBusId?: string): boolean {
  return outputBusId === undefined || canConnect(buses, sourceId, outputBusId, "group");
}

export function isValidAuxSend(buses: readonly MixerBus[], sourceId: string, auxId: string): boolean {
  return canConnect(buses, sourceId, auxId, "aux");
}

function bounded(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function normalizeMixerBusProcessing(
  bus: Pick<MixerBus, "inserts" | "automationLanes">,
): Pick<MixerBus, "inserts" | "automationLanes"> {
  const inserts = new Map<string, MixerBusInsert>();
  for (const insert of Array.isArray(bus.inserts) ? bus.inserts : []) {
    if (!insert || typeof insert.id !== "string" || !insert.id.trim() || inserts.has(insert.id)) continue;
    const normalized = normalizeMixerInsert(insert);
    if (normalized) inserts.set(insert.id, normalized);
  }
  const automation = new Map<string, MixerBusAutomationLane>();
  for (const lane of Array.isArray(bus.automationLanes) ? bus.automationLanes : []) {
    if (!lane || !Array.isArray(lane.breakpoints)) continue;
    const target = busAutomationTarget(lane.param, "targetId" in lane ? lane.targetId : undefined);
    if (!target || !supportsBusAutomationTarget(target, inserts)) continue;
    const [min, max] = mixerBusAutomationBounds(target, inserts);
    const values = new Map<number, number>();
    for (const point of lane.breakpoints) {
      if (!point || !Number.isFinite(point.beat) || point.beat < 0 || !Number.isFinite(point.value)) continue;
      values.set(point.beat, bounded(point.value, min, max, min));
    }
    if (!values.size) continue;
    automation.set(mixerBusAutomationKey(target), {
      ...target,
      interpolation: lane.interpolation === "step" || lane.interpolation === "smooth" ? lane.interpolation : "linear",
      breakpoints: Array.from(values, ([beat, value]) => ({ beat, value })).sort((a, b) => a.beat - b.beat),
    });
  }
  return {
    ...(inserts.size > 0 ? { inserts: [...inserts.values()] } : {}),
    ...(automation.size > 0 ? { automationLanes: [...automation.values()] } : {}),
  };
}

function restrictBusSends(bus: MixerBus, keep: (id: string) => boolean): MixerBus {
  const ids = [...busSendDestinations(bus)].filter(keep);
  const allowed = new Set(ids);
  const sends = Object.fromEntries(ids.map((id) => [id, bounded(
    Object.hasOwn(bus.auxSends ?? {}, id) ? bus.auxSends![id] : 0, 0, 1, 0,
  )]));
  const lanes = bus.automationLanes?.filter((lane) => lane.param !== "send" ||
    ("targetId" in lane && allowed.has(lane.targetId)));
  const result = { ...bus };
  if (ids.length) result.auxSends = sends;
  else delete result.auxSends;
  if (lanes?.length) result.automationLanes = lanes;
  else delete result.automationLanes;
  return result;
}

function filterSends(sends: Record<string, number> | undefined, keep: (id: string) => boolean) {
  return Object.fromEntries(Object.entries(sends ?? {}).flatMap(([id, value]) =>
    Number.isFinite(value) && value > 0 && keep(id) ? [[id, Math.min(1, value)]] : [],
  ));
}

function filterPreFaderSends(ids: readonly string[] | undefined, sends: Record<string, number>) {
  const keep = Array.isArray(ids) ? [...new Set(ids.filter((id) => typeof id === "string" && Object.hasOwn(sends, id)))] : [];
  return keep.length ? { preFaderAuxSends: keep } : {};
}

function reverseEdges(buses: readonly MixerBus[], edges: ReadonlyMap<string, string[]>): Map<string, string[]> {
  const incoming = new Map(buses.map(({ id }) => [id, [] as string[]]));
  for (const [source, destinations] of edges) {
    for (const target of destinations) incoming.get(target)?.push(source);
  }
  return incoming;
}

/** Find mutually reachable nodes iteratively so an imported graph cannot exhaust the stack. */
function mixerComponents(buses: readonly MixerBus[]): Map<string, string> {
  const edges = new Map(buses.map((bus) => [bus.id, busEdges(bus)]));
  const incoming = reverseEdges(buses, edges);
  const visited = new Set<string>();
  const finished: string[] = [];
  for (const bus of buses) {
    const pending: Array<[string, boolean]> = [[bus.id, false]];
    while (pending.length) {
      const [id, done] = pending.pop()!;
      if (done) {
        finished.push(id);
      } else if (!visited.has(id)) {
        visited.add(id);
        pending.push([id, true]);
        for (const next of edges.get(id) ?? []) if (!visited.has(next)) pending.push([next, false]);
      }
    }
  }
  const components = new Map<string, string>();
  for (let i = finished.length - 1; i >= 0; i--) {
    const root = finished[i];
    if (components.has(root)) continue;
    const reachable = new Set([root]);
    for (const id of reachable) {
      components.set(id, root);
      for (const parent of incoming.get(id) ?? []) if (!components.has(parent)) reachable.add(parent);
    }
  }
  return components;
}

/** Recover older local data and protect both mixers from invalid routes. */
export function normalizeMixerRouting(buses: readonly MixerBus[] | undefined, tracks: readonly TrackRouting[]): MixerRouting {
  const byId = new Map<string, MixerBus>();
  if (Array.isArray(buses)) {
    for (const bus of buses) {
      if (!bus || typeof bus.id !== "string" || !bus.id.trim() || byId.has(bus.id) ||
          (bus.kind !== "group" && bus.kind !== "aux")) continue;
      byId.set(bus.id, {
        id: bus.id,
        name: typeof bus.name === "string" && bus.name.trim() ? bus.name.trim() : bus.kind === "group" ? "Group" : "Aux",
        kind: bus.kind,
        volume: bounded(bus.volume, 0, 1, 1),
        pan: bounded(bus.pan, -1, 1, 0),
        muted: bus.muted === true,
        outputBusId: typeof bus.outputBusId === "string" ? bus.outputBusId : undefined,
        ...(bus.solo === true ? { solo: true } : {}),
        ...(bus.auxSends ? { auxSends: bus.auxSends } : {}),
        ...normalizeMixerBusProcessing(bus),
      });
    }
  }

  const isAux = (id: string) => byId.get(id)?.kind === "aux";
  for (const bus of byId.values()) {
    if (bus.outputBusId !== undefined && byId.get(bus.outputBusId)?.kind !== "group") bus.outputBusId = undefined;
    if (bus.auxSends || bus.automationLanes?.some((lane) => lane.param === "send")) byId.set(bus.id, restrictBusSends(bus, isAux));
  }
  const normalizedBuses = [...byId.values()];
  const components = mixerComponents(normalizedBuses);
  for (const [index, bus] of normalizedBuses.entries()) {
    const component = components.get(bus.id);
    if (bus.outputBusId !== undefined && components.get(bus.outputBusId) === component) bus.outputBusId = undefined;
    if (bus.auxSends) {
      normalizedBuses[index] = restrictBusSends(bus, (id) => components.get(id) !== component);
    }
  }

  return {
    buses: normalizedBuses,
    busDryEnabled: new Set(byId.keys()),
    tracks: new Map(tracks.map((track) => {
      const auxSends = filterSends(track.auxSends, isAux);
      return [track.id, {
        outputBusId: track.outputBusId !== undefined && byId.get(track.outputBusId)?.kind === "group" ? track.outputBusId : undefined,
        auxSends,
        ...filterPreFaderSends(track.preFaderAuxSends, auxSends),
        dryEnabled: true,
      }];
    })),
  };
}

/** Keep paths through a selected bus and suppress unrelated arrivals at its downstream buses. */
export function scopeMixerRouting(
  routing: MixerRouting,
  targetIds: ReadonlySet<string>,
  includeDownstreamSends = true,
): MixerRouting {
  const byId = new Map(routing.buses.map((bus) => [bus.id, bus]));
  const edges = new Map(routing.buses.map((bus) => [bus.id, busEdges(bus, routing.busDryEnabled.has(bus.id))]));
  const incoming = reverseEdges(routing.buses, edges);
  const upstream = new Set(targetIds);
  for (const id of upstream) for (const previous of incoming.get(id) ?? []) upstream.add(previous);
  const downstream = new Set(targetIds);
  for (const id of downstream) {
    const bus = byId.get(id);
    if (bus) for (const next of busEdges(bus, routing.busDryEnabled.has(id), includeDownstreamSends)) downstream.add(next);
  }
  const busDryEnabled = new Set<string>();
  const buses = routing.buses.map((bus) => {
    if (routing.busDryEnabled.has(bus.id) && (downstream.has(bus.id) ||
        (bus.outputBusId !== undefined && upstream.has(bus.outputBusId)))) busDryEnabled.add(bus.id);
    if (!bus.auxSends) return bus;
    return restrictBusSends(bus, (target) => upstream.has(target) || (includeDownstreamSends && downstream.has(bus.id)));
  });
  const tracks = new Map(Array.from(routing.tracks, ([id, route]) => {
    const auxSends = filterSends(route.auxSends, (target) => upstream.has(target));
    return [id, {
      outputBusId: route.outputBusId,
      auxSends,
      ...filterPreFaderSends(route.preFaderAuxSends, auxSends),
      dryEnabled: route.dryEnabled && route.outputBusId !== undefined && upstream.has(route.outputBusId),
    }] as const;
  }));
  return { buses, tracks, busDryEnabled };
}

export function soloMixerRouting(routing: MixerRouting): MixerRouting {
  const soloed = new Set(routing.buses.filter((bus) => bus.solo).map(({ id }) => id));
  return soloed.size ? scopeMixerRouting(routing, soloed) : routing;
}
