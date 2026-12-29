import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

test.use({ serviceWorkers: "block", viewport: { width: 1480, height: 940 } });

const report = process.env.STUDIO_SHOWCASE_REPORT;
const gallery = (page: Page) => page.getByRole("region", { name: "Hear the instruments" });
const button = (page: Page, name: string) => gallery(page).getByRole("button", { name, exact: true });

async function visit(page: Page) {
  const media = new Set<string>();
  const galleryModules: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (/\.(flac|wav|mp3|ogg)$/i.test(path)) media.add(path);
    if (path.includes("InstrumentShowcase")) galleryModules.push(path);
  });
  await page.goto("/");
  const jump = page.getByRole("link", { name: "Listen to the instruments" });
  await expect(jump).toBeVisible();
  expect(galleryModules).toHaveLength(0);
  await jump.press("Enter");
  await expect(button(page, "Fingered bass")).toHaveAttribute("aria-pressed", "true");
  await expect(gallery(page).locator("audio")).not.toHaveAttribute("src", /.+/);
  expect([...media]).toEqual([]);
  return media;
}

async function capture(page: Page, name: string) {
  if (!report) return;
  await mkdir(report, { recursive: true });
  await page.evaluate(async () => { await document.fonts.ready; });
  await gallery(page).evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await page.screenshot({ path: join(report, name + ".png"), animations: "disabled" });
}

test("browse every recorded family silently, then play real dry and mixed renders by keyboard", async ({ page }) => {
  test.setTimeout(60000);
  const media = await visit(page);
  const player = gallery(page).locator("audio");
  const sets = [
    ["Bass", "Fingered bass", "Jetty", "Harbor", "fret-finger"],
    ["Strings", "Solo violin", "Ascending Glass", "Silk", "bow-violin"],
    ["Woodwinds", "Flute", "Blue Wren", "Gossamer", "wind-flute"],
    ["Brass", "French horn", "Bell Tower", "Timber", "wind-horn"],
    ["Guitar", "Classical guitar", "Iberia", "Atrium", "fret-nylon"],
    ["Percussion", "Conga and bongo", "Harbor Steps", "High Tide", "hand-hand"],
  ];
  for (const [family, first, , mix] of sets) {
    await button(page, family).press("Space");
    await expect(button(page, first)).toHaveAttribute("aria-pressed", "true");
    await button(page, "Mixed").press("Enter");
    await expect(gallery(page).getByText(mix + " mix", { exact: true })).toBeVisible();
  }
  expect([...media]).toEqual([]);
  const expected = new Set<string>();
  for (const [family, , title, , file] of sets) {
    await button(page, family).press("Enter");
    await expect(button(page, "Dry")).toHaveAttribute("aria-pressed", "true");
    for (const sound of ["dry", "mixed"]) {
      if (sound === "mixed") await button(page, "Mixed").press("Space");
      const path = "/demos/" + file + "-" + sound + ".flac";
      const name = title + " · " + sound;
      await button(page, "Play " + name).press("Enter");
      await expect(player).toHaveAttribute("src", path);
      await expect.poll(() => player.evaluate(a => (a as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
      expected.add(path);
      expect([...media].sort()).toEqual([...expected].sort());
      await button(page, "Stop " + name).press("Space");
      await expect(player).not.toHaveAttribute("src", /.+/);
    }
  }
  await capture(page, "showcase-1480");
});

test("piano and gallery are mutually exclusive, switching instruments cancels without autoplay", async ({ page }) => {
  const media = await visit(page);
  const piano = page.locator('audio[aria-label="Steinway B · VCSL"]');
  const player = gallery(page).locator("audio");
  await piano.evaluate(a => (a as HTMLAudioElement).play());
  await button(page, "Play Jetty · dry").click();
  await expect.poll(() => player.evaluate(a => (a as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
  expect(await piano.evaluate(a => (a as HTMLAudioElement).paused)).toBe(true);
  await piano.evaluate(a => (a as HTMLAudioElement).play());
  await expect(button(page, "Play Jetty · dry")).toBeVisible();
  await expect(player).not.toHaveAttribute("src", /.+/);
  await button(page, "Play Jetty · dry").click();
  await button(page, "Picked bass").click();
  await expect(button(page, "Play Turnstile · dry")).toBeVisible();
  expect(media.has("/demos/fret-pick-dry.flac")).toBe(false);
  await expect(player).not.toHaveAttribute("src", /.+/);
});

test("a missing excerpt is recoverable and never selects another recording", async ({ page }) => {
  await page.route("**/demos/fret-finger-dry.flac", route => route.abort());
  const media = await visit(page);
  await button(page, "Play Jetty · dry").click();
  await expect(gallery(page).getByRole("alert")).toContainText("Preview unavailable");
  expect([...media]).toEqual(["/demos/fret-finger-dry.flac"]);
  await page.unroute("**/demos/fret-finger-dry.flac");
  await button(page, "Play Jetty · dry").click();
  await expect.poll(() => gallery(page).locator("audio").evaluate(a => (a as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
  await expect(gallery(page).getByRole("alert")).toHaveCount(0);
  await gallery(page).getByRole("link", { name: "Open Studio" }).click();
  await expect(page).toHaveURL(/\/studio$/);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test.describe("compact gallery " + viewport.width, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });
    test("instrument choices and mix controls fit and remain usable by touch", async ({ page }) => {
      await visit(page);
      await button(page, "Strings").tap();
      await button(page, "Solo double bass").tap();
      await button(page, "Mixed").tap();
      await expect(button(page, "Play Quarry Walk · mixed")).toBeVisible();
      await capture(page, "showcase-" + viewport.width);
      for (const category of ["Woodwinds", "Brass", "Percussion", "Guitar", "Bass", "Strings"]) {
        await button(page, category).tap();
        expect(await gallery(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
        expect(await gallery(page).getByRole("button").evaluateAll(buttons =>
          buttons.every(el => el.getBoundingClientRect().height >= 44))).toBe(true);
      }
      await button(page, "Play Ascending Glass · dry").tap();
      await expect.poll(() => gallery(page).locator("audio").evaluate(a => (a as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
      await button(page, "Stop Ascending Glass · dry").tap();
    });
  });
}
