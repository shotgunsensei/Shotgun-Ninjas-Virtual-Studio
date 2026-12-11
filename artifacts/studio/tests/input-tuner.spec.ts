import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("bass tuner reads real low E and releases active and late microphone streams", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false, autosaveEnabled: false }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("spinbutton", { name: "BPM — project tempo" }).first().waitFor();
  await page.evaluate(async () => {
    const [{ getStore, makeTrack }, { resolveNativeAudioContext }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/audio/toneConnection.ts"),
    ]);
    const studio = getStore();
    const bass = makeTrack("bass", "Tuner bass test", "finger");
    studio.patchProject({ tracks: [bass] });
    studio.set({ selectedTrackId: bass.id });

    const context = resolveNativeAudioContext();
    const probe = { defer: false, resolve: null as null | (() => void), streams: [] as MediaStreamTrack[] };
    Object.assign(window, { inputTunerProbe: probe });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: () => {
      // Still exercise a real Web Audio stream, analyser and pitch calculation.
      const tone = context.createOscillator();
      tone.frequency.value = 440 * 2 ** ((28 - 69) / 12);
      const toneLevel = context.createGain();
      toneLevel.gain.value = 0.3;
      const destination = context.createMediaStreamDestination();
      tone.connect(toneLevel).connect(destination);
      tone.start();
      const track = destination.stream.getAudioTracks()[0];
      const stop = track.stop.bind(track);
      track.stop = () => {
        tone.stop();
        tone.disconnect();
        toneLevel.disconnect();
        stop();
      };
      probe.streams.push(track);
      if (!probe.defer) return Promise.resolve(destination.stream);
      return new Promise<MediaStream>((resolve) => { probe.resolve = () => resolve(destination.stream); });
    } });
  });
  const tuner = page.getByText("Input tuner", { exact: true });
  await tuner.click();
  await page.getByRole("button", { name: "Start tuner", exact: true }).click();
  await expect(page.getByTestId("input-tuner-reading")).toHaveText(/E1 · 41\.\d+ Hz · In tune/);
  await page.getByRole("button", { name: "Stop tuner", exact: true }).click();
  const streams = () => page.evaluate(() => (window as typeof window & { inputTunerProbe: { streams: MediaStreamTrack[] } })
    .inputTunerProbe.streams.map(({ readyState }) => readyState));
  await expect.poll(streams).toEqual(["ended"]);

  await page.evaluate(() => { (window as typeof window & { inputTunerProbe: { defer: boolean } }).inputTunerProbe.defer = true; });
  await page.getByRole("button", { name: "Start tuner", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cancel tuner", exact: true })).toBeVisible();
  await expect.poll(streams).toEqual(["ended", "live"]);
  await tuner.click();
  await page.evaluate(() => { (window as typeof window & { inputTunerProbe: { resolve: () => void } }).inputTunerProbe.resolve(); });
  await expect.poll(streams).toEqual(["ended", "ended"]);
  await expect(page.getByTestId("input-tuner-reading")).toHaveCount(0);
});
