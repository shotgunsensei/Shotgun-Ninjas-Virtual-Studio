// Loaded as a module in Studio's existing AudioWorkletGlobalScope.
// The UI owns the buffer pool. One message per block, never one per sample.
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions: { blocks, channels, maximumFrames } }) {
    super();
    this.blocks = blocks;
    this.channels = channels;
    this.maximumFrames = maximumFrames;
    this.count = 0;
    this.used = 0;
    this.first = Infinity;
    this.last = Infinity;
    this.finished = false;
    this.port.onmessage = ({ data }) => {
      if (this.finished) return;
      if (data.type === "arm") {
        this.first = data.first;
        this.last = data.last;
      } else if (data.type === "return") {
        this.blocks.push(data.block);
      } else if (data.type === "stop") {
        this.finish(data.reason);
      } else if (data.type === "cancel") {
        this.finished = true;
        this.port.close();
      }
    };
  }

  flush() {
    if (!this.used) return;
    const block = this.blocks.pop();
    this.port.postMessage({ type: "block", block, bytes: this.used }, [
      block.buffer,
    ]);
    this.used = 0;
  }

  finish(reason) {
    this.flush();
    this.finished = true;
    this.port.postMessage({ type: "done", frames: this.count, reason });
    this.port.close();
    return false;
  }

  process(inputs, outputs) {
    if (this.finished) return false;
    // Leave the output silent. Monitoring has its own explicit connection.
    const end = currentFrame + outputs[0][0].length;
    if (end <= this.first) return true;
    if (currentFrame > this.first + this.count) return this.finish("clock");
    const input = inputs[0];
    if (!input?.length) return this.finish("input");
    const from = Math.max(0, this.first - currentFrame);
    const to = Math.min(end, this.last) - currentFrame;
    for (let i = from; i < to; i++) {
      const block = this.blocks[this.blocks.length - 1];
      if (!block) return this.finish("backpressure");
      for (let c = 0; c < this.channels; c++) {
        const value = input[c][i];
        const sample = Math.round(
          Math.min(1, Math.max(-1, value)) * (value < 0 ? 8388608 : 8388607),
        );
        block[this.used++] = sample;
        block[this.used++] = sample >> 8;
        block[this.used++] = sample >> 16;
      }
      this.count++;
      if (this.used === block.length) this.flush();
      if (
        this.count === this.maximumFrames &&
        this.first + this.count < this.last
      ) {
        return this.finish("capacity");
      }
    }
    if (end >= this.last) return this.finish();
    return true;
  }
}
registerProcessor("sn-pcm-capture", PcmCaptureProcessor);
