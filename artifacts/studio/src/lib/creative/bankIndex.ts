import { bows } from "./bowNames";
import { winds } from "./windNames";
import { frets } from "./fretNames";
import type { Profile } from "./shogun";
import type { MixSource } from "./recordedMix";
import mixes from "./recordedMixes.json";
import { neon } from "./recordedKeys";

type Entry = {
  name: string;
  family: string;
  title: string;
  info: string;
  credit: string;
};

const index = {
  Studio: {
    name: "Shogun Grand",
    family: "Concert grand piano",
    title: "Glass Steps",
    info: "Lite Studio Reference hammer releases",
    credit: "Alexander Holm Salamander CC BY 3.0",
  },
  neon,
  Forge: {
    name: "Forge Room",
    family: "Acoustic drum kit",
    title: "Iron Gate",
    info: "snare kick hi hat cymbals toms",
    credit: "Lars Muldjord MuldjordKit FreePats CC BY 4.0",
  },
  hand: {
    name: "Palm Room",
    family: "Hand percussion",
    title: "Harbor Steps",
    info: "conga bongo tumba quinto",
    credit: "Versilian Studios VCSL CC0",
  },
  ...frets,
  ...bows,
  ...winds,
} satisfies Record<Exclude<Profile, "Lite" | "Reference">, Entry>;

export type Bank = keyof typeof index;
export function profileKey(profile: Profile): Bank {
  return profile === "Lite" || profile === "Reference" ? "Studio" : profile;
}
export function bankForPreview(source: MixSource): Bank {
  return typeof source === "string" ? source : source ? "Forge" : "Studio";
}
export function bankId(profile: Profile) {
  return "bank:" + profileKey(profile);
}
const tokens = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const banks = (Object.keys(index) as Bank[]).map((key) => {
  const entry = index[key],
    mix = mixes[key === "Studio" ? "shogun" : key === "Forge" ? "forge" : key];
  return {
    key,
    id: bankId(key),
    source:
      key === "Studio" ? false : key === "Forge" ? true : (key as MixSource),
    ...entry,
    mix: mix.name,
    search: tokens(
      [
        entry.name,
        Object.hasOwn(winds, key)
          ? ["flute", "clarinet"].includes(key)
            ? "woodwind"
            : "brass wind"
          : Object.hasOwn(bows, key)
            ? "bowed strings orchestra"
            : "",
        entry.family,
        entry.title,
        entry.credit,
        entry.info,
        mix.name,
        key,
        key === "Studio" || key === "Forge" ? "" : "CC0",
        "recorded instrument",
      ].join(" "),
    ),
  };
});
export function searchBanks(
  query: string,
  kind: string,
  source: string,
  genre: string,
  view: string,
  prefs: {
    favorites: string[];
    recent: string[];
    collections: { name: string; items: string[] }[];
  },
) {
  if (
    genre ||
    (kind && kind !== "instrument" && kind !== "bank") ||
    (source && source !== "recordings") ||
    view === "recommended"
  )
    return [];
  if (!query.trim() && !kind && view === "all") return [];
  const terms = tokens(query).split(" ").filter(Boolean);
  if (query.trim() && !terms.length) return [];
  const ids =
    view === "favorites"
      ? prefs.favorites
      : view === "recent"
        ? prefs.recent
        : view.startsWith("collection:")
          ? (prefs.collections.find((c) => c.name === view.slice(11))?.items ??
            [])
          : undefined;
  const matches = banks.filter(
    (b) =>
      (!ids || ids.includes(b.id)) && terms.every((t) => b.search.includes(t)),
  );
  return view === "recent"
    ? matches.sort(
        (a, b) => prefs.recent.indexOf(a.id) - prefs.recent.indexOf(b.id),
      )
    : matches;
}
