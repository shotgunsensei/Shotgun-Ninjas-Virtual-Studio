// Capture only the generated performance upstream of a silent output. Keep
// aggregate comparisons only. Both paths borrow the existing instrument code.
export async function compareKeyboard() {
  const { SampleInstrumentVoice } =
    await import("/src/lib/audio/sampleInstrumentVoice.ts");
  const { instrumentPort } =
    await import("/src/lib/audio/instrumentBackend.ts");
  const { resolveNativeAudioContext } =
    await import("/src/lib/audio/toneConnection.ts");
  const { getStore } = await import("/src/store.ts");
  const track = window.parts.Reference;
  const definition = track.sampleInstrument.definition;
  const library = getStore().state.project.samples;
  const files = definition.assets.map(
    (a) => library.find((s) => s.blobKey === a.blobKey).blob,
  );
  const context = resolveNativeAudioContext();
  const rate = context.sampleRate,
    frames = Math.round(1.5 * rate);
  const processor = URL.createObjectURL(
    new Blob(
      [
        `
    class Measurement extends AudioWorkletProcessor {
      constructor(options) {
        super();
        this.next = 0;
        this.left = new Float32Array(options.processorOptions.frames);
        this.right = new Float32Array(this.left.length);
        this.port.onmessage = e => this.first = e.data;
      }
      process(inputs, outputs) {
        if (this.first === undefined) return true;
        const n = outputs[0][0].length;
        const offset = currentFrame - this.first;
        if (offset + n <= 0) return true;
        if (Math.max(0, offset) !== this.next) {
          this.port.postMessage({gap: true, offset, expected: this.next});
          return false;
        }
        for (let i = Math.max(0,-offset); i < n && this.next < this.left.length; ++i, ++this.next) {
          this.left[this.next] = inputs[0][0]?.[i] || 0;
          this.right[this.next] = inputs[0][1]?.[i] || 0;
        }
        if (this.next === this.left.length) {
          this.port.postMessage([this.left,this.right], [this.left.buffer,this.right.buffer]);
          return false;
        }
        return true;
      }
    }
    registerProcessor("sn-reference-check", Measurement);
  `,
      ],
      { type: "text/javascript" },
    ),
  );
  try {
    await context.audioWorklet.addModule(processor);
  } finally {
    URL.revokeObjectURL(processor);
  }
  const capture = new AudioWorkletNode(context, "sn-reference-check", {
    channelCount: 2,
    channelCountMode: "explicit",
    outputChannelCount: [2],
    processorOptions: { frames },
  });
  capture.connect(context.destination);
  const events = [
    { at: 0.02, kind: "on", key: 57, velocity: 41 },
    { at: 0.1, kind: "control", control: "sustain", value: 1 },
    { at: 0.18, kind: "off", key: 57 },
    { at: 0.22, kind: "on", key: 63, velocity: 67 },
    { at: 0.3, kind: "control", control: "expression", value: 0.65 },
    { at: 0.36, kind: "on", key: 69, velocity: 95 },
    { at: 0.42, kind: "control", control: "bend", value: 0.25 },
    { at: 0.52, kind: "on", key: 63, velocity: 0 },
    { at: 0.6, kind: "off", key: 69 },
    { at: 0.68, kind: "control", control: "sustain", value: 0 },
    { at: 0.74, kind: "on", key: 57, velocity: 112 },
    { at: 0.88, kind: "off", key: 57 },
  ];
  // Detune is a k-rate AudioParam. Align the offline block phase, without
  // rounding any note or controller timestamp to a block boundary.
  let phase = 0;
  async function run(live, score = events, pad = phase) {
    const owner = live
      ? context
      : new OfflineAudioContext(2, frames + pad, rate);
    const voice = new SampleInstrumentVoice(60, files[0], owner, {
      definition,
      files,
    });
    const port = instrumentPort({
      engine: "native",
      voice,
      controls: voice,
      mode: live ? "live" : "offline",
      assets: "owned",
      noteName: (key) => ({ 57: "A3", 63: "D#4", 69: "A4" })[key],
      voiceLimit: definition.polyphony,
      serialize: () => ({ version: 1, id: definition.id, events: score }),
    });
    try {
      await voice.ready;
      if (voice.snapshot().status !== "ready")
        throw Error("Unprepared Reference");
      voice.connect(live ? capture : owner.destination);
      const start = live ? Math.round((owner.currentTime + 0.25) * rate) : pad;
      let captured;
      if (live) {
        if ((owner.renderQuantumSize ?? 128) !== 128)
          throw Error("Use a default 128-frame context");
        phase = start % 128;
        captured = new Promise((resolve, reject) => {
          const deadline = setTimeout(
            () => reject(Error("Missing capture")),
            5000,
          );
          capture.port.onmessage = (e) => {
            clearTimeout(deadline);
            if (e.data.gap)
              reject(Error("Discontinuous capture " + JSON.stringify(e.data)));
            else resolve(e.data);
          };
        });
        capture.port.postMessage(start);
      }
      for (const e of JSON.parse(JSON.stringify(port.serialize())).events) {
        if (!port.send({ ...e, at: (start + Math.round(e.at * rate)) / rate }))
          throw Error("Unsupported performance command");
      }
      if (live) return await captured;
      const rendered = await owner.startRendering();
      return [
        rendered.getChannelData(0).subarray(pad),
        rendered.getChannelData(1).subarray(pad),
      ];
    } finally {
      port.dispose();
    }
  }
  let actual;
  try {
    actual = await run(true);
  } finally {
    capture.port.close();
    capture.disconnect();
  }
  const reference = await run(false);
  const repeat = await run(false);
  const unaligned = await run(false, events, 0);
  const single = await run(false, [events[0]]);
  const singleRepeat = await run(false, [events[0]]);
  function compare(a, b) {
    const onset = (ch) => ch.findIndex((x) => Math.abs(x) > 1e-6);
    let aa = 0,
      bb = 0,
      ab = 0,
      squared = 0,
      worst = 0,
      da = 0,
      db = 0;
    for (let i = 0; i < frames; ++i) {
      const err = a[i] - b[i];
      aa += a[i] ** 2;
      bb += b[i] ** 2;
      ab += a[i] * b[i];
      squared += err * err;
      worst = Math.max(worst, Math.abs(err));
      if (i) {
        da += (a[i] - a[i - 1]) ** 2;
        db += (b[i] - b[i - 1]) ** 2;
      }
    }
    return {
      onset: [onset(a), onset(b)],
      correlation: ab / Math.sqrt(aa * bb),
      worst,
      relativeRms: Math.sqrt(squared / bb),
      energyDb: 10 * Math.log10(aa / bb),
      firstDifferenceEnergyDb: 10 * Math.log10(da / db),
    };
  }
  return {
    rate,
    frames,
    phase,
    events,
    channels: actual.map((a, i) => compare(a, reference[i])),
    noPreroll: actual.map((a, i) => compare(a, unaligned[i])),
    singleRepeat: single.map((a, i) => compare(a, singleRepeat[i])),
    repeat: repeat.map((a, i) => compare(a, reference[i])),
  };
}
