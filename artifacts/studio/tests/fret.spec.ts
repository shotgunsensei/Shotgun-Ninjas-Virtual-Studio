import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { checkStudy } from "./recordedStudy";

for (const [id, bank, demo, count, group] of [
  ["finger", "Hollow Five", "Jetty", 104, "Harbor"],
  ["pick", "Bolt Five", "Turnstile", 52, "Bearing"],
  ["nylon", "Cedar Nylon", "Iberia", 34, "Atrium"],
  ["clean", "Neon Bridge", "Side Street", 50, "Chrome"],
] as const) {
  checkStudy(id, bank, demo, count, group);
}

test.describe("compact fretboard", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });
  test("the smallest touch layout can select, insert and play fretted recordings", async ({
    page,
  }) => {
    test.setTimeout(90000);
    const out = process.env.STUDIO_FRET_REPORT;
    if (out) await mkdir(out, { recursive: true });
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
    const button = (name: string | RegExp) =>
      page
        .getByRole("button", { name, exact: typeof name === "string" })
        .first();
    await page.goto("/studio");
    await button("Tap to Enable Audio").tap();
    await button("Menu").tap();
    await button("Sound Vault").tap();
    const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
    await vault.locator("summary").filter({ hasText: "Bass & guitar" }).tap();
    await vault
      .getByLabel("Recorded instrument", { exact: true })
      .selectOption("nylon");
    await button("Add Cedar Nylon").scrollIntoViewIfNeeded();
    await expect
      .poll(() => vault.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBe(0);
    if (out) await page.screenshot({ path: join(out, "small-catalog.png") });
    await button("Add Cedar Nylon").tap();
    await expect(vault).toBeHidden({ timeout: 40000 });
    const board = page
      .getByRole("region", { name: "Cedar Nylon fretboard" })
      .first();
    await expect(board).toBeVisible();
    const string = board.getByRole("button", { name: /String 1, fret 0,/ });
    await string.tap();
    await expect(string).toHaveAttribute("data-held", "false");
    await expect
      .poll(() => board.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBe(0);
    const selected = page
      .getByRole("group", { name: "Project tracks" })
      .getByRole("button", { name: "Cedar Nylon", exact: true });
    await expect(selected).toBeInViewport({ ratio: 0.98 });
    await expect(
      page
        .getByText("Added Cedar Nylon. Undo removes the track.", {
          exact: true,
        })
        .first(),
    ).toBeHidden();
    const low = board.getByRole("button", { name: /String 6, fret 4,/ });
    await low.tap();
    await expect(low).toHaveAttribute("data-held", "false");
    await board.getByLabel("String velocity").scrollIntoViewIfNeeded();
    if (out) await page.screenshot({ path: join(out, "small-board.png") });
  });
});
