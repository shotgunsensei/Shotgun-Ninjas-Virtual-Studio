import { expect, test, type Page } from "@playwright/test";

async function open(page: Page, uiMode = "expert") {
  await page.clock.install();
  await page.addInitScript((mode) => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: mode, tutorEnabled: false, restoreLastProjectOnLaunch: false,
      autosaveEnabled: true, autosaveIntervalSec: 15,
    }));
  }, uiMode);
  await page.goto("/studio?disableAudio=1");
  const title = page.getByRole("textbox", { name: "Project name", exact: true });
  await title.fill("Manual save");
  await title.blur();
}

async function saves(page: Page) {
  return page.evaluate(async () => {
    const [{ getPerfSnapshot }, { loadDraft, listProjects }] = await Promise.all([
      import("/src/utils/performanceDiagnostics.ts"), import("/src/lib/storage/db.ts"),
    ]);
    const { autosaveAttempts, skippedAutosaves } = getPerfSnapshot().counters;
    const draft = (await loadDraft())?.project.name ?? null;
    return { autosaveAttempts, skippedAutosaves, draft, projects: await listProjects() };
  });
}

for (const path of ["Header", "Ctrl+S", "Basic", "phone"]) {
  test(`${path} Save leaves no draft or periodic write for the committed revision`, async ({ page }) => {
    if (path === "phone") await page.setViewportSize({ width: 390, height: 800 });
    await open(page, path === "Basic" ? "beginner" : "expert");
    if (path === "phone") {
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await page.getByRole("button", { name: "Save", exact: true }).click();
    } else if (path === "Basic") {
      await page.getByTestId("basic-save").click();
    } else if (path === "Ctrl+S") {
      await page.keyboard.press("Control+s");
    } else {
      await page.getByRole("button", { name: "Save project", exact: true }).click();
    }
    await expect(page.getByText("Project saved", { exact: true })).toBeVisible();
    const before = await saves(page);
    expect(before.projects.map((p) => p.name)).toEqual(["Manual save"]);
    await page.clock.fastForward(8500);
    for (let tick = 0; tick < 3; tick++) await page.clock.fastForward(15_000);
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    const after = await saves(page);
    expect(after.autosaveAttempts).toBe(0);
    expect(after.skippedAutosaves).toBeGreaterThanOrEqual(3);
    expect(after.projects).toEqual(before.projects);
    expect(after.draft).toBeNull();
  });
}

async function pauseSave(page: Page) {
  await page.evaluate(() => {
    const w = window as typeof window & {
      __SN_TEST_PERSISTENCE_GATE__?: () => Promise<void>;
      finishSave?: () => void;
    };
    w.__SN_TEST_PERSISTENCE_GATE__ = () => new Promise<void>((resolve) => {
      delete w.__SN_TEST_PERSISTENCE_GATE__;
      w.finishSave = resolve;
    });
  });
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.waitForFunction(() => "finishSave" in window);
}

test("a pending save skips duplicate work but protects edits made during the write", async ({ page }) => {
  await open(page);
  await pauseSave(page);
  await page.clock.fastForward(16_000);
  expect((await saves(page)).autosaveAttempts).toBe(0);
  await page.getByTestId("project-name-input").fill("Newer edit");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("pagehide"));
    (window as typeof window & { finishSave: () => void }).finishSave();
  });
  await expect.poll(async () => (await saves(page)).draft).toBe("Newer edit");
  expect((await saves(page)).projects[0].name).toBe("Manual save");
  await page.clock.fastForward(15_000);
  await expect.poll(async () => (await saves(page)).projects[0].name).toBe("Newer edit");
  expect((await saves(page)).draft).toBeNull();
});

test("a stale save cannot promote a reloaded transient project or suppress its recovery draft", async ({ page }) => {
  await open(page);
  await pauseSave(page);
  await page.evaluate(async () => {
    const { getStore, resetStore } = await import("/src/store.ts");
    const store = getStore();
    resetStore({ ...store.state.project, name: "Replacement demo" });
    store.set({ isTransientProject: true });
    (window as typeof window & { finishSave: () => void }).finishSave();
  });
  await expect.poll(async () => (await saves(page)).projects[0]?.name).toBe("Manual save");
  await page.clock.fastForward(8500);
  await expect.poll(async () => (await saves(page)).draft).toBe("Replacement demo");
  expect(await page.evaluate(async () =>
    (await import("/src/store.ts")).getStore().state.isTransientProject,
  )).toBe(true);
  await page.keyboard.press("s");
  await expect(page.getByText("Project saved", { exact: true })).toBeVisible();
  expect(await page.evaluate(async () =>
    (await import("/src/store.ts")).getStore().state.isTransientProject,
  )).toBe(false);
  expect((await saves(page)).draft).toBeNull();
});

test("a failed manual save keeps draft recovery and periodic retry active", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const w = window as typeof window & { __SN_TEST_PERSISTENCE_GATE__?: () => void };
    w.__SN_TEST_PERSISTENCE_GATE__ = () => {
      delete w.__SN_TEST_PERSISTENCE_GATE__;
      throw new Error("Simulated write failure");
    };
  });
  await page.keyboard.press("Control+s");
  await expect(page.getByText("Save failed: Simulated write failure")).toBeVisible();
  await page.clock.fastForward(8500);
  await expect.poll(async () => (await saves(page)).draft).toBe("Manual save");
  await page.clock.fastForward(15_000);
  await expect.poll(async () => (await saves(page)).projects[0]?.name).toBe("Manual save");
  expect((await saves(page)).draft).toBeNull();
});
