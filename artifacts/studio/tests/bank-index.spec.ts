import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

for (const [width, height] of [
  [1480, 940],
  [320, 568],
]) {
  test(
    "recorded search, favorites, collections and recent auditions at " + width,
    async ({ page }) => {
      test.setTimeout(75000);
      await page.setViewportSize({ width, height });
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
      const files: string[] = [];
      page.on("request", (request) => {
        if (
          /\/(keys|fret|bow|wind|hand|shogun|forge|demos)\/[^/]+\.flac$/.test(
            request.url(),
          )
        )
          files.push(new URL(request.url()).pathname);
      });
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true }).first();
      const open = async () => {
        await page.goto("/studio");
        await button("Tap to Enable Audio").click();
        if (width === 320) await button("Menu").click();
        await button("Sound Vault").click();
        if (width !== 320) await button("Browse Sound Vault catalog").click();
      };
      await open();
      const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
      const query = vault.getByLabel("Search catalog");
      const view = vault.getByLabel("View", { exact: true });
      const type = vault.getByLabel("Content type");
      const matches = vault.getByRole("region", {
        name: "Matching playable instruments",
      });
      await type.selectOption("bank");
      await expect(matches.getByRole("listitem")).toHaveCount(17);
      for (const [q, target] of [
        ["CÉDAR nylon", "Cedar Nylon"],
        ["bongo harbor", "Palm Room"],
        ["hammer releases", "Shogun Grand"],
        ["TX81Z electric", "Neon Keys"],
        ["Iron Gate", "Forge Room"],
        ["solstice spiccato", "Solstice"],
        ["jetty", "Hollow Five"],
        ["flute mistglass", "Mistglass"],
      ]) {
        await query.fill(q);
        await expect(button("Open " + target)).toBeVisible();
      }
      await query.fill("clarinet");
      await button("Star Blackwood").click();
      expect(files).toEqual([]);
      await button("Preview sample Blackwood").click();
      await expect.poll(() => files).toEqual(["/demos/wind-clarinet-dry.flac"]);
      await button("Stop sample Blackwood").click();
      await button("Open Blackwood").click();
      await expect(vault.getByLabel("Wind instrument")).toHaveValue("clarinet");
      await expect(
        vault.locator("summary").filter({ hasText: "Brass & woodwinds" }),
      ).toBeFocused();
      expect(
        await vault.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBe(0);
      await vault.getByLabel("Blackwood collection").fill("Orchestra");
      await button("Collect Blackwood").click();
      await expect(
        vault.getByRole("button", { name: /Hear Shade Path/ }),
      ).toBeVisible();
      await expect.poll(() => files).toEqual(["/demos/wind-clarinet-dry.flac"]);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              JSON.parse(localStorage.getItem("studio.sound-vault.v1")!).recent,
          ),
        )
        .toContain("bank:clarinet");
      await open();
      for (const mode of ["favorites", "recent", "collection:Orchestra"]) {
        await view.selectOption(mode);
        await expect(matches.getByRole("listitem")).toHaveCount(1);
        await expect(button("Star Blackwood")).toHaveAttribute(
          "aria-pressed",
          "true",
        );
      }
      const dir = process.env.STUDIO_DISCOVERY_REPORT;
      if (dir) {
        await mkdir(dir, { recursive: true });
        await button("Star Blackwood").scrollIntoViewIfNeeded();
        await page.screenshot({
          path: join(dir, "search-" + width + ".png"),
          animations: "disabled",
        });
      }
      await button("Remove Blackwood from collection").click();
      await expect(matches).toHaveCount(0);
      await view.selectOption("favorites");
      await button("Star Blackwood").click();
      await expect(matches).toHaveCount(0);
      expect(files).toHaveLength(1);
    },
  );
}
