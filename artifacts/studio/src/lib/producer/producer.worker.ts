import { analyzePcm, mixFindings, type MeasuredTrack, type SignalReport } from "./analysis";
import { MasteringAnalyzer } from "../audio/masteringAnalysis";
import { summarize } from "./song";

let master: SignalReport | undefined;
let song: MasteringAnalyzer | undefined;
const tracks: MeasuredTrack[] = [];
self.onmessage = ({ data }) => {
  try {
    if (data.finish) {
      if (!song) throw new Error("Missing song measurements.");
      self.postMessage(song.finish());
      return;
    }
    if (data.done && master) {
      const findings = mixFindings(master, tracks);
      self.postMessage(song ? summarize(master, findings) : { master, tracks, findings });
      master = undefined;
      tracks.length = 0;
      return;
    }
    // Only the master enters the continuous meter. Keep its filter history
    // and loudness gates across windows, including runs of silence.
    if (data.songFrames && !data.track) {
      song ??= new MasteringAnalyzer(data.rate, data.channels.length, data.songFrames);
      song.add(data.channels);
    }
    const signal = analyzePcm(data.channels, data.rate, data.bpm, data.detail);
    if (data.track) tracks.push({ ...data.track, signal });
    else master = signal;
    self.postMessage(null);
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : "Cannot analyze this excerpt." });
  }
};
