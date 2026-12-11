import type { MasteringWorkerReply, MasteringWorkerRequest } from "../lib/audio/analyzeMasterBuffer";
import { MasteringAnalyzer } from "../lib/audio/masteringAnalysis";

let analyzer: MasteringAnalyzer | undefined;

self.onmessage = ({ data }: MessageEvent<MasteringWorkerRequest>) => {
  try {
    if (data.type === "start") {
      analyzer = new MasteringAnalyzer(data.sampleRate, data.channelCount, data.frames);
    } else {
      if (!analyzer) throw new Error("Mastering analysis was not initialized.");
      if (data.type === "finish") {
        self.postMessage({ type: "result", analysis: analyzer.finish() } satisfies MasteringWorkerReply);
        analyzer = undefined;
        return;
      }
      analyzer.add(data.channels);
    }
    self.postMessage({ type: "next" } satisfies MasteringWorkerReply);
  } catch (error) {
    analyzer = undefined;
    self.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) } satisfies MasteringWorkerReply);
  }
};
