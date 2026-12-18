import { expect, test } from "@playwright/test";

test("fitted preview joins the running project after decoding, follows a short loop and releases on pause", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        tutorEnabled: false,
        autosaveEnabled: false,
      }),
    );
  });
  await page.goto("/studio");
  await page
    .getByRole("button", { name: "Tap to Enable Audio" })
    .first()
    .click();
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  await page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    const { getStore } = await import("/src/store.ts");
    const Tone = await import("/node_modules/.vite/deps/tone.js");
    getStore().patchProject({
      bpm: 96,
      bars: 4,
      tracks: [],
      loopEnabled: true,
      loopStartBeat: 2,
      loopEndBeat: 4,
    });
    audio.setBpm(96);
    audio.setLoop(true, 2, 4);
    audio.setMetronome(false);
    audio.seekToBeat(2);
    if (!audio.play()) throw Error("Could not start the clock");
    const events: Array<{ offset: number; expected: number; speed: number }> =
      [];
    Object.assign(window, { events });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (
      when = 0,
      offset = 0,
      duration?: number,
    ) {
      if (
        this.loop &&
        this.buffer &&
        Math.abs(this.buffer.duration - 5) < 0.001
      ) {
        events.push({
          offset,
          expected: Tone.getTransport().getSecondsAtTime(when) % 5,
          speed: this.playbackRate.value,
        });
      }
      return start.call(this, when, offset, duration);
    };
  });
  await page
    .getByRole("button", { name: "Browse Sound Vault catalog" })
    .click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  await vault.getByLabel("Search catalog").fill("Crossed");
  await vault.getByLabel(/Fit preview and insert/).check();
  await vault.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(vault.getByText("Playing on the project grid.")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "events").length))
    .toBeGreaterThanOrEqual(2);
  const events = await page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    audio.pause();
    return Reflect.get(window, "events");
  });
  expect(events[0].offset).toBeGreaterThan(1.2);
  expect(Math.abs(events[0].offset - events[0].expected)).toBeLessThan(0.004);
  expect(events[1].offset).toBeCloseTo(1.25, 2);
  expect(events.every((e: { speed: number }) => e.speed === 1)).toBe(true);
  await expect(
    vault.getByRole("button", { name: "Preview", exact: true }),
  ).toBeVisible();
  await expect(vault.getByText("Playing on the project grid.")).toHaveCount(0);
  await page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    audio.stop();
  });
});
