import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByTestId("project-name-input").waitFor();
});

async function report(name: string, data: unknown) {
  const folder = process.env.STUDIO_CABINET_EVIDENCE;
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, name), JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
}

test("cabinet impulse, onset, stereo, wet automation, rate conversion, gain protection and disposal", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const [{ createMixerBusProcessing }, { validateCabinetResponse }] = await Promise.all([
      import("/src/lib/audio/mixerBusProcessing.ts"), import("/src/lib/audio/cabinetResponse.ts"),
    ]);
    const samples = new Float32Array(2881 * 2);
    samples[0] = .5;
    samples[2 * 24] = .5;
    samples[2 * 2880] = -.25;
    samples[2 * 48 + 1] = -.5;
    function response(pcm: Float32Array) {
      return validateCabinetResponse({ name: "Stereo", channels: 2, sampleRate: 48000,
        samples: btoa(String.fromCharCode(...new Uint8Array(pcm.buffer))) });
    }
    const impulse = response(samples);
    async function render(rate: number, mix: number, enabled = true, automate = false, dispose = false, ir = impulse) {
      const ctx = new OfflineAudioContext(2, Math.round(.25 * rate), rate);
      const bus = createMixerBusProcessing(ctx, {
        id: "cab", name: "Cabinet", kind: "group", volume: 1, pan: 0, muted: false,
        inserts: [{ kind: "cabinet", response: ir, id: "ir", enabled, mix }],
        automationLanes: automate ? [{ param: "mix", targetId: "ir", interpolation: "step",
          breakpoints: [{ beat: 0, value: 0 }, { beat: 1, value: 1 }] }] : [],
      });
      const source = ctx.createBufferSource();
      const input = ctx.createBuffer(2, ctx.length, rate);
      for (const c of [0, 1]) {
        input.getChannelData(c)[0] = 1;
        input.getChannelData(c)[Math.round(.15 * rate)] = 1;
      }
      source.buffer = input;
      source.connect(bus.input);
      bus.output.connect(ctx.destination);
      bus.schedule(0, 2, 0, .1);
      source.start();
      if (dispose) bus.dispose();
      const audio = await ctx.startRendering();
      if (!dispose) bus.dispose();
      return [audio.getChannelData(0), audio.getChannelData(1)];
    }
    const dry = await render(48000, 0);
    const bypassed = await render(48000, 1, false);
    const wet = await render(48000, 1);
    const half = await render(48000, .5);
    const auto = await render(48000, .1, true, true);
    const disposed = await render(48000, 1, true, false, true);
    const dense = await render(48000, 1, true, false, false, response(new Float32Array(4096).fill(1)));
    let blendError = 0, bypassError = 0, laneError = 0, disposedPeak = 0;
    for (const c of [0, 1]) for (let i = 0; i < wet[c].length; i++) {
      blendError = Math.max(blendError, Math.abs((dry[c][i] + wet[c][i]) / 2 - half[c][i]));
      bypassError = Math.max(bypassError, Math.abs(dry[c][i] - bypassed[c][i]));
      laneError = Math.max(laneError, Math.abs(auto[c][i] - (i < 4800 ? dry[c][i] : wet[c][i])));
      disposedPeak = Math.max(disposedPeak, Math.abs(disposed[c][i]));
    }
    const rates = [];
    for (const hz of [44100, 48000, 88200, 96000]) {
      const [left, right] = await render(hz, 1);
      const peak = (data: Float32Array, start: number) => {
        let pos = start;
        for (let i = start; i < hz * .12; i++) if (Math.abs(data[i]) > Math.abs(data[pos])) pos = i;
        return pos;
      };
      rates.push({ hz, rightTap: peak(right, 0), lateTap: peak(left, Math.round(.05 * hz)),
        sum: left.subarray(0, Math.round(hz * .12)).reduce((sum, v) => sum + v, 0) });
    }
    return { blendError, bypassError, laneError, disposedPeak, rates,
      denseSum: dense[0].subarray(0, 4000).reduce((s,v) => s + v, 0),
      taps: [wet[0][0], wet[0][24], wet[0][2880], wet[1][0], wet[1][48]] };
  });
  for (const key of ["blendError", "bypassError", "laneError", "disposedPeak"] as const) expect(result[key]).toBeLessThan(1e-6);
  expect(result.denseSum).toBeCloseTo(2, 4);
  for (const [i, expected] of [.5, .5, -.25, 0, -.5].entries()) expect(result.taps[i]).toBeCloseTo(expected, 5);
  for (const { hz, rightTap, lateTap, sum } of result.rates) {
    expect(Math.abs(rightTap - .001 * hz)).toBeLessThanOrEqual(1);
    expect(Math.abs(lateTap - .06 * hz)).toBeLessThanOrEqual(1);
    expect(sum).toBeCloseTo(.75, 4);
  }
  await report("impulses.json", result);
});

test("live amp and cabinet match offline stereo levels and replacing the IR rebuilds the live branch", async ({ page }) => {
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
  const result = await page.evaluate(async () => {
    const [{ createMixerBusProcessing }, { validateCabinetResponse }, { resolveNativeAudioContext }, { createMixerInsert }] =
      await Promise.all([import("/src/lib/audio/mixerBusProcessing.ts"), import("/src/lib/audio/cabinetResponse.ts"),
        import("/src/lib/audio/toneConnection.ts"), import("/src/lib/plugins/mixerInserts.ts")]);
    const live = resolveNativeAudioContext();
    const rate = live.sampleRate;
    const taps = new Float32Array(2881);
    taps[0] = .5;
    taps[24] = .5;
    taps[2880] = -.25;
    const amp = createMixerInsert("amp", "amp", "Crunch");
    function bus(pcm: Float32Array) {
      const response = validateCabinetResponse({ name: "Twin pulse", sampleRate: 48000, channels: 1,
        samples: btoa(String.fromCharCode(...new Uint8Array(pcm.buffer))) });
      return { id: "bus", name: "Amp", kind: "group" as const, volume: 1, pan: 0, muted: false,
        inserts: [amp, { kind: "cabinet" as const, response, id: "same-id", enabled: true, mix: 1 }] };
    }
    const first = bus(taps);
    const second = bus(Float32Array.of(.5));
    const length = 8192;
    const freq = [1000, 2000];
    function tone(ctx: BaseAudioContext) {
      const osc = ctx.createBufferSource();
      const signal = ctx.createBuffer(2, rate, rate);
      for (const c of [0, 1]) {
        const data = signal.getChannelData(c);
        for (let i = 0; i < rate; i++) data[i] = .05 * Math.sin(2 * Math.PI * freq[c] * i / rate);
      }
      osc.buffer = signal;
      osc.loop = true;
      return osc;
    }
    function level(samples: Float32Array, hz: number) {
      let re = 0, im = 0;
      for (let i = 0; i < length; i++) {
        const phase = 2 * Math.PI * hz * i / rate;
        const y = samples[i] * (.5 - .5 * Math.cos(2 * Math.PI * i / length));
        re += y * Math.cos(phase);
        im += y * Math.sin(phase);
      }
      return Math.hypot(re, im) * 4 / length;
    }
    async function offline(settings: typeof first) {
      const ctx = new OfflineAudioContext(2, rate, rate);
      const chain = createMixerBusProcessing(ctx, settings);
      const osc = tone(ctx);
      osc.connect(chain.input);
      chain.output.connect(ctx.destination);
      osc.start();
      const out = await ctx.startRendering();
      chain.dispose();
      return freq.map((hz, c) => level(out.getChannelData(c).subarray(rate - length), hz));
    }
    const reference = [await offline(first), await offline(second)];
    const chain = createMixerBusProcessing(live, first, true);
    const osc = tone(live);
    osc.connect(chain.input);
    const split = live.createChannelSplitter(2);
    chain.output.connect(split);
    const sink = live.createGain();
    sink.gain.value = 0;
    sink.connect(live.destination);
    const analysers = freq.map((_, c) => {
      const analyser = live.createAnalyser();
      analyser.fftSize = length;
      split.connect(analyser, c);
      analyser.connect(sink);
      return analyser;
    });
    async function read() {
      const until = live.currentTime + .45;
      const limit = performance.now() + 4000;
      while (live.currentTime < until && performance.now() < limit) await new Promise(resolve => setTimeout(resolve, 30));
      return analysers.map((analyser, c) => {
        const buffer = new Float32Array(length);
        analyser.getFloatTimeDomainData(buffer);
        return level(buffer, freq[c]);
      });
    }
    osc.start();
    try {
      const initial = await read();
      chain.setSettings(second);
      const replaced = await read();
      return { rate, freq, reference, measured: [initial, replaced] };
    } finally {
      osc.stop();
      osc.disconnect();
      chain.dispose();
      split.disconnect();
      for (const analyser of analysers) analyser.disconnect();
      sink.disconnect();
    }
  });
  for (let step = 0; step < 2; step++) for (const c of [0, 1]) {
    expect(result.reference[step][c]).toBeGreaterThan(.003);
    expect(Math.abs(result.reference[step][c] - result.measured[step][c])).toBeLessThan(.0005);
  }
  expect(Math.abs(result.measured[0][0] - result.measured[1][0])).toBeGreaterThan(.003);
  await report("parity.json", result);
});
