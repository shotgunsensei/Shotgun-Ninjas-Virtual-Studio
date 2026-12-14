import type { Project } from "../../types";
import type { MeasuredTrack, MixFinding, SignalReport } from "./analysis";
import { masteringExcerpt } from "../audio/masteringAudition";

export interface Measurement {
  master: SignalReport;
  tracks: MeasuredTrack[];
  findings: MixFinding[];
  warnings: string[];
}

async function render(project: Project, start: number, signal: AbortSignal) {
  const { renderProjectPcm } = await import("../audio/export");
  signal.throwIfAborted();
  const end = Math.min(start + (12 * project.bpm) / 60, project.bars * 4);
  if (end <= start) throw new Error("Choose a bar within this project.");
  const { buffer, startFrame, warnings } = await renderProjectPcm(project, {
    customStartBeat: start,
    customEndBeat: end,
    tailSeconds: 0,
    signal,
  });
  signal.throwIfAborted();
  return { audio: masteringExcerpt(buffer, startFrame), warnings };
}

// The exporter owns one native render slot. Keep only one excerpt in transit
// and transfer copies, never a project-owned recording or live AudioBuffer.
export async function measure(
  project: Project,
  start: number,
  target: string,
  signal: AbortSignal,
  progress: (s: string) => void,
): Promise<Measurement> {
  const pool = project.tracks.filter((t) => !t.reference);
  const solo = pool.some((t) => t.solo);
  const active = pool.filter((t) => !t.muted && (!solo || t.solo) && (t.noteClips.length || t.audioClips.length));
  if (!active.length) throw new Error("Add some notes or audio and unmute an audible track first.");
  const worker = new Worker(new URL("./producer.worker.ts", import.meta.url), { type: "module" });
  function ask(data: object, transfer: ArrayBuffer[] = []) {
    signal.throwIfAborted();
    return new Promise<Measurement>((resolve, reject) => {
      const cancel = () => reject(new DOMException("Analysis cancelled.", "AbortError"));
      function release() {
        signal.removeEventListener("abort", cancel);
      }
      signal.addEventListener("abort", cancel, { once: true });
      worker.onerror = () => {
        release();
        reject(new Error("Local analysis worker failed. Reopen Studio and try again."));
      };
      worker.onmessage = (e) => {
        release();
        e.data?.error ? reject(new Error(e.data.error)) : resolve(e.data);
      };
      worker.postMessage(data, transfer);
    });
  }
  const warnings = new Set<string>();
  try {
    for (const [i, t] of [undefined, ...active].entries()) {
      progress(t ? "Measuring " + i + " of " + active.length + " · " + t.name : "Measuring the master output");
      const { audio, warnings: issues } = await render(t ? { ...project, tracks: [t] } : project, start, signal);
      issues.forEach((s) => warnings.add(s));
      const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i).slice());
      await ask(
        {
          channels,
          rate: audio.sampleRate,
          bpm: project.bpm,
          detail: !t || t.id === target,
          track: t && { id: t.id, name: t.name, kind: t.kind },
        },
        channels.map((c) => c.buffer),
      );
      signal.throwIfAborted();
    }
    return { ...(await ask({ done: true })), warnings: [...warnings] };
  } finally {
    worker.terminate();
  }
}

export async function compare(
  original: Project,
  proposed: Project,
  start: number,
  signal: AbortSignal,
  progress: (s: string) => void,
) {
  progress("Rendering A · current mix");
  const a = await render({ ...original, bars: Math.max(original.bars, proposed.bars) }, start, signal);
  progress("Rendering B · proposed changes");
  const b = await render(proposed, start, signal);
  // An earlier ending on one side must not truncate the other side.
  const duration = Math.max(a.audio.duration, b.audio.duration);
  for (const side of [a, b]) {
    if (side.audio.duration >= duration) continue;
    const buffer = new AudioBuffer({
      length: Math.ceil(duration * side.audio.sampleRate),
      sampleRate: side.audio.sampleRate,
      numberOfChannels: side.audio.numberOfChannels,
    });
    for (let i = 0; i < buffer.numberOfChannels; i++) buffer.getChannelData(i).set(side.audio.getChannelData(i));
    side.audio = buffer;
  }
  // A common monitor trim keeps level changes audible. Never normalize A and B independently.
  let peak = 1;
  for (const { audio } of [a, b])
    for (let i = 0; i < audio.numberOfChannels; i++) {
      const data = audio.getChannelData(i);
      for (let j = 0; j < data.length; j++) peak = Math.max(peak, Math.abs(data[j]!));
    }
  if (!Number.isFinite(peak)) throw new Error("Cannot preview a non-finite signal.");
  const pad = -3 - 20 * Math.log10(peak);
  return {
    buffers: { mix: a.audio, reference: b.audio },
    gain: { mix: pad, reference: pad },
    warnings: [...new Set([...a.warnings, ...b.warnings])],
  };
}
