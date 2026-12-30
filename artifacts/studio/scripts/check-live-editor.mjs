// Opt-in post-publication probe. Only public catalog data and a new profile
// are used. No login, microphone, project upload or application test hooks.
import { chromium, firefox } from "@playwright/test";
import { join, resolve, dirname } from "node:path";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
assert(process.argv[2], "Specify the publication verification JSON");
const receipt = resolve(process.argv[2]);
const expected = JSON.parse(await readFile(receipt, "utf8"));
const origin = "https://shotgunninjas.studio";
assert.equal(expected.origin, origin);
assert.match(expected.build.revision, /^[a-f0-9]{40}$/);
assert.match(expected.build.version, /^4\.6\.0-rc\.\d+$/);
const candidate = Number(expected.build.version.split(".").at(-1));
assert(candidate >= 15, "Use this workflow with rc.15 or later");
const dir = process.argv[3]
  ? resolve(process.argv[3])
  : join(dirname(receipt), "public-browser");
await mkdir(dir, { recursive: true });
assert.equal(
  (await readdir(dir)).length,
  0,
  "Use an empty directory for the new profile evidence",
);
const identity = async () => {
  const response = await fetch(origin + "/studio-build.json", {
    redirect: "error",
    cache: "no-store",
  });
  assert.equal(response.status, 200);
  assert.deepEqual(
    await response.json(),
    expected.build,
    "Production changed since asset verification",
  );
};
await identity();
const catalog = JSON.parse(
  await readFile(
    new URL("../src/lib/creative/sessions.json", import.meta.url),
    "utf8",
  ),
);
const chrome = {
  chromiumSandbox: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
    : { channel: "chrome" }),
};
const summary = [];
for (const [name, engine, launch, w, h] of [
  ["Chrome", chromium, chrome, 1480, 940],
  ["Edge", chromium, { chromiumSandbox: true, channel: "msedge" }, 1366, 768],
  ["Firefox", firefox, {}, 1366, 768],
  ["Touch-320", chromium, chrome, 320, 568],
  ["Touch-390", chromium, chrome, 390, 844],
]) {
  const browser = await engine.launch(launch);
  const r = {
    name,
    version: browser.version(),
    width: w,
    height: h,
    errors: [],
    files: [],
  };
  try {
    // The editor and listening gallery need two tabs in the same clean
    // profile. A page created directly on the browser owns its sole tab.
    const context = await browser.newContext({
      viewport: { width: w, height: h },
      ...(w < 600 ? { isMobile: true, hasTouch: true } : {}),
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => r.errors.push(e.message));
    page.on("request", (q) => {
      const path = new URL(q.url()).pathname;
      if (/^\/(sessions|forge|hand|shogun|fret|bow|wind|demos)\//.test(path))
        r.files.push(path);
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
    });
    await page.goto(origin + "/studio", { waitUntil: "domcontentloaded" });
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    await page
      .getByRole("navigation", {
        name: w < 600 ? "Phone workspaces" : "Studio workspaces",
      })
      .waitFor();
    r.readyMs = await page.evaluate(() => Math.round(performance.now()));
    r.entry = await page
      .locator("script[type=module][src]")
      .first()
      .getAttribute("src");
    assert.equal(r.entry, expected.entry);
    if (w < 600) await button("Menu").tap();
    else await button("Tap to Enable Audio").click();
    await button("Sound Vault").click();
    if (w >= 600) await button("Browse Sound Vault catalog").click();
    const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
    await vault
      .locator("summary")
      .filter({ hasText: "Reference sessions" })
      .click();
    const select = vault.getByLabel("Reference session", { exact: true });
    await select.selectOption("6");
    assert.equal(r.files.length, 0);
    await button("Save session copy").click();
    await vault.getByText(/Saved 07 Field Notes separately/).waitFor();
    r.overflow = await vault.evaluate((el) => el.scrollWidth - el.clientWidth);
    await page.screenshot({
      path: join(dir, name + "-session.png"),
      animations: "disabled",
    });
    assert.equal(r.overflow, 0);
    await select.selectOption("4");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      button("Download session").click(),
    ]);
    r.fileHash = createHash("sha256")
      .update(await readFile(await download.path()))
      .digest("hex");
    assert.equal(r.fileHash, catalog.sessions[4].sha256);
    await vault
      .locator("summary")
      .filter({ hasText: "Reference sessions" })
      .click();
    await vault.locator("summary").filter({ hasText: "Forge Room" }).click();
    await vault.getByLabel("Forge Room track sound").selectOption("mix");
    const hear = vault.getByRole("button", { name: /Hear Backline/ });
    await hear.click();
    await vault.getByRole("button", { name: /Stop Backline/ }).waitFor();
    await page.waitForTimeout(1300);
    await vault
      .getByRole("button", { name: /Stop Backline/ })
      .waitFor({ timeout: 2500 });
    r.packOverflow = await vault.evaluate(
      (el) => el.scrollWidth - el.clientWidth,
    );
    await page.screenshot({
      path: join(dir, name + "-pack.png"),
      animations: "disabled",
    });
    assert.equal(r.packOverflow, 0);
    assert.deepEqual(r.files, [
      "/sessions/07-field-notes.snproj.json",
      "/sessions/05-snowfall-study.snproj.json",
      "/demos/drums-mixed.flac",
    ]);
    {
      await vault.getByRole("button", { name: /Stop Backline/ }).click();
      await vault.locator("summary").filter({ hasText: "Forge Room" }).click();
      await vault
        .locator("summary")
        .filter({ hasText: "Bass & guitar" })
        .click();
      await vault
        .getByLabel("Recorded instrument", { exact: true })
        .selectOption("finger");
      assert.equal(r.files.length, 3);
      await vault.getByRole("button", { name: /Hear Jetty / }).click();
      await vault.getByRole("button", { name: /Stop Jetty / }).waitFor();
      await page.waitForTimeout(400);
      r.fretOverflow = await vault.evaluate(
        (el) => el.scrollWidth - el.clientWidth,
      );
      assert.equal(r.fretOverflow, 0);
      await page.screenshot({
        path: join(dir, name + "-fret.png"),
        animations: "disabled",
      });
      await vault.getByRole("button", { name: /Stop Jetty / }).click();
      assert.equal(r.files.at(-1), "/demos/fret-finger-dry.flac");
      if (name === "Chrome") {
        const start = Date.now();
        await button("Keep instrument offline").click();
        await button("Verify instrument").waitFor({ timeout: 70000 });
        r.installMs = Date.now() - start;
        r.fretFiles = r.files.splice(4).length;
        assert.equal(r.fretFiles, 104);
        await context.setOffline(true);
        await button("Verify instrument").click();
        await button("Verify instrument").waitFor({ timeout: 15000 });
        await context.setOffline(false);
      }
    }
    const version = candidate;
    {
      await vault
        .locator("summary")
        .filter({ hasText: "Bass & guitar" })
        .click();
      await vault
        .locator("summary")
        .filter({ hasText: "Bowed strings" })
        .click();
      await vault
        .getByLabel("Orchestral instrument", { exact: true })
        .selectOption("violin");
      await vault
        .getByRole("button", { name: /Hear Ascending Glass / })
        .click();
      await vault
        .getByRole("button", { name: /Stop Ascending Glass / })
        .waitFor();
      r.bowOverflow = await vault.evaluate(
        (el) => el.scrollWidth - el.clientWidth,
      );
      assert.equal(r.bowOverflow, 0);
      await page.screenshot({
        path: join(dir, name + "-bow.png"),
        animations: "disabled",
      });
      await vault
        .getByRole("button", { name: /Stop Ascending Glass / })
        .click();
      assert.equal(r.files.at(-1), "/demos/bow-violin-dry.flac");
      await vault
        .locator("summary")
        .filter({ hasText: "Bowed strings" })
        .click();
      await vault
        .locator("summary")
        .filter({ hasText: "Bass & guitar" })
        .click();
    }
    {
      await vault
        .locator("summary")
        .filter({ hasText: "Bass & guitar" })
        .click();
      await vault
        .locator("summary")
        .filter({ hasText: "Brass & woodwinds" })
        .click();
      await vault
        .getByLabel("Wind instrument", { exact: true })
        .selectOption("flute");
      await vault.getByRole("button", { name: /Hear Blue Wren / }).click();
      await vault.getByRole("button", { name: /Stop Blue Wren / }).waitFor();
      r.windOverflow = await vault.evaluate(
        (el) => el.scrollWidth - el.clientWidth,
      );
      assert.equal(r.windOverflow, 0);
      await page.screenshot({
        path: join(dir, name + "-flute.png"),
        animations: "disabled",
      });
      await vault.getByRole("button", { name: /Stop Blue Wren / }).click();
      assert.equal(r.files.at(-1), "/demos/wind-flute-dry.flac");
      await vault
        .locator("summary")
        .filter({ hasText: "Brass & woodwinds" })
        .click();
      await vault
        .locator("summary")
        .filter({ hasText: "Bass & guitar" })
        .click();
    }
    if (candidate >= 17) {
      if (candidate >= 18) {
        const query = vault.getByLabel("Search catalog");
        await query.fill("clarinet shade path");
        await button("Open Blackwood").waitFor();
        await button("Star Blackwood").click();
        await query.fill("");
        const selector = vault.getByLabel("View", { exact: true });
        await selector.selectOption("favorites");
        await button("Open Blackwood").waitFor();
        assert.equal(
          await button("Star Blackwood").getAttribute("aria-pressed"),
          "true",
        );
        await selector.selectOption("all");
        r.foundClarinet = true;
      }
      const palm = vault.locator("summary").filter({ hasText: "Palm Room" });
      await palm.click();
      await vault.getByRole("button", { name: /Hear Harbor Steps / }).click();
      const stop = vault.getByRole("button", { name: /Stop Harbor Steps / });
      await stop.waitFor();
      r.handOverflow = await vault.evaluate(
        (el) => el.scrollWidth - el.clientWidth,
      );
      assert.equal(r.handOverflow, 0);
      await page.screenshot({
        path: join(dir, name + "-palm.png"),
        animations: "disabled",
      });
      await stop.click();
      assert.equal(r.files.at(-1), "/demos/hand-hand-dry.flac");
      await palm.click();
    }
    if (name === "Chrome") {
      await button("Add with Jetty MIDI").click();
      await vault.waitFor({ state: "hidden", timeout: 50000 });
      await page
        .getByRole("region", { name: "Hollow Five fretboard" })
        .first()
        .waitFor();
      await page.screenshot({ path: join(dir, "Hollow-Five.png") });
      const tracks = page
        .getByRole("tab", { name: "Tracks", exact: true })
        .first();
      if (await tracks.isVisible()) await tracks.click();
      const options = page
        .getByRole("button", { name: /Options for .*Hollow Five/ })
        .first();
      await options.click({ timeout: 8000 });
      await page.getByRole("menuitem", { name: /^Freeze instrument/ }).click();
      await page
        .getByText(/Frozen at .* BPM/)
        .first()
        .waitFor();
      await page.screenshot({ path: join(dir, "Frozen.png") });
      await options.click();
      await page.getByRole("menuitem", { name: /^Thaw instrument/ }).click();
      await page
        .getByText(/Score restored/)
        .first()
        .waitFor();
      r.thaw = true;
      {
        await page.getByTestId("open-export").click();
        const dialog = page.getByRole("dialog", { name: "Export song" });
        const depth = dialog.getByLabel("WAV bit depth");
        if (!(await depth.isVisible()))
          await dialog
            .getByText("Audio export settings", { exact: true })
            .click();
        await depth.selectOption("24");
        await dialog.getByLabel("WAV sample rate").selectOption("48000");
        if (version >= 16)
          await dialog.getByLabel("True-peak ceiling").selectOption("-6");
        await page.screenshot({ path: join(dir, "Export.png") });
        const [file] = await Promise.all([
          page.waitForEvent("download", { timeout: 60000 }),
          dialog.getByTestId("export-flac").click(),
        ]);
        const data = await readFile(await file.path());
        assert.equal(data.subarray(0, 4).toString(), "fLaC");
        assert(data.length > 10000);
        if (version >= 16) {
          const report = page.getByTestId("peak-export-report");
          await report.waitFor();
          r.ceiling = await report.innerText();
          assert.match(r.ceiling, /dBTP/);
          await page.screenshot({ path: join(dir, "Ceiling.png") });
        }
        r.flac = data.length;
        await writeFile(join(dir, "Jetty.flac"), data);
      }
    }
    if (candidate >= 18) {
      const gallery = await context.newPage();
      gallery.on("pageerror", (e) => r.errors.push(e.message));
      const requests = new Set();
      gallery.on("request", (q) => {
        const path = new URL(q.url()).pathname;
        if (/\.(flac|wav|mp3|ogg)$/i.test(path)) requests.add(path);
      });
      await gallery.goto(origin + "/");
      await gallery
        .getByRole("link", { name: "Listen to the instruments" })
        .click();
      const panel = gallery.getByRole("region", {
        name: "Hear the instruments",
      });
      const choose = (name) =>
        panel.getByRole("button", { name, exact: true }).click();
      await choose("Strings");
      await choose("Solo double bass");
      assert.equal(requests.size, 0);
      await choose("Mixed");
      await choose("Play Quarry Walk · mixed");
      await gallery.waitForFunction(
        () =>
          document.querySelector("#instrument-gallery audio")?.currentTime >
          0.1,
      );
      assert.deepEqual([...requests], ["/demos/bow-bass-mixed.flac"]);
      assert.equal(
        await panel.evaluate((el) => el.scrollWidth - el.clientWidth),
        0,
      );
      await panel.evaluate((el) =>
        el.scrollIntoView({ block: "start", behavior: "instant" }),
      );
      await gallery.screenshot({ path: join(dir, name + "-listen.png") });
      r.galleryPlayed = [...requests][0];
      await gallery.close();
    }
    assert(!r.errors.length);
    await identity();
    r.ok = true;
  } catch (e) {
    r.failure = e.message.slice(0, 370);
    await browser
      .contexts()[0]
      ?.pages()[0]
      ?.screenshot({ path: join(dir, name + "-failure.png") })
      .catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
    summary.push(r);
    await writeFile(
      join(dir, "results.json"),
      JSON.stringify(summary, null, 2),
    );
    console.log(name, r.ok ? "passed" : r.failure);
  }
}
