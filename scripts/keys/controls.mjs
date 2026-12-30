// Exercise the built transport with a real keyboard project and no starter tracks.
import { createRequire } from "node:module";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import {
  createStaticReleaseServer,
  readDeployment,
} from "../../artifacts/studio/scripts/static-release-server.mjs";

const { chromium, expect } = createRequire(
  new URL("../../artifacts/studio/package.json", import.meta.url),
)("@playwright/test");
const root = resolve(import.meta.dirname, "../..");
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
  const trials = [];
  for (const performanceMode of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 1600, height: 1000 },
      serviceWorkers: "block",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text().slice(0, 240));
    });
    page.setDefaultTimeout(15000);
    await page.addInitScript((performanceMode) => {
      localStorage.setItem("studio.onboardingShown", "1");
      localStorage.setItem(
        "studio.settings.v1",
        JSON.stringify({
          performanceMode,
          uiMode: "expert",
          tutorEnabled: false,
          autosaveEnabled: false,
          restoreLastProjectOnLaunch: false,
        }),
      );
      const proto = CanvasRenderingContext2D.prototype;
      const stroke = proto.stroke,
        lineTo = proto.lineTo;
      let count = 0;
      const stats = (window.scopeStats = { strokes: 0, lines: 0 });
      const scope = (ctx) =>
        ctx.canvas.getAttribute("aria-label") === "Master oscilloscope";
      proto.lineTo = function (...args) {
        if (scope(this)) count++;
        return lineTo.apply(this, args);
      };
      proto.stroke = function (...args) {
        if (scope(this)) {
          stats.strokes++;
          stats.lines = count;
          count = 0;
        }
        return stroke.apply(this, args);
      };
    }, performanceMode);
    await page.goto(url);
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    const space = async () => {
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press("Space");
    };
    await page.getByTestId("open-load-dialog").click();
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByTestId("load-project-backup").click(),
    ]);
    await chooser.setFiles(resolve(process.argv[2], "neon.snproj.json"));
    await page.getByTestId("import-summary-confirm").click({ timeout: 45000 });
    await expect(page.getByTestId("project-name-input")).toHaveValue(
      "Neon Keys",
      { timeout: 30000 },
    );
    await button("Tap to Enable Audio").click();
    await space();
    await expect(button("Pause")).toBeVisible();
    await page.waitForFunction(
      () =>
        window.__SN_AUDIO_ENGINE_STATUS__.playback().masterLevels.peakDb[0] >
        -55,
    );
    await button("Toggle audio diagnostics panel").click();
    await expect(button("Close diagnostics")).toBeVisible();
    await expect(button("Pause")).toBeVisible();
    await button("Close diagnostics").click();
    const scope = page.getByLabel("Master oscilloscope").first();
    await expect(scope).toBeVisible();
    const stats = () => page.evaluate(() => ({ ...window.scopeStats }));
    const start = await stats();
    await expect
      .poll(async () => (await stats()).strokes)
      .toBeGreaterThan(start.strokes);
    const running = await stats();
    await scope.evaluate((c) => {
      c.style.display = "none";
    });
    await page.waitForTimeout(250);
    const hidden = await stats();
    await page.waitForTimeout(500);
    const hiddenDelta = (await stats()).strokes - hidden.strokes;
    assert.equal(hiddenDelta, 0);
    await scope.evaluate((c) => {
      c.style.removeProperty("display");
    });
    await expect
      .poll(async () => (await stats()).strokes)
      .toBeGreaterThan(hidden.strokes);
    await space();
    await expect(button("Play")).toBeVisible();
    await space();
    await expect(button("Pause")).toBeVisible();
    await button("Stop").click();
    await expect(button("Play")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.__SN_AUDIO_ENGINE_STATUS__.sampledInstruments()[0]
              .activeSources,
        ),
      )
      .toBe(0);
    assert.deepEqual(errors, []);
    trials.push({
      performanceMode,
      segments: running.lines,
      hiddenDelta,
      errors,
    });
    await page.close();
  }
  console.log(JSON.stringify({ browser: browser.version(), trials }, null, 2));
  assert.ok(trials[0].segments > trials[1].segments && trials[1].segments > 0);
} finally {
  await browser.close();
  server.close();
}
