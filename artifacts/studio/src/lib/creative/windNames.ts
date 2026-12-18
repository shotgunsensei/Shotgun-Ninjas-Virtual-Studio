const credit = "VSCO 2 Community Edition · Versilian Studios";

export const winds = {
  flute: {
    files: 49,
    name: "Mistglass",
    family: "Flute",
    title: "Blue Wren",
    info: "G4–A6 · 2 dynamics on straight tones and staccato. One recorded vibrato layer.",
    credit,
    voices: 8,
    low: 67,
    high: 93,
    octave: 5,
    alternate: "Vibrato",
  },
  clarinet: {
    files: 64,
    name: "Blackwood",
    family: "Clarinet",
    title: "Shade Path",
    info: "D3–D6 · 3 sustained dynamics. One to three staccato layers by register.",
    credit,
    voices: 8,
    low: 50,
    high: 86,
    octave: 4,
    alternate: "",
  },
  horn: {
    files: 44,
    name: "Ridgeline",
    family: "French horn",
    title: "Bell Tower",
    info: "G2–D4 · 2 open and muted dynamics. Two staccato layers above the single G2 root layer.",
    credit,
    voices: 8,
    low: 43,
    high: 62,
    octave: 3,
    alternate: "Mute",
  },
  trumpet: {
    files: 74,
    name: "Signal Bell",
    family: "Trumpet",
    title: "Cornice",
    info: "A3–C6 · 2 dynamics each for sustained, staccato and Harmon-muted tones.",
    credit,
    voices: 8,
    low: 57,
    high: 84,
    octave: 4,
    alternate: "Mute",
  },
  trombone: {
    files: 51,
    name: "Copper Slide",
    family: "Tenor trombone",
    title: "Walking Span",
    info: "F2–F4 · 2 dynamics on straight tones and staccato. One recorded vibrato layer.",
    credit,
    voices: 8,
    low: 41,
    high: 65,
    octave: 3,
    alternate: "Vibrato",
  },
};

export type Wind = keyof typeof winds;
export const windIds = Object.keys(winds) as Wind[];
export function isWind(id: string): id is Wind {
  return Object.hasOwn(winds, id);
}
export function windSwitches(id: Wind) {
  const third = winds[id].alternate;
  return ["Hold · C0", "Short · C♯0", ...(third ? [third + " · D0"] : [])];
}
