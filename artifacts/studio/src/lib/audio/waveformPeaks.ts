import { assertSampleImportAllowed } from "../storage/performanceGuards";

interface WaveformLevel {
  mins: Float32Array;
  maxes: Float32Array;
}

export interface WaveformPeaks {
  levels: WaveformLevel[];
  durationSec: number;
}

const peakCache = new WeakMap<Blob, Promise<WaveformPeaks>>();
const MAX_PEAK_POINTS = 8192;
const MIN_PEAK_POINTS = 128;
let decodeQueue: Promise<void> = Promise.resolve();

export function getWaveformPeaks(blob: Blob): Promise<WaveformPeaks> {
  let pending = peakCache.get(blob);
  if (!pending) {
    pending = decodeQueue.then(() => buildPeaks(blob));
    peakCache.set(blob, pending);
    decodeQueue = pending.then(
      () => undefined,
      () => { peakCache.delete(blob); },
    );
  }
  return pending;
}

export function waveformLevelForView(peaks: WaveformPeaks, visibleFraction: number, columns: number) {
  return peaks.levels.find(({ mins }) => mins.length * visibleFraction >= columns) ?? peaks.levels.at(-1)!;
}

export function drawWaveformPeaks(
  canvas: HTMLCanvasElement,
  peaks: WaveformPeaks,
  options: {
    offsetSec?: number;
    durationSec?: number;
    color?: string;
    reversed?: boolean;
  } = {},
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = options.color ?? "rgba(0, 200, 255, 0.6)";

  const duration = Math.max(0.001, peaks.durationSec);
  const startRatio = Math.max(0, Math.min(1, (options.offsetSec ?? 0) / duration));
  const endRatio = Math.max(
    startRatio,
    Math.min(1, ((options.offsetSec ?? 0) + (options.durationSec ?? duration)) / duration),
  );
  if (endRatio <= startRatio) return;
  const { mins, maxes } = waveformLevelForView(peaks, endRatio - startRatio, w);
  const startPeak = Math.floor(startRatio * mins.length);
  const endPeak = Math.max(startPeak + 1, Math.ceil(endRatio * mins.length));
  const span = endPeak - startPeak;

  for (let x = 0; x < w; x++) {
    const a = startPeak + Math.floor((x / w) * span);
    const b = startPeak + Math.max(a + 1 - startPeak, Math.floor(((x + 1) / w) * span));
    let min = 1;
    let max = -1;
    for (let i = a; i < Math.min(endPeak, b); i++) {
      const index = options.reversed ? mins.length - 1 - i : i;
      min = Math.min(min, mins[index]);
      max = Math.max(max, maxes[index]);
    }
    const y1 = ((1 - max) / 2) * h;
    const y2 = ((1 - min) / 2) * h;
    ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1));
  }
}

export async function calculateWaveformPeaks(data: Float32Array, durationSec: number): Promise<WaveformPeaks> {
  const count = Math.min(MAX_PEAK_POINTS, 2 ** Math.floor(Math.log2(Math.max(1, data.length))));
  const mins = new Float32Array(count);
  const maxes = new Float32Array(count);
  let sliceStarted = performance.now();
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * data.length / count);
    const end = Math.floor((i + 1) * data.length / count);
    let min = data[start] ?? 0;
    let max = min;
    for (let frame = start + 1; frame < end; frame++) {
      min = Math.min(min, data[frame]);
      max = Math.max(max, data[frame]);
    }
    mins[i] = min;
    maxes[i] = max;
    if (i % 128 === 127 && performance.now() - sliceStarted >= 8) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      sliceStarted = performance.now();
    }
  }

  const levels = [{ mins, maxes }];
  while (levels.at(-1)!.mins.length > MIN_PEAK_POINTS) {
    const source = levels.at(-1)!;
    const length = source.mins.length / 2;
    const level = { mins: new Float32Array(length), maxes: new Float32Array(length) };
    for (let i = 0; i < length; i++) {
      level.mins[i] = Math.min(source.mins[2 * i], source.mins[2 * i + 1]);
      level.maxes[i] = Math.max(source.maxes[2 * i], source.maxes[2 * i + 1]);
    }
    levels.push(level);
  }
  return { levels: levels.reverse(), durationSec };
}

async function buildPeaks(blob: Blob): Promise<WaveformPeaks> {
  assertSampleImportAllowed(blob);
  const ac = new (window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  try {
    const arr = await blob.arrayBuffer();
    const buf = await ac.decodeAudioData(arr);
    return await calculateWaveformPeaks(buf.getChannelData(0), buf.duration);
  } finally {
    await ac.close();
  }
}
