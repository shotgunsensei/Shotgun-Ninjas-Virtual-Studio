import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio?disableAudio=1");
});

test("uses the same tracks, patterns, effects and export tools across phone workspaces", async ({ page }) => {
  const workspaces = page.getByRole("navigation", { name: "Phone workspaces" });
  const tracks = page.getByRole("group", { name: "Project tracks" });
  await expect(workspaces.getByRole("button", { name: "Instrument" })).toHaveAttribute("aria-pressed", "true");
  const documentBefore = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    return getStore().state.projectRevision;
  });

  await workspaces.getByRole("button", { name: "Recording" }).tap();
  const recording = page.getByRole("region", { name: "Recording controls" });
  await expect(recording.getByRole("status")).toHaveText("Armed · Vocals");
  await expect(recording.getByRole("button", { name: "Arm Vocals" })).toHaveAttribute("aria-pressed", "true");
  await expect(tracks.getByRole("button", { name: "Vocals" })).toHaveAttribute("aria-pressed", "true");

  await workspaces.getByRole("button", { name: "Beat Forge" }).tap();
  const beat = page.getByRole("main", { name: "Beat Forge" });
  await expect(beat.locator("[data-step-sequencer]")).toBeVisible();
  expect(await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    return getStore().state.projectRevision;
  })).toBe(documentBefore);
  const step = beat.getByRole("button", { name: "Kick step 2", exact: true });
  await expect(step).toHaveAttribute("aria-pressed", "false");
  await step.tap();
  await expect(step).toHaveAttribute("aria-pressed", "true");

  await workspaces.getByRole("button", { name: "Recording" }).tap();
  await tracks.getByRole("button", { name: "Piano", exact: true }).tap();
  await recording.getByRole("button", { name: "Arm Piano" }).tap();
  await expect(recording.getByRole("status")).toHaveText("Armed · Piano");
  await expect(page.getByRole("button", { name: "Edit MIDI notes" })).toBeVisible();

  await workspaces.getByRole("button", { name: "Effects" }).tap();
  const effects = page.getByRole("main", { name: "Effects" });
  const compressor = effects.getByRole("button", { name: "Compressor", exact: true });
  const preset = effects.getByRole("combobox", { name: "Compressor preset" });
  await expect(preset).toHaveText("Preset");
  await expect(compressor).toHaveAttribute("aria-pressed", "false");
  expect((await compressor.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await compressor.tap();
  await expect(compressor).toHaveAttribute("aria-pressed", "true");
  await expect(effects.getByRole("slider", { name: "Compressor amount" })).toBeVisible();
  await preset.tap();
  await page.getByRole("option", { name: "Punch", exact: true }).tap();
  await expect(preset).toHaveText("Punch");
  await effects.getByRole("slider", { name: "Compressor amount" }).press("ArrowRight");
  await expect(preset).toHaveText("Custom");
  const saved = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { project } = getStore().state;
    const drums = project.tracks.find((track) => track.kind === "drums");
    return {
      arms: project.tracks.filter((track) => track.armed).map((track) => track.name),
      pianoCompressor: project.tracks.find((track) => track.kind === "piano")?.fxRack?.compressor?.enabled,
      drumCompressor: drums?.fxRack?.compressor?.enabled ?? false,
      newKick: drums?.noteClips[0]?.notes.some((note) => note.note === "kick" && note.time === 0.25),
    };
  });
  expect(saved).toEqual({ arms: ["Piano"], pianoCompressor: true, drumCompressor: false, newKick: true });

  const actions = page.getByRole("navigation", { name: "Project actions" });
  await actions.getByRole("button", { name: "Tracks" }).tap();
  await expect(page.getByRole("dialog", { name: "Tracks & Browser" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Tracks & Browser" })).toHaveCount(0);
  await actions.getByRole("button", { name: "Mixer" }).tap();
  await expect(page.getByRole("dialog", { name: "Mixer", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Mixer", exact: true })).toHaveCount(0);
  await actions.getByRole("button", { name: "Export" }).tap();
  await expect(page.getByRole("dialog", { name: "Export song" })).toBeVisible();
});

test("keeps task and footer touch targets reachable at 320 CSS pixels", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const workspaces = page.getByRole("navigation", { name: "Phone workspaces" });
  const actions = page.getByRole("navigation", { name: "Project actions" });
  await workspaces.getByRole("button", { name: "Effects" }).tap();
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const transport = page.getByRole("group", { name: "Phone transport" });
  const volume = transport.getByRole("slider", { name: "Master volume" });
  await expect.poll(() => transport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await volume.press("End");
  await expect(volume).toHaveAttribute("aria-valuenow", "100");
  const volumeEnd = (await volume.boundingBox())!;
  expect(volumeEnd.x + volumeEnd.width).toBeLessThanOrEqual(viewport.width);
  for (const button of await workspaces.or(actions).getByRole("button").all()) {
    const target = await button.boundingBox();
    expect(target).not.toBeNull();
    expect(target!.width).toBeGreaterThanOrEqual(44);
    expect(target!.height).toBeGreaterThanOrEqual(44);
    expect(target!.x).toBeGreaterThanOrEqual(0);
    expect(target!.x + target!.width).toBeLessThanOrEqual(viewport.width);
    expect(target!.y + target!.height).toBeLessThanOrEqual(viewport.height);
  }
  const effects = page.getByRole("main", { name: "Effects" });
  const widthEffect = effects.getByRole("button", { name: "Stereo Width", exact: true });
  await expect(widthEffect).toBeVisible();
  expect(await effects.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await widthEffect.tap();
  await expect(widthEffect).toHaveAttribute("aria-pressed", "true");
});
