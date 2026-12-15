import type { Project } from "../../types";
import type { MeasuredTrack, MixFinding, SignalReport } from "./analysis";
import { masteringExcerpt } from "../audio/masteringAudition";
import { planSong, songFrame, type Passage, type SongReport } from "./song";

export interface Measurement {
  master: SignalReport;
  tracks: MeasuredTrack[];
  findings: MixFinding[];
  warnings: string[];
}

async function pcm(project: Project, start: number, signal: AbortSignal, end?: number) {
  const { renderProjectPcm } = await import("../audio/export");
  signal.throwIfAborted();
  const stop = end ?? Math.min(start + (12 * project.bpm) / 60, project.bars * 4);
  if (stop <= start) throw new Error("Choose a bar within this project.");
  const { buffer, startFrame, warnings } = await renderProjectPcm(project, {
    customStartBeat: start,
    // Keep the exporter's range fade beyond the measured window. Lookahead
    // also captures notes whose groove shifts their attack before the grid.
    customEndBeat: stop + (0.5 * project.bpm) / 60,
    analysisWindow: true,
    tailSeconds: 0,
    signal,
  });
  signal.throwIfAborted();
  const length = songFrame(stop, project.bpm) - songFrame(start, project.bpm);
  if (length <= 0 || length > buffer.length - startFrame)
    throw new Error("The renderer did not return the complete measurement window.");
  return { buffer, startFrame, length, warnings };
}

async function render(project: Project, start: number, signal: AbortSignal) {
  const { buffer, startFrame, warnings } = await pcm(project, start, signal);
  return { audio: masteringExcerpt(buffer, startFrame), warnings };
}

// One native render slot, one worker and one PCM packet in flight. Nothing
// from the project or live audio graph enters the transfer list.
function analyzer(project: Project, signal: AbortSignal) {
  signal.throwIfAborted();
  const pool = project.tracks.filter((t) => !t.reference);
  const solo = pool.some((t) => t.solo);
  const active = pool.filter(
    (t) => !t.muted && (!solo || t.solo) && (t.noteClips.length || t.audioClips.length),
  );
  if (!active.length) throw new Error("Add some notes or audio and unmute an audible track first.");
  let worker: Worker | undefined;
  function ask<T>(data: object, transfer: ArrayBuffer[] = []) {
    signal.throwIfAborted();
    return new Promise<T>((resolve, reject) => {
      // A cold worker can fail to load before the first offline render ends.
      // Attach the handlers in the same task that creates the worker.
      worker ??= new Worker(new URL("./producer.worker.ts", import.meta.url), { type: "module" });
      const cancel = () => reject(new DOMException("Analysis cancelled.", "AbortError"));
      function release() {
        signal.removeEventListener("abort", cancel);
      }
      signal.addEventListener("abort", cancel, { once: true });
      worker.onerror = worker.onmessageerror = (event: Event) => {
        event.preventDefault();
        release();
        reject(new Error("Local analysis worker failed. Reconnect if offline and retry the scan."));
      };
      worker.onmessage = (e) => {
        release();
        e.data?.error ? reject(new Error(e.data.error)) : resolve(e.data);
      };
      worker.postMessage(data, transfer);
    });
  }
  const warnings = new Set<string>();

  async function passage(
    start: number,
    target: string,
    progress: (s: string) => void,
    end?: number,
    song?: { totalFrames: number; includeChannels: boolean },
  ) {
    const tracks = song && !song.includeChannels ? [] : active;
    let lastProgress = -Infinity;
    for (const [i, t] of [undefined, ...tracks].entries()) {
      signal.throwIfAborted();
      if (performance.now() - lastProgress >= 150 || i === tracks.length) {
        progress(
          t ? "Measuring " + i + " of " + tracks.length + " · " + t.name : "Measuring the master output",
        );
        lastProgress = performance.now();
      }
      const {
        buffer,
        startFrame,
        length,
        warnings: issues,
      } = await pcm(t ? { ...project, tracks: [t] } : project, start, signal, end);
      issues.forEach((s) => warnings.add(s));
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
        buffer.getChannelData(i).slice(startFrame, startFrame + length),
      );
      await ask(
        {
          channels,
          rate: buffer.sampleRate,
          bpm: project.bpm,
          detail: song ? !t && "meter" : !t || t.id === target,
          songFrames: song?.totalFrames,
          track: t && { id: t.id, name: t.name, kind: t.kind },
        },
        channels.map((c) => c.buffer),
      );
    }
  }
  return { active, ask, passage, warnings, close: () => worker?.terminate() };
}

export async function measure(
  project: Project,
  start: number,
  target: string,
  signal: AbortSignal,
  progress: (s: string) => void,
  end?: number,
): Promise<Measurement> {
  const job = analyzer(project, signal);
  try {
    await job.passage(start, target, progress, end);
    return { ...(await job.ask<Measurement>({ done: true })), warnings: [...job.warnings] };
  } finally {
    job.close();
  }
}

export async function measureSong(
  project: Project,
  includeChannels: boolean,
  signal: AbortSignal,
  progress: (s: string) => void,
): Promise<SongReport> {
  const { totalFrames, count, range } = planSong(project);
  const job = analyzer(project, signal);
  const passages: Passage[] = [];
  try {
    for (let i = 0; i < count; i++) {
      const { start, end } = range(i);
      const label = "Passage " + (i + 1) + " of " + count + " · ";
      await job.passage(start, "", (s) => progress(label + s), end, { totalFrames, includeChannels });
      const reading = await job.ask<Omit<Passage, "start" | "end">>({ done: true });
      passages.push({ start, end, ...reading });
    }
    const master = await job.ask<SongReport["master"]>({ finish: true });
    return {
      master,
      passages,
      warnings: [...job.warnings],
      channels: includeChannels ? job.active.length : 0,
    };
  } finally {
    job.close();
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
    for (let i = 0; i < buffer.numberOfChannels; i++)
      buffer.getChannelData(i).set(side.audio.getChannelData(i));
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
