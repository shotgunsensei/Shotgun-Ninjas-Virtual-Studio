import type { Track, TrackEq, TrackSends } from "../../types";

interface VocalMixPreset {
  name: string;
  highPass: number;
  eq: Pick<TrackEq, "low" | "mid" | "high">;
  compression: number;
  saturation?: number;
  bitcrusher?: number;
  sends?: Partial<TrackSends>;
}

export const VOCAL_MIX_PRESETS: VocalMixPreset[] = [
  { name: "Rap", highPass: 85, eq: { low: -1, mid: 2, high: 1 }, compression: 0.58, saturation: 0.08, sends: { darkSlapback: 0.1 } },
  { name: "Trap", highPass: 100, eq: { low: -2, mid: 1, high: 3 }, compression: 0.53, sends: { darkSlapback: 0.18, neonHall: 0.08 } },
  { name: "Pop", highPass: 90, eq: { low: -1, mid: 1, high: 2.5 }, compression: 0.5, sends: { roomReverb: 0.16, tapeDelay: 0.08 } },
  { name: "Rock", highPass: 85, eq: { low: -1.5, mid: 2.5, high: 1 }, compression: 0.61, saturation: 0.15, sends: { roomReverb: 0.12 } },
  { name: "Metal", highPass: 105, eq: { low: -2, mid: 3, high: -1 }, compression: 0.74, saturation: 0.23, sends: { darkSlapback: 0.06 } },
  { name: "R&B", highPass: 72, eq: { low: 0.5, mid: -1, high: 1.5 }, compression: 0.42, sends: { neonHall: 0.17, tapeDelay: 0.1 } },
  { name: "Country", highPass: 77, eq: { low: 0, mid: 1.5, high: 1 }, compression: 0.39, sends: { roomReverb: 0.12, darkSlapback: 0.13 } },
  { name: "Podcast", highPass: 95, eq: { low: -2.5, mid: 1.5, high: -1 }, compression: 0.67 },
  { name: "Voiceover", highPass: 68, eq: { low: 0.5, mid: 1.5, high: 0.5 }, compression: 0.53 },
  { name: "Ambient", highPass: 110, eq: { low: -3, mid: -1.5, high: 0 }, compression: 0.28, sends: { neonHall: 0.42, tapeDelay: 0.3 } },
  { name: "Robotic", highPass: 165, eq: { low: -4, mid: 3.5, high: -2 }, compression: 0.7, saturation: 0.18, bitcrusher: 0.44, sends: { tapeDelay: 0.14 } },
];

export function vocalMixPresetPatch(track: Pick<Track, "fxRack">, preset: VocalMixPreset): Pick<Track, "eq" | "fxRack" | "sends"> {
  const saturation = preset.saturation ?? 0;
  const bitcrusher = preset.bitcrusher ?? 0;
  return {
    eq: { ...preset.eq, hpfOn: true, hpfHz: preset.highPass },
    fxRack: {
      ...track.fxRack,
      eq: { enabled: true, amount: 0.5, preset: "custom" },
      compressor: { enabled: true, amount: preset.compression, preset: "custom" },
      saturation: { enabled: saturation > 0, amount: saturation, preset: "custom" },
      bitcrusher: { enabled: bitcrusher > 0, amount: bitcrusher, preset: "custom" },
    },
    sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0, ...preset.sends },
  };
}
