/** Exercise the static release via its visible controls. No source module imports. */
import { createRequire } from "node:module";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import {
  createStaticReleaseServer,
  readDeployment,
} from "../../artifacts/studio/scripts/static-release-server.mjs";

const driver = createRequire(
  new URL("../../artifacts/studio/package.json", import.meta.url),
)("@playwright/test");
const root = resolve(import.meta.dirname, "../..");
const deployment = readDeployment(
  readFileSync(join(root, ".replit"), "utf8"),
  root,
);
const server = createStaticReleaseServer(deployment);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port + "/studio";
const output = process.argv[2];
const profiles = process.argv.slice(3);
const results = [];
try {
  for (const key of profiles.length
    ? profiles
    : ["chrome", "msedge", "firefox", "webkit", "touch"]) {
    const mobile = key === "touch";
    const chromium = mobile || key === "chrome" || key === "msedge";
    let browser;
    try {
      browser = await (chromium ? driver.chromium : driver[key]).launch(
        chromium
          ? { channel: mobile ? "chrome" : key, chromiumSandbox: true }
          : {},
      );
      for (const profile of ["neon", "Reference"]) {
        const report = {
          key,
          profile,
          version: browser.version(),
          mobileEmulation: mobile,
          errors: [],
          passed: false,
        };
        results.push(report);
        const context = await browser.newContext({
          viewport: mobile
            ? { width: 390, height: 844 }
            : { width: 1480, height: 940 },
          hasTouch: mobile,
          isMobile: mobile,
          acceptDownloads: false,
        });
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        page.on("pageerror", (e) => report.errors.push(e.message));
        const paths = [];
        page.on("request", (r) => {
          if (/\.(flac|ogg)$/.test(r.url()))
            paths.push(new URL(r.url()).pathname);
        });
        const button = (name) =>
          page.getByRole("button", { name, exact: true }).first();
        const press = (locator) => (mobile ? locator.tap() : locator.click());
        try {
          await page.goto(new URL("/studio-build.json", url).href);
          report.api = await page.evaluate(() => ({
            audioContext: typeof AudioContext,
            webkitAudioContext: typeof window.webkitAudioContext,
            offlineAudioContext: typeof OfflineAudioContext,
            workletNode: typeof AudioWorkletNode,
          }));
          if (report.api.audioContext !== "function") {
            throw Error(
              "No standard AudioContext constructor on the same-origin metadata page",
            );
          }
          await page.addInitScript(() => {
            window.clocks = [];
            if (typeof window.AudioContext === "function")
              window.AudioContext = new Proxy(window.AudioContext, {
                construct(Target, args) {
                  const ctx = new Target(...args);
                  window.clocks.push(ctx);
                  return ctx;
                },
              });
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
          await page.goto(url);
          await press(button("Tap to Enable Audio"));
          if (mobile) await press(button("Menu"));
          await press(button("Sound Vault"));
          if (!mobile) await press(button("Browse Sound Vault catalog"));
          const vault = page.getByRole("dialog", {
            name: "Sound Vault catalog",
          });
          const piano = profile === "Reference";
          const name = piano ? "Shogun Grand" : "Neon Keys";
          await press(vault.locator("summary").filter({ hasText: name }));
          if (piano)
            await page.getByLabel("Resource profile").selectOption(profile);
          report.overflow = await vault.evaluate(
            (el) => el.scrollWidth - el.clientWidth,
          );
          assert.equal(report.overflow, 0);
          assert.equal(paths.length, 0);
          if (!piano) {
            await press(vault.getByRole("button", { name: /Hear Last Train/ }));
            await press(vault.getByRole("button", { name: /Stop Last Train/ }));
            assert.deepEqual(paths.splice(0), ["/demos/keys-neon-dry.flac"]);
          }
          const start = performance.now();
          await press(
            button(piano ? "Keep offline" : "Keep instrument offline"),
          );
          await button(piano ? "Verify download" : "Verify instrument").waitFor(
            { timeout: 45000 },
          );
          report.installMs = Math.round(performance.now() - start);
          report.assets = new Set(paths).size;
          assert.equal(report.assets, piano ? 80 : 48);
          await context.setOffline(true);
          await press(
            button(
              piano ? "Add with Glass Steps MIDI" : "Add with Last Train MIDI",
            ),
          );
          await vault.waitFor({ state: "hidden", timeout: 45000 });
          assert.equal(paths.length, report.assets);
          await press(button("Play"));
          await page.waitForFunction(
            () => {
              const status = window.__SN_AUDIO_ENGINE_STATUS__;
              return (
                status
                  ?.sampledInstruments()
                  .some((s) => s.status === "ready" && s.activeSources > 0) &&
                status
                  .playback()
                  .masterLevels.peakDb.every((peak) => peak > -55)
              );
            },
            null,
            { timeout: 30000 },
          );
          Object.assign(
            report,
            await page.evaluate(() => {
              const ctx = window.clocks.find((ctx) => ctx.state === "running");
              const status = window.__SN_AUDIO_ENGINE_STATUS__;
              return {
                clocks: window.clocks.length,
                rate: ctx?.sampleRate,
                block: ctx?.renderQuantumSize ?? null,
                baseLatency: ctx?.baseLatency ?? null,
                outputLatency: ctx?.outputLatency ?? null,
                underruns: ctx?.playbackStats?.underrunEvents ?? null,
                master: status.playback().masterLevels.peakDb,
                instruments: status
                  .sampledInstruments()
                  .map(({ status, activeSources, decodedPcmBytes }) => ({
                    status,
                    activeSources,
                    decodedPcmBytes,
                  })),
              };
            }),
          );
          await press(button("Stop"));
          assert.equal(report.clocks, 1);
          assert.deepEqual(report.errors, []);
          report.passed = true;
        } catch (e) {
          report.failure = String(e).slice(0, 800);
          report.status = await page
            .locator("details[open] [role=status]")
            .allTextContents()
            .catch(() => []);
        } finally {
          console.log(key, profile, report.passed, report.failure ?? "");
          await context.close();
          writeFileSync(output, JSON.stringify(results, null, 2) + "\n");
        }
      }
    } catch (e) {
      results.push({ key, passed: false, failure: String(e).slice(0, 300) });
    } finally {
      await browser?.close();
      writeFileSync(output, JSON.stringify(results, null, 2) + "\n");
    }
  }
} finally {
  server.close();
}
if (!results.every((r) => r.passed)) process.exitCode = 1;
