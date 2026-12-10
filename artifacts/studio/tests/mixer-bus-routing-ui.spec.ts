import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

async function openStudio(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio?disableAudio=1");
}

async function busId(strip: Locator): Promise<string> {
  const id = await strip.getAttribute("data-mixer-bus-id");
  if (!id) throw new Error("Expected a mixer bus strip.");
  return id;
}

async function rename(strip: Locator, name: string) {
  const input = strip.getByRole("textbox", { name: "Bus name" });
  await input.fill(name);
  await input.press("Enter");
  await expect(input).toHaveValue(name);
}

async function routing(page: Page) {
  return page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { project, projectRevision } = getStore().state;
    const track = project.tracks.find(({ kind }) => kind === "piano");
    if (!track) throw new Error("Expected a default piano track.");
    return { buses: project.mixerBuses ?? [], piano: { id: track.id, name: track.name, output: track.outputBusId,
      sends: track.auxSends ?? {} }, revision: projectRevision };
  });
}

test("the mixer routes tracks, nested groups, and auxiliary returns with guarded removal and undo", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 940 });
  await openStudio(page);
  const strip = page.locator("[data-mixer-bus-id]");
  await page.getByRole("button", { name: "Add group bus" }).click();
  await expect(strip).toHaveCount(1);
  await rename(strip.nth(0), "Music group");
  const musicId = await busId(strip.nth(0));
  await page.getByRole("button", { name: "Add group bus" }).click();
  await expect(strip).toHaveCount(2);
  await rename(strip.nth(1), "Keys group");
  const keysId = await busId(strip.nth(1));
  await page.getByRole("button", { name: "Add auxiliary bus" }).click();
  await expect(strip).toHaveCount(3);
  await rename(strip.nth(2), "Side return");
  const returnId = await busId(strip.nth(2));

  await strip.nth(1).getByRole("combobox", { name: "Output for Keys group" }).selectOption({ label: "Music group" });
  // The only other group flows through Music, so Music now has no valid group output.
  await expect(strip.nth(0).getByRole("combobox", { name: "Output for Music group" })).toHaveCount(0);
  await strip.nth(2).getByRole("combobox", { name: "Output for Side return" }).selectOption({ label: "Music group" });

  const { piano } = await routing(page);
  const channel = page.getByTestId(`channel-strip-${piano.id}`);
  await channel.getByRole("combobox", { name: `Output for ${piano.name}` }).selectOption({ label: "Keys group" });
  await channel.getByText("Aux sends", { exact: true }).click();
  await channel.getByRole("slider", { name: `${piano.name} send to Side return` }).press("End");

  const fader = strip.nth(0).getByRole("slider", { name: "Music group volume" });
  await fader.scrollIntoViewIfNeeded();
  const range = await fader.boundingBox();
  if (!range) throw new Error("Expected an available bus fader.");
  const beforeDrag = await routing(page);
  await page.mouse.move(range.x + range.width * 0.8, range.y + range.height / 2);
  await page.mouse.down();
  await page.mouse.move(range.x + range.width * 0.45, range.y + range.height / 2, { steps: 8 });
  expect(await routing(page)).toEqual(beforeDrag);
  await page.mouse.up();
  const mixed = await routing(page);
  const volume = mixed.buses.find(({ id }) => id === musicId)?.volume ?? 0;
  expect(mixed.revision).toBe(beforeDrag.revision + 1);
  expect(volume).toBeGreaterThan(0.2);
  expect(volume).toBeLessThan(0.7);

  await strip.nth(0).getByRole("slider", { name: "Music group pan" }).press("Home");
  await strip.nth(0).getByRole("button", { name: "Mute Music group" }).click();
  await expect(strip.nth(0).getByRole("button", { name: "Mute Music group" })).toHaveAttribute("aria-pressed", "true");
  const beforeRemoval = await routing(page);
  expect(beforeRemoval.buses).toEqual([
    expect.objectContaining({ id: musicId, volume, pan: -1, muted: true }),
    expect.objectContaining({ id: keysId, outputBusId: musicId }),
    expect.objectContaining({ id: returnId, outputBusId: musicId }),
  ]);
  expect(beforeRemoval.piano.output).toBe(keysId);
  expect(beforeRemoval.piano.sends).toEqual({ [returnId]: 1 });

  await strip.nth(1).getByRole("button", { name: "Remove Keys group" }).click();
  await strip.nth(1).getByRole("group", { name: "Remove Keys group" }).getByRole("button", { name: "Remove", exact: true }).click();
  await expect(strip).toHaveCount(2);
  expect((await routing(page)).piano.output).toBeUndefined();
  await page.keyboard.press("Control+z");
  await expect(strip).toHaveCount(3);
  const undone = await routing(page);
  expect(undone.buses).toEqual(beforeRemoval.buses);
  expect(undone.piano).toEqual(beforeRemoval.piano);

  await strip.nth(2).getByRole("button", { name: "Remove Side return" }).click();
  await strip.nth(2).getByRole("group", { name: "Remove Side return" }).getByRole("button", { name: "Remove", exact: true }).click();
  await expect(strip).toHaveCount(2);
  expect((await routing(page)).piano.sends).toEqual({});
  await page.keyboard.press("Control+z");
  await expect(strip).toHaveCount(3);
  const restoredReturn = await routing(page);
  expect(restoredReturn.piano.sends).toEqual({ [returnId]: 1 });
  expect(restoredReturn.buses).toEqual(beforeRemoval.buses);

  const accepted = await page.evaluate(async ({ musicId, keysId }) => {
    const { getStore } = await import("/src/store.ts");
    return getStore().updateMixerBus(musicId, { outputBusId: keysId });
  }, { musicId, keysId });
  expect(accepted).toBe(false);
  expect(await routing(page)).toEqual(restoredReturn);
});

test("bus settings edit inserts and automation, solo a bus, and guard sends against feedback", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 940 });
  await openStudio(page);
  const strip = page.locator("[data-mixer-bus-id]");
  await page.getByRole("button", { name: "Add group bus" }).click();
  await rename(strip.nth(0), "Band group");
  await page.getByRole("button", { name: "Add auxiliary bus" }).click();
  await rename(strip.nth(1), "Return to band");
  await page.getByRole("button", { name: "Add auxiliary bus" }).click();
  await rename(strip.nth(2), "Parallel return");
  const band = page.getByRole("region", { name: "Group Band group" });
  const toBand = page.getByRole("region", { name: "Aux Return to band" });
  const parallel = page.getByRole("region", { name: "Aux Parallel return" });
  const parallelId = await busId(parallel);
  await toBand.getByRole("combobox", { name: "Output for Return to band" }).selectOption({ label: "Band group" });
  await band.getByRole("button", { name: "Solo Band group" }).click();
  await expect(band.getByRole("button", { name: "Solo Band group" })).toHaveAttribute("aria-pressed", "true");
  await band.getByRole("button", { name: "Settings for Band group" }).click();
  await band.getByText("Inserts", { exact: true }).click();
  await band.getByRole("button", { name: "Add insert" }).click();
  const cutoff = band.getByRole("spinbutton", { name: "High-pass insert 1 cutoff" });
  await cutoff.fill("260");
  await cutoff.press("Enter");
  await band.getByRole("combobox", { name: "Insert type for Band group" }).selectOption("compressor");
  await band.getByRole("button", { name: "Add insert" }).click();
  await band.getByRole("button", { name: "Move Compressor insert 2 up" }).click();
  await band.getByRole("button", { name: "Bypass High-pass insert 2" }).click();
  await expect(band.getByRole("button", { name: "Bypass High-pass insert 2" })).toHaveAttribute("aria-pressed", "true");
  await band.getByText("Inserts (2)", { exact: true }).click();

  await band.getByText("Automation", { exact: true }).click();
  await band.getByRole("combobox", { name: "Automation parameter for Band group" }).selectOption("pan");
  await band.getByRole("button", { name: "Add point" }).click();
  await band.getByRole("button", { name: "Add point" }).click();
  const beat = band.getByRole("spinbutton", { name: "Pan automation point 2 beat" });
  await beat.fill("3.5");
  await beat.press("Enter");
  const beforeOccupiedMove = await routing(page);
  await beat.fill("1");
  await beat.press("Enter");
  await expect(band.getByRole("status")).toHaveText("This beat already has an automation point.");
  await expect(beat).toHaveValue("3.5");
  expect(await routing(page)).toEqual(beforeOccupiedMove);
  const value = band.getByRole("spinbutton", { name: "Pan automation point 2 value" });
  await value.fill("-50");
  await value.press("Enter");
  await band.getByRole("combobox", { name: "Pan automation curve for Band group" }).selectOption("step");
  await expect(band.getByRole("slider", { name: "Band group base pan" })).toBeVisible();
  const automationTarget = band.getByRole("combobox", { name: "Automation parameter for Band group" });
  await expect(automationTarget.getByRole("option", { name: "Send to Return to band" })).toHaveCount(0);
  await automationTarget.selectOption({ label: "Insert 2 High-pass cutoff" });
  await band.getByRole("button", { name: "Add point" }).click();
  const automatedCutoff = band.getByRole("spinbutton", { name: "Insert 2 High-pass cutoff automation point 1 value" });
  await expect(automatedCutoff).toHaveValue("260");
  await automatedCutoff.fill("900");
  await automatedCutoff.press("Enter");
  await automationTarget.selectOption({ label: "Send to Parallel return" });
  await band.getByRole("button", { name: "Add point" }).click();
  const sendLevel = band.getByRole("spinbutton", { name: "Send to Parallel return automation point 1 value" });
  await sendLevel.fill("37.5");
  await sendLevel.press("Enter");
  await band.getByText("Automation", { exact: true }).click();

  await band.getByText("Aux sends", { exact: true }).click();
  await expect(band.getByRole("slider", { name: "Band group send to Return to band" })).toHaveCount(0);
  await band.getByRole("slider", { name: "Band group send to Parallel return" }).press("End");
  await toBand.getByRole("button", { name: "Settings for Return to band" }).click();
  await toBand.getByText("Aux sends", { exact: true }).click();
  await toBand.getByRole("slider", { name: "Return to band send to Parallel return" }).press("End");
  await parallel.getByRole("button", { name: "Settings for Parallel return" }).click();
  await parallel.getByText("Aux sends", { exact: true }).click();
  await expect(parallel.getByText("No eligible auxiliary returns.", { exact: true })).toBeVisible();
  const { buses } = await routing(page);
  expect(buses).toEqual([
    expect.objectContaining({ name: "Band group", solo: true, auxSends: { [parallelId]: 1 }, inserts: [
      expect.objectContaining({ kind: "compressor", enabled: true }),
      expect.objectContaining({ kind: "highpass", frequency: 260, enabled: false }),
    ], automationLanes: [
      { param: "pan", interpolation: "step", breakpoints: [{ beat: 0, value: 0 }, { beat: 2.5, value: -0.5 }] },
      expect.objectContaining({ param: "frequency", interpolation: "linear", breakpoints: [{ beat: 0, value: 900 }] }),
      { param: "send", targetId: parallelId, interpolation: "linear", breakpoints: [{ beat: 0, value: 0.375 }] },
    ] }),
    expect.objectContaining({ name: "Return to band", auxSends: { [parallelId]: 1 } }),
    expect.objectContaining({ name: "Parallel return" }),
  ]);

  await parallel.getByRole("button", { name: "Remove Parallel return" }).click();
  await parallel.getByRole("group", { name: "Remove Parallel return" }).getByRole("button", { name: "Remove", exact: true }).click();
  await expect(parallel).toHaveCount(0);
  const afterRemove = (await routing(page)).buses;
  expect(afterRemove.every((bus) => !bus.auxSends?.[parallelId])).toBe(true);
  expect(afterRemove[0].automationLanes).toHaveLength(2);
  await page.keyboard.press("Control+z");
  await expect(parallel).toHaveCount(1);
  expect((await routing(page)).buses).toEqual(buses);
});

test.describe("phone mixer", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("uses the same bus strips in the mobile mixer", async ({ page }) => {
    await openStudio(page);
    await page.getByRole("button", { name: "Mixer", exact: true }).tap();
    const drawer = page.getByRole("dialog", { name: "Mixer", exact: true });
    await drawer.getByRole("button", { name: "Add auxiliary bus" }).tap();
    const bus = drawer.locator("[data-mixer-bus-id]");
    await expect(bus).toHaveCount(1);
    await rename(bus, "Parallel return");
    const fader = bus.getByRole("slider", { name: "Parallel return volume" });
    const size = await fader.evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight }));
    await fader.tap({ position: { x: size.width / 2, y: size.height / 2 } });
    await bus.getByRole("button", { name: "Mute Parallel return" }).tap();
    await expect(bus.getByRole("button", { name: "Mute Parallel return" })).toHaveAttribute("aria-pressed", "true");
    const state = await routing(page);
    expect(state.buses).toEqual([expect.objectContaining({ kind: "aux", name: "Parallel return", muted: true })]);
    expect(state.buses[0].volume).toBeGreaterThan(0.2);
    expect(state.buses[0].volume).toBeLessThan(0.8);
  });

  test("opens and edits bus settings with touch", async ({ page }) => {
    await openStudio(page);
    await page.getByRole("button", { name: "Mixer", exact: true }).tap();
    const drawer = page.getByRole("dialog", { name: "Mixer", exact: true });
    await drawer.getByRole("button", { name: "Add auxiliary bus" }).tap();
    const bus = drawer.locator("[data-mixer-bus-id]");
    await rename(bus, "Touch return");
    await bus.getByRole("button", { name: "Solo Touch return" }).tap();
    await bus.getByRole("button", { name: "Settings for Touch return" }).tap();
    await bus.getByText("Inserts", { exact: true }).tap();
    await bus.getByRole("button", { name: "Add insert" }).tap();
    await bus.getByText("Inserts (1)", { exact: true }).tap();
    await bus.getByText("Automation", { exact: true }).tap();
    await bus.getByRole("button", { name: "Add point" }).tap();
    expect((await routing(page)).buses).toEqual([expect.objectContaining({
      name: "Touch return", solo: true, inserts: [expect.objectContaining({ kind: "highpass", frequency: 80 })],
      automationLanes: [{ param: "volume", interpolation: "linear", breakpoints: [{ beat: 0, value: 1 }] }],
    })]);
  });
});
