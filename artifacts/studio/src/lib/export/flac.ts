// Original FLAC writer. RFC 9639 sections 8 and 9. No Web Audio or UI imports.
const BLOCK_SIZE = 4096;
const RATE_CODES = new Map([[44100, 9], [48000, 10], [88200, 1], [96000, 11]]);

export interface FlacSettings {
  sampleRate: number;
  bitDepth: 16 | 24;
  channels: number;
  frames: number;
  title: string;
  creator: string;
}

function streamHeader({ sampleRate, bitDepth, channels, frames, title, creator }: FlacSettings) {
  const text = new TextEncoder();
  const vendor = text.encode("Shotgun Ninjas Virtual Studio");
  const tags = [title && "TITLE=" + title, creator && "ARTIST=" + creator]
    .filter(Boolean).map(tag => text.encode(tag));
  const comments = tags.length ? tags.reduce((n, tag) => n + 4 + tag.length, 8 + vendor.length) : 0;
  const header = new Uint8Array(42 + (comments ? 4 + comments : 0));
  const view = new DataView(header.buffer);
  header.set([0x66, 0x4c, 0x61, 0x43, comments ? 0 : 0x80, 0, 0, 34]);
  view.setUint16(8, BLOCK_SIZE);
  view.setUint16(10, BLOCK_SIZE);
  // Frame sizes and the optional whole-stream MD5 are unknown in a one-pass stream.
  view.setUint32(18, (sampleRate << 12) | ((channels - 1) << 9) | ((bitDepth - 1) << 4) | Math.floor(frames / 2 ** 32));
  view.setUint32(22, frames);
  if (comments) {
    view.setUint32(42, 0x84000000 | comments);
    view.setUint32(46, vendor.length, true);
    header.set(vendor, 50);
    let pos = 50 + vendor.length;
    view.setUint32(pos, tags.length, true);
    pos += 4;
    for (const tag of tags) {
      view.setUint32(pos, tag.length, true);
      header.set(tag, pos + 4);
      pos += 4 + tag.length;
    }
  }
  return header;
}

const CRC16 = Uint16Array.from({ length: 256 }, (_, i) => {
  let crc = i << 8;
  for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc & 0x8000 ? 0x8005 : 0);
  return crc;
});

class Frame {
  private readonly bytes: Uint8Array<ArrayBuffer>;
  private position = 0;

  constructor(length: number, index: number, { sampleRate, channels, bitDepth }: FlacSettings) {
    // Verbatim PCM plus the frame header, subframe headers and checksums.
    this.bytes = new Uint8Array(length * channels * (bitDepth / 8) + 32);
    this.write(0xfff8, 16); // Fixed block numbering, explicit block length.
    this.write(0x70 | RATE_CODES.get(sampleRate)!, 8);
    this.write(((channels - 1) << 4) | (bitDepth === 16 ? 8 : 12), 8);
    // Frame numbers use a UTF-8-like integer code, including non-Unicode values.
    if (index < 128) {
      this.write(index, 8);
    } else {
      const size = Math.ceil((32 - Math.clz32(index) - 1) / 5);
      this.write((0xff << (8 - size)) | (index >>> (6 * (size - 1))), 8);
      for (let n = size - 2; n >= 0; n--) this.write(0x80 | ((index >>> (6 * n)) & 63), 8);
    }
    this.write(length - 1, 16);
    let crc = 0;
    for (let i = 0; i < this.position / 8; i++) {
      crc ^= this.bytes[i];
      for (let b = 0; b < 8; b++) crc = (crc << 1) ^ (crc & 0x80 ? 7 : 0);
    }
    this.write(crc, 8);
  }

  private write(value: number, bits: number) {
    while (bits > 0) {
      const free = 8 - (this.position & 7);
      const take = Math.min(free, bits);
      bits -= take;
      this.bytes[this.position >>> 3] |= ((value >>> bits) & ((1 << take) - 1)) << (free - take);
      this.position += take;
    }
  }

  channel(samples: Int32Array, depth: number) {
    const n = samples.length;
    if (samples.every(x => x === samples[0])) {
      this.write(0, 8);
      this.write(samples[0], depth);
      return;
    }

    // Compare actual Rice costs to the uncompressed subframe before writing.
    let cost = n * depth;
    let order = -1;
    let rice = 0;
    for (let p = 0; p <= 2 && p < n; p++) {
      let sum = 0;
      for (let i = p; i < n; i++) sum += residual(samples, i, p);
      const k = Math.max(0, Math.floor(Math.log2(sum / (n - p) || 1)));
      let bits = p * depth + 6 + (k > 14 ? 5 : 4) + (n - p) * (k + 1);
      for (let i = p; i < n && bits < cost; i++) bits += residual(samples, i, p) >>> k;
      if (bits < cost) {
        cost = bits;
        order = p;
        rice = k;
      }
    }
    if (order < 0) {
      this.write(2, 8); // Verbatim, e.g. high-entropy noise.
      for (let i = 0; i < n; i++) this.write(samples[i], depth);
      return;
    }
    this.write(0x10 | (order << 1), 8);
    for (let i = 0; i < order; i++) this.write(samples[i], depth);
    this.write(rice > 14 ? 1 : 0, 2);
    this.write(0, 4); // A single residual partition.
    this.write(rice, rice > 14 ? 5 : 4);
    for (let i = order; i < n; i++) {
      const r = residual(samples, i, order);
      this.position += r >>> rice; // Unary quotient, zero-filled by construction.
      this.write((1 << rice) | r, rice + 1);
    }
  }

  finish() {
    const length = Math.ceil(this.position / 8);
    if (length + 2 > this.bytes.length) throw new Error("FLAC frame exceeded its PCM bound.");
    let crc = 0;
    for (let i = 0; i < length; i++) crc = ((crc << 8) ^ CRC16[(crc >>> 8) ^ this.bytes[i]]) & 0xffff;
    this.bytes[length] = crc >>> 8;
    this.bytes[length + 1] = crc;
    return this.bytes.subarray(0, length + 2);
  }
}

function residual(x: Int32Array, i: number, order: number) {
  const error = order === 0 ? x[i] : order === 1 ? x[i] - x[i - 1] : x[i] - 2 * x[i - 1] + x[i - 2];
  return (error << 1) ^ (error >> 31);
}

/** Consume a single interleaved integer PCM batch. Keep one unfinished block
 * across calls, so long-render window joins never insert a short middle frame. */
export class FlacEncoder {
  private readonly samples: Int32Array[];
  private consumed = 0;
  private index = 0;
  private filled = 0;

  constructor(private readonly settings: FlacSettings) {
    const { channels, frames, bitDepth, sampleRate } = settings;
    if (![1, 2].includes(channels) || ![16, 24].includes(bitDepth) || !RATE_CODES.has(sampleRate) ||
        !Number.isSafeInteger(frames) || frames < 1 || frames >= 2 ** 36) {
      throw new Error("Unsupported FLAC stream settings.");
    }
    this.samples = Array.from({ length: channels }, () => new Int32Array(BLOCK_SIZE));
  }

  push(pcm: ArrayBuffer, final: boolean) {
    const { channels, frames, bitDepth } = this.settings;
    const count = pcm.byteLength / (channels * bitDepth / 8);
    if (!Number.isInteger(count) || count < 1 || count > 32768 ||
        this.consumed + count > frames || final !== (this.consumed + count === frames)) {
      throw new Error("Incomplete or oversized FLAC input.");
    }
    const parts: BlobPart[] = this.consumed ? [] : [streamHeader(this.settings)];
    const view = new DataView(pcm);
    let offset = 0;
    for (let i = 0; i < count; i++) {
      for (const channel of this.samples) {
        channel[this.filled] = bitDepth === 16 ? view.getInt16(offset, true)
          : (view.getInt8(offset + 2) << 16) | view.getUint16(offset, true);
        offset += bitDepth / 8;
      }
      this.filled++;
      this.consumed++;
      if (this.filled === BLOCK_SIZE || this.consumed === frames) {
        const frame = new Frame(this.filled, this.index++, this.settings);
        for (const channel of this.samples) frame.channel(channel.subarray(0, this.filled), bitDepth);
        parts.push(frame.finish());
        this.filled = 0;
      }
    }
    return new Blob(parts, { type: "audio/flac" });
  }
}
