import type { Wind } from "./windNames";
import type { Bow } from "./bowNames";
import type { MixerBus } from "../../types";
import {
  createMixerInsert,
  isMixerInsertKind,
  MIXER_INSERTS,
  normalizeMixerInsert,
} from "../plugins/mixerInserts";
import mixes from "./recordedMixes.json";
import type { Fret } from "./fretNames";

export type MixSource = boolean | Wind | Bow | Fret | "hand" | "neon";
export function recordedMix(source: MixSource) {
  return typeof source === "string"
    ? mixes[source]
    : source
      ? mixes.forge
      : mixes.shogun;
}

/** Capture ordinary, editable mixer state exactly once at insertion. */
export function makeRecordedGroup(
  source: MixSource,
  previous: MixerBus[],
  id: () => string,
): MixerBus {
  const mix = recordedMix(source);
  const base = mix.name + " v" + mix.version;
  const names = new Set(previous.map((bus) => bus.name));
  let name = base;
  for (let i = 2; names.has(name); ++i) name = base + " · " + i;
  const inserts = mix.inserts.map(({ kind, ...values }) => {
    if (!isMixerInsertKind(kind)) throw Error("Unsupported instrument insert.");
    for (const [key, value] of Object.entries(values)) {
      const param = MIXER_INSERTS[kind].parameters.find((p) => p.id === key);
      if (
        !param ||
        !Number.isFinite(value) ||
        value < param.min ||
        value > param.max
      )
        throw Error("Unsupported instrument mix parameter.");
    }
    return normalizeMixerInsert({
      ...createMixerInsert(kind, id()),
      ...values,
    })!;
  });
  return {
    id: id(),
    name,
    kind: "group",
    volume: 1,
    pan: 0,
    muted: false,
    inserts,
  };
}
