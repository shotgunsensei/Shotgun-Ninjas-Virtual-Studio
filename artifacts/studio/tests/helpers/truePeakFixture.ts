import { defaultProject } from "../../src/store";
import { encodeWav } from "../../src/lib/export/wav";

/** "Night Signal" – an original two-bar plucked ostinato with a synthetic
 * kick and wide chimes. The accents drive the linked detector. */
export async function truePeakProject() {
  const project = defaultProject();
  const base = project.tracks.find(track => track.kind === "vocals")!;
  const rate = 48000;
  const length = rate * 4;
  const left = new Float32Array(length), right = new Float32Array(length);
  const notes = [50, 57, 65, 69, 72, 69, 65, 60, 46, 53, 62, 65, 69, 65, 62, 57];
  const tau = Math.PI * 2;
  for (const [step, note] of notes.entries()) {
    const start = step * rate / 4;
    const f = 440 * 2 ** ((note - 69) / 12);
    for (let i = 0; i < rate && start + i < length; i++) {
      const t = i / rate;
      const attack = 1 - Math.exp(-1100 * t);
      const pluck = attack * (0.22 * Math.exp(-6 * t) * Math.sin(tau * f * t) +
        0.065 * Math.exp(-12 * t) * Math.sin(tau * f * 2.01 * t));
      const bell = attack * 0.078 * Math.exp(-5 * t) * Math.sin(tau * f * 3 * t);
      const kick = step % 4 === 0 ? 0.69 * Math.exp(-21 * t) * Math.sin(tau * (49 * t + 2 * (1 - Math.exp(-52 * t)))) : 0;
      const hat = step % 2 ? 0.14 * Math.exp(-95 * t) * Math.sin(tau * 6631 * t) * Math.sin(tau * 8209 * t) : 0;
      left[start + i] += kick + pluck + (step % 2 ? bell : hat);
      right[start + i] += kick + pluck + (step % 2 ? hat : bell);
    }
  }
  for (let i = 0; i < 960; i++) {
    left[length - i - 1] *= i / 960;
    right[length - i - 1] *= i / 960;
  }
  const pcm = { length, sampleRate: rate, numberOfChannels: 2, getChannelData: (channel: number) => channel ? right : left };
  const { blob } = await encodeWav(pcm, 0, { bitDepth: 24 });
  const track = { ...base, volume: 1, pan: 0, eq: undefined, fxRack: {}, muted: false, solo: false,
    fx: { filter: 1, reverb: 0, delay: 0 }, sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
    audioClips: [{ id: "night-signal", blobKey: "night-signal", start: 0, durationSec: 4, blob }],
  };
  return { ...project, name: "Night Signal", modulationRoutings: [], tracks: [track], bars: 2, bpm: 120, masterVolume: 1,
    masterBus: { ...project.masterBus!, glueEnabled: false, limiterThresholdDb: 0 }, mixerBuses: [] };
}
