import { expect, test } from "@playwright/test";

test("Mix Chamber edits the same mixer graph through keyboard controls and floating plugin windows", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio");
  const workspaces = page.getByRole("navigation", { name: "Studio workspaces" });
  await expect(workspaces).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Project name" })).toHaveValue("Cyber Dojo Demo");
  await expect(page.locator("[data-testid^='channel-strip-']").first()).toBeVisible();

  const firstTrack = () => page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    return getStore().state.project.tracks[0];
  });
  const track = await firstTrack();
  const strip = page.getByTestId(`channel-strip-${track.id}`);
  await expect(strip).toBeVisible();
  await workspaces.getByRole("button", { name: "Mix Chamber" }).click();
  const mixer = page.getByRole("region", { name: "Mix Chamber" });
  await expect(mixer).toBeVisible();
  await expect(strip).toHaveCount(1);
  await expect(mixer.getByRole("meter", { name: "Master output level" })).toHaveCount(1);
  await expect(mixer.getByRole("meter", { name: `${track.name} level` })).toBeVisible();

  const volume = strip.getByRole("slider", { name: `${track.name} volume` });
  await expect(volume).toHaveAttribute("aria-orientation", "vertical");
  await volume.press("End");
  await volume.press("ArrowDown");
  await expect(volume).toHaveAttribute("aria-valuetext", "99%");
  await strip.getByRole("slider", { name: `${track.name} pan` }).press("Home");
  expect(await firstTrack()).toMatchObject({ volume: 0.99, pan: -1 });

  await expect(mixer.getByRole("button", { name: "Exit full-screen mixer" })).toBeVisible();
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).click();
  const transport = page.getByRole("group", { name: "Playback controls" });
  await transport.getByRole("button", { name: "Play", exact: true }).click();
  const masterMeter = mixer.getByRole("meter", { name: "Master output level" });
  await expect.poll(async () => Number(await masterMeter.getAttribute("aria-valuenow"))).toBeGreaterThan(-60);
  await testInfo.attach("mix-chamber-desktop", {
    body: await page.screenshot({ path: testInfo.outputPath("mix-chamber.png") }), contentType: "image/png",
  });
  await transport.getByRole("button", { name: "Stop", exact: true }).click();

  const trackTrigger = strip.getByRole("button", { name: `Edit effects for ${track.name}` });
  await trackTrigger.press("Enter");
  const rack = page.getByRole("dialog", { name: `${track.name} effects` });
  await rack.getByRole("button", { name: "Saturation", exact: true }).click();
  expect((await firstTrack()).fxRack?.saturation?.enabled).toBe(true);
  await page.keyboard.press("Escape");
  await expect(rack).toHaveCount(0);
  await expect(trackTrigger).toBeFocused();

  await mixer.getByRole("button", { name: "Add group bus" }).click();
  const group = mixer.locator("[data-mixer-bus-id]").first();
  const groupName = await group.getByRole("textbox", { name: "Bus name" }).inputValue();
  await group.getByRole("button", { name: `Settings for ${groupName}` }).click();
  await group.getByText("Inserts", { exact: true }).click();
  await group.getByRole("button", { name: "Add insert" }).click();
  const insertTrigger = group.getByRole("button", { name: "Edit High-pass insert 1 in a floating window" });
  await insertTrigger.click();
  const insert = page.getByRole("dialog", { name: `High-pass insert 1 on ${groupName}` });
  const handle = insert.getByRole("button", { name: "Move plugin window" });
  await expect(handle).toBeFocused();
  const originalLeft = await insert.evaluate((dialog) => dialog.getBoundingClientRect().left);
  await handle.press("ArrowLeft");
  expect(await insert.evaluate((dialog) => dialog.getBoundingClientRect().left)).toBeLessThan(originalLeft);
  await handle.press("Home");
  expect(await insert.evaluate((dialog) => dialog.getBoundingClientRect().left)).toBeCloseTo(originalLeft);
  const cutoff = insert.getByRole("spinbutton", { name: "High-pass insert 1 cutoff" });
  await cutoff.fill("333");
  await cutoff.press("Enter");
  await insert.getByRole("button", { name: "Bypass High-pass insert 1" }).click();
  await expect(insert.getByRole("button", { name: "Bypass High-pass insert 1" })).toHaveAttribute("aria-pressed", "true");
  await testInfo.attach("floating-bus-insert", {
    body: await page.screenshot({ path: testInfo.outputPath("floating-bus-insert.png") }), contentType: "image/png",
  });
  await page.keyboard.press("Escape");
  await expect(insertTrigger).toBeFocused();
  await expect(group.getByRole("spinbutton", { name: "High-pass insert 1 cutoff" })).toHaveValue("333");
  await expect(group.getByRole("button", { name: "Bypass High-pass insert 1" })).toHaveAttribute("aria-pressed", "true");

  await mixer.getByRole("button", { name: "Exit full-screen mixer" }).click();
  await expect(mixer).toHaveCount(0);
  await expect(strip.getByRole("slider", { name: `${track.name} volume` })).toHaveAttribute("aria-valuenow", "99");
  expect((await firstTrack()).fxRack?.saturation?.enabled).toBe(true);
});
