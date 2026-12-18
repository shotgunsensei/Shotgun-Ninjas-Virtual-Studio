import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1480, height: 940 }, serviceWorkers: "block" });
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
