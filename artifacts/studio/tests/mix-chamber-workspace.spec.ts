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
  await expect(rack).toBeVisible();
  await expect(insert).not.toHaveAttribute("aria-modal", "true");
  const stack = () => Promise.all([rack, insert].map((panel) => panel.evaluate((node) => Number(getComputedStyle(node).zIndex))));
  const [originalRack, foregroundInsert] = await stack();
  expect(foregroundInsert).toBeGreaterThan(originalRack);
  await trackTrigger.press("Enter");
  const [foregroundRack, backgroundInsert] = await stack();
  expect(foregroundRack).toBeGreaterThan(backgroundInsert);
  await insertTrigger.press("Enter");
  const originalLeft = await insert.evaluate((dialog) => dialog.getBoundingClientRect().left);
  await handle.press("ArrowLeft");
  expect(await insert.evaluate((dialog) => dialog.getBoundingClientRect().left)).toBeLessThan(originalLeft);
  await handle.press("Home");
  expect(await insert.evaluate((dialog) => {
    const bounds = dialog.getBoundingClientRect();
    return bounds.left + bounds.width / 2 - window.innerWidth / 2;
  })).toBeCloseTo(0);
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
  await expect(rack).toBeVisible();
  await expect(group.getByRole("spinbutton", { name: "High-pass insert 1 cutoff" })).toHaveValue("333");
  await expect(group.getByRole("button", { name: "Bypass High-pass insert 1" })).toHaveAttribute("aria-pressed", "true");
  await insertTrigger.press("Enter");
  const settings = group.getByRole("button", { name: `Settings for ${groupName}` });
  await settings.press("Enter");
  await expect(insert).toBeVisible();
  await insert.getByRole("button", { name: "Close plugin window" }).click();
  await expect(settings).toBeFocused();
  await rack.getByRole("button", { name: "Close plugin window" }).click();
  await expect(rack).toHaveCount(0);
  await expect(trackTrigger).toBeFocused();

  await mixer.getByRole("button", { name: "Exit full-screen mixer" }).click();
  await expect(mixer).toHaveCount(0);
  await expect(strip.getByRole("slider", { name: `${track.name} volume` })).toHaveAttribute("aria-valuenow", "99");
  expect((await firstTrack()).fxRack?.saturation?.enabled).toBe(true);
});

test("group and auxiliary meters display their measured post-fader output", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false, autosaveEnabled: false }));
  });
  await page.goto("/studio");
  await page.getByRole("button", { name: "Tap to Enable Audio" }).click();
  await page.evaluate(async () => {
    const [{ getStore, resetStore }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const base = getStore().state.project;
    const source = base.tracks.find((track) => track.kind === "vocals")!;
    resetStore({ ...base, bpm: 120, bars: 1, loopEnabled: true, loopStartBeat: 0, loopEndBeat: 4, metronome: false,
      tracks: [{ ...source, volume: 1, outputBusId: "meter-group", sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
        fxRack: {}, noteClips: [], audioClips: [{ id: "meter-tone", start: 0, durationSec: 2, blob: instrumentWave("meter.wav", 2, [440], 12800) }] }],
      mixerBuses: [
        { id: "meter-group", kind: "group", name: "Meter group", volume: 1, pan: 0, muted: false, auxSends: { "meter-aux": 0.25 } },
        { id: "meter-aux", kind: "aux", name: "Meter aux", volume: 0.5, pan: 1, muted: false },
      ],
    });
  });
  await page.getByRole("button", { name: "Mix Chamber", exact: true }).click();
  const group = page.getByTestId("mixer-bus-meter-group").getByRole("meter");
  const auxiliary = page.getByTestId("mixer-bus-meter-aux").getByRole("meter");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const read = async (meter: typeof group) => Number(await meter.getAttribute("aria-valuenow"));
  await expect.poll(() => read(group)).toBeGreaterThan(-25);
  await expect.poll(() => read(auxiliary)).toBeGreaterThan(-45);
  expect(await read(group) - await read(auxiliary)).toBeGreaterThan(10);

  const taps = await page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    const first = audio.observeMixerBusLevels("meter-aux");
    const second = audio.observeMixerBusLevels("meter-aux");
    const levels = first.read();
    if (!levels) throw new Error("Auxiliary meter is unavailable.");
    first.dispose();
    const sameTap = second.read() === levels;
    try {
      return { sameTap, disposed: first.read() === undefined, quietLeft: levels.peakDb[0] < -80, right: levels.peakDb[1] };
    } finally {
      second.dispose();
    }
  });
  expect(taps).toMatchObject({ sameTap: true, disposed: true, quietLeft: true });
  expect(taps.right).toBeGreaterThan(-45);
  await page.getByTestId("mixer-bus-meter-group").getByRole("button", { name: "Mute" }).click();
  await expect.poll(() => read(group)).toBe(-60);
  await expect.poll(() => read(auxiliary)).toBe(-60);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
});
