import { directDeviceLatency } from "./directTiming";
import { directStreamCode } from "./directStream";
import type { DirectEvent, DirectSink } from "./multisamplePlayback";
import type { MultisampleDefinition } from "./multisampleDefinition";
import type { RenderRequest } from "./wasmInstrument";
import type { InstrumentImport } from "./instrumentImportData";

function createWorker() {
  if (
    !globalThis.crypto?.subtle ||
    typeof Worker === "undefined" ||
    typeof WebAssembly === "undefined" ||
    !("caches" in globalThis)
  )
    throw Error(
      "Direct synthesis requires WebAssembly, workers and local module storage.",
    );
  return new Worker(
    new URL("../../workers/directSynthWorker.ts", import.meta.url),
    { type: "module" },
  );
}

interface Response {
  error?: string;
  result?: InstrumentImport;
  stats?: Record<string, number>;
  ready?: boolean;
  pcm?: Float32Array;
}
async function request(
  worker: Worker,
  message: object,
  signal: AbortSignal,
  transfer: Transferable[] = [],
): Promise<Response> {
  signal.throwIfAborted();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: () => void = () => {};
  try {
    return await new Promise<Response>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      timer = setTimeout(
        () => reject(Error("Direct instrument timed out.")),
        120000,
      );
      worker.onmessage = ({ data }: MessageEvent<Response>) =>
        data.error ? reject(Error(data.error)) : resolve(data);
      worker.onerror = () => reject(Error("Direct instrument worker failed."));
      worker.onmessageerror = () =>
        reject(Error("Direct instrument transfer failed."));
      worker.postMessage(message, transfer);
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export async function prepareDirectInstrument(
  input: RenderRequest,
  signal: AbortSignal,
) {
  if (typeof AudioWorkletNode === "undefined")
    throw Error("This browser needs rendered import.");
  const worker = createWorker();
  try {
    const { result } = await request(
      worker,
      { type: "prepare", request: input, rate: 48000 },
      signal,
    );
    if (!result) throw Error("Incomplete instrument preparation.");
    return result;
  } finally {
    worker.terminate();
  }
}

const installed = new WeakMap<BaseAudioContext, Promise<void>>();
function install(context: BaseAudioContext) {
  if (!context.audioWorklet) throw Error("This device needs rendered import.");
  let ready = installed.get(context);
  if (!ready) {
    const url = URL.createObjectURL(
      new Blob([directStreamCode], { type: "text/javascript" }),
    );
    ready = context.audioWorklet
      .addModule(url)
      .catch((error) => {
        installed.delete(context);
        throw error;
      })
      .finally(() => URL.revokeObjectURL(url));
    installed.set(context, ready);
  }
  return ready;
}

export interface LiveStream extends DirectSink {
  inputTime(): number;
  dispose(): void;
  stats(): Promise<Record<string, number>>;
}

let liveCount = 0;
export async function liveDirect(
  context: BaseAudioContext,
  output: AudioNode,
  definition: MultisampleDefinition,
  files: Blob[],
  signal: AbortSignal,
  onError: (message: string) => void,
): Promise<LiveStream> {
  if (liveCount >= 2)
    throw Error(
      "Two live WASM instruments are active. Freeze one or use rendered import.",
    );
  const worker = createWorker();
  liveCount++;
  let node: AudioWorkletNode | undefined,
    disposed = false,
    epoch = 0,
    active = 0;
  let pending: Promise<Record<string, number>> | undefined;
  let receive: ((values: Record<string, number>) => void) | undefined;
  function dispose() {
    if (disposed) return;
    disposed = true;
    liveCount--;
    receive?.({ disposed: 1 });
    if (node) {
      node.onprocessorerror = null;
      node.port.postMessage("close");
      node.disconnect();
      node.port.close();
    }
    worker.terminate();
  }
  function fail(error: string) {
    if (disposed) return;
    dispose();
    onError(error);
  }
  try {
    await install(context);
    signal.throwIfAborted();
    const channel = new MessageChannel();
    const { ready } = await request(
      worker,
      {
        type: "open",
        definition,
        files,
        rate: context.sampleRate,
        port: channel.port1,
      },
      signal,
      [channel.port1],
    );
    signal.throwIfAborted();
    if (!ready) throw Error("Direct engine did not start.");
    const rate = context.sampleRate;
    const bufferFrames = Math.ceil(rate * directDeviceLatency(context));
    // Until the sink reports its quantum, allow for large device buffers.
    let inputFrames = bufferFrames + Math.ceil(0.021 * rate) + 2048;
    node = new AudioWorkletNode(context, "sn-direct-stream", {
      processorOptions: {
        bufferFrames,
        originFrame: Math.floor(context.currentTime * rate),
      },
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    const sink = node;
    sink.onprocessorerror = () =>
      fail("Direct audio stream failed. Reopen the instrument.");
    sink.port.onmessage = ({ data }) => {
      if (typeof data === "number") inputFrames = data;
      else if (snapshot) receive?.({ ...snapshot, ...data, inputFrames });
    };
    let snapshot: Record<string, number> | undefined;
    sink.port.postMessage(channel.port2, [channel.port2]);
    sink.connect(output);
    worker.onerror = worker.onmessageerror = () =>
      fail("Live synthesis worker stopped.");
    worker.onmessage = ({ data }) => {
      if (data.error) fail(data.error);
      else if (data.stats) {
        active = data.stats.active;
        snapshot = data.stats;
        sink.port.postMessage("stats");
      } else if (data.active !== undefined) active = data.active;
    };
    return {
      inputTime: () => context.currentTime + inputFrames / rate,
      send(event) {
        if (!disposed) worker.postMessage({ type: "event", event });
      },
      active: () => active,
      stop() {
        if (disposed) return;
        active = 0;
        epoch++;
        sink.port.postMessage(epoch);
        worker.postMessage({ type: "reset", epoch });
      },
      stats() {
        if (disposed) return Promise.resolve({ disposed: 1 });
        if (!pending) {
          pending = new Promise<Record<string, number>>((resolve) => {
            const timer = setTimeout(() => resolve({ unavailable: 1 }), 2000);
            receive = (value) => {
              clearTimeout(timer);
              resolve(value);
            };
            worker.postMessage({ type: "stats" });
          }).finally(() => {
            pending = undefined;
            receive = undefined;
          });
        }
        return pending;
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** Each bounce owns fresh WASM state, retained across consecutive blocks. */
export async function openDirectBounce(
  definition: MultisampleDefinition,
  files: Blob[],
  rate: number,
  events: DirectEvent[],
  signal = new AbortController().signal,
) {
  const worker = createWorker();
  try {
    await request(worker, { type: "open", definition, files, rate }, signal);
    let first = true;
    return {
      dispose: () => worker.terminate(),
      async next(frames: number) {
        const { pcm, stats } = await request(
          worker,
          { type: "offline", events: first ? events : [], frames },
          signal,
        );
        first = false;
        if (!pcm || pcm.length !== 2 * frames)
          throw Error("Incomplete direct instrument bounce");
        return { pcm, stats };
      },
    };
  } catch (error) {
    worker.terminate();
    throw error;
  }
}

export async function renderDirect(
  definition: MultisampleDefinition,
  files: Blob[],
  rate: number,
  frames: number,
  events: DirectEvent[],
  signal?: AbortSignal,
) {
  const bounce = await openDirectBounce(
    definition,
    files,
    rate,
    events,
    signal,
  );
  try {
    return await bounce.next(frames);
  } finally {
    bounce.dispose();
  }
}
