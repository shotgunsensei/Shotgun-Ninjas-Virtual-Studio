import { expect, test } from "@playwright/test";

test("wide mixers defer distant controls and preserve keyboard, automation and effect state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 950 });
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
  await page.goto("/studio?disableAudio=1");
  await page.locator("[data-console-strips]").waitFor();
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const store = getStore();
    const template = store.state.project.tracks.find((t) => t.kind === "piano")!;
    store.patchProject({
      tracks: Array.from({ length: 40 }, (_, i) => ({
        ...template,
        id: "wide-" + i,
        name: "Lane " + i,
        noteClips: [],
        audioClips: [],
        muted: false,
        automationLanes: [
          {
            id: "lane-" + i,
            param: "volume",
            interpolation: "linear",
            breakpoints: [{ beat: 0, value: 0.5 }],
          },
        ],
      })),
    });
  });
  const strip = (i: number) => page.getByTestId("channel-strip-wide-" + i);
  const shell = page.locator("[data-console-strips]");
  const preset = (i: number) => page.getByTestId("legacy-preset-wide-" + i);
  await expect(shell.locator("[data-testid^='channel-strip-wide-']")).toHaveCount(40);
  await expect(preset(0)).toBeVisible();
  await expect(preset(39)).toHaveCount(0);
  await strip(20).focus();
  await expect(preset(20)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(preset(20)).toBeFocused();
  await expect(strip(20).getByTitle(/Automation active/)).toBeVisible();
  await strip(39).scrollIntoViewIfNeeded();
  await expect(preset(39)).toBeVisible();
  await strip(39).getByRole("button", { name: "Mute Lane 39" }).click();
  await expect(strip(39).getByRole("button", { name: "Mute Lane 39" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await strip(39).getByRole("button", { name: "Edit effects for Lane 39" }).click();
  const dialog = page.getByRole("dialog", { name: "Lane 39 effects" });
  await expect(dialog).toBeVisible();
  await shell.evaluate((el) => {
    el.scrollLeft = 0;
  });
  await expect(strip(0)).toBeInViewport();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(strip(39).getByRole("button", { name: "Mute Lane 39" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
