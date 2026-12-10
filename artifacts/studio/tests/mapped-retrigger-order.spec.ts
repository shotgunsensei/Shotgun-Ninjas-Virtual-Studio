import { expect, test } from "@playwright/test";

interface Segment {
  hz: number;
  rms: number;
}

interface Measurement {
  first: Segment;
  switched: Segment;
  choke: Segment;
  afterChoke: Segment;
  third: Segment;
  fourth: Segment;
  shortGate: Segment;
  beforeRetriggeredChoke: Segment;
  retriggeredChoke: Segment;
  afterRetriggeredChoke: Segment;
}

interface NoteTiming {
  kind: "attack" | "release";
  note: string;
  requestedAt: number;
  submittedAt: number;
}

declare global {
  interface Window {
    collectMappedRetriggerPcm?: () => Promise<{ live: Measurement; offline: Measurement; noteTiming: NoteTiming[] }>;
  }
}

test.use({ serviceWorkers: "block" });
test.setTimeout(90_000);

test("live and exported WAV follow the same keyswitch and choke between mapped retriggers", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();

  await page.evaluate(async () => {
    const [{ audio }, { getStore, resetStore }, { importSfz }, { instrumentWave }, { resolveNativeAudioContext }, { renderProject }, { SampleInstrumentVoice }] = await Promise.all([
      import("/src/lib/audio/engine.ts"), import("/src/store.ts"), import("/src/lib/audio/instrumentImport.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"), import("/src/lib/audio/toneConnection.ts"), import("/src/lib/audio/export.ts"),
      import("/src/lib/audio/sampleInstrumentVoice.ts"),
    ]);
    const installed = await importSfz(new File([[
      "<global> sw_lokey=24 sw_hikey=25 sw_default=24 ampeg_release=0.005",
      "<region> key=60 sw_last=24 sample=default.wav off_by=3",
      "<region> key=60 sw_last=25 sample=alternate.wav off_by=3",
      "<region> key=62 sample=choke.wav group=3 loop_mode=one_shot",
    ].join("\n")], "Retrigger timeline.sfz"), [
      instrumentWave("default.wav", 0.45, [220]),
      instrumentWave("alternate.wav", 0.45, [440]),
      instrumentWave("choke.wav", 0.035, [660]),
    ]);
    const project = getStore().state.project;
    const piano = project.tracks.find((track) => track.kind === "piano");
    if (!piano) throw new Error("Piano fixture track is unavailable.");
    resetStore({
      ...project, name: "Mapped retrigger PCM", bpm: 120, bars: 2, loopEnabled: false,
      metronome: false, globalGroove: undefined, masterVolume: 1, modulationSources: [], modulationRoutings: [], samples: [],
      tracks: [{
        ...piano, armed: false, muted: false, solo: false, volume: 0.85, pan: 0,
        sound: undefined, groove: undefined, automationLanes: [], audioClips: [], fx: { reverb: 0, delay: 0, filter: 1 },
        fxRack: {}, sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
        noteClips: [{ id: "z-first-authored-clip", start: 0, length: 4, notes: [
          { note: "D4", time: 1.25, duration: 0.1, velocity: 1 },
          // Attacks at 0.25, 0.50, 0.75, and 1.00 seconds.
          { note: "C4", time: 0.5, duration: 2, velocity: 1, retrigger: 4 },
          { note: "C1", time: 0.75, duration: 0.1, velocity: 1 },
          { note: "C4", time: 2.75, duration: 0.02, velocity: 1 },
          // The late choke sub-hit must see the note started between its sub-hits.
          { note: "D4", time: 3.25, duration: 1, velocity: 1, retrigger: 2 },
          { note: "C4", time: 3.5, duration: 1.2, velocity: 1 },
        ] }, {
          // Same-time switches follow project clip order even if IDs sort differently.
          id: "a-second-authored-clip", start: 0, length: 4,
          notes: [{ note: "C#1", time: 0.75, duration: 0.1, velocity: 1 }],
        }],
      }],
    });
    const store = getStore();
    if (!store.applyImportedInstrument(store.state.project.id, piano.id, installed.instrument, installed.samples)) {
      throw new Error("Could not apply the fixture instrument.");
    }
    const activeProject = store.state.project;
    audio.ensureTrack(activeProject.tracks[0], { reason: "mapped-retrigger-pcm", allowHeavy: true });
    await audio.whenMappedInstrumentReady(piano.id);

    const context = resolveNativeAudioContext();
    const processorUrl = URL.createObjectURL(new Blob([`
      class ArrangementPcmProbe extends AudioWorkletProcessor {
        pcm = new Float32Array(2048);
        offset = 0;
        process(inputs) {
          const channel = inputs[0][0];
          if (!channel) return true;
          this.pcm.set(channel, this.offset);
          this.offset += channel.length;
          if (this.offset === this.pcm.length) {
            this.port.postMessage(this.pcm, [this.pcm.buffer]);
            this.pcm = new Float32Array(2048);
            this.offset = 0;
          }
          return true;
        }
      }
      registerProcessor("arrangement-pcm-probe", ArrangementPcmProbe);
    `], { type: "text/javascript" }));
    try {
      await context.audioWorklet.addModule(processorUrl);
    } finally {
      URL.revokeObjectURL(processorUrl);
    }

    const masterInput = audio.getMasterContextInput();
    const probe = new AudioWorkletNode(context, "arrangement-pcm-probe", {
      channelCount: 1, channelCountMode: "explicit", channelInterpretation: "discrete", outputChannelCount: [1],
    });
    masterInput.connect(probe);
    probe.connect(context.destination);
    const noteTiming: NoteTiming[] = [];
    const voicePrototype = SampleInstrumentVoice.prototype;
    const begin = voicePrototype.beginMappedArrangementNote;
    const end = voicePrototype.endMappedArrangementNote;
    const noteNames = new WeakMap<object, string>();
    voicePrototype.beginMappedArrangementNote = function (note, requestedAt, velocity) {
      noteTiming.push({ kind: "attack", note, requestedAt, submittedAt: context.currentTime });
      const token = begin.call(this, note, requestedAt, velocity);
      if (token) noteNames.set(token, note);
      return token;
    };
    voicePrototype.endMappedArrangementNote = function (token, requestedAt) {
      noteTiming.push({ kind: "release", note: noteNames.get(token) ?? "", requestedAt, submittedAt: context.currentTime });
      return end.call(this, token, requestedAt);
    };
    const length = Math.ceil(context.sampleRate * 1.84);
    const liveAudio = new Float32Array(length);
    let foundStart = false;
    let cursor = 0;
    const collectLive = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("Timed out capturing live arrangement PCM.")), 15_000);
      probe.port.onmessage = (event: MessageEvent<Float32Array>) => {
        const block = event.data;
        const start = foundStart ? 0 : block.findIndex((sample) => Math.abs(sample) > .01);
        if (start < 0) return;
        foundStart = true;
        const segment = block.subarray(start, start + length - cursor);
        liveAudio.set(segment, cursor);
        cursor += segment.length;
        if (cursor === length) {
          window.clearTimeout(timer);
          resolve();
        }
      };
    });

    function measure(pcm: Float32Array, rate: number): Measurement {
      const onset = pcm.findIndex((sample) => Math.abs(sample) > .01);
      if (onset < 0) throw new Error("Arrangement PCM was silent.");
      const at = (from: number, to: number): Segment => {
        const segment = pcm.subarray(onset + Math.round(from * rate), onset + Math.round(to * rate));
        let energy = 0;
        const crossings: number[] = [];
        for (let i = 1; i < segment.length; i++) {
          energy += segment[i] ** 2;
          if (segment[i - 1] < 0 && segment[i] >= 0) {
            crossings.push(i - segment[i] / (segment[i] - segment[i - 1]));
          }
        }
        const periods = crossings.length - 1;
        return {
          hz: periods > 0 ? periods * rate / (crossings[periods] - crossings[0]) : 0,
          rms: Math.sqrt(energy / segment.length),
        };
      };
      return {
        first: at(.035, .1), switched: at(.28, .35), choke: at(.383, .402), afterChoke: at(.417, .455),
        third: at(.535, .59), fourth: at(.785, .84), shortGate: at(1.16, 1.17),
        beforeRetriggeredChoke: at(1.53, 1.6), retriggeredChoke: at(1.635, 1.65), afterRetriggeredChoke: at(1.68, 1.77),
      };
    }

    window.collectMappedRetriggerPcm = async () => {
      try {
        await collectLive;
      } finally {
        masterInput.disconnect(probe);
        probe.disconnect();
        probe.port.close();
        voicePrototype.beginMappedArrangementNote = begin;
        voicePrototype.endMappedArrangementNote = end;
      }
      const exported = await renderProject(activeProject, "wav");
      const offlineContext = new OfflineAudioContext(1, 1, 44_100);
      const rendered = await offlineContext.decodeAudioData(await exported.blob.arrayBuffer());
      return { live: measure(liveAudio, context.sampleRate), offline: measure(rendered.getChannelData(0), rendered.sampleRate), noteTiming };
    };
  });

  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  const results = await page.evaluate(() => window.collectMappedRetriggerPcm!());
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  await testInfo.attach("live-and-exported-pcm", { body: JSON.stringify(results, null, 2), contentType: "application/json" });

  for (const [source, result] of Object.entries({ live: results.live, offline: results.offline })) {
    const tones = [["first", 220], ["switched", 440], ["choke", 660], ["third", 440], ["fourth", 440],
      ["shortGate", 440], ["beforeRetriggeredChoke", 440], ["retriggeredChoke", 660]] as const;
    for (const [segment, expectedHz] of tones) {
      expect.soft(result[segment].rms, `${source} ${segment} is audible`).toBeGreaterThan(.01);
      expect.soft(Math.abs(result[segment].hz - expectedHz), `${source} ${segment} matches ${expectedHz} Hz`).toBeLessThan(12);
    }
    expect.soft(result.afterChoke.rms, `${source} closes the active articulation before the next retrigger`).toBeLessThan(.001);
    expect.soft(result.afterRetriggeredChoke.rms, `${source} late choke closes the note started between sub-hits`).toBeLessThan(.001);
  }
});
