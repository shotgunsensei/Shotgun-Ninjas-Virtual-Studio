import { test, expect } from "@playwright/test";
import { join } from "node:path";

test.beforeEach(async ({ page }) => {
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
  });
});
test("tall instrument, Fit and keyboard clip actions stay reachable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1480, height: 940 });
  await page.goto("/studio");
  const mod = page.getByRole("button", { name: "MOD", exact: true });
  for (const [width, height] of [
    [1480, 940],
    [1366, 768],
    [1920, 1080],
    [2560, 1440],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(mod).toBeInViewport({ ratio: 1 });
    await mod.click();
    await expect(page.getByTitle("Add modulation source")).toBeInViewport();
    await mod.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(mod).toHaveAttribute("aria-pressed", "false");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.getByRole("button", { name: "Fit song to timeline" }).click();
  const clip = page.getByTestId("note-clip").first();
  await clip.press("Shift+F10");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(clip.getByTestId("clip-menu-button")).toBeFocused();
});

test("tablet drawer exposes modulation beside MIDI", async ({ browser }) => {
  const p = await browser.newPage({
    viewport: { width: 1000, height: 720 },
    hasTouch: true,
  });
  try {
    await p.addInitScript(() => {
      localStorage.setItem("studio.onboardingShown", "1");
      localStorage.setItem(
        "studio.settings.v1",
        JSON.stringify({ uiMode: "expert", tutorEnabled: false }),
      );
    });
    await p.goto("/studio");
    await p.getByRole("button", { name: "Show Inspector" }).tap();
    await p.getByRole("button", { name: "MOD", exact: true }).tap();
    await expect(p.getByTitle("Add modulation source")).toBeInViewport();
  } finally {
    await p.close();
  }
});

test("workspace tour during transport", async ({ page }) => {
  const dir = process.env.STUDIO_GALLERY;
  test.skip(!dir, "Capture only on request");
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/studio");
  await page
    .getByRole("button", { name: "Tap to Enable Audio" })
    .first()
    .click();
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  const nav = page.getByRole("navigation", { name: "Studio workspaces" });
  const take = async (name: string) => {
    if (name === "console")
      await expect(
        page.getByRole("region", { name: "Mix Chamber" }),
      ).toBeVisible();
    if (name === "vocals")
      await expect(page.getByLabel("Vocal mix preset")).toBeVisible();
    if (name === "amp")
      await expect(
        page.getByText("Input tuner", { exact: true }).first(),
      ).toBeVisible();
    if (name === "beat")
      await expect(page.locator("[data-step-sequencer]").first()).toBeVisible();
    if (name === "master" || name === "producer" || name === "sessions")
      await expect(page.getByRole("dialog").first()).toBeVisible();
    if (name === "library")
      await expect(
        page.getByRole("button", { name: "Browse Sound Vault catalog" }),
      ).toBeVisible();
    await page.waitForTimeout(500);
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(
        async () => (await import("/src/store.ts")).getStore().state.isPlaying,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: join(dir!, name + ".png"),
      animations: "disabled",
    });
  };
  await page.getByRole("button", { name: "Fit song to timeline" }).click();
  await take("studio-workspace");
  for (const [target, file] of [
    ["Mix Chamber", "console"],
    ["Vocal Lab", "vocals"],
    ["Beat Forge", "beat"],
    ["Amp Arsenal", "amp"],
    ["Master Forge", "master"],
    ["Ninja Producer", "producer"],
    ["Dojo Sessions", "sessions"],
    ["Sound Vault", "library"],
  ]) {
    await nav.getByRole("button", { name: target, exact: true }).click();
    if (["vocals", "beat", "amp"].includes(file)) {
      const fit = page.getByRole("button", { name: "Fit song to timeline" });
      if ((await fit.getAttribute("aria-pressed")) !== "true")
        await fit.click();
      await page
        .getByRole("separator", { name: "Track editor height" })
        .first()
        .press("End");
    }
    await take(file);
    if (["master", "producer", "sessions"].includes(file))
      await page.keyboard.press("Escape");
  }
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
});
