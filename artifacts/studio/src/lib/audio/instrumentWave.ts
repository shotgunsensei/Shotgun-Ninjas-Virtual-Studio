export interface InstrumentWaveInfo {
  sampleRate: number;
  frames: number;
  channels: number;
  embeddedLoop: boolean;
}

interface WaveLayout extends InstrumentWaveInfo {
  codec: number;
  bits: number;
  dataOffset: number;
}

const waveInfo = new WeakMap<Blob, Promise<WaveLayout>>();

export function inspectInstrumentWave(file: Blob, name: string): Promise<WaveLayout> {
  const existing = waveInfo.get(file);
  if (existing) return existing;
  const pending = readWave(file, name);
  waveInfo.set(file, pending);
  void pending.catch(() => waveInfo.delete(file));
  return pending;
}

/** Inspect headers in bounded slices before asking the browser to allocate PCM. */
async function readWave(file: Blob, name: string): Promise<WaveLayout> {
  const fail = (): never => { throw new Error(`"${name}" must be a complete mono or stereo PCM WAV file.`); };
  const header = new DataView(await file.slice(0, 12).arrayBuffer());
  if (header.byteLength !== 12 || header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57415645) fail();
  const limit = header.getUint32(4, true) + 8;
  if (limit > file.size || limit < 12) fail();
  let format: { sampleRate: number; channels: number; frameBytes: number; codec: number; bits: number } | undefined;
  let dataBytes = 0;
  let dataOffset = 0;
  let embeddedLoop = false;
  let offset = 12;
  for (let inspected = 0; offset + 8 <= limit && inspected < 128; inspected++) {
    const chunk = new DataView(await file.slice(offset, offset + 8).arrayBuffer());
    const length = chunk.getUint32(4, true);
    const position = offset + 8;
    const end = position + length;
    // Some 24-bit mono writers omit the alignment byte after the very last
    // data chunk. Require every declared byte and complete frames either way.
    const finalData = chunk.getUint32(0) === 0x64617461 && end === limit && limit === file.size;
    offset = finalData ? end : end + length % 2;
    if (offset > limit) fail();
    switch (chunk.getUint32(0)) {
      case 0x666d7420: {
        if (length < 16 || format) fail();
        const fmt = new DataView(await file.slice(position, position + 16).arrayBuffer());
        const codec = fmt.getUint16(0, true);
        const channels = fmt.getUint16(2, true);
        const sampleRate = fmt.getUint32(4, true);
        const frameBytes = fmt.getUint16(12, true);
        const bits = fmt.getUint16(14, true);
        if (!((codec === 1 && [8, 16, 24, 32].includes(bits)) || (codec === 3 && bits === 32)) ||
            ![1, 2].includes(channels) || sampleRate < 8000 || sampleRate > 192000 ||
            frameBytes !== channels * bits / 8) fail();
        format = { channels, sampleRate, frameBytes, codec, bits };
        break;
      }
      case 0x64617461:
        if (dataBytes) fail();
        dataBytes = length;
        dataOffset = position;
        break;
      case 0x736d706c: {
        if (length < 36) fail();
        const smpl = new DataView(await file.slice(position + 28, position + 32).arrayBuffer());
        embeddedLoop ||= smpl.getUint32(0, true) > 0;
        break;
      }
    }
  }
  if (offset !== limit || !format || dataBytes < format.frameBytes || dataBytes % format.frameBytes) return fail();
  return { ...format, dataOffset, frames: dataBytes / format.frameBytes, embeddedLoop };
}

export function instrumentPcmBytes(info: InstrumentWaveInfo, sampleRate: number): number {
  return Math.ceil(info.frames * sampleRate / info.sampleRate) * info.channels * Float32Array.BYTES_PER_ELEMENT;
}

// Do not double resident memory by upsampling a standard-rate master before playback.
// AudioBufferSourceNode already converts to the destination rate. The decoder
// never starts rendering and is scoped to the owning live or export context.
const decoders = new WeakMap<BaseAudioContext, OfflineAudioContext>();
export function instrumentRate(source: number, target: number) {
  return source <= 48000 && target > 48000 ? 48000 : target;
}
export function instrumentDecoder(owner: BaseAudioContext, source: number) {
  if (instrumentRate(source, owner.sampleRate) === owner.sampleRate) return owner;
  let decoder = decoders.get(owner);
  if (!decoder) {
    decoder = new OfflineAudioContext(1, 1, 48000);
    decoders.set(owner, decoder);
  }
  return decoder;
}
