import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const sampleRates = [44_100, 48_000, 88_200, 96_000] as const;
const fullMixSeconds = 32 * 4 * 60 / 140 + 3;

test("Trap Starter keeps headroom in raw float exports and live playback", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByTestId("open-load-dialog").click();
  await page.getByTestId("demo-load-trap-starter").click();
  await expect(page.getByTestId("project-name-input")).toHaveValue("Trap Starter");

  const mixes = await page.evaluate(async (rates) => {
    const [{ getStore }, { renderProject }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/audio/export.ts"),
    ]);
    const project = getStore().state.project;
    const measurements = [];
    const toDb = (amplitude: number) => 20 * Math.log10(amplitude);
    const inspect = (audio: AudioBuffer) => Array.from({ length: audio.numberOfChannels }, (_, channel) => {
      const samples = audio.getChannelData(channel);
      const bodyFrames = Math.floor(audio.sampleRate * 12);
      let peak = 0;
      let bodyPower = 0;
      for (let frame = 0; frame < samples.length; frame++) {
        const sample = samples[frame];
        peak = Math.max(peak, Math.abs(sample));
        if (frame < bodyFrames) bodyPower += sample * sample;
      }
      return { peakDbfs: toDb(peak), bodyRmsDbfs: toDb(Math.sqrt(bodyPower / bodyFrames)) };
    });

    for (const sampleRate of rates) {
      const { blob } = await renderProject(project, "wav", undefined, {
        wav: { sampleRate, bitDepth: 32, normalize: false },
      });
      const bytes = await blob.arrayBuffer();
      const header = new DataView(bytes);
      const codec = header.getUint16(20, true);
      const bits = header.getUint16(34, true);
      const encodedRate = header.getUint32(24, true);
      const decoded = await new OfflineAudioContext(2, 1, sampleRate).decodeAudioData(bytes);
      // Independent browser resampling does not use Studio's mastering estimator.
      const oversampled = sampleRate === 44_100
        ? await new OfflineAudioContext(2, 1, 4 * sampleRate).decodeAudioData(await blob.arrayBuffer())
        : undefined;
      measurements.push({
        codec, bits, encodedRate, rate: decoded.sampleRate, frames: decoded.length,
        channels: inspect(decoded),
        oversampledPeaksDb: oversampled ? inspect(oversampled).map(({ peakDbfs }) => peakDbfs) : [],
      });
    }
    return measurements;
  }, sampleRates);

  const unlock = page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first();
  if (await unlock.isVisible()) await unlock.click();
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Pause", exact: true }).first()).toBeVisible();
  const live = await page.evaluate(async () => {
    let peakDbfs = -Infinity;
    let positionBeats = 0;
    const until = performance.now() + 4_600;
    while (performance.now() < until) {
      const snapshot = window.__SN_AUDIO_ENGINE_STATUS__?.playback();
      if (snapshot?.contextState === "running" && snapshot.playbackState === "playing") {
        peakDbfs = Math.max(peakDbfs, ...snapshot.masterLevels.peakDb);
        positionBeats = Math.max(positionBeats, snapshot.positionBeats);
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 16));
    }
    return { peakDbfs, positionBeats };
  });
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  await testInfo.attach("trap-starter-headroom", { body: JSON.stringify({ mixes, live }), contentType: "application/json" });

  for (const [index, sampleRate] of sampleRates.entries()) {
    const mix = mixes[index];
    expect(mix).toMatchObject({
      codec: 3, bits: 32, encodedRate: sampleRate, rate: sampleRate,
      frames: Math.ceil(fullMixSeconds * sampleRate),
    });
    expect(mix.channels).toHaveLength(2);
    for (const channel of mix.channels) {
      expect(channel.peakDbfs).toBeLessThan(-1);
      expect(channel.bodyRmsDbfs).toBeGreaterThan(-35);
    }
  }
  expect(mixes[0].oversampledPeaksDb).toHaveLength(2);
  for (const peak of mixes[0].oversampledPeaksDb) expect(peak).toBeLessThan(-1);
  expect(live.positionBeats).toBeGreaterThan(8);
  expect(live.peakDbfs).toBeGreaterThan(-35);
  expect(live.peakDbfs).toBeLessThan(0);
});
