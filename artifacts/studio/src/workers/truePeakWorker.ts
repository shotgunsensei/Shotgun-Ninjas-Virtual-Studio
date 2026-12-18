import { CeilingAnalysis } from "../lib/export/truePeak";
import type { CeilingRequest, CeilingReply } from "../lib/export/truePeakJob";

let analysis: CeilingAnalysis | undefined;

self.onmessage = ({ data }: MessageEvent<CeilingRequest>) => {
  try {
    if (data.start) analysis = new CeilingAnalysis(data.start);
    if (!analysis) throw Error("Missing true-peak settings.");
    analysis.add(data.left, data.right);
    if (data.end === "analysis") analysis.prepareVerification();
    if (data.end === "verify") {
      const result = analysis.finish();
      analysis = undefined;
      self.postMessage({ result } satisfies CeilingReply, { transfer: [result.curve.gains.buffer] });
    } else {
      self.postMessage({ next: true } satisfies CeilingReply);
    }
  } catch (error) {
    self.postMessage({ error: (error as Error).message } satisfies CeilingReply);
  }
};
