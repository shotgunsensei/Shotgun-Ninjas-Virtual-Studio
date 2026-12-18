import { expect, test } from "@playwright/test";

test("recorded auditions verify delivery, play through the Studio and stop without downloading a bank", async ({
  page,
}) => {
  test.setTimeout(60000);
  const samples: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".flac")) samples.push(new URL(r.url()).pathname);
  });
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
    const start = AudioBufferSourceNode.prototype.start;
    const hearings: number[] = [];
    Object.assign(window, { hearings });
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer && Math.abs(this.buffer.duration - 6) < 0.001) {
        hearings.push(
          this.buffer.getChannelData(0).reduce((sum, v) => sum + v * v, 0),
        );
      }
      return start.apply(this, args);
    };
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/studio");
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" }).first();
  await button("Tap to Enable Audio").click();
  await button("Sound Vault").click();
  await button("Browse Sound Vault catalog").click();
  for (const [bank, dry, processed] of [
    ["Shogun Grand", "dry piano", "Blue Lantern"],
    ["Forge Room", "dry drums", "Backline"],
  ]) {
    const title = page.locator("summary").filter({ hasText: bank });
    await title.click();
    const before = samples.length;
    await button(new RegExp("Hear " + dry)).click();
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, "hearings").length))
      .toBe(before + 1);
    await page.getByLabel(bank + " track sound").selectOption("mix");
    await button(new RegExp("Hear " + processed)).click();
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, "hearings").length))
      .toBe(before + 2);
    if (process.env.STUDIO_MIX_REPORT) {
      const { join } = await import("node:path");
      await title
        .locator("..")
        .screenshot({
          path: join(process.env.STUDIO_MIX_REPORT, dry + "-browser.png"),
        });
    }
    await button(new RegExp("Stop " + processed)).click();
    await title.click();
  }
  expect(samples).toEqual([
    "/demos/piano-dry.flac",
    "/demos/piano-mixed.flac",
    "/demos/drums-dry.flac",
    "/demos/drums-mixed.flac",
  ]);
  const energies: number[] = await page.evaluate(() =>
    Reflect.get(window, "hearings"),
  );
  expect(Math.min(...energies)).toBeGreaterThan(0);
  expect(new Set(energies).size).toBe(4);
  await page.route("**/demos/drums-mixed.flac", async (r) => {
    const bytes = Buffer.from(await (await r.fetch()).body());
    bytes[100] ^= 1;
    await r.fulfill({ body: bytes, contentType: "audio/flac" });
  });
  await page.locator("summary").filter({ hasText: "Forge Room" }).click();
  await button(/Hear Backline/).click();
  await expect(page.getByText(/Preview checksum mismatch/)).toBeVisible();
  expect(
    await page.evaluate(() => Reflect.get(window, "hearings").length),
  ).toBe(4);
});
