import { waveHeader } from "../export/wav";
import processorSource from "./pcmCaptureProcessor.js?raw";
import { PCM_TAKE_MIB } from "./recordingInput";

// Stereo playback at the original rate decodes to at most 64 MiB.
const MAX_CAPTURE_BYTES = PCM_TAKE_MIB * 1024 * 1024;
const BLOCK_FRAMES = 8192;
const POOL_SIZE = 8;
const modules = new WeakMap<AudioContext, Promise<void>>();

export function maximumFrames(channels: number) {
  return Math.floor(MAX_CAPTURE_BYTES / (3 * channels));
}

export function preparePcmModule(context: AudioContext): Promise<void> {
  const existing = modules.get(context);
  if (existing) return existing;
  const url = URL.createObjectURL(
    new Blob([processorSource], { type: "text/javascript" }),
  );
  const pending = Promise.resolve()
    .then(() => context.audioWorklet.addModule(url))
    .catch((error) => {
      modules.delete(context);
      throw error;
    })
    .finally(() => URL.revokeObjectURL(url));
  modules.set(context, pending);
  return pending;
}

const warnings = {
  clock: "Capture lost synchronization with the audio clock.",
  input: "Audio input disconnected.",
  capacity: `The PCM take reached its ${PCM_TAKE_MIB} MiB safety budget.`,
  backpressure: "The browser could not store incoming audio fast enough.",
  processor: "The PCM processor stopped responding.",
} as const;

type StopReason = keyof typeof warnings;
type CaptureResult = {
  warning?: string;
  blob: Blob;
  frames: number;
  sampleRate: number;
  channels: number;
};
type Message =
  | { type: "block"; block: Uint8Array<ArrayBuffer>; bytes: number }
  | { type: "done"; frames: number; reason?: StopReason };

/** One capture owns one node, stream tap and at most eight blocks in flight.
 * Blob snapshots let the browser page out long takes without copying a
 * take-sized typed array when the transport stops.
 */
export class PcmCapture {
  private readonly node: AudioWorkletNode;
  private readonly source: MediaStreamAudioSourceNode;
  private readonly input: MediaStreamTrack;
  private readonly chunks: Blob[] = [];
  private bytes = 0;
  private finished = false;
  private stopping = false;
  private timer?: number;
  private resolve!: (result: CaptureResult | null) => void;
  private readonly result = new Promise<CaptureResult | null>((resolve) => {
    this.resolve = resolve;
  });

  constructor(
    private readonly context: AudioContext,
    stream: MediaStream,
    private readonly channels: 1 | 2,
    private readonly onEnd: (warning?: string) => void,
  ) {
    this.input = stream.getAudioTracks()[0];
    this.source = context.createMediaStreamSource(stream);
    this.node = new AudioWorkletNode(context, "sn-pcm-capture", {
      channelCountMode: "explicit",
      channelCount: channels,
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: {
        channels,
        maximumFrames: maximumFrames(channels),
        blocks: Array.from(
          { length: POOL_SIZE },
          () => new Uint8Array(BLOCK_FRAMES * channels * 3),
        ),
      },
    });
    this.node.port.onmessage = ({ data }: MessageEvent<Message>) => {
      if (this.finished) return;
      if (data.type === "done") {
        this.finish(
          data.frames * this.channels * 3 === this.bytes
            ? data.reason
            : "processor",
        );
        return;
      }
      // Blob copies synchronously before the same memory returns to the pool.
      this.chunks.push(new Blob([data.block.subarray(0, data.bytes)]));
      this.bytes += data.bytes;
      this.node.port.postMessage({ type: "return", block: data.block }, [
        data.block.buffer,
      ]);
    };
    this.node.onprocessorerror = () => this.finish("processor");
    try {
      this.input.addEventListener("ended", this.inputEnded);
      this.source.connect(this.node).connect(context.destination);
    } catch (error) {
      this.cancel();
      throw error;
    }
  }

  arm(startTime: number, seconds?: number) {
    const rate = this.context.sampleRate;
    const first = Math.round(startTime * rate);
    const frames =
      seconds === undefined ? Infinity : Math.round(seconds * rate);
    if (this.finished || !Number.isSafeInteger(first) || !(frames > 0))
      throw new Error("Invalid PCM range.");
    if (seconds !== undefined && frames > maximumFrames(this.channels)) {
      throw new Error(
        `Shorten the punch range to fit the ${PCM_TAKE_MIB} MiB PCM budget.`,
      );
    }
    this.node.port.postMessage({ type: "arm", first, last: first + frames });
  }

  private inputEnded = () => {
    if (this.finished || this.stopping) return;
    // Request even the last partial block before relinquishing the input.
    this.node.port.postMessage({ type: "stop", reason: "input" });
    this.timer = window.setTimeout(() => this.finish("input"), 1500);
  };

  private finish(reason?: StopReason, cancelled = false) {
    if (this.finished) return;
    this.finished = true;
    window.clearTimeout(this.timer);
    this.input.removeEventListener("ended", this.inputEnded);
    this.source.disconnect();
    this.node.disconnect();
    this.node.onprocessorerror = null;
    this.node.port.onmessage = null;
    this.node.port.postMessage({ type: "cancel" });
    this.node.port.close();
    const frames = this.bytes / (3 * this.channels);
    const sampleRate = this.context.sampleRate;
    const channels = this.channels;
    const result =
      !cancelled && frames > 0
        ? {
            blob: new Blob(
              [
                waveHeader(frames, channels, sampleRate, 24),
                ...this.chunks,
                ...(this.bytes % 2 ? [new Uint8Array(1)] : []),
              ],
              { type: "audio/wav" },
            ),
            frames,
            channels,
            sampleRate,
            warning: reason && warnings[reason],
          }
        : null;
    this.chunks.length = 0;
    this.resolve(result);
    if (!cancelled && (!this.stopping || reason)) {
      this.onEnd(
        reason
          ? warnings[reason] +
              (result
                ? " Kept the complete frames received."
                : " No audio was captured.")
          : undefined,
      );
    }
  }

  stop() {
    if (!this.finished && !this.stopping) {
      this.stopping = true;
      this.node.port.postMessage({ type: "stop" });
      // A suspended or terminated context may never acknowledge the flush.
      this.timer ??= window.setTimeout(() => this.finish("processor"), 1500);
    }
    return this.result;
  }

  cancel() {
    this.finish(undefined, true);
  }
}
