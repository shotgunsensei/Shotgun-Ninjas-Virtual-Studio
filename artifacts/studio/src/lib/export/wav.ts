export const WAV_SAMPLE_RATES = [44100, 48000, 88200, 96000] as const;
export const WAV_BIT_DEPTHS = [16, 24, 32] as const;
export const DEFAULT_EXPORT_SAMPLE_RATE = WAV_SAMPLE_RATES[0];
export const DEFAULT_EXPORT_TAIL_SECONDS = 3;
export const WAV_METADATA_MAX_LENGTH = 120;

export type WavSampleRate = typeof WAV_SAMPLE_RATES[number];
export type WavBitDepth = typeof WAV_BIT_DEPTHS[number];

export interface WavMetadata {
  title?: string;
  creator?: string;
}

export interface WavExportOptions {
  sampleRate?: WavSampleRate;
  bitDepth?: WavBitDepth;
  normalize?: boolean;
  dither?: boolean;
  metadata?: WavMetadata;
}

type PcmSource = Pick<AudioBuffer, "sampleRate" | "length" | "numberOfChannels" | "getChannelData">;

const NORMALIZED_PEAK = 10 ** (-1 / 20);
const FRAMES_PER_CHUNK = 32_768;

export function wavFileSize(frames: number, channels: number, bitDepth: WavBitDepth, metadata?: WavMetadata): number {
  const dataSize = frames * channels * (bitDepth / 8);
  return (bitDepth === 32 ? 58 : 44) + dataSize + dataSize % 2 + (encodeMetadata(metadata)?.length ?? 0);
}

export function waveHeader(
  frames: number, channels: number, sampleRate: number, bitDepth: WavBitDepth, metadata?: Uint8Array,
): ArrayBuffer {
  const floatingPoint = bitDepth === 32;
  const blockAlign = channels * (bitDepth / 8);
  const dataSize = frames * blockAlign;
  const extraBytes = metadata?.length ?? 0;
  const fileSize = wavFileSize(frames, channels, bitDepth) + extraBytes;
  const bytes = new ArrayBuffer((floatingPoint ? 58 : 44) + extraBytes);
  const header = new DataView(bytes);
  writeChunkId(header, 0, "RIFF");
  header.setUint32(4, fileSize - 8, true);
  writeChunkId(header, 8, "WAVE");
  writeChunkId(header, 12, "fmt ");
  header.setUint32(16, floatingPoint ? 18 : 16, true);
  header.setUint16(20, floatingPoint ? 3 : 1, true);
  header.setUint16(22, channels, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * blockAlign, true);
  header.setUint16(32, blockAlign, true);
  header.setUint16(34, bitDepth, true);
  if (floatingPoint) {
    header.setUint16(36, 0, true); // WAVEFORMATEX extension size.
    writeChunkId(header, 38, "fact");
    header.setUint32(42, 4, true);
    header.setUint32(46, frames, true);
  }
  const metadataOffset = floatingPoint ? 50 : 36;
  if (metadata) new Uint8Array(bytes, metadataOffset, extraBytes).set(metadata);
  const dataChunk = metadataOffset + extraBytes;
  writeChunkId(header, dataChunk, "data");
  header.setUint32(dataChunk + 4, dataSize, true);
  return bytes;
}

function writeChunkId(view: DataView, offset: number, id: string): void {
  for (let i = 0; i < id.length; i++) view.setUint8(offset + i, id.charCodeAt(i));
}

function cleanMetadataText(value: string | undefined): string {
  if (typeof value !== "string") return "";
  return value.slice(0, WAV_METADATA_MAX_LENGTH)
    .replace(/[\uD800-\uDBFF]$/, "")
    .replace(/[\u0000-\u001F\u007F-\u009F]+/g, " ")
    .trim();
}

/** RIFF INFO subchunks contain even-aligned, NUL-terminated text. */
function encodeMetadata(metadata?: WavMetadata): Uint8Array<ArrayBuffer> | undefined {
  const title = cleanMetadataText(metadata?.title);
  const creator = cleanMetadataText(metadata?.creator);
  if (!title && !creator) return;
  const utf8 = new TextEncoder();
  const tags = [...(title ? [{ id: "INAM", text: utf8.encode(title) }] : []),
    ...(creator ? [{ id: "IART", text: utf8.encode(creator) }] : [])];
  const listLength = 4 + tags.reduce((size, { text }) => size + 8 + text.length + 1 + (text.length + 1) % 2, 0);
  // ASCII is compatible with the default RIFF code page. Declare UTF-8 for other text.
  const csetLength = /[^\x20-\x7e]/.test(title + creator) ? 16 : 0;
  const bytes = new Uint8Array(csetLength + 8 + listLength);
  const view = new DataView(bytes.buffer);
  if (csetLength) {
    writeChunkId(view, 0, "CSET");
    view.setUint32(4, 8, true);
    view.setUint16(8, 65001, true);
  }
  writeChunkId(view, csetLength, "LIST");
  view.setUint32(csetLength + 4, listLength, true);
  writeChunkId(view, csetLength + 8, "INFO");
  let offset = csetLength + 12;
  for (const { id, text } of tags) {
    const length = text.length + 1;
    writeChunkId(view, offset, id);
    view.setUint32(offset + 4, length, true);
    bytes.set(text, offset + 8);
    offset += 8 + length + length % 2;
  }
  return bytes;
}

function quantizeSample(value: number, negativeScale: number, dither: number, round: boolean): number {
  const positiveScale = negativeScale - 1;
  const scaled = value * (value < 0 ? negativeScale : positiveScale) + dither;
  return Math.max(-negativeScale, Math.min(positiveScale, round ? Math.round(scaled) : Math.trunc(scaled)));
}

/** Fixed seed makes opt-in TPDF repeatable without coupling stereo channels. */
function ditherGenerator(): () => number {
  let state = 0x842a149b;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  return () => random() - random();
}

/** Encode channel views directly and avoid a second render-sized ArrayBuffer. */
export async function encodeWav(
  source: PcmSource,
  firstFrame: number,
  options: WavExportOptions = {},
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
  format: "wav" | "flac" = "wav",
): Promise<{ blob: Blob; sourcePeak: number; nonFiniteSamples: number }> {
  signal?.throwIfAborted();
  const { numberOfChannels, length, sampleRate } = source;
  if (!Number.isSafeInteger(firstFrame) || firstFrame < 0) throw new Error("Invalid first PCM frame.");
  return encodeWavWindows(length - firstFrame, sampleRate, numberOfChannels, async function* () {
    yield Array.from({ length: numberOfChannels }, (_, c) => source.getChannelData(c).subarray(firstFrame));
  }, options, onProgress, signal, format);
}

/** Pull bounded planar PCM windows. One header, peak, dither sequence and
 * padding byte belong to the whole file, regardless of window boundaries.
 * Normalization replays the source instead of keeping all PCM in memory. */
export async function encodeWavWindows(
  frames: number,
  sampleRate: number,
  numberOfChannels: number,
  windows: () => AsyncIterable<readonly Float32Array[]>,
  options: WavExportOptions = {},
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
  format: "wav" | "flac" = "wav",
): Promise<{ blob: Blob; sourcePeak: number; nonFiniteSamples: number }> {
  signal?.throwIfAborted();
  const { bitDepth = 16, normalize = false, dither = false } = options;
  if (format === "flac" && bitDepth === 32) throw new Error("Choose 16-bit or 24-bit PCM for FLAC.");
  if (format === "flac" && !WAV_SAMPLE_RATES.some(rate => rate === sampleRate)) {
    throw new Error("Choose a supported FLAC sample rate.");
  }
  const metadata = format === "wav" ? encodeMetadata(options.metadata) : undefined;
  const fileSize = wavFileSize(frames, numberOfChannels, bitDepth) + (metadata?.length ?? 0);
  if (!WAV_BIT_DEPTHS.includes(bitDepth) || ![1, 2].includes(numberOfChannels) ||
    !Number.isSafeInteger(frames) || frames < 1 ||
    !Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000 ||
    fileSize - 8 > 0xffffffff) {
    throw new Error(format === "flac" ? "This mix exceeds the supported FLAC input limits."
      : "The rendered PCM cannot be stored as a supported RIFF WAV file.");
  }
  if (dither && bitDepth === 32) throw new Error("Dither is available for 16-bit and 24-bit PCM only.");

  async function* chunks() {
    let cursor = 0;
    for await (const channels of windows()) {
      signal?.throwIfAborted();
      const length = channels[0]?.length;
      if (channels.length !== numberOfChannels || !length || cursor + length > frames ||
          channels.some(data => data.length !== length)) {
        throw new Error("The rendered PCM has incomplete channels.");
      }
      for (let first = 0; first < length; first += FRAMES_PER_CHUNK) {
        const end = Math.min(length, first + FRAMES_PER_CHUNK);
        cursor += end - first;
        yield { channels, first, end, cursor };
      }
    }
    if (cursor !== frames) throw new Error("The rendered PCM has incomplete channels.");
  }

  let sourcePeak = 0;
  let nonFiniteSamples = 0;
  const totalWork = normalize ? 2 * frames : frames;
  const reportChunk = async (work: number) => {
    onProgress?.(Math.min(0.99, work / totalWork));
    signal?.throwIfAborted();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    signal?.throwIfAborted();
  };
  if (normalize) {
    for await (const { channels, first, end, cursor } of chunks()) {
      for (const channel of channels) {
        for (let frame = first; frame < end; frame++) {
          if (Number.isFinite(channel[frame])) sourcePeak = Math.max(sourcePeak, Math.abs(channel[frame]));
        }
      }
      await reportChunk(cursor);
    }
  }
  const gain = normalize && sourcePeak > 0 ? NORMALIZED_PEAK / sourcePeak : 1;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numberOfChannels * bytesPerSample;
  const noise = dither ? ditherGenerator() : undefined;
  const flac = format === "flac" && bitDepth !== 32
    ? (await import("./flacJob")).startFlacJob({
        frames, channels: numberOfChannels, sampleRate, bitDepth,
        title: cleanMetadataText(options.metadata?.title), creator: cleanMetadataText(options.metadata?.creator),
      }, signal)
    : undefined;
  const parts: BlobPart[] = flac ? [] : [waveHeader(frames, numberOfChannels, sampleRate, bitDepth, metadata)];
  try {
    for await (const { channels, first, end, cursor } of chunks()) {
      const bytes = new ArrayBuffer((end - first) * blockAlign);
      const view = new DataView(bytes);
      let offset = 0;
      for (let frame = first; frame < end; frame++) {
        for (const channel of channels) {
          let sample = channel[frame];
          if (!Number.isFinite(sample)) {
            nonFiniteSamples++;
            sample = 0;
          } else if (!normalize) {
            sourcePeak = Math.max(sourcePeak, Math.abs(sample));
          }
          sample *= gain;
          if (bitDepth === 32) {
            view.setFloat32(offset, sample, true);
          } else if (bitDepth === 24) {
            const word = quantizeSample(sample, 0x800000, noise?.() ?? 0, true);
            view.setUint8(offset, word & 0xff);
            view.setUint8(offset + 1, (word >> 8) & 0xff);
            view.setUint8(offset + 2, (word >> 16) & 0xff);
          } else {
            // Preserve the historical quantization of un-dithered 16-bit exports.
            view.setInt16(offset, quantizeSample(sample, 0x8000, noise?.() ?? 0, dither), true);
          }
          offset += bytesPerSample;
        }
      }
      // Each Blob owns its small segment. Joining Blobs avoids retaining a
      // second contiguous copy of the entire encoded mix while it is assembled.
      parts.push(flac ? await flac.push(bytes, cursor === frames) : new Blob([bytes]));
      if (cursor < frames) await reportChunk(cursor + (normalize ? frames : 0));
    }
  } finally {
    flac?.dispose();
  }
  if (!flac && (frames * blockAlign) % 2) parts.push(new ArrayBuffer(1));
  signal?.throwIfAborted();
  const blob = new Blob(parts, { type: flac ? "audio/flac" : "audio/wav" });
  if (!flac && blob.size !== fileSize) throw new Error("The encoded WAV has an invalid length.");
  onProgress?.(1);
  signal?.throwIfAborted();
  return { blob, sourcePeak, nonFiniteSamples };
}
