/**
 * Legacy acoustic kick and snare. Tone owns the single download and decode.
 * Opt-in nodes receive independent PCM so Tone remains usable on node failure.
 */
import * as Tone from "tone";
import { workletManager } from "./worklet-manager";
import { connectToneCompatible } from "./toneConnection";
import type { DrumVoice } from "./voices";
import {
  MAX_WORKLET_SAMPLE_BYTES,
  MAX_WORKLET_SAMPLE_SECONDS,
  type SamplePlayerStats,
} from "./worklet-sample-processor";

let workletPlayerEnabled = true;

export function setWorkletPlayerEnabled(on: boolean): void {
  workletPlayerEnabled = on;
}

export function getWorkletPlayerEnabled(): boolean {
  return workletPlayerEnabled;
}

export interface SampledDrumVoice extends DrumVoice {
  /** Pull only. No periodic port traffic and no high-frequency state updates. */
  readWorkletStats(): Promise<SamplePlayerStats | null>;
}

export function makeWorkletSampledDrum(
  url: string,
  fallbackVoice: DrumVoice,
  volumeDb = 0,
): SampledDrumVoice {
  const volumeLin = Math.pow(10, volumeDb / 20);
  let node: AudioWorkletNode | null = null;
  let destination: Tone.InputNode | null = null;
  let disposed = false;
  let attempted = false;
  let queued = false;
  let probeId = 0;
  let probe: Promise<SamplePlayerStats | null> | null = null;
  let finishProbe: ((value: SamplePlayerStats | null) => void) | undefined;
  const player = new Tone.Player({
    url,
    loop: false,
    volume: volumeDb,
    onload: prepare,
  });

  function releaseNode(): void {
    if (!node) return;
    finishProbe?.(null);
    node.onprocessorerror = null;
    workletManager.postMessage(node, { type: "dispose" });
    workletManager.disposeNode(node);
    node = null;
  }

  function prepare(): void {
    queued = false;
    if (
      disposed ||
      attempted ||
      !destination ||
      !player.loaded ||
      !workletPlayerEnabled ||
      !workletManager.ready ||
      workletManager.fallback
    )
      return;
    attempted = true;
    const pcm = player.buffer.get();
    if (
      !pcm ||
      !pcm.length ||
      pcm.numberOfChannels > 2 ||
      pcm.duration > MAX_WORKLET_SAMPLE_SECONDS ||
      pcm.length * pcm.numberOfChannels * Float32Array.BYTES_PER_ELEMENT >
        MAX_WORKLET_SAMPLE_BYTES
    )
      return;

    try {
      node = workletManager.createNode(
        "sample-player",
        player.context as unknown as AudioContext,
        {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        },
      );
      if (!node) return;
      node.onprocessorerror = releaseNode;
      connectToneCompatible(node, destination);
      const channels: Float32Array[] = [];
      const transfers: ArrayBuffer[] = [];
      for (let c = 0; c < pcm.numberOfChannels; c++) {
        const copy = new Float32Array(pcm.length);
        pcm.copyFromChannel(copy, c);
        channels.push(copy);
        transfers.push(copy.buffer);
      }
      node.port.postMessage({ type: "load", channels }, transfers);
    } catch (err) {
      releaseNode();
      console.warn(
        "[WorkletSampledDrum] Initialization failed, using Tone.Player.",
        err,
      );
    }
  }

  return {
    trigger(time, velocity) {
      if (
        disposed ||
        !Number.isFinite(time) ||
        !Number.isFinite(velocity) ||
        velocity <= 0
      )
        return;
      if (
        workletPlayerEnabled &&
        workletManager.ready &&
        !workletManager.fallback
      ) {
        if (node) {
          try {
            node.port.postMessage({
              type: "play",
              audioTime: time,
              amplitude: velocity * volumeLin,
            });
            return;
          } catch {
            releaseNode();
          }
        } else if (!attempted && !queued && player.loaded) {
          // Late registration or A/B switch. Schedule this hit on Tone before
          // copying any PCM. Subsequent hits can use the new node.
          queued = true;
          queueMicrotask(prepare);
        }
      }
      if (player.loaded) {
        player.volume.setValueAtTime(
          volumeDb + 20 * Math.log10(velocity),
          time,
        );
        player.start(time);
      } else {
        fallbackVoice.trigger(time, velocity);
      }
    },

    connect(dest) {
      if (disposed || dest === destination) return;
      destination = dest;
      connectToneCompatible(player, dest);
      fallbackVoice.connect(dest);
      if (node) {
        try {
          connectToneCompatible(node, dest);
        } catch {
          releaseNode();
        }
      } else {
        prepare();
      }
    },

    readWorkletStats() {
      if (!node) return Promise.resolve(null);
      if (probe) return probe;
      const port = node.port;
      const id = ++probeId;
      probe = new Promise<SamplePlayerStats | null>((resolve) => {
        const timer = setTimeout(() => finishProbe?.(null), 1000);
        finishProbe = (value) => {
          clearTimeout(timer);
          port.onmessage = null;
          finishProbe = undefined;
          probe = null;
          resolve(value);
        };
        port.onmessage = ({ data }) => {
          if (data?.type === "stats" && data.id === id) finishProbe?.(data);
        };
      });
      const request = probe;
      try {
        port.postMessage({ type: "stats", id });
      } catch {
        finishProbe?.(null);
      }
      return request;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      destination = null;
      releaseNode();
      player.dispose();
      fallbackVoice.dispose();
    },
  };
}
