import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function openStudio(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("navigation", { name: "Studio workspaces" })).toBeVisible();
}

test("desktop split panes resize, dock, and restore independently of the project", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page);
  const browser = page.getByRole("separator", { name: "Resize browser" });
  const inspector = page.locator("#workspace-inspector");
  const editor = page.getByRole("region", { name: "Bottom editor" });
  const arrangement = page.locator("#studio-main-content");
  await expect(browser).toHaveAttribute("aria-valuenow", "224");
  const handle = (await browser.boundingBox())!;
  await page.mouse.move(handle.x + 2, handle.y + 100);
  await page.mouse.down();
  await page.mouse.move(handle.x + 34, handle.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect(browser).toHaveAttribute("aria-valuenow", "256");
  const mixer = editor.getByRole("separator", { name: "Mixer height" });
  await mixer.press("ArrowUp");
  await expect(mixer).toHaveAttribute("aria-valuenow", "268");

  const layouts = page.getByRole("button", { name: "Workspace layout" });
  await layouts.click();
  await page.getByRole("menuitemcheckbox", { name: "Dock inspector left" }).press("Enter");
  await expect.poll(async () => (await inspector.boundingBox())!.x < (await arrangement.boundingBox())!.x).toBe(true);
  await layouts.click();
  await page.getByRole("menuitemcheckbox", { name: "Larger controls" }).press("Enter");
  await expect.poll(async () => (await page.getByRole("button", { name: "Arrangement", exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(browser).toHaveAttribute("aria-valuenow", "256");
  await expect(mixer).toHaveAttribute("aria-valuenow", "268");
  await expect.poll(async () => (await inspector.boundingBox())!.x < (await arrangement.boundingBox())!.x).toBe(true);

  await layouts.click();
  await page.getByRole("menuitem", { name: "Arrangement focus" }).click();
  await expect(page.getByRole("button", { name: "Show Tracks" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show Inspector" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show mixer" })).toBeVisible();
  await layouts.click();
  await page.getByRole("menuitem", { name: "Compose layout" }).click();
  await expect(editor.getByRole("button", { name: "Mixer", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  await page.screenshot({ path: testInfo.outputPath("desktop-arrangement.png"), animations: "disabled" });
});

test("named workspaces lead to the selected track, actual sound browser, and established tools", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page);
  const workspace = page.getByRole("navigation", { name: "Studio workspaces" });
  const editor = page.getByRole("region", { name: "Bottom editor" });
  await workspace.getByRole("button", { name: "Sound Vault" }).click();
  await expect(page.getByRole("tab", { name: "Library" })).toHaveAttribute("aria-selected", "true");
  await workspace.getByRole("button", { name: "Beat Forge" }).click();
  await expect(editor.getByRole("button", { name: "Track editor" })).toHaveAttribute("aria-pressed", "true");
  await expect(editor.getByRole("button", { name: "Drum Pads", exact: true })).toBeVisible();
  await workspace.getByRole("button", { name: "Vocal Lab" }).click();
  await expect(editor.getByLabel("Vocal mix preset")).toBeVisible();
  await workspace.getByRole("button", { name: "Amp Arsenal" }).click();
  await editor.getByText("Input tuner", { exact: true }).click();
  await expect(editor.getByRole("button", { name: /tuner/i }).first()).toBeVisible();
  const mastering = workspace.getByRole("button", { name: "Master Forge" });
  await mastering.click();
  const modal = page.getByRole("dialog", { name: "Mastering" });
  await expect(modal.getByRole("button", { name: "Analyze mix" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(mastering).toBeFocused();
  await workspace.getByRole("button", { name: "Ninja Producer" }).click();
  await expect(page.getByRole("dialog", { name: "Ninja Producer" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("learn-menu").click();
  await page.getByTestId("open-creative-compass").click();
  await expect(page.getByRole("dialog", { name: "The Dojo" })).toBeVisible();
});

test.describe("landscape tablet", () => {
  test.use({ hasTouch: true, viewport: { width: 1000, height: 720 }, reducedMotion: "reduce" });

  test("touch workspace drawers preserve timeline room and the export remains reachable", async ({ page }, testInfo) => {
    await openStudio(page);
    const workspace = page.getByRole("navigation", { name: "Studio workspaces" });
    await expect(page.getByRole("button", { name: "Show Inspector" })).toBeVisible();
    const transport = page.getByRole("group", { name: "Playback controls" });
    const transportTarget = (await transport.getByRole("button", { name: "Play", exact: true }).boundingBox())!;
    expect(transportTarget.height).toBeGreaterThanOrEqual(44);
    expect(transportTarget.width).toBeGreaterThanOrEqual(44);
    const diagnostics = (await transport.getByRole("button", { name: "Toggle audio diagnostics panel" }).boundingBox())!;
    expect(diagnostics.x + diagnostics.width).toBeLessThanOrEqual(1000);
    const timeline = (await page.locator("#studio-main-content").boundingBox())!;
    expect(timeline.width).toBeGreaterThan(850);
    expect(timeline.height).toBeGreaterThan(350);

    await workspace.getByRole("button", { name: "Sound Vault" }).tap();
    const browser = page.getByRole("dialog", { name: "Tracks", exact: true });
    await expect(browser.getByRole("tab", { name: "Library" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await expect(browser).toBeHidden();

    await workspace.getByRole("button", { name: "Beat Forge" }).tap();
    const inspector = page.getByRole("dialog", { name: /Selected · Drums/ });
    await expect(inspector.getByRole("button", { name: "Drum Pads", exact: true })).toBeVisible();
    await expect(inspector.getByRole("button", { name: "Close inspector" })).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath("tablet-beat-forge.png"), animations: "disabled" });
    await inspector.getByRole("button", { name: "Close inspector" }).tap();
    await expect(inspector).toBeHidden();
    await page.getByRole("button", { name: "Open command palette" }).tap();
    const commands = page.getByRole("dialog", { name: "Command Palette" });
    await commands.getByRole("combobox").fill("export project");
    await commands.getByRole("option", { name: "Export project" }).tap();
    await expect(page.getByRole("dialog", { name: "Export song", exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1000);
  });
});
