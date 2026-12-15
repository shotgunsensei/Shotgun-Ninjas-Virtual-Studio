/**
 * Arrangement clips already have a fader, filter and metering downstream.
 * The transport supplies absolute context times. Keep one source per start,
 * including starts issued ahead of a loop seam, without another gain graph.
 */
export class ClipPlayer {
  private data?: AudioBuffer;
  private sources = new Set<AudioBufferSourceNode>();
  private last?: AudioBufferSourceNode;
  private disposed = false;
  private nextSeam?: number;

  finishCycle() {
    if (this.nextSeam !== undefined) {
      try { this.last?.stop(this.nextSeam); } catch { /* already stopped */ }
      this.nextSeam = undefined;
    }
  }
  readonly buffer = {
    get: () => this.data,
    set: (buffer: AudioBuffer) => { if (!this.disposed) this.data = buffer; },
  };

  constructor(private readonly input: AudioNode) {}
  get loaded() { return !!this.data; }

  start(time: number, offset: number, duration: number, cycle = 0) {
    const data = this.data;
    if (!data || this.disposed || offset >= data.duration || duration <= 0) return;
    // Reuse one native loop only when the region and transport cycle match
    // to within a sample. Renew the finite stop on each transport callback.
    // A missed JS deadline then has one cycle of grace without a second timer.
    const span = Math.min(duration, data.duration-offset);
    const tolerance = 1 / data.sampleRate;
    const exact = cycle > 0 && Math.abs(span-cycle) < tolerance;
    if (exact && this.last && this.nextSeam !== undefined && Math.abs(time-this.nextSeam) < tolerance) {
      this.nextSeam += span;
      this.last.stop(this.nextSeam+span);
      return;
    }
    const source = this.input.context.createBufferSource();
    const release = () => {
      source.onended = null;
      source.disconnect();
      this.sources.delete(source);
      if (this.last === source) this.last = undefined;
    };
    try {
      source.buffer = data;
      source.connect(this.input);
      source.onended = release;
      if (exact) {
        source.loopStart = offset;
        source.loopEnd = offset+span;
        source.loop = true;
        source.start(time, offset);
        source.stop(time+span*2);
      } else source.start(time, offset, span);
    } catch (error) {
      release();
      throw error;
    }
    // The next occurrence of a region replaces any overhang of that region.
    // Never move an earlier scheduled cut when a third occurrence is queued.
    try { this.last?.stop(time); } catch { /* already ended */ }
    this.nextSeam = exact ? time+span : undefined;
    this.last = source;
    this.sources.add(source);
  }

  stop() {
    for (const source of this.sources) {
      source.onended = null;
      try { source.stop(); } catch { /* already ended */ }
      source.disconnect();
    }
    this.nextSeam = undefined;
    this.sources.clear();
    this.last = undefined;
  }

  dispose() {
    this.disposed = true;
    this.stop();
    this.data = undefined;
  }
}
