const credit = "VSCO 2 Community Edition · Versilian Studios";
export const bows = {
  violin: {
    files: 90,
    name: "Solstice",
    family: "Solo violin",
    title: "Ascending Glass",
    info: "G3–A5 · 2 dynamics. Two alternating takes on spiccato and pizzicato.",
    credit,
    voices: 8,
    low: 55,
    high: 81,
    octave: 4,
  },
  viola: {
    files: 90,
    name: "Amber Row",
    family: "Viola section",
    title: "Paper Garden",
    info: "C3–F5 · 2 dynamics. Two alternating takes on spiccato and pizzicato.",
    credit,
    voices: 12,
    low: 48,
    high: 77,
    octave: 3,
  },
  cello: {
    files: 72,
    name: "Ember Row",
    family: "Cello section",
    title: "Tide Marks",
    info: "C2–F4 · 2 dynamics. Two alternating pizzicato takes per layer.",
    credit,
    voices: 12,
    low: 36,
    high: 65,
    octave: 2,
  },
  bass: {
    files: 55,
    name: "Bedrock",
    family: "Solo double bass",
    title: "Quarry Walk",
    info: "E1–B♭2 · 2 bowed dynamics. One or two short-note layers and takes by register.",
    credit,
    voices: 8,
    low: 28,
    high: 46,
    octave: 1,
  },
};
export type Bow = keyof typeof bows;
export const bowIds = Object.keys(bows) as Bow[];
export function isBow(key: string): key is Bow {
  return Object.hasOwn(bows, key);
}
