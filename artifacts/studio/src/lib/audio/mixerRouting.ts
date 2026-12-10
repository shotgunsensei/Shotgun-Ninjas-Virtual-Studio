import type { MixerBus, Track } from "../../types";

type TrackRouting = Pick<Track, "id" | "outputBusId" | "auxSends">;

export interface MixerRouting {
  buses: MixerBus[];
  tracks: Map<string, { outputBusId?: string; auxSends: Record<string, number> }>;
}

/** Available destinations avoid self-links, missing groups and closed paths. */
export function isValidGroupOutput(
  buses: readonly MixerBus[],
  sourceId: string,
  outputBusId: string | undefined,
): boolean {
  if (outputBusId === undefined) return true;
  const byId = new Map(buses.map((bus) => [bus.id, bus]));
  const visited = new Set([sourceId]);
  let id: string | undefined = outputBusId;
  while (id !== undefined) {
    const bus = byId.get(id);
    if (bus?.kind !== "group" || visited.has(id)) return false;
    visited.add(id);
    id = bus.outputBusId;
  }
  return true;
}

function bounded(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

/** Produce a safe acyclic graph for both mixers, including older local data. */
export function normalizeMixerRouting(
  buses: readonly MixerBus[] | undefined,
  tracks: readonly TrackRouting[],
): MixerRouting {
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
      });
    }
  }

  for (const bus of byId.values()) {
    if (bus.outputBusId !== undefined && byId.get(bus.outputBusId)?.kind !== "group") bus.outputBusId = undefined;
  }
  // Bus outputs form a single-successor graph. Break every edge in a cycle
  // without discarding incoming tracks or making the result order-dependent.
  const checked = new Set<string>();
  for (const first of byId.values()) {
    const path = new Set<string>();
    let bus: MixerBus | undefined = first;
    while (bus && !checked.has(bus.id)) {
      if (path.has(bus.id)) {
        let cycle = bus;
        do {
          const next = byId.get(cycle.outputBusId!)!;
          cycle.outputBusId = undefined;
          cycle = next;
        } while (cycle !== bus);
        break;
      }
      path.add(bus.id);
      bus = bus.outputBusId === undefined ? undefined : byId.get(bus.outputBusId);
    }
    for (const id of path) checked.add(id);
  }

  return {
    buses: Array.from(byId.values()),
    tracks: new Map(tracks.map((track) => [
      track.id,
      {
        outputBusId: track.outputBusId !== undefined && byId.get(track.outputBusId)?.kind === "group"
          ? track.outputBusId
          : undefined,
        auxSends: Object.fromEntries(Object.entries(track.auxSends ?? {}).flatMap(([id, amount]) => {
          return byId.get(id)?.kind === "aux" && typeof amount === "number" && Number.isFinite(amount) && amount > 0
            ? [[id, Math.min(1, amount)]]
            : [];
        })),
      },
    ])),
  };
}
