import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function openFixture(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio?disableAudio=1");
  await expect.poll(() => page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    try { return Boolean(getStore().state.project); } catch { return false; }
  })).toBe(true);
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const store = getStore();
    const track = store.state.project.tracks.find((item) => item.kind === "piano");
    if (!track) throw new Error("Expected a default piano track.");
    store.patchTrack(track.id, {
      noteClips: [
        { id: "piano-roll-intro", name: "Intro", start: 0, length: 4, notes: [
          { note: "C3", time: 0, duration: 0.5, velocity: 0.75 },
        ] },
        { id: "piano-roll-verse", name: "Verse", start: 4, length: 3.5, notes: [
          { note: "G9", time: 0, duration: 0.25, velocity: 0.6 },
          { note: "C-1", time: 0.5, duration: 0.25, velocity: 0.6 },
          { note: "Db4", time: 2, duration: 0.5, velocity: 0.75 },
        ] },
      ],
    });
    store.set({ selectedTrackId: track.id, selectedClipId: "piano-roll-verse" });
  });
}

async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const state = getStore().state;
    const clips = state.project.tracks.find((item) => item.kind === "piano")?.noteClips;
    return { selected: state.selectedClipId, revision: state.projectRevision, clips: clips ?? [] };
  });
}

test("edits the selected MIDI clip across the full pitch range and commits a group drag once", async ({ page }) => {
  await openFixture(page);
  const roll = page.getByRole("region", { name: "Piano Roll", exact: true });
  const grid = roll.getByRole("group", { name: "MIDI note grid" });
  await expect(roll.getByLabel("MIDI clip")).toHaveValue("piano-roll-verse");
  await expect(roll.getByRole("button", { name: "G9, beat 1", exact: true })).toHaveCount(1);
  await expect(roll.getByRole("button", { name: "C-1, beat 1.5", exact: true })).toHaveCount(1);
  await expect(roll.getByRole("button", { name: "Db4, beat 3", exact: true })).toHaveCount(1);
  const original = await snapshot(page);

  // A focused piano-roll grid with no selected note must not delete the whole clip.
  await grid.focus();
  await page.keyboard.press("Delete");
  expect(await snapshot(page)).toEqual(original);

  await roll.getByLabel("Jump to octave").selectOption("60");
  await roll.getByLabel("Chord to draw").selectOption("major_triad");
  await grid.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const drawn = await snapshot(page);
  expect(drawn.clips[0]).toEqual(original.clips[0]);
  expect(drawn.clips[1].notes.slice(3).map(({ note, time }) => [note, time])).toEqual([
    ["C4", 0.25], ["E4", 0.25], ["G4", 0.25],
  ]);
  expect(drawn.revision).toBe(original.revision + 1);

  await roll.getByLabel("Edit selected MIDI notes").selectOption({ label: "Invert up" });
  await expect(roll.getByRole("button", { name: "C5, beat 1.25", exact: true })).toHaveAttribute("aria-pressed", "true");
  await roll.getByRole("spinbutton", { name: "Chance %" }).fill("47");
  await roll.getByRole("spinbutton", { name: "Chance %" }).press("Enter");
  expect((await snapshot(page)).clips[1].notes.slice(3).map(({ probability }) => probability)).toEqual([0.47, 0.47, 0.47]);

  const beforeDrag = await snapshot(page);
  const note = roll.locator('[data-piano-note="3"]');
  await note.scrollIntoViewIfNeeded();
  const bounds = await note.boundingBox();
  if (!bounds) throw new Error("Expected a rendered note to drag.");
  const x = bounds.x + 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 36, y, { steps: 6 });
  expect(await snapshot(page)).toEqual(beforeDrag);
  await page.mouse.up();
  const moved = await snapshot(page);
  expect(moved.revision).toBe(beforeDrag.revision + 1);
  expect(moved.clips[1].notes.slice(3).map(({ note, time }) => [note, time])).toEqual([
    ["C5", 1.25], ["E4", 1.25], ["G4", 1.25],
  ]);
  const edge = await roll.locator('[data-piano-note-resize="3"]').boundingBox();
  if (!edge) throw new Error("Expected a rendered MIDI resize edge.");
  const edgeX = edge.x + edge.width / 2;
  const edgeY = edge.y + edge.height / 2;
  await page.mouse.move(edgeX, edgeY);
  await page.mouse.down();
  await page.mouse.move(edgeX + 9, edgeY, { steps: 3 });
  await page.mouse.up();
  const resized = await snapshot(page);
  expect(resized.revision).toBe(moved.revision + 1);
  expect(resized.clips[1].notes.slice(3).map(({ duration }) => duration)).toEqual([0.5, 0.5, 0.5]);
  await grid.focus();
  await page.keyboard.press("Delete");
  expect((await snapshot(page)).clips).toEqual(original.clips);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("opens the MIDI editor on demand and edits the same clip by touch", async ({ page }) => {
    await openFixture(page);
    const roll = page.getByRole("region", { name: "Piano Roll", exact: true });
    await expect(roll).toHaveCount(0);
    await page.getByRole("button", { name: "Edit MIDI notes" }).tap();
    await expect(roll).toBeVisible();
    await expect(roll.getByLabel("MIDI clip")).toHaveValue("piano-roll-verse");
    const original = await snapshot(page);
    await roll.getByLabel("Jump to octave").selectOption("60");
    const grid = roll.getByRole("group", { name: "MIDI note grid" });
    const point = await grid.evaluate((gridElement) => {
      const rect = gridElement.getBoundingClientRect();
      return { x: rect.left + 36, y: rect.top + (127 - 60) * 14 + 5 };
    });
    await page.touchscreen.tap(point.x, point.y);
    const drawn = await snapshot(page);
    expect(drawn.clips[0]).toEqual(original.clips[0]);
    expect(drawn.clips[1].notes.at(-1)).toMatchObject({ note: "C4", time: 1, duration: 0.25 });
    expect(drawn.revision).toBe(original.revision + 1);
    await roll.getByRole("button", { name: "Erase", exact: true }).tap();
    await page.touchscreen.tap(point.x + 2, point.y);
    expect((await snapshot(page)).clips).toEqual(original.clips);
    const drawer = page.getByRole("dialog").filter({ has: roll });
    await drawer.getByRole("button", { name: "Undo", exact: true }).tap();
    expect((await snapshot(page)).clips).toEqual(drawn.clips);
    await drawer.getByRole("button", { name: "Redo", exact: true }).tap();
    expect((await snapshot(page)).clips).toEqual(original.clips);
  });
});
