export const frets = {
  finger: {
    files: 104,
    name: "Hollow Five",
    family: "Fingered bass",
    title: "Jetty",
    info: "B0–A3 · 13 roots · 3 dynamics × 2 takes · release samples. Play C4 for plucks or C♯4 for recorded short notes.",
    credit: "Black And Blue Basses v1.002 · Darkblack · Karoryfer Samples",
    voices: 12,
  },
  pick: {
    files: 52,
    name: "Bolt Five",
    family: "Picked bass",
    title: "Turnstile",
    info: "B0–A3 · 13 roots · 2 dynamics × 2 takes.",
    credit: "Black And Blue Basses v1.002 · Babyblue · Karoryfer Samples",
    voices: 8,
  },
  nylon: {
    files: 34,
    name: "Cedar Nylon",
    family: "Classical guitar",
    title: "Iberia",
    info: "E2–G5 · 34 roots · one recorded dynamic with velocity-sensitive gain.",
    credit: "Spanish classical guitar 2019 · Roberto / FreePats",
    voices: 16,
  },
  clean: {
    files: 50,
    name: "Neon Bridge",
    family: "Clean electric guitar",
    title: "Side Street",
    info: "E2–G5 · 15 roots · 2 takes per layer. Two dynamics through F4, one above. Source includes clean amp processing.",
    credit: "FSBS clean bridge 2026 · FreePats",
    voices: 16,
  },
};
export type Fret = keyof typeof frets;
export const fretIds = Object.keys(frets) as Fret[];
export function isFret(key: string): key is Fret {
  return Object.hasOwn(frets, key);
}
export function isFive(key: Fret) {
  return key === "finger" || key === "pick";
}
