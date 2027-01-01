/** One slot per scheduled hit. PCM is decoded on the main thread at the context rate. */
export const MAX_WORKLET_SAMPLE_SECONDS = 5;
export const MAX_WORKLET_SAMPLE_BYTES = 8 * 1024 * 1024;
export const SAMPLE_QUEUE_SIZE = 128;
export const SAMPLE_VOICES = 16;

export interface SamplePlayerStats {
  type: "stats";
  pending: number;
  active: number;
  peakVoices: number;
  starts: number;
  late: number;
  maxLateFrames: number;
  overflows: number;
  stolen: number;
  rejected: number;
  discontinuities: number;
  lastQuantum: number;
  renderedFrames: number;
  peakPending: number;
  pcmBytes: number;
  measuredBlocks: number;
  overBudget: number | null;
  maxBlockMs: number | null;
}

// Bundled into the manager's existing Blob. Use this exact same code in the
// deterministic frame tests. Only the port handler returns diagnostic snapshots.
export const SAMPLE_PROCESSOR_CODE = /* js */ `
class SamplePlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.closed = false;
    this.channels = null;
    this.queue = Array.from({length: ${SAMPLE_QUEUE_SIZE}}, () => ({frame: 0, amp: 0, rate: 1}));
    this.voices = Array.from({length: ${SAMPLE_VOICES}}, () => ({pos: 0, amp: 0, rate: 1}));
    this.pending = this.active = this.peakVoices = 0;
    this.starts = this.late = this.maxLateFrames = 0;
    this.overflows = this.stolen = this.rejected = 0;
    this.discontinuities = this.lastQuantum = this.renderedFrames = 0;
    this.nextFrame = -1;
    this.peakPending = this.measuredBlocks = this.overBudget = this.maxBlockMs = 0;
    // AudioWorkletGlobalScope does not always expose a monotonic wall timer.
    // Never substitute currentTime, which is constant during a callback.
    this.timer = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance : null;
    this.port.onmessage = (e) => this.receive(e.data);
  }

  receive(d) {
    if (this.closed || !d) return;
    if (d.type === 'play') {
      const frame = Math.round(d.audioTime * sampleRate);
      const amp = d.amplitude ?? 1;
      const rate = d.playbackRate ?? 1;
      if (!this.channels || !Number.isFinite(d.audioTime) || !Number.isSafeInteger(frame) ||
          frame < 0 || !Number.isFinite(amp) || amp < 0 || amp > 8 ||
          !Number.isFinite(rate) || rate < 0.0625 || rate > 16) {
        this.rejected++;
        return;
      }
      if (amp === 0) return;
      if (this.pending === this.queue.length) {
        this.overflows++;
        return;
      }
      // Latest first, stable for equal times. Insert on receipt so dispatch
      // during process() only reads from the end and decrements a count.
      let i = this.pending++;
      if (this.pending > this.peakPending) this.peakPending = this.pending;
      const slot = this.queue[i];
      while (i > 0 && this.queue[i - 1].frame <= frame) {
        this.queue[i] = this.queue[i - 1];
        i--;
      }
      slot.frame = frame;
      slot.rate = rate;
      slot.amp = amp;
      this.queue[i] = slot;
    } else if (d.type === 'load') {
      const data = d.channels;
      if (!Array.isArray(data) || data.length < 1 || data.length > 2 ||
          !(data[0] instanceof Float32Array) || !data[0].length ||
          data[0].length > sampleRate * ${MAX_WORKLET_SAMPLE_SECONDS} ||
          data[0].byteLength * data.length > ${MAX_WORKLET_SAMPLE_BYTES} ||
          (data.length === 2 && (!(data[1] instanceof Float32Array) || data[1].length !== data[0].length))) {
        this.rejected++;
        return;
      }
      this.pending = this.active = 0;
      this.channels = data;
    } else if (d.type === 'stop') {
      this.pending = this.active = 0;
    } else if (d.type === 'dispose') {
      this.pending = this.active = 0;
      this.channels = null;
      this.closed = true;
      this.port.onmessage = null;
      this.port.close();
    } else if (d.type === 'stats') {
      this.port.postMessage({
        type: 'stats', id: d.id, pending: this.pending, active: this.active,
        peakVoices: this.peakVoices, starts: this.starts, late: this.late,
        maxLateFrames: this.maxLateFrames, overflows: this.overflows,
        stolen: this.stolen, rejected: this.rejected,
        discontinuities: this.discontinuities, lastQuantum: this.lastQuantum,
        renderedFrames: this.renderedFrames, peakPending: this.peakPending,
        pcmBytes: this.channels ? this.channels[0].byteLength * this.channels.length : 0,
        measuredBlocks: this.measuredBlocks,
        overBudget: this.measuredBlocks ? this.overBudget : null,
        maxBlockMs: this.measuredBlocks ? this.maxBlockMs : null
      });
    }
  }

  start(hit, frame) {
    // Preserve the transient for a late arrival, but count the missed deadline.
    if (hit.frame < frame) {
      this.late++;
      this.maxLateFrames = Math.max(this.maxLateFrames, frame - hit.frame);
    }
    if (this.active === this.voices.length) {
      // Oldest first, including multiple attacks on the same frame.
      const oldest = this.voices[0];
      for (let i = 1; i < this.active; i++) this.voices[i - 1] = this.voices[i];
      this.voices[--this.active] = oldest;
      this.stolen++;
    }
    const voice = this.voices[this.active++];
    voice.amp = hit.amp;
    voice.rate = hit.rate;
    voice.pos = 0;
    this.starts++;
    this.peakVoices = Math.max(this.peakVoices, this.active);
  }

  render(out, from, end) {
    const left = this.channels[0];
    const right = this.channels[1] || left;
    let kept = 0;
    for (let i = 0; i < this.active; i++) {
      const voice = this.voices[i];
      let pos = voice.pos;
      for (let n = from; n < end && pos < left.length; n++, pos += voice.rate) {
        const base = Math.floor(pos);
        const mix = pos - base;
        const a = voice.amp * (1 - mix);
        const b = voice.amp * mix;
        const next = base + 1;
        out[0][n] += left[base] * a + (next < left.length ? left[next] * b : 0);
        if (out[1]) out[1][n] += right[base] * a + (next < left.length ? right[next] * b : 0);
      }
      if (pos < left.length) {
        voice.pos = pos;
        // Compact the active prefix without allocating or reordering survivors.
        this.voices[i] = this.voices[kept];
        this.voices[kept++] = voice;
      }
    }
    this.active = kept;
  }

  process(_inputs, outputs) {
    if (this.closed) return false;
    const out = outputs[0];
    if (!out || !out[0]) return true;
    const size = out[0].length;
    const start = this.timer ? this.timer.now() : 0;
    for (let c = 0; c < out.length; c++) out[c].fill(0);
    if (this.nextFrame >= 0 && currentFrame !== this.nextFrame) this.discontinuities++;
    this.lastQuantum = size;
    this.renderedFrames += size;
    this.nextFrame = currentFrame + size;
    if (!this.channels) return true;
    let offset = 0;
    while (this.pending > 0) {
      const hit = this.queue[this.pending - 1];
      if (hit.frame >= this.nextFrame) break;
      const first = Math.max(0, hit.frame - currentFrame);
      if (first > offset && this.active) this.render(out, offset, first);
      this.start(hit, currentFrame + first);
      this.pending--;
      offset = first;
    }
    if (this.active) this.render(out, offset, size);
    if (this.timer) {
      const elapsed = this.timer.now() - start;
      this.measuredBlocks++;
      if (elapsed > this.maxBlockMs) this.maxBlockMs = elapsed;
      if (elapsed * sampleRate > 1000 * size) this.overBudget++;
    }
    return true;
  }
}
registerProcessor('sn-sample-player', SamplePlayerProcessor);
`;
