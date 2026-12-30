// Open the external listening folder, then import its exact files through the built app.
import { createRequire } from "node:module";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import {
  createStaticReleaseServer,
  readDeployment,
} from "../../artifacts/studio/scripts/static-release-server.mjs";

const { chromium, expect } = createRequire(
  new URL("../../artifacts/studio/package.json", import.meta.url),
)("@playwright/test");
const root = resolve(import.meta.dirname, "../.."),
  folder = resolve(process.argv[2]);
const server = createStaticReleaseServer(
  readDeployment(readFileSync(join(root, ".replit"), "utf8"), root),
);
const browser = await chromium.launch({
  channel: "chrome",
  chromiumSandbox: true,
});
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/studio";
  const errors = [],
    reports = [];
  const page = await browser.newPage({ viewport: { width: 320, height: 680 } });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(pathToFileURL(join(folder, "index.html")).href);
  const buttons = await page.getByRole("button").all();
  assert.equal(buttons.length, 13);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    320,
  );
  for (const [i, button] of buttons.entries()) {
    const filename = await button
      .locator("..")
      .getByRole("link")
      .getAttribute("download");
    await button.click();
    await page.waitForFunction(
      (file) => {
        const p = document.querySelector("audio");
        return (
          p.currentSrc.endsWith(file) &&
          !p.paused &&
          !p.error &&
          p.readyState >= 2 &&
          p.currentTime > 0
        );
      },
      filename,
      { timeout: 5000 },
    );
    if (i === 0)
      await page.locator("audio").evaluate((p) => {
        p.currentTime = 8.5;
      });
    if (i === 1)
      assert.ok(
        await page.locator("audio").evaluate((p) => p.currentTime >= 8.5),
      );
  }
  await page.close();
  for (const [profile, title] of [
    ["neon", "Neon Keys"],
    ["Reference", "Shogun Grand Reference"],
  ]) {
    const p = await browser.newPage({
      viewport: { width: 1480, height: 940 },
      serviceWorkers: "block",
    });
    const recordings = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (/\.(flac|ogg)$/.test(r.url())) recordings.push(r.url());
    });
    await p.addInitScript(() => {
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
    });
    await p.goto(url);
    await p.getByTestId("open-load-dialog").click();
    const [chooser] = await Promise.all([
      p.waitForEvent("filechooser"),
      p.getByTestId("load-project-backup").click(),
    ]);
    await chooser.setFiles(join(folder, profile + ".snproj.json"));
    await p.getByTestId("import-summary-confirm").click({ timeout: 60000 });
    await expect(p.getByTestId("project-name-input")).toHaveValue(title, {
      timeout: 45000,
    });
    const button = (name) =>
      p.getByRole("button", { name, exact: true }).first();
    await button("Tap to Enable Audio").click();
    await button("Mix Chamber").click();
    const transport = p.getByRole("group", {
      name: "Playback controls",
      exact: true,
    });
    await transport.getByRole("button", { name: "Play", exact: true }).click();
    const level = p.getByRole("meter", { name: "Master output level" }).last();
    await expect
      .poll(
        async () => Number((await level.getAttribute("aria-valuenow")) ?? -60),
        { timeout: 20000 },
      )
      .toBeGreaterThan(-55);
    const meter = await level.getAttribute("aria-valuenow");
    const voices = await p.evaluate(() =>
      window.__SN_AUDIO_ENGINE_STATUS__.sampledInstruments(),
    );
    assert.equal(voices.length, 1);
    assert.equal(voices[0].status, "ready");
    assert.equal(recordings.length, 0);
    await transport.getByRole("button", { name: "Stop", exact: true }).click();
    reports.push({
      profile,
      meter,
      pcm: voices[0].decodedPcmBytes,
      fetches: recordings.length,
    });
    await p.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify(
      {
        browser: browser.version(),
        audioLinks: buttons.length,
        reports,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
  server.close();
}
