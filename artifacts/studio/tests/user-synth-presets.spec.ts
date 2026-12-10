import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

test.setTimeout(120_000);

async function openStudio(page: Page) {
  await page.setViewportSize({ width: 1480, height: 1120 });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: true,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  const browser = page.getByTestId("preset-browser");
  await expect(browser).toBeVisible({ timeout: 40_000 });
  return browser;
}

function trackState(page: Page) {
  return page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const track = getStore().state.project.tracks.find((entry) => entry.kind === "piano");
    if (!track) throw new Error("Piano track is unavailable.");
    return { id: track.id, presetId: track.presetId, sound: track.sound };
  });
}

test("synth presets save real controls, download, import, persist, and apply to the playable factory voice", async ({ page }) => {
  const browser = await openStudio(page);
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
  await browser.getByTestId("preset-row-keys.synth").getByRole("button", { name: /^Load(ed)?$/ }).click();
  const cutoff = page.getByText("Cutoff", { exact: true }).locator("..").locator("input[type=range]").first();
  await cutoff.fill("0.31");
  await expect.poll(async () => (await trackState(page)).sound?.cutoff).toBe(0.31);
  const savedSettings = (await trackState(page)).sound;
  expect(savedSettings).toBeDefined();

  await browser.getByText("My synth presets", { exact: true }).click();
  await browser.getByRole("textbox", { name: "Synth preset name" }).fill("Arrakis Keys");
  await browser.getByRole("button", { name: "Save current sound" }).click();
  await expect(browser.getByRole("status")).toHaveText("Saved Arrakis Keys.");

  const downloadPromise = page.waitForEvent("download");
  await browser.getByRole("button", { name: "Export Arrakis Keys" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("shotgun-ninjas-Arrakis_Keys.synthpreset.json");
  const downloadedFile = await download.path();
  if (!downloadedFile) throw new Error("The browser did not download the synth preset.");
  const portablePreset = JSON.parse(await readFile(downloadedFile, "utf8"));
  expect(portablePreset).toEqual({
    format: "shotgun-ninjas-synth-preset", version: 1,
    name: "Arrakis Keys", presetId: "keys.synth", sound: savedSettings,
  });

  await browser.getByTestId("preset-row-keys.grand-piano").getByRole("button", { name: "Load", exact: true }).click();
  await expect(browser.getByRole("button", { name: "Save current sound" })).toBeDisabled();
  await expect(browser).toContainText("Sample-backed factory presets are excluded.");

  const editedPreset = { ...portablePreset, name: "Traveler Keys", sound: { ...portablePreset.sound, cutoff: 0.68 } };
  await browser.getByLabel("Import synth preset", { exact: true }).setInputFiles({
    name: "traveler.synthpreset.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(editedPreset)),
  });
  await expect(browser.getByRole("status")).toHaveText("Imported Traveler Keys.");
  expect((await trackState(page)).presetId).toBe("keys.grand-piano");
  await browser.getByRole("button", { name: "Apply Traveler Keys" }).click();
  await expect(browser.getByRole("status")).toHaveText("Applied Traveler Keys.");
  await expect(cutoff).toHaveValue("0.68");
  const applied = await trackState(page);
  expect(applied).toMatchObject({ presetId: "keys.synth", sound: editedPreset.sound });

  const peak = await page.evaluate(async (trackId) => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    audio.startNote(trackId, "C4", 0.8);
    let peak = -Infinity;
    for (let attempt = 0; attempt < 36 && peak < -55; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, 25));
      peak = Math.max(peak, ...[audio.getTrackMeter(trackId)?.getValue() ?? -Infinity].flat());
    }
    audio.endNote(trackId, "C4");
    return peak;
  }, applied.id);
  expect(peak).toBeGreaterThan(-55);

  await page.reload({ waitUntil: "domcontentloaded" });
  await browser.getByText("My synth presets", { exact: true }).click({ timeout: 40_000 });
  await expect(browser.getByRole("button", { name: "Apply Traveler Keys" })).toBeVisible();
  await browser.getByRole("button", { name: "Apply Arrakis Keys" }).click();
  await expect(cutoff).toHaveValue("0.31");
  expect(await trackState(page)).toMatchObject({ presetId: "keys.synth", sound: savedSettings });
});

test("invalid imports and blocked local writes show errors without adding presets or changing the track", async ({ page }) => {
  const browser = await openStudio(page);
  await browser.getByTestId("preset-row-keys.synth").getByRole("button", { name: /^Load(ed)?$/ }).click();
  const before = await trackState(page);
  await browser.getByText("My synth presets", { exact: true }).click();
  await browser.getByLabel("Import synth preset", { exact: true }).setInputFiles({
    name: "version.synthpreset.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "shotgun-ninjas-synth-preset", version: 2 })),
  });
  await expect(browser.getByRole("alert")).toHaveText("This synth preset file version is unsupported.");

  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, data) {
      if (key.startsWith("studio.userSynthPreset.v1:")) throw new DOMException("Browser storage is full.", "QuotaExceededError");
      return setItem.call(this, key, data);
    };
  });
  await browser.getByRole("textbox", { name: "Synth preset name" }).fill("Quota fixture");
  await browser.getByRole("button", { name: "Save current sound" }).click();
  await expect(browser.getByRole("alert")).toHaveText(/Could not save the synth preset to this browser’s storage/);
  await expect(browser.getByRole("textbox", { name: "Synth preset name" })).toHaveValue("Quota fixture");
  await expect(browser.getByRole("list", { name: "Saved synth presets" })).toHaveCount(0);
  expect(await trackState(page)).toEqual(before);
});
