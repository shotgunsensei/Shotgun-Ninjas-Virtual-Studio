/** Small structural contract shared by Tone meters and native Web Audio meters. */
export interface LevelMeter {
  getValue(): number | number[] | Float32Array;
}

export interface StereoSignalLevels {
  peakDb: [number, number];
  rmsDb: [number, number];
}

export function measureSignalWindow(samples: ArrayLike<number>): { peakDb: number; rmsDb: number } {
  let peak = 0;
  let squares = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    peak = Math.max(peak, Math.abs(sample));
    squares += sample * sample;
  }
  return { peakDb: 20 * Math.log10(peak), rmsDb: 10 * Math.log10(squares / Math.max(1, samples.length)) };
}

/** A post-fader observation tap. Allocate the analysers only when read. */
export function createStereoSignalMeter(output: () => AudioNode) {
  let source: AudioNode | undefined;
  let splitter: ChannelSplitterNode | undefined;
  let analysers: [AnalyserNode, AnalyserNode] | undefined;
  let buffer: Float32Array<ArrayBuffer> | undefined;
  const levels: StereoSignalLevels = { peakDb: [-Infinity, -Infinity], rmsDb: [-Infinity, -Infinity] };
  function getLevels(): StereoSignalLevels {
    if (!analysers) {
      source = output();
      splitter = source.context.createChannelSplitter(2);
      analysers = [source.context.createAnalyser(), source.context.createAnalyser()];
      for (const [index, analyser] of analysers.entries()) {
        analyser.fftSize = 1024;
        splitter.connect(analyser, index);
      }
      source.connect(splitter);
      buffer = new Float32Array(analysers[0].fftSize);
    }
    for (const [index, analyser] of analysers.entries()) {
      analyser.getFloatTimeDomainData(buffer!);
      const measured = measureSignalWindow(buffer!);
      levels.peakDb[index] = measured.peakDb;
      levels.rmsDb[index] = measured.rmsDb;
    }
    return levels;
  }
  return {
    getLevels,
    getValue: () => getLevels().peakDb,
    dispose() {
      if (source && splitter) {
        try { source.disconnect(splitter); } catch { /* source already disposed */ }
      }
      splitter?.disconnect();
      source = undefined;
      splitter = undefined;
      analysers = undefined;
      buffer = undefined;
    },
  };
}
