import {
  buildInstrumentImport,
  MAX_INSTRUMENT_IMPORT_BYTES,
  type ImportAsset,
} from "../lib/audio/instrumentImportData";
import { prepareSfizz } from "../lib/audio/instrumentImport";
import { fluidModule, sfizzModule } from "../lib/audio/instrumentModules";
import {
  MAX_INSTRUMENT_ASSETS,
  MAX_INSTRUMENT_PCM_BYTES,
  type InstrumentZone,
} from "../lib/audio/multisampleDefinition";
import type { RenderRequest } from "../lib/audio/wasmInstrument";
import { encodeWav, wavFileSize } from "../lib/export/wav";

// Both engines start a source at their own frame zero. Absolute note times
// never enter a block-quantized synth queue. The existing mapped voice places
// the prepared sources and handles controllers on the shared audio clock.
const rate = 48000;
const quantum = 128;
let nextProgress = 0;
function progress(message: string) {
  const now = performance.now();
  if (now < nextProgress) return;
  nextProgress = now + 100;
  postMessage({ progress: message });
}
function checkBudget(frames: number[], compact = false): 16 | 24 {
  const wav = (bits: 16 | 24) =>
    frames.reduce((bytes, n) => bytes + wavFileSize(n, 2, bits), 0);
  const depth = compact && wav(24) > MAX_INSTRUMENT_IMPORT_BYTES ? 16 : 24;
  const pcm = frames.reduce((bytes, n) => bytes + n * 8, 0);
  if (
    !frames.length ||
    frames.length > MAX_INSTRUMENT_ASSETS ||
    wav(depth) > MAX_INSTRUMENT_IMPORT_BYTES ||
    pcm > MAX_INSTRUMENT_PCM_BYTES
  ) {
    throw Error(
      "Rendered instrument exceeds 128 samples, 48 MiB of WAV or 96 MiB of PCM. Reduce its range, duration or layers.",
    );
  }
  return depth;
}

async function capture(
  id: string,
  length: number,
  render: (stereo: Float32Array[]) => void,
  fade: boolean,
  bitDepth: 16 | 24 = 24,
) {
  const output = [new Float32Array(length), new Float32Array(length)];
  const block = [new Float32Array(quantum), new Float32Array(quantum)];
  let peak = 0;
  for (let i = 0; i < length; i += quantum) {
    render(block);
    for (let channel = 0; channel < 2; channel++) {
      for (let j = 0; j < quantum && i + j < length; j++) {
        const gain = fade
          ? Math.min(1, (length - i - j - 1) / (rate * 0.04))
          : 1;
        const value = block[channel][j] * gain;
        peak = Math.max(peak, Math.abs(value));
        output[channel][i + j] = value;
      }
    }
  }
  if (!Number.isFinite(peak) || peak > 1)
    throw Error(
      "Engine produced invalid or clipping audio. No instrument was imported.",
    );
  if (peak < (bitDepth === 16 ? 1 / 32768 : 1e-6)) return;
  const { blob } = await encodeWav(
    {
      numberOfChannels: 2,
      length,
      sampleRate: rate,
      getChannelData: (c) => output[c],
    },
    0,
    { bitDepth },
  );
  return { id, blob, name: id + ".wav", durationSec: length / rate };
}

async function renderFluid({
  file,
  preset,
  first,
  last,
  seconds,
  layers,
}: Extract<RenderRequest, { engine: "fluidsynth" }>) {
  if (
    !preset ||
    file.size > MAX_INSTRUMENT_IMPORT_BYTES ||
    ![first, last, seconds, layers].every(Number.isInteger) ||
    first < 0 ||
    last > 127 ||
    last < first ||
    seconds < 1 ||
    seconds > 12 ||
    layers < 1 ||
    layers > 3
  )
    throw Error("Check the preset, MIDI key range and capture length.");
  const velocities =
    layers === 1 ? [110] : layers === 2 ? [56, 112] : [42, 84, 122];
  const frames = rate * seconds;
  const count = (last - first + 1) * layers;
  checkBudget(Array(count).fill(frames));
  progress("Verifying FluidSynth…");
  const synth = await fluidModule();
  const assets: ImportAsset[] = [];
  const zones: InstrumentZone[] = [];
  synth.init(rate, { polyphony: 32, reverbActive: false, chorusActive: false });
  try {
    const font = await synth.loadSFont(await file.arrayBuffer());
    if (font < 0) throw Error("FluidSynth could not load this SoundFont.");
    synth.midiProgramSelect(0, font, preset.bank, preset.program);
    const flush = [new Float32Array(quantum), new Float32Array(quantum)];
    for (let key = first; key <= last; key++) {
      for (const [index, velocity] of velocities.entries()) {
        progress(
          "FluidSynth · note " +
            ((key - first) * layers + index + 1) +
            " of " +
            count,
        );
        synth.midiNoteOn(0, key, velocity);
        const sample = await capture(
          "fluid-" + key + "-" + velocity,
          frames,
          (block) => synth.render(block),
          true,
        );
        synth.midiNoteOff(0, key);
        synth.midiAllSoundsOff(0);
        synth.render(flush);
        if (!sample) continue;
        assets.push(sample);
        zones.push({
          sampleId: sample.id,
          rootNote: key,
          lowKey: key,
          highKey: key,
          lowVelocity:
            index === 0
              ? 1
              : Math.floor((velocities[index - 1] + velocity) / 2) + 1,
          highVelocity:
            index === layers - 1
              ? 127
              : Math.floor((velocity + velocities[index + 1]) / 2),
          // Undo the host's linear velocity factor at the capture velocity.
          gainDb: 20 * Math.log10(127 / velocity),
          envelope: { release: 0.18 },
        });
      }
    }
    if (!assets.length)
      throw Error(
        "No notes sounded in this range. Try a different preset or MIDI range.",
      );
    return buildInstrumentImport(
      "sf2",
      "FluidSynth · " + preset.name + " · MIDI " + first + "–" + last,
      zones,
      assets,
    );
  } finally {
    synth.close();
  }
}

async function renderSfizz({
  file,
  folder,
}: Extract<RenderRequest, { engine: "sfizz" }>) {
  const { source, effects } = await prepareSfizz(file, folder);
  const definition = source.instrument.definition!;
  const unique = new Map<string, number>();
  const captures: { index: number; effect: string; frames: number }[] = [];
  const zones = definition.zones.map((zone, i) => {
    const index = definition.assets.findIndex((a) => a.id === zone.sampleId);
    const effect = effects[i];
    const key = index + ":" + effect;
    if (!unique.has(key)) {
      unique.set(key, captures.length);
      captures.push({
        index,
        effect,
        frames: Math.ceil(source.samples[index].durationSec * rate),
      });
    }
    return { ...zone, sampleId: "sfizz-" + unique.get(key) };
  });
  const depth = checkBudget(
    captures.map((c) => c.frames),
    true,
  );
  progress("Verifying sfizz…");
  const m = await sfizzModule();
  m._engine_create(rate);
  const add = (path: string, data: Uint8Array) => {
    const ptr = m._malloc(data.length);
    if (!ptr) throw Error("Insufficient memory to prepare the SFZ.");
    try {
      m.HEAPU8.set(data, ptr);
      m.ccall(
        "engine_add_file",
        null,
        ["string", "number", "number"],
        [path, ptr, data.length],
      );
    } finally {
      m._free(ptr);
    }
  };
  for (const [i, sample] of source.samples.entries()) {
    add("/" + i + ".wav", new Uint8Array(await sample.blob!.arrayBuffer()));
  }
  // Map each independent source + DSP variation to a private trigger. Play
  // at unity pitch and velocity. All region selection, envelopes, tuning,
  // sustain loops and release triggers stay in Studio's shared voice.
  const text = captures
    .map(
      ({ index, effect }, i) =>
        "<region> key=" +
        i +
        " sample=" +
        index +
        ".wav loop_mode=no_loop ampeg_release=0 " +
        effect,
    )
    .join("\n");
  add("/bank.sfz", new TextEncoder().encode(text));
  if (
    !m.ccall("engine_load", "boolean", ["string"], ["/bank.sfz"]) ||
    m.ccall("engine_missing_files", "string")
  ) {
    throw Error("sfizz could not resolve every sample.");
  }
  const offsets = [m._engine_output(0) / 4, m._engine_output(1) / 4];
  const assets: ImportAsset[] = [];
  for (const [key, entry] of captures.entries()) {
    progress("sfizz · region " + (key + 1) + " of " + captures.length);
    m._engine_note_on(key, 1);
    const sample = await capture(
      "sfizz-" + key,
      entry.frames,
      (block) => {
        m._engine_render();
        for (const [c, start] of offsets.entries())
          block[c].set(m.HEAPF32.subarray(start, start + quantum));
      },
      false,
      depth,
    );
    m._engine_note_off(key, 0);
    m._engine_render();
    if (!sample)
      throw Error(
        "sfizz produced a silent region at " +
          (key + 1) +
          ". Check the source WAV.",
      );
    assets.push(sample);
  }
  return buildInstrumentImport(
    "sfz",
    "sfizz · " + definition.name.slice(0, 490),
    zones,
    assets,
    definition.keyswitch,
  );
}

self.onmessage = async ({ data }: MessageEvent<RenderRequest>) => {
  try {
    const result =
      data.engine === "fluidsynth"
        ? await renderFluid(data)
        : await renderSfizz(data);
    postMessage({ result });
  } catch (error) {
    postMessage({
      error:
        error instanceof Error ? error.message : "Instrument render failed.",
    });
  }
};
