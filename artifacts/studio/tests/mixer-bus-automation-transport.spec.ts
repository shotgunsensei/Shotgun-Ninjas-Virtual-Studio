import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("a bus keeps its prior ramp through an early wrap with native or fallback cancellation", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const rendered = await page.evaluate(async () => {
    const { createMixerBusProcessing } = await import("/src/lib/audio/mixerBusProcessing.ts");
    return Promise.all([false, true].map(async (fallback) => {
      const context = new OfflineAudioContext(2, 24_000, 24_000);
      const processingContext = {
        get currentTime() { return context.currentTime; },
        createGain() {
          const node = context.createGain();
          if (fallback) Object.defineProperty(node.gain, "cancelAndHoldAtTime", { value: undefined });
          return node;
        },
        createStereoPanner: () => context.createStereoPanner(),
      } as BaseAudioContext;
      const bus = createMixerBusProcessing(processingContext, {
        id: "wrap", name: "Wrap", kind: "group", volume: 1, muted: false, pan: -1,
        automationLanes: [{ param: "volume", interpolation: "linear", breakpoints: [{ beat: 0, value: 0.2 }, { beat: 1, value: 0.8 }] }],
      });
      const signal = context.createConstantSource();
      signal.connect(bus.input);
      bus.output.connect(context.destination);
      signal.start();
      bus.schedule(0, 1, 0, 0.501);
      bus.schedule(0, 1, 0.5, 0.5);
      const left = (await context.startRendering()).getChannelData(0);
      return [0.4, 0.499, 0.501, 0.59].map((seconds) => left[Math.round(seconds * context.sampleRate)]);
    }));
  });
  for (const [before, justBefore, justAfter, after] of rendered) {
    expect(before).toBeCloseTo(0.2 + 0.6 * 0.4 / 0.501, 3);
    expect(justBefore).toBeCloseTo(0.2 + 0.6 * 0.499 / 0.501, 3);
    expect(justAfter).toBeCloseTo(0.2012, 3);
    expect(after).toBeCloseTo(0.308, 3);
  }
});

test("bus AudioParams follow wraps, Pause, Resume, seeks and lane removal", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
  const levels = await page.evaluate(async () => {
    const [{ audio }, { getStore }, { resolveNativeAudioContext }, Tone] = await Promise.all([
      import("/src/lib/audio/engine.ts"), import("/src/store.ts"), import("/src/lib/audio/toneConnection.ts"),
      import("/node_modules/.vite/deps/tone.js"),
    ]);
    const context = resolveNativeAudioContext();
    const transport = Tone.getTransport();
    const durationOfTicks = transport.bpm.getDurationOfTicks;
    // Give the old iteration's calculated ramp endpoint a reproducibly late
    // time. Tone's tick clock still emits the true wrap at the unshifted time.
    // This exercises the same ordering problem as a floating-point mismatch.
    transport.bpm.getDurationOfTicks = function (ticks: number, time: number) {
      const duration = durationOfTicks.call(this, ticks, time);
      return Math.abs(ticks - transport.PPQ) < 1e-6 ? duration + 0.001 : duration;
    };
    const url = URL.createObjectURL(new Blob([`
      class BusEnvelopeProbe extends AudioWorkletProcessor {
        process(inputs) {
          const [left, right] = inputs[0];
          if (left && right) {
            const power = (channel) => channel.reduce((sum, x) => sum + x * x, 0) / channel.length;
            this.port.postMessage([currentTime + left.length / (2 * sampleRate), power(left), power(right)]);
          }
          return true;
        }
      }
      registerProcessor("bus-envelope-probe", BusEnvelopeProbe);
    `], { type: "text/javascript" }));
    try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    const probe = new AudioWorkletNode(context, "bus-envelope-probe", { channelCount: 2, channelCountMode: "explicit" });
    const masterInput = audio.getMasterContextInput();
    masterInput.connect(probe);
    probe.connect(context.destination);
    const captured: Array<[time: number, leftPower: number, rightPower: number]> = [];
    probe.port.onmessage = (event) => captured.push(event.data);
    const waitUntil = async (at: number) => {
      const deadline = performance.now() + 3_000;
      while (context.currentTime < at) {
        if (performance.now() > deadline) throw new Error("Audio clock stalled.");
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    };
    const eventTime = (name: "start" | "loopStart" | "pause" | "stop"): Promise<number> => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        transport.off(name, onEvent);
        reject(new Error(`Transport did not emit ${name}.`));
      }, 3_000);
      const onEvent = (at: number) => { clearTimeout(timeout); resolve(at); };
      transport.once(name, onEvent);
    });
    const measure = async (at: number) => {
      await waitUntil(at + 0.025);
      const blocks = captured.filter(([time]) => Math.abs(time - at) < 0.012);
      if (blocks.length < 4) throw new Error("Envelope probe did not capture enough samples.");
      return [1, 2].map((channel) => Math.sqrt(2 * blocks.reduce((sum, block) => sum + block[channel], 0) / blocks.length) / 0.1);
    };

    const track = { ...getStore().state.project.tracks[0], id: "probe-source", outputBusId: "probe-bus" };
    const bus = {
      id: "probe-bus", name: "Probe bus", kind: "group" as const, volume: 0.9, pan: 0, muted: false,
      automationLanes: [
        { param: "volume" as const, interpolation: "linear" as const, breakpoints: [{ beat: 1, value: 0.2 }, { beat: 2, value: 0.8 }] },
        { param: "pan" as const, interpolation: "step" as const, breakpoints: [{ beat: 1, value: -1 }, { beat: 1.5, value: 1 }] },
      ],
    };
    audio.setBpm(120);
    audio.setLoop(true, 1, 2);
    audio.setMetronome(false);
    audio.setProjectTrackSnapshots([track], [bus]);
    // A constant arrangement-independent input keeps measuring the bus while
    // the actual engine transport is paused, stopped, or seeking.
    const oscillator = context.createOscillator();
    oscillator.frequency.value = 240;
    const signal = context.createGain();
    signal.gain.value = 0.1;
    oscillator.connect(signal);
    const detach = audio.liveMixer.attach(track, signal);
    oscillator.start();
    try {
      await waitUntil(context.currentTime + 0.23);
      audio.seekToBeat(1);
      const wrapped = eventTime("loopStart");
      if (!audio.play()) throw new Error("Transport could not start.");
      const wrap = await wrapped;
      const beforeWrap = await measure(wrap - 0.1);
      const afterWrap = await measure(wrap + 0.09);

      const paused = eventTime("pause");
      audio.pause();
      const pause = await paused;
      const held = await measure(pause + 0.06);
      const heldLater = await measure(pause + 0.36);

      audio.seekToBeat(1.7);
      const pausedSeek = await measure(transport.now() + 0.03);
      const resumed = eventTime("start");
      if (!audio.play()) throw new Error("Transport could not resume.");
      const resume = await resumed;
      const afterResume = await measure(resume + 0.055);

      const playingSeek = eventTime("start");
      audio.seekToBeat(1.05);
      const seek = await playingSeek;
      const afterPlayingSeek = await measure(seek + 0.055);

      const stopped = eventTime("stop");
      audio.stop();
      const afterStop = await measure((await stopped) + 0.06);

      audio.setProjectTrackSnapshots([track], [{ ...bus, automationLanes: undefined }]);
      const restarted = eventTime("start");
      if (!audio.play()) throw new Error("Transport could not restart.");
      const afterRemoval = await measure((await restarted) + 0.12);
      return { beforeWrap, afterWrap, held, heldLater, pausedSeek, afterResume, afterPlayingSeek, afterStop, afterRemoval };
    } finally {
      audio.stop();
      transport.bpm.getDurationOfTicks = durationOfTicks;
      oscillator.stop();
      oscillator.disconnect();
      detach();
      masterInput.disconnect(probe);
      probe.disconnect();
      probe.port.close();
    }
  });
  await testInfo.attach("bus-envelope-levels", { body: JSON.stringify(levels, null, 2), contentType: "application/json" });
  expect(levels.beforeWrap[0]).toBeLessThan(0.01);
  expect(levels.beforeWrap[1]).toBeCloseTo(0.68, 1);
  expect(levels.afterWrap[0]).toBeCloseTo(0.308, 1);
  expect(levels.afterWrap[1]).toBeLessThan(0.01);
  expect(levels.held[0]).toBeGreaterThan(0.32);
  expect(Math.abs(levels.heldLater[0] - levels.held[0])).toBeLessThan(0.02);
  expect(levels.heldLater[1]).toBeLessThan(0.01);
  expect(levels.pausedSeek[0]).toBeLessThan(0.01);
  expect(levels.pausedSeek[1]).toBeCloseTo(0.62, 1);
  expect(levels.afterResume[1]).toBeGreaterThan(levels.pausedSeek[1] + 0.03);
  expect(levels.afterPlayingSeek[0]).toBeCloseTo(0.296, 1);
  expect(levels.afterPlayingSeek[1]).toBeLessThan(0.01);
  expect(levels.afterStop[0]).toBeCloseTo(0.2, 1);
  expect(levels.afterStop[1]).toBeLessThan(0.01);
  for (const level of levels.afterRemoval) expect(level).toBeCloseTo(0.9 * Math.SQRT1_2, 1);
});
