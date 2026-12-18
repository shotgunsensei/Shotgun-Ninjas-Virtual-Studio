import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

for (const [width, height] of [
  [320, 568],
  [390, 844],
]) {
  test.describe("Palm Room at " + width, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    test("play each touch pad and reach the velocity control", async ({
      page,
    }) => {
      test.setTimeout(90000);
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
      await page.goto("/studio");
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true }).first();
      for (const label of ["Tap to Enable Audio", "Menu", "Sound Vault"])
        await button(label).tap();
      const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
      await vault.locator("summary").filter({ hasText: "Palm Room" }).tap();
      await button("Add Palm Room").scrollIntoViewIfNeeded();
      await expect
        .poll(() => vault.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBe(0);
      await button("Add Palm Room").tap();
      await expect(vault).toBeHidden({ timeout: 45000 });
      const region = page
        .getByRole("region", { name: "Palm Room hand percussion" })
        .first();
      await expect(region).toBeVisible();
      await expect(region.getByRole("button")).toHaveCount(8);
      await expect
        .poll(() => region.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBe(0);
      const actions = page.getByRole("navigation", { name: "Project actions" });
      const toast = page.getByText("Added Palm Room. Undo removes the track.", {
        exact: true,
      });
      if (await toast.isVisible()) {
        const toastBox = await toast.boundingBox();
        if (toastBox)
          expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(
            (await actions.boundingBox())!.y,
          );
      }
      const pads = region.getByRole("button");
      for (let i = 0; i < 8; i++) {
        const pad = pads.nth(i);
        await pad.tap();
        const bounds = await pad.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        expect(bounds!.height).toBeGreaterThanOrEqual(40);
      }
      await region.getByLabel("Hit velocity").tap();
      const out = process.env.STUDIO_HAND_REPORT;
      if (out) {
        await mkdir(out, { recursive: true });
        await expect(toast).toBeHidden();
        await pads
          .nth(0)
          .evaluate((el) => el.scrollIntoView({ block: "start" }));
        await page.screenshot({
          path: join(out, "touch-" + width + ".png"),
          animations: "disabled",
        });
      }
    });
  });
}
