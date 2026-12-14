import { analyzePcm, mixFindings, type MeasuredTrack, type SignalReport } from "./analysis";

let master: SignalReport | undefined;
const tracks: MeasuredTrack[] = [];
self.onmessage = ({ data }) => {
  try {
    if (data.done && master) {
      self.postMessage({ master, tracks, findings: mixFindings(master, tracks) });
      return;
    }
    const signal = analyzePcm(data.channels, data.rate, data.bpm, data.detail);
    if (data.track) tracks.push({ ...data.track, signal });
    else master = signal;
    self.postMessage(null);
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : "Cannot analyze this excerpt." });
  }
};
