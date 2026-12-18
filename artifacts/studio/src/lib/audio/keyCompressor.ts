// Feed-forward stereo-linked, mean-absolute detector. Rectify each channel
// before downmixing so equal opposite-polarity channels never cancel the key.
// Control values are reductions from unity. The key never reaches the output.
const levelScale = 256;
export const keySensitivity = (threshold: number) =>
  10 ** (-threshold / 20) / levelScale;
let reduction: Float32Array<ArrayBuffer> | undefined;
function transfer() {
  if (!reduction) {
    reduction = new Float32Array(65537);
    for (let i = 0; i < reduction.length; i++) {
      const ratio = Math.abs((i - 32768) / 32768) * levelScale;
      reduction[i] = ratio <= 1 ? 0 : ratio ** -0.75 - 1;
    }
  }
  return reduction;
}

export function createKeyCompressor(context: BaseAudioContext) {
  const linked = new Set<AudioNode>();
  const align = context.createDelay(1);
  const rectifier = context.createWaveShaper();
  rectifier.curve = new Float32Array([1, 0, 1]);
  const mono = context.createGain();
  mono.channelCountMode = "explicit";
  mono.channelCount = 1;
  const pole = Math.exp(-1 / (0.018 * context.sampleRate));
  const detector = context.createIIRFilter([1 - pole], [1, -pole]);
  const sensitivity = context.createGain();
  const control = context.createWaveShaper();
  control.curve = transfer();
  const signal = context.createGain();
  align
    .connect(rectifier)
    .connect(mono)
    .connect(detector)
    .connect(sensitivity)
    .connect(control);
  control.connect(signal.gain);
  let meter: AnalyserNode | undefined;
  const last = new Float32Array(32);
  let lastRead = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;
  function stopMeter() {
    if (idle !== undefined) clearTimeout(idle);
    idle = undefined;
    if (meter) {
      try {
        control.disconnect(meter);
      } catch {
        /* disposed control */
      }
      meter.disconnect();
      meter = undefined;
    }
  }
  function expire() {
    if (performance.now() - lastRead > 450) stopMeter();
    else idle = setTimeout(expire, 500);
  }
  function bind(source: AudioNode, active: boolean) {
    if (active && !linked.has(source)) {
      source.connect(align);
      linked.add(source);
    } else if (!active && linked.delete(source)) {
      try {
        source.disconnect(align);
      } catch {
        /* voice has already disconnected */
      }
    }
  }
  return {
    signal,
    bind,
    threshold: sensitivity.gain,
    align(seconds: number) {
      align.delayTime.value = Math.min(1, seconds);
    },
    read() {
      lastRead = performance.now();
      if (!meter) {
        idle = setTimeout(expire, 500);
        meter = context.createAnalyser();
        meter.fftSize = 32;
        control.connect(meter);
      }
      meter.getFloatTimeDomainData(last);
      return -20 * Math.log10(Math.max(0.001, 1 + last[31]));
    },
    dispose() {
      stopMeter();
      for (const source of linked) bind(source, false);
      for (const node of [
        align,
        rectifier,
        mono,
        detector,
        sensitivity,
        control,
        signal,
        meter,
      ])
        node?.disconnect();
    },
  };
}
