import { expect, test } from "@playwright/test";
import { instrumentWave } from "./helpers/instrumentWaveFixture";

test.use({ viewport: { width: 1480, height: 940 }, serviceWorkers: "block" });

for (const [mode, hint, rejectBlock] of [
  ["balanced", "balanced", false],
  ["dense", 0.08, false],
  ["dense", 0.08, true],
] as const) {
  test(`wrapped audio requests ${mode} latency${rejectBlock ? " when the block size is rejected" : ""} on one clock`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(({ mode, rejectBlock }) => {
      Reflect.deleteProperty(AudioParam.prototype, "cancelAndHoldAtTime");
      localStorage.setItem("studio.onboardingShown", "1");
      localStorage.setItem("studio.settings.v1", JSON.stringify({
        uiMode: "expert", tutorEnabled: false, latencyMode: mode, restoreLastProjectOnLaunch: false,
      }));
      const requests: AudioContextOptions[] = [];
      const clocks: AudioContext[] = [];
      window.AudioContext = new Proxy(window.AudioContext, {
        construct(target, args, newTarget) {
          requests.push(args[0] ?? {});
          if (rejectBlock && args[0]?.renderSizeHint) throw new TypeError("Unsupported block size");
          const clock = Reflect.construct(target, args, newTarget) as AudioContext;
          clocks.push(clock);
          return clock;
        },
      });
      Object.assign(window, { latencyReadings: () => clocks.map(c => ({
        rate: c.sampleRate, block: (c as any).renderQuantumSize ?? null,
        baseLatency: c.baseLatency ?? null, outputLatency: c.outputLatency ?? null,
        underruns: (c as any).playbackStats?.underrunEvents ?? null,
      })), latencyProbe: () => ({
        requests, states: clocks.map(c => c.state), native: !!(window as any).__SN_NATIVE_TONE_CONTEXT__,
      }) });
    }, { mode, rejectBlock });
    await page.goto("/studio");
    const enable = page.getByRole("button", { name: "Tap to Enable Audio", exact: true });
    await enable.click();
    await expect(enable).toBeHidden();
    const options = { latencyHint: hint, ...(mode === "dense" ? { renderSizeHint: 768 } : {}) };
    expect(await page.evaluate(() => (window as any).latencyProbe())).toEqual({
      requests: rejectBlock ? [options, { latencyHint: hint }] : [options],
      states: ["running"], native: false,
    });
    if (process.env.STUDIO_LATENCY_REPORT) {
      const readings = await page.evaluate(() => (window as any).latencyReadings());
      console.log("PCM clock", JSON.stringify({ browser: test.info().project.name, mode, rejectBlock, readings }));
    }
    expect(errors).toEqual([]);
  });
}

test("a looping audio clip reaches the master on a wrapped audio context", async ({ page, browserName }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((simulate) => {
    // Exercise the compatibility context in Chromium CI. Firefox uses it naturally.
    if (simulate) Reflect.deleteProperty(AudioParam.prototype, "cancelAndHoldAtTime");
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  }, browserName === "chromium");

  const wav = instrumentWave("probe.wav", 2, [500], 4000);
  const backup = {
    format: "shotgun-ninjas-studio-project", version: 1,
    project: {
      id: "clip-probe", name: "Clip playback", bpm: 120, bars: 1, masterVolume: 0.5,
      loopEnabled: true, loopStartBeat: 0, loopEndBeat: 4, metronome: false, countIn: false,
      tracks: [{
        id: "probe", name: "Probe", kind: "vocals", preset: "clean", volume: 0.7,
        pan: 0, muted: false, solo: false, armed: false, noteClips: [],
        fx: { reverb: 0, delay: 0, filter: 1 },
        audioClips: [{
          id: "signal", name: wav.name, blobKey: "signal", start: 0, durationSec: 2,
          mimeType: wav.type, base64: Buffer.from(await wav.arrayBuffer()).toString("base64"),
        }],
      }],
    },
  };
  await page.goto("/studio");
  await page.getByTestId("open-load-dialog").click();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"), page.getByTestId("load-project-backup").click(),
  ]);
  await chooser.setFiles({
    name: "probe.snproj.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.getByTestId("import-summary-confirm").click();
  await expect(page.getByTestId("project-name-input")).toHaveValue("Clip playback");
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  await button("Tap to Enable Audio").click();
  expect(await page.evaluate(() => Boolean((window as any).__SN_NATIVE_TONE_CONTEXT__))).toBe(false);
  await button("Mix Chamber").click();
  const transport = page.getByRole("group", { name: "Playback controls", exact: true });
  await transport.getByRole("button", { name: "Play", exact: true }).click();
  const meter = page.getByRole("meter", { name: "Master output level" }).last();
  const level = async () => Number((await meter.getAttribute("aria-valuenow")) ?? "-60");
  const audible = () => expect.poll(level).toBeGreaterThan(-50);
  await audible();
  await button("Mute Probe").click();
  await expect.poll(level).toBe(-60);
  // Stay muted for a full cycle. The existing loop must return through the fader.
  await page.waitForTimeout(2100);
  await button("Mute Probe").click();
  await audible();
  await transport.getByRole("button", { name: "Stop", exact: true }).click();
  await expect.poll(level).toBe(-60);
  expect(errors).toEqual([]);
});

test("Vocal Lab loads the PCM processor on demand and captures a timed take on the existing clock", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        tutorEnabled: false,
        autosaveEnabled: false,
        restoreLastProjectOnLaunch: false,
      }),
    );
    const clocks: AudioContext[] = [];
    const probe = {
      calls: 0,
      stopped: 0,
      active: () => clocks.filter((c) => c.state !== "closed").length,
    };
    Object.defineProperty(window, "pcmProbe", { value: probe });
    window.AudioContext = new Proxy(window.AudioContext, {
      construct(target, args, newTarget) {
        const context = Reflect.construct(
          target,
          args,
          newTarget,
        ) as AudioContext;
        clocks.push(context);
        return context;
      },
    });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        const context = clocks.find((c) => c.state === "running");
        if (!context) throw new Error("Studio has no running audio clock.");
        probe.calls++;
        const source = context.createOscillator();
        const dest = context.createMediaStreamDestination();
        source.frequency.value = 220;
        source.connect(dest);
        source.start();
        const input = dest.stream.getAudioTracks()[0];
        const stop = input.stop.bind(input);
        input.stop = () => {
          probe.stopped++;
          source.stop();
          source.disconnect();
          stop();
        };
        return dest.stream;
      },
    });
  });
  await page.goto("/studio");
  await page.getByRole("button", { name: "Vocal Lab", exact: true }).click();
  const editor = page.getByRole("region", { name: "Bottom editor" });
  await page.getByLabel("Count-in", { exact: true }).selectOption("0");
  await editor.getByLabel("Recording mode").selectOption("punch");
  await editor.getByLabel("Punch In beat").fill("1.5");
  await editor.getByLabel("Punch Out beat").fill("2.5");
  expect(await page.evaluate(() => (window as any).pcmProbe.calls)).toBe(0);
  await page
    .getByRole("button", { name: "Record", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Review recorded take" });
  await expect(dialog).toBeVisible({ timeout: 25_000 });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(editor.getByText(/Last take · PCM 24/)).toBeVisible();
  await expect(page.getByTestId("audio-clip")).toHaveCount(1);
  expect(
    await page.evaluate(() => {
      const probe = (window as any).pcmProbe;
      return [probe.active(), probe.calls, probe.stopped];
    }),
  ).toEqual([1, 1, 1]);
  expect(errors).toEqual([]);
});
