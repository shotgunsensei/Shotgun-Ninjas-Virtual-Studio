import { test, expect, type Page } from "@playwright/test";
async function workflow(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        restoreLastProjectOnLaunch: false,
        autosaveEnabled: false,
        tutorEnabled: false,
      }),
    );
  });
  await page.goto("/studio");
  await page
    .getByRole("navigation", { name: "Studio workspaces" })
    .getByRole("button", { name: "Ninja Producer", exact: true })
    .click();
  const panel = page.getByTestId("ninja-producer");
  await expect(panel).toBeVisible({ timeout: 15000 });
  const review = panel.getByTestId("producer-review");
  const snapshot = () =>
    page.evaluate(async () => {
      const { getStore } = await import("/src/store.ts");
      return JSON.parse(
        JSON.stringify(getStore().state.project, (key, value) => (key === "updatedAt" ? undefined : value)),
      );
    });
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const accept = async () => {
    await review.getByRole("checkbox").check();
    await button("Accept changes").click();
    await expect(review).toHaveCount(0);
  };
  return { panel, review, button, accept, snapshot };
}
test("All six production instructions preserve original tracks through undo and portable backup", async ({
  page,
}) => {
  test.setTimeout(90000);
  const { panel, review, button, accept, snapshot } = await workflow(page);
  const initial = await snapshot();
  const selection = () =>
    page.evaluate(async () => {
      const { getStore } = await import("/src/store.ts");
      return getStore().state.selectedTrackId;
    });
  const originalSelection = await selection();
  for (const example of [
    "Dark trap",
    "Rap vocal",
    "Cinematic piano",
    "Country rock",
    "Kick + bass",
    "Orchestra → metal",
  ]) {
    await button(example).click();
    await expect(review).toBeVisible();
    expect(await snapshot()).toEqual(initial);
    if (example === "Orchestra → metal") {
      await review.getByLabel("Preview from bar").fill("5");
      await button("Prepare A/B").click();
      await expect(button("B · Suggested")).toBeVisible({ timeout: 25000 });
    }
    await accept();
    const next = await snapshot();
    expect(await selection()).toBe(originalSelection);
    expect(next).not.toEqual(initial);
    if (example === "Dark trap") expect(next.bpm).toBe(145);
    if (example === "Kick + bass")
      expect(
        next.tracks.some(
          (t: any) => t.kind === "bass" && t.automationLanes?.some((l: any) => l.param === "volume"),
        ),
      ).toBeTruthy();
    const saved = await page.evaluate(async () => {
      const { getStore } = await import("/src/store.ts");
      const db = await import("/src/lib/storage/db.ts");
      const p = getStore().state.project;
      await db.saveProject(p);
      const saved = (await db.loadProject(p.id))!;
      const restored = db.parseProjectJson(await db.projectToJson(saved, "project-with-samples"));
      return {
        bpm: restored.bpm,
        bars: restored.bars,
        notes: restored.tracks.map((t) => t.noteClips.flatMap((c) => c.notes.map((n) => n.note))),
      };
    });
    expect(saved).toEqual({
      bpm: next.bpm,
      bars: next.bars,
      notes: next.tracks.map((t: any) => t.noteClips.flatMap((c: any) => c.notes.map((n: any) => n.note))),
    });
    await button("Revert last change").click();
    expect(await snapshot()).toEqual(initial);
  }
  await button("Melody").click();
  await expect(review).toBeVisible();
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    getStore().patchProject({ name: "Revised elsewhere" });
  });
  await expect(review).toHaveCount(0);
  await expect(panel.getByRole("alert")).toContainText("project changed");
});
test("Measured channel fix can be independently reviewed, deselected, applied as a group and reverted", async ({
  page,
}) => {
  test.setTimeout(80000);
  const { panel, review, button, accept, snapshot } = await workflow(page);
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const p = getStore().state.project;
    getStore().patchProject({ tracks: p.tracks.map((t) => ({ ...t, pan: -0.85, muted: t.kind !== "bass" })) });
  });
  const initial = await snapshot();
  await button("Mix & audio").click();
  await button("Analyze project audio").click();
  const fixes = panel.getByRole("button", { name: "Review this change" });
  await expect(fixes.first()).toBeVisible({ timeout: 40000 });
  await fixes.first().click();
  await expect(review).toBeVisible();
  await button("Discard").click();
  const check = panel.locator("article:not(.np-review) input[type=checkbox]");
  await check.first().check();
  const select = panel.getByRole("button", { name: /Review selected/ });
  await select.click();
  await review.getByRole("checkbox").check();
  await check.first().uncheck();
  await expect(review).toHaveCount(0);
  for (const item of await check.all()) await item.check();
  await select.click();
  await expect(button("Accept changes")).toBeDisabled();
  await accept();
  expect(await snapshot()).not.toEqual(initial);
  await button("Revert last change").click();
  expect(await snapshot()).toEqual(initial);
});
