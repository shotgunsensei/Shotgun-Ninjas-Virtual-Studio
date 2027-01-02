import { checkDirectModule } from "../lib/audio/instrumentModules";
import { DirectDsp } from "./directDsp";
import type { DirectEvent } from "../lib/audio/multisamplePlayback";
import {
  buildInstrumentImport,
  type InstrumentImport,
} from "../lib/audio/instrumentImportData";
import { prepareSfizz } from "../lib/audio/instrumentImport";
import type { RenderRequest } from "../lib/audio/wasmInstrument";
import type { MultisampleDefinition } from "../lib/audio/multisampleDefinition";

let dsp: DirectDsp;
let cursor = 0,
  epoch = 0,
  late = 0,
  lateFrames = 0,
  blocks = 0,
  maxMs = 0,
  busy = 0,
  overBudget = 0,
  frames = 0;
let stream: MessagePort | undefined;
const queue: DirectEvent[] = [];
let start = 0;
const maxPending = 2048;

// Reuse the native validators. SoundFonts are saved once as original project
// media, never as executable code or an external path.
async function prepare(r: RenderRequest) {
  let result: InstrumentImport;
  if (r.engine === "sfizz") {
    const { source, effects } = await prepareSfizz(r.file, r.folder);
    result = source;
    result.instrument.definition!.direct = { engine: "sfizz", effects };
    result.instrument.definition!.name =
      "Live sfizz · " + result.instrument.definition!.name.slice(0, 450);
  } else {
    result = buildInstrumentImport(
      "sf2",
      "Live FluidSynth · " + r.preset.name,
      [
        {
          sampleId: "bank",
          lowKey: 0,
          highKey: 127,
          rootNote: 60,
          lowVelocity: 1,
          highVelocity: 127,
        },
      ],
      [
        {
          id: "bank",
          name: r.file.name,
          blob: r.file.slice(0, r.file.size, "application/octet-stream"),
          durationSec: 0,
        },
      ],
    );
    result.instrument.definition!.direct = {
      engine: "fluidsynth",
      bank: r.preset.bank,
      program: r.preset.program,
    };
  }
  result.instrument.definition!.polyphony = 4;
  return result;
}

function fail(error: unknown) {
  stream?.close();
  postMessage({
    error: error instanceof Error ? error.message : "Direct synthesis failed.",
  });
}
function enqueue(e: DirectEvent) {
  if (!Number.isFinite(e.time) || e.time < 0)
    throw Error("Invalid direct note time");
  if (e.type === "cancel") {
    for (let i = queue.length - 1; i >= start; i--) {
      const v = queue[i];
      if ("id" in v && v.id === e.id) queue.splice(i, 1);
    }
  }
  if (queue.length - start >= maxPending)
    throw Error("Direct note queue is full. Reduce the arrangement density.");
  if (start) {
    queue.splice(0, start);
    start = 0;
  }
  let i = queue.length;
  while (i > start && queue[i - 1].time > e.time) i--;
  queue.splice(i, 0, e);
}
function render(pcm: Float32Array, frame: number, n: number) {
  const until = frame + n;
  let pos = frame;
  while (start < queue.length) {
    const event = queue[start];
    const f = Math.round(event.time * dsp.rate);
    if (f >= until) break;
    if (f < frame) {
      late++;
      lateFrames = Math.max(lateFrames, frame - f);
    }
    const at = Math.max(pos, f);
    if (at > pos) dsp.mix(pcm, pos - frame, at - pos, pos);
    dsp.apply(event, at);
    pos = at;
    start++;
  }
  if (pos < until) dsp.mix(pcm, pos - frame, until - pos, pos);
  if (start === queue.length) {
    start = queue.length = 0;
  }
  cursor = until;
}
function stats() {
  return {
    late,
    lateFrames,
    blocks,
    frames,
    maxMs,
    busy,
    overBudget,
    active: dsp.active,
    stolen: dsp.stolen,
    pending: queue.length - start,
    heapBytes: dsp.heapBytes,
    cursor,
  };
}
let active = 0;
function pull({
  data: p,
}: MessageEvent<{
  epoch: number;
  frame: number;
  pcm: Float32Array;
  length: number;
  transfer: ArrayBufferLike[];
}>) {
  try {
    const length = p.length;
    // A reset reaches this port after the worklet has invalidated old packets.
    // Requests from the retired generation are returned for recycling only.
    if (p.epoch === epoch) {
      const before = performance.now();
      p.pcm.fill(0);
      render(p.pcm, p.frame, length);
      if (active !== dsp.active) {
        active = dsp.active;
        postMessage({ active });
      }
      const ms = performance.now() - before;
      blocks++;
      frames += length;
      busy += ms;
      maxMs = Math.max(maxMs, ms);
      if (ms * 0.001 * dsp.rate > length) overBudget++;
    }
    stream!.postMessage(p, p.transfer as ArrayBuffer[]);
  } catch (error) {
    fail(error);
  }
}
interface Command {
  type: string;
  rate: number;
  files: Blob[];
  request: RenderRequest;
  definition: MultisampleDefinition;
  port: MessagePort;
  event: DirectEvent;
  events: DirectEvent[];
  frames: number;
  epoch: number;
}
self.onmessage = async ({ data: m }: MessageEvent<Command>) => {
  try {
    if (m.type === "prepare") {
      const result = await prepare(m.request);
      const def = result.instrument.definition!;
      await DirectDsp.open(
        def,
        result.samples.map((x) => x.blob!),
        m.rate,
        true,
      );
      await checkDirectModule(def.direct!.engine);
      postMessage({ result });
    } else if (m.type === "open") {
      dsp = await DirectDsp.open(m.definition, m.files, m.rate, false);
      stream = m.port;
      if (stream) stream.onmessage = pull;
      postMessage({ ready: true, stats: stats() });
    } else if (m.type === "event") enqueue(m.event);
    else if (m.type === "reset") {
      epoch = m.epoch;
      active = 0;
      dsp.reset();
      start = queue.length = 0;
      cursor = 0;
      stream?.postMessage(epoch);
    } else if (m.type === "stats") postMessage({ stats: stats() });
    else if (m.type === "offline") {
      const n = m.frames;
      if (!Number.isInteger(n) || n <= 0 || n * 8 > 96 * 1024 * 1024)
        throw Error("Direct export exceeds one 96 MiB stereo window.");
      const pcm = new Float32Array(n * 2);
      if (m.events.length > 262144)
        throw Error("Direct export has too many events.");
      for (const event of m.events) queue.push(event);
      render(pcm, cursor, n);
      self.postMessage({ pcm, stats: stats() }, { transfer: [pcm.buffer] });
    }
  } catch (error) {
    fail(error);
  }
};
