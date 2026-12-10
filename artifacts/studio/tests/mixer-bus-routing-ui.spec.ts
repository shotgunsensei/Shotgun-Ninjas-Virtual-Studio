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
});
