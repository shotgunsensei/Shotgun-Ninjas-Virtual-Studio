export type AmpParameter = "drive" | "bass" | "presence" | "frequency" | "gain";
export type AmpSettings = Readonly<Record<AmpParameter, number>>;

/** Original voicings for one processor, with values in dB or Hz. */
export const AMP_PRESETS = {
  Clean: { drive: 0, bass: -1, presence: 2, frequency: 7800, gain: 10 },
  Crunch: { drive: 17, bass: -4, presence: 4, frequency: 5700, gain: 2 },
  "High gain": { drive: 30, bass: -6, presence: 5, frequency: 4400, gain: 0 },
  Bass: { drive: 7, bass: 6, presence: -4, frequency: 5900, gain: 5 },
} as const satisfies Readonly<Record<string, AmpSettings>>;

export function ampParameterToNative(parameter: AmpParameter, value: number): number {
  return parameter === "drive" || parameter === "gain" ? 10 ** (value / 20) : value;
}

const butterworthQDb = -10 * Math.log10(2);
const softness = 2.8;
const bias = 0.10;
const zero = Math.tanh(softness * bias);
const smallSignalSlope = softness * (1 - zero * zero);

let saturationCurve: Float32Array<ArrayBuffer> | undefined;

export interface AmpProcessing {
  input: AudioNode;
  output: GainNode;
  params: Readonly<Record<AmpParameter, AudioParam>>;
  dispose(): void;
}

/** Build the same low-latency amp circuit in live and offline native contexts. */
export function createAmpProcessing(context: BaseAudioContext): AmpProcessing {
  const input = context.createGain();
  // Leave room for a typical pickup signal before applying the editable drive.
  input.gain.value = 0.18;
  const nyquist = context.sampleRate / 2;
  const inputHighPass = context.createBiquadFilter();
  inputHighPass.type = "highpass";
  inputHighPass.frequency.value = 35;
  inputHighPass.Q.value = butterworthQDb;

  const inputLowPass = context.createBiquadFilter();
  inputLowPass.type = "lowpass";
  inputLowPass.frequency.value = Math.min(11_000, nyquist * 0.92);
  inputLowPass.Q.value = butterworthQDb;

  const bass = context.createBiquadFilter();
  bass.type = "lowshelf";
  bass.frequency.value = 145;
  const drive = context.createGain();
  const saturation = context.createWaveShaper();
  // Bias creates even harmonics. Removing the offset preserves digital silence.
  saturation.curve = saturationCurve ??= Float32Array.from({ length: 4097 }, (_, index) => {
    const input = index / 2048 - 1;
    return (Math.tanh(softness * (input + bias)) - zero) / smallSignalSlope;
  });
  // Browser-selected oversampling adds an implementation-dependent delay.
  // Keep this path aligned with parallel bus routes and band-limit the input.
  saturation.oversample = "none";

  const dcBlock = context.createBiquadFilter();
  dcBlock.type = "highpass";
  dcBlock.frequency.value = 18;
  dcBlock.Q.value = butterworthQDb;
  const presence = context.createBiquadFilter();
  presence.type = "highshelf";
  presence.frequency.value = Math.min(2400, nyquist * 0.8);

  const speakerTone = context.createBiquadFilter();
  speakerTone.type = "lowpass";
  speakerTone.Q.value = butterworthQDb;
  const output = context.createGain();
  const nodes = [input, inputHighPass, inputLowPass, bass, drive, saturation, dcBlock, presence, speakerTone, output] as const;
  for (let index = 1; index < nodes.length; index++) nodes[index - 1].connect(nodes[index]);

  const params = {
    drive: drive.gain,
    bass: bass.gain,
    presence: presence.gain,
    frequency: speakerTone.frequency,
    gain: output.gain,
  } satisfies Record<AmpParameter, AudioParam>;
  for (const parameter of Object.keys(params) as AmpParameter[]) {
    params[parameter].value = ampParameterToNative(parameter, AMP_PRESETS.Clean[parameter]);
  }

  return {
    input, output, params,
    dispose() { for (const node of nodes) node.disconnect(); },
  };
}
