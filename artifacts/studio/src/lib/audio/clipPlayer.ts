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
  readonly buffer = {
    get: () => this.data,
    set: (buffer: AudioBuffer) => { if (!this.disposed) this.data = buffer; },
  };

  constructor(private readonly input: AudioNode) {}
  get loaded() { return !!this.data; }

  start(time: number, offset: number, duration: number) {
    const data = this.data;
    if (!data || this.disposed || offset >= data.duration || duration <= 0) return;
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
      source.start(time, offset, Math.min(duration, data.duration - offset));
    } catch (error) {
      release();
      throw error;
    }
    // The next occurrence of a region replaces any overhang of that region.
    // Never move an earlier scheduled cut when a third occurrence is queued.
    try { this.last?.stop(time); } catch { /* already ended */ }
    this.last = source;
    this.sources.add(source);
  }

  stop() {
    for (const source of this.sources) {
      source.onended = null;
      try { source.stop(); } catch { /* already ended */ }
      source.disconnect();
    }
    this.sources.clear();
    this.last = undefined;
  }

  dispose() {
    this.disposed = true;
    this.stop();
    this.data = undefined;
  }
}
