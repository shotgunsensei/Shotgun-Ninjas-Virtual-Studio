// Explicit network acceptance. No login, existing browser state or user files.
import { chromium, firefox } from "@playwright/test";
import { readFile, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  createStaticReleaseServer,
  readDeployment,
} from "./static-release-server.mjs";
import { bank } from "../../../scripts/shogun/soundfont-fixture.mjs";
import { waveHeader } from "../src/lib/export/wav.ts";
import { once } from "node:events";
import { directSignal } from "./direct-signal.mjs";
import assert from "node:assert/strict";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const server = createStaticReleaseServer(
  readDeployment(await readFile(join(root, ".replit"), "utf8"), root),
);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const receipt =
  process.argv[2] && JSON.parse(await readFile(process.argv[2], "utf8"));
const origin = receipt
  ? "https://shotgunninjas.studio"
  : "http://127.0.0.1:" + server.address().port;
async function verifyIdentity() {
  if (!receipt) return;
  assert.equal(receipt.origin, origin);
  const response = await fetch(origin + "/studio-build.json", {
    redirect: "error",
    cache: "no-store",
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), receipt.build);
}
try {
  await verifyIdentity();
  for (const [name, driver, options] of [
    [
      "Chrome",
      chromium,
      {
        executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
        chromiumSandbox: true,
      },
    ],
    ["Edge", chromium, { channel: "msedge", chromiumSandbox: true }],
    ["Firefox", firefox, {}],
  ]) {
    const browser = await driver.launch(options);
    try {
      const ctx = await browser.newContext({
        viewport: { width: 1480, height: 940 },
      });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        localStorage.setItem("studio.onboardingShown", "1");
        localStorage.setItem(
          "studio.settings.v1",
          JSON.stringify({
            uiMode: "expert",
            tutorEnabled: false,
            restoreLastProjectOnLaunch: false,
          }),
        );
      });
      let file;
      const req = [],
        errors = [];
      ctx.on("request", (r) => {
        if (/\/assets\/directSynthWorker-[\w-]+\.js$/.test(r.url()))
          file = r.url();
        if (
          /^https:\/\/(cdn\.jsdelivr\.net|sfztools\.github\.io)\//.test(r.url())
        )
          req.push([r.url(), r.method(), r.postData()?.length ?? 0]);
      });
      page.on("pageerror", (err) => errors.push(err.message));
      await page.goto(origin + "/studio");
      await page.locator("header").waitFor({ state: "visible" });
      await page
        .getByRole("button", { name: "Tap to Enable Audio", exact: true })
        .first()
        .click();

      const panel = page.getByTestId("sample-instrument-panel");
      const dialog = page.getByRole("dialog", {
        name: "Import multisample instrument",
      });
      const folder = await mkdtemp(join(tmpdir(), "studio-engine-"));
      const wav = Buffer.alloc(96000);
      for (let i = 0; i < 48000; i++)
        wav.writeInt16LE(
          Math.round(14000 * Math.sin((2 * Math.PI * 440 * i) / 48000)),
          i * 2,
        );
      await writeFile(
        join(folder, "A.wav"),
        Buffer.concat([Buffer.from(waveHeader(48000, 1, 48000, 16)), wav]),
      );
      const runs = [];
      for (const mode of ["FluidSynth", "sfizz"]) {
        const fluid = mode === "FluidSynth";
        const before = req.length;
        for (const [cold, direct] of [
          [true, true],
          [true, false],
          [false, true],
          [false, false],
        ]) {
          if (!cold) await ctx.setOffline(true);
          await panel
            .getByRole("button", { name: "Import SF2 or SFZ", exact: true })
            .click({ timeout: 7000 });
          const input = dialog.getByLabel("Instrument file", { exact: true });
          if (fluid) {
            await input.setInputFiles({
              name: "test.sf2",
              mimeType: "application/octet-stream",
              buffer: Buffer.from(bank),
            });
            await dialog.getByLabel("SoundFont preset").waitFor();
          } else {
            await input.setInputFiles({
              name: "test.sfz",
              mimeType: "text/plain",
              buffer: Buffer.from(
                "<region> key=69 sample=A.wav cutoff=2200 pan=10",
              ),
            });
            await dialog
              .getByLabel("Folder containing the SFZ")
              .setInputFiles(folder);
          }
          await dialog.getByRole("checkbox", { name: /Render with/ }).check();
          if (direct)
            await dialog
              .getByRole("checkbox", { name: /Play directly/ })
              .check();
          if (fluid && !direct) {
            await dialog.getByLabel("First MIDI key").fill("69");
            await dialog.getByLabel("Last MIDI key").fill("69");
          }
          if (cold && direct) assert.equal(req.length, before);
          const start = Date.now();
          await dialog
            .getByRole("button", { name: "Import to track", exact: true })
            .click();
          await Promise.race([
            dialog.waitFor({ state: "hidden" }),
            dialog
              .getByRole("alert")
              .waitFor()
              .then(async () => {
                throw Error(await dialog.getByRole("alert").innerText());
              }),
          ]);
          await panel
            .getByText(new RegExp(mode + " · "))
            .first()
            .waitFor();
          await page
            .getByText(
              direct ? "Direct WASM ready" : "Multisample instrument ready",
              { exact: true },
            )
            .first()
            .waitFor();
          runs.push({ mode, online: cold, direct, ms: Date.now() - start });
          if (!cold && !direct) {
            assert(file, "Missing built synthesis worker");
            const data = fluid
              ? Buffer.from(bank)
              : await readFile(join(folder, "A.wav"));
            await directSignal(
              (probe, args) => page.evaluate(probe, { ...args, stream: "" }),
              file,
              mode.toLowerCase(),
              data.toString("base64"),
            );
          }
          await ctx.setOffline(false);
          assert.equal(req.length, before + 2);
        }
      }
      assert.deepEqual(errors, []);
      assert(req.every(([, method, bytes]) => method === "GET" && bytes === 0));
      console.log(
        JSON.stringify({
          name,
          version: browser.version(),
          runs,
          requests: req.length,
          errors,
        }),
      );
    } finally {
      await browser.close();
    }
  }
  await verifyIdentity();
} finally {
  server.close();
}
