import type { SoundParams } from "../../../types";

/** Neutral starting values shown by the melodic sound controls. */
export const DEFAULT_SOUND_PARAMS: Readonly<SoundParams> = {
  attack: 0.05,
  decay: 0.25,
  sustain: 0.7,
  release: 0.3,
  cutoff: 1,
  resonance: 0.1,
  reverbSend: 0,
  delaySend: 0,
  chorusSend: 0,
  width: 0.5,
  drive: 0,
  glide: 0,
};
