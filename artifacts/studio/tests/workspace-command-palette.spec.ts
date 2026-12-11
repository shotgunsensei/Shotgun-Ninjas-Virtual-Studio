import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert",
      tutorEnabled: false,
      autosaveEnabled: false,
    }));
    localStorage.setItem("studio.browser.tab", "tracks");
  });
  await page.goto("/studio?disableAudio=1");
  await expect(page.getByRole("button", { name: "Open command palette" })).toBeVisible();
});

test("keyboard search finds a workspace and Enter opens it", async ({ page }) => {
  await page.getByRole("tab", { name: "Tracks", exact: true }).focus();
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "Command Palette" });
  const search = dialog.getByRole("combobox", { name: "Search Studio commands" });
  await expect(search).toBeFocused();

  await search.fill("forge");
  const selection = dialog.locator('[role="option"][aria-selected="true"]');
  await expect(selection).toBeVisible();
  const first = await selection.getAttribute("id");
  await search.press("ArrowDown");
  await expect(selection).not.toHaveAttribute("id", first!);
  await expect(search).toHaveAttribute("aria-activedescendant", (await selection.getAttribute("id"))!);

  await search.fill("sound vault");
  await expect(dialog.getByRole("option", { name: "Open Sound Vault", exact: true })).toBeVisible();
  await expect(dialog.getByRole("option", { name: "Open Mix Chamber", exact: true })).toHaveCount(0);
  await search.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("tab", { name: "Library", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("no results are reported and Escape restores the invoking control", async ({ page }) => {
  const opener = page.getByRole("button", { name: "Open command palette" });
  const dialog = page.getByRole("dialog", { name: "Command Palette" });
  const search = dialog.getByRole("combobox", { name: "Search Studio commands" });
  await opener.focus();
  await opener.press("Enter");
  await expect(search).toBeFocused();
  await search.fill("unmatched command z6xv");
  await expect(dialog.getByRole("status")).toHaveText("No matching commands.");
  await search.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.press("Enter");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
});

test("a command can pass keyboard focus to another dialog", async ({ page }) => {
  await page.getByRole("button", { name: "Open command palette" }).click();
  const palette = page.getByRole("dialog", { name: "Command Palette" });
  const search = palette.getByRole("combobox", { name: "Search Studio commands" });
  await search.fill("keyboard shortcuts");
  await search.press("Enter");
  await expect(palette).toBeHidden();

  const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts", exact: true });
  await expect(shortcuts).toBeVisible();
  await expect.poll(() => shortcuts.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(shortcuts).toBeHidden();
});

test.describe("phone", () => {
  const viewport = { width: 390, height: 844 };
  test.use({ viewport, hasTouch: true, isMobile: true });

  test("command palette fits the screen and opens the export dialog on tap", async ({ page }) => {
    await expect(page.getByRole("navigation", { name: "Phone workspaces" })).toBeVisible();
    await page.getByRole("button", { name: "Open command palette" }).tap();
    const palette = page.getByRole("dialog", { name: "Command Palette" });
    await expect(palette).toBeVisible();
    await expect.poll(async () => {
      const bounds = await palette.boundingBox();
      return Boolean(bounds && bounds.x >= 0 && bounds.y >= 0
        && bounds.x + bounds.width <= viewport.width
        && bounds.y + bounds.height <= viewport.height);
    }).toBe(true);

    await palette.getByRole("combobox", { name: "Search Studio commands" }).fill("export");
    await palette.getByRole("option", { name: "Export project", exact: true }).tap();
    await expect(page.getByRole("dialog", { name: "Export song" })).toBeVisible();
  });
});
