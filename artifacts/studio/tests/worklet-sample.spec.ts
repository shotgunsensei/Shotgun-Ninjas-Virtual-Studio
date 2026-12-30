import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";

test.use({ serviceWorkers: "block" });

test("legacy sample voice downloads once, honors the worklet gate and disposes safely", async ({
  page,
}) => {
  test.slow();
  const optedIn = process.env.VITE_STUDIO_ENABLE_AUDIO_WORKLETS === "1";
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({ uiMode: "expert", tutorEnabled: false }),
    );
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page
    .getByRole("button", { name: "Tap to Enable Audio", exact: true })
    .first()
    .click();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { audio } = await import("/src/lib/audio/engine.ts");
        const { ready, fallback } = audio.getWorkletStatus();
        return { ready, fallback };
      }),
    )
    .toEqual({ ready: optedIn, fallback: !optedIn });

  // Optional trace only for this isolated generated fixture. Retain timing
  // data, never audio or a browser profile.
  const report = process.env.STUDIO_WORKLET_REPORT;
  const session = optedIn && report ? await page.context().newCDPSession(page) : undefined;
  const events: { name: string; dur: number; tdur?: number; ts: number }[] = [];
  session?.on("Tracing.dataCollected", ({ value }) => {
    for (const { name, dur, tdur, ts } of value)
      if (/audio|renderquantum/i.test(name) && typeof dur === "number")
        events.push({ name, dur, tdur, ts });
  });
  await session?.send("Tracing.start", { categories: "audio,webaudio,disabled-by-default-webaudio.audionode,disabled-by-default-webaudio" });
  const result = await page.evaluate(async (enabled) => {
    const [
      { makeWorkletSampledDrum },
      { resolveNativeAudioContext },
      { instrumentWave },
    ] = await Promise.all([
      import("/src/lib/audio/worklet-sample-player.ts"),
      import("/src/lib/audio/toneConnection.ts"),
      import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const context = resolveNativeAudioContext();
    const before = (context as any).playbackStats?.underrunEvents;
    const wave = instrumentWave("sample-test.wav", 0.026, [500, 1000]);
    const url = URL.createObjectURL(wave);
    const original = window.fetch;
    let requests = 0;
    window.fetch = (input, init) => {
      if (input === url) requests++;
      return original(input, init);
    };
    let disposed = 0;
    let fallbackHits = 0;
    const voice = makeWorkletSampledDrum(url, {
      connect() {},
      trigger() {
        fallbackHits++;
      },
      dispose() {
        disposed++;
      },
    });
    const output = context.createGain();
    voice.connect(output);
    let probe: AudioWorkletNode | undefined;
    try {
      voice.trigger(context.currentTime, 0);
      voice.trigger(context.currentTime, 1); // The synchronous fallback precedes decode.
      if (!enabled) {
        const stats = await voice.readWorkletStats();
        voice.dispose();
        voice.dispose();
        voice.trigger(context.currentTime, 1);
        return { requests, stats, fallbackHits, disposed };
      }

      const deadline = performance.now() + 5000;
      while (!(await voice.readWorkletStats())) {
        if (performance.now() > deadline)
          throw new Error("No sample worklet attached");
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      // Observe only this generated voice. No device, microphone, or loopback data.
      const src = URL.createObjectURL(
        new Blob(
          [
            `
        class SampleReadback extends AudioWorkletProcessor {
          constructor() {
            super();
            this.take = null;
            this.port.onmessage = ({data}) => {
              this.first = data.first;
              this.take = [new Float32Array(data.frames), new Float32Array(data.frames)];
            };
          }
          process(inputs, outputs) {
            if (!this.take) return true;
            const offset = currentFrame - this.first;
            const count = outputs[0][0].length;
            for (let c = 0; c < 2; c++) {
              for (let i = Math.max(0, -offset); i < count && offset + i < this.take[c].length; i++) {
                this.take[c][offset + i] = inputs[0][c]?.[i] || 0;
              }
            }
            if (offset + count >= this.take[0].length) {
              this.port.postMessage(this.take);
              return false;
            }
            return true;
          }
        }
        registerProcessor("sample-readback", SampleReadback);
      `,
          ],
          { type: "text/javascript" },
        ),
      );
      try {
        await context.audioWorklet.addModule(src);
      } finally {
        URL.revokeObjectURL(src);
      }
      probe = new AudioWorkletNode(context, "sample-readback", {
        channelCount: 2,
        channelCountMode: "explicit",
        outputChannelCount: [2],
      });
      output.connect(probe);
      probe.connect(context.destination);
      const rate = context.sampleRate;
      const frames = Math.ceil(rate * 0.1);
      const offline = new OfflineAudioContext(2, frames, rate);
      const buffer = await offline.decodeAudioData(await wave.arrayBuffer());
      const hits = [
        [501, 0.5],
        [33, 0.25],
        [128, 0.125],
        [2700, 0.875],
      ];
      const captured = new Promise<Float32Array[]>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("No sample readback")),
          5000,
        );
        probe!.port.onmessage = (e) => {
          clearTimeout(timer);
          resolve(e.data);
        };
      });
      const first = Math.ceil((context.currentTime + 0.25) * rate);
      probe.port.postMessage({ first, frames });
      for (const [frame, amp] of hits) {
        voice.trigger((first + frame) / rate, amp);
        const source = offline.createBufferSource();
        source.buffer = buffer;
        const gain = offline.createGain();
        gain.gain.value = amp;
        source.connect(gain).connect(offline.destination);
        source.start(frame / rate);
      }
      const [live, reference] = await Promise.all([
        captured,
        offline.startRendering(),
      ]);
      const stats = await voice.readWorkletStats();
      const error = live.map((ch, c) => {
        const expected = reference.getChannelData(c);
        return ch.reduce(
          (max, v, i) => Math.max(max, Math.abs(v - expected[i])),
          0,
        );
      });
      // Force a late command and a full queue, then dispose with a stats request in flight.
      voice.trigger(context.currentTime - 0.1, 1);
      const lateDeadline = performance.now() + 3000;
      while ((await voice.readWorkletStats())?.late !== 1) {
        if (performance.now() > lateDeadline)
          throw new Error("Missed deadline was not recorded");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      for (let i = 0; i < 130; i++) voice.trigger(context.currentTime + 5, 1);
      const stress = await voice.readWorkletStats();
      const inflight = voice.readWorkletStats();
      voice.dispose();
      voice.dispose();
      voice.trigger(context.currentTime, 1);
      const expired = await inflight;
      return {
        requests,
        stats,
        fallbackHits,
        disposed,
        error,
        rate,
        stress,
        latency: { base: context.baseLatency, output: context.outputLatency ?? null },
        underruns: before === undefined ? null : (context as any).playbackStats.underrunEvents - before,
        expired,
        peaks: live.map((ch) =>
          ch.reduce((max, v) => Math.max(max, Math.abs(v)), 0),
        ),
      };
    } finally {
      voice.dispose();
      probe?.port.close();
      probe?.disconnect();
      output.disconnect();
      window.fetch = original;
      URL.revokeObjectURL(url);
    }
  }, optedIn);
  if (session && report) {
    const done = new Promise<void>(resolve => session.once("Tracing.tracingComplete", () => resolve()));
    await session.send("Tracing.end");
    await done;
    await session.detach();
    await writeFile(report, JSON.stringify({ result, events }));
  }
  expect(result.requests).toBe(1);
  expect(result.fallbackHits).toBe(1);
  expect(result.disposed).toBe(1);
  if (!optedIn) {
    expect(result.stats).toBeNull();
    return;
  }
  console.log("Sample worklet probe", JSON.stringify(result));
  expect(result.stats).toMatchObject({
    starts: 4,
    late: 0,
    active: 0,
    pending: 0,
    discontinuities: 0,
    rejected: 0,
    overflows: 0,
    stolen: 0,
    peakVoices: 3,
  });
  expect(result.stats.lastQuantum).toBeGreaterThan(0);
  expect(Math.max(...result.error)).toBeLessThan(0.00001);
  expect(Math.min(...result.peaks)).toBeGreaterThan(0.2);
  expect(result.stress).toMatchObject({ late: 1, pending: 128, peakPending: 128, overflows: 2 });
  expect(result.stress.maxLateFrames).toBeGreaterThan(0);
  expect(result.expired).toBeNull();
});
