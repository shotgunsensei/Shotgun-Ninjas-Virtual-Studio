import { test, expect } from "@playwright/test";

test.beforeEach(async ({ context, page }) => {
  await context.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        autosaveEnabled: false,
        tutorEnabled: false,
        restoreLastProjectOnLaunch: true,
      }),
    );
  });
  await page.goto("/studio?disableAudio=1");
  await page.getByTestId("project-name-input").waitFor();
});

test("another tab saving during Open cannot redirect this tab's reload", async ({ page, context }) => {
  const id = await page.evaluate(async () => {
    const { saveProject } = await import("/src/lib/storage/db.ts");
    const { defaultProject } = await import("/src/store.ts");
    const selected = { ...defaultProject(), name: "Requested song" };
    await saveProject(selected);
    history.replaceState({ from: "session list" }, "");
    return selected.id;
  });
  const other = await context.newPage();
  await other.goto("/studio?disableAudio=1");
  await expect(other.getByTestId("project-name-input")).toHaveValue("Requested song");
  await page.getByTestId("open-load-dialog").click();
  // After the user has chosen A but before its new document can read IndexedDB,
  // a different window commits B as the most recently saved project.
  await page.route("**/studio?disableAudio=1", async route => {
    await other.evaluate(async () => {
      const { saveProject } = await import("/src/lib/storage/db.ts");
      const { defaultProject } = await import("/src/store.ts");
      await saveProject({ ...defaultProject(), name: "Other window" });
    });
    await route.continue();
  }, { times: 1 });
  const row = page.getByRole("dialog", { name: "Load project" }).getByText("Requested song", { exact: true }).locator("../..");
  await Promise.all([page.waitForEvent("domcontentloaded"), row.getByRole("button", { name: "Open" }).click()]);
  await expect(page.getByTestId("project-name-input")).toHaveValue("Requested song");
  expect(await page.evaluate(async () => ({
    state: history.state,
    id: (await import("/src/store.ts")).getStore().state.project.id,
  }))).toEqual({ state: { from: "session list" }, id });
  await page.reload();
  await expect(page.getByTestId("project-name-input")).toHaveValue("Other window");
});

test("a failed preservation write cancels Open and keeps the current edit", async ({ page }) => {
  await page.evaluate(async () => {
    const { saveProject } = await import("/src/lib/storage/db.ts");
    const { defaultProject } = await import("/src/store.ts");
    await saveProject({ ...defaultProject(), name: "Replacement" });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === "projects") {
        this.transaction.abort();
        throw new DOMException("Quota", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await page.getByTestId("project-name-input").fill("Unsaved take");
  await page.getByTestId("open-load-dialog").click();
  const row = page.getByRole("dialog", { name: "Load project" }).getByText("Replacement", { exact: true }).locator("../..");
  await row.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText(/replacement cancelled/i).first()).toBeVisible();
  await expect(page.getByTestId("project-name-input")).toHaveValue("Unsaved take");
  await expect(page.getByRole("dialog", { name: "Load project" })).toBeVisible();
});

test("same project in two tabs rejects stale save, draft, relink and delete, preserving both edits", async ({
  page,
  context,
}) => {
  await page.evaluate(async () => {
    const p = (await import("/src/store.ts")).getStore().state.project;
    const db = await import("/src/lib/storage/db.ts");
    await db.saveProject({ ...p, name: "Before edits" });
  });
  const other = await context.newPage();
  await other.goto("/studio?disableAudio=1");
  await expect(other.getByTestId("project-name-input")).toHaveValue(
    "Before edits",
  );
  await other.getByTestId("project-name-input").fill("My second take");
  await page.evaluate(async () => {
    const p = (await import("/src/store.ts")).getStore().state.project;
    const db = await import("/src/lib/storage/db.ts");
    await db.saveProject({ ...p, name: "First window" });
  });
  await other
    .locator("header")
    .getByRole("button", { name: "Save project", exact: true })
    .click();
  await expect(
    other.getByText(/Another tab changed this song/).first(),
  ).toBeVisible();
  const result = await other.evaluate(async () => {
    const p = (await import("/src/store.ts")).getStore().state.project;
    const db = await import("/src/lib/storage/db.ts");
    const before = await db.loadProject(p.id);
    const failed = [];
    for (const write of [
      () => db.saveProject(p),
      () => db.saveDraft(p),
      () => db.relocateSampleBlob(p.id + ":audio", new Blob(["stale"]), p.id),
      () => db.deleteProject(p.id),
    ]) {
      try {
        await write();
      } catch (e) {
        failed.push((e as Error).name);
      }
    }
    const copy = await db.duplicateProject(p, "Branch · " + p.name);
    return {
      failed,
      before: before?.name,
      now: (await db.loadProject(p.id))?.name,
      copy: (await db.loadProject(copy.id))?.name,
    };
  });
  expect(result).toEqual({
    failed: Array(4).fill("RevisionConflict"),
    before: "First window",
    now: "First window",
    copy: "Branch · My second take",
  });
});

test("snapshot and restore keep the source open and own their media after independent deletion", async ({
  page,
}) => {
  await page.evaluate(async () => {
    const store = (await import("/src/store.ts")).getStore();
    const db = await import("/src/lib/storage/db.ts");
    const p = store.state.project;
    const sample = {
      id: "snare",
      name: "test",
      blobKey: p.id + ":sample:snare",
      durationSec: 1,
      createdAt: 1,
      blob: new Blob(["recorded bytes"]),
    };
    const next = { ...p, name: "Take one", samples: [sample] };
    store.set({ project: next });
    await db.saveProject(next);
  });
  await page.getByTestId("open-load-dialog").click();
  await page.getByRole("button", { name: "Save snapshot" }).click();
  await page.getByRole("button", { name: "Restore copy" }).click();
  await expect(
    page.getByText("Take one · restored", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(async () => {
      const db = await import("/src/lib/storage/db.ts");
      const original = (await import("/src/store.ts")).getStore().state.project;
      const [snapshot] = await db.listProjects(true);
      const restored = (await db.listProjects()).find(
        (p) => p.id !== original.id,
      )!;
      const same = (await db.getLastProjectId()) === original.id;
      await db.deleteProject(original.id);
      await db.deleteProject(snapshot.id, snapshot.revision);
      const track = await db.loadProject(restored.id);
      return [
        same,
        await track?.samples?.[0]?.blob?.text(),
        track?.samples?.[0]?.blobKey.startsWith(restored.id + ":"),
      ];
    }),
  ).toEqual([true, "recorded bytes", true]);
});

test("independent drafts survive interrupted media writes and stale discard", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const db = await import("/src/lib/storage/db.ts");
    const { defaultProject } = await import("/src/store.ts");
    const a = defaultProject(),
      b = defaultProject();
    await db.saveDraft({ ...a, name: "Older" });
    const old = (await db.loadDraft(a.id))!;
    await db.saveDraft({ ...a, name: "Newer" });
    await db.saveDraft({ ...b, name: "Other song" });
    let stale = false,
      aborted = false;
    try {
      await db.clearDraft(old);
    } catch (e) {
      stale = e instanceof db.RevisionConflict;
    }
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === "projects") {
        this.transaction.abort();
        throw new DOMException("Quota", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
    try {
      await db.saveProject({
        ...a,
        samples: [
          {
            id: "kick",
            name: "kick",
            blobKey: a.id + ":sample:kick",
            durationSec: 1,
            createdAt: 0,
            blob: new Blob(["bytes"]),
          },
        ],
      });
    } catch (e) {
      aborted = db.describeSaveError(e).includes("storage is full");
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    const drafts = (await db.listDrafts()).map((d) => d.project.name).sort();
    const snap = (await db.loadDraft(a.id))!;
    const recovered = await db.hydrateDraft(snap);
    await db.saveProject(recovered);
    return {
      stale,
      aborted,
      drafts,
      recovered: (await db.loadProject(a.id))?.name,
      remaining: (await db.loadDraft())?.project.name,
    };
  });
  expect(result).toEqual({
    stale: true,
    aborted: true,
    drafts: ["Newer", "Other song"],
    recovered: "Newer",
    remaining: "Other song",
  });
});
test("a fresh tab protects a newer draft until explicitly recovered", async ({
  page,
  context,
}) => {
  await page.evaluate(async () => {
    const db = await import("/src/lib/storage/db.ts");
    const p = (await import("/src/store.ts")).getStore().state.project;
    await db.saveProject({ ...p, name: "Kept" });
    await db.saveDraft({ ...p, name: "Unfinished" });
  });
  const next = await context.newPage();
  await next.goto("/studio?disableAudio=1");
  await expect(next.getByTestId("project-name-input")).toHaveValue("Kept");
  const result = await next.evaluate(async () => {
    const db = await import("/src/lib/storage/db.ts");
    const p = (await import("/src/store.ts")).getStore().state.project;
    let held = false;
    try {
      await db.saveDraft({ ...p, name: "Wrong" });
    } catch (e) {
      held = (e as Error).message.includes("newer recovery draft");
    }
    const recovered = await db.hydrateDraft((await db.loadDraft(p.id))!);
    await db.saveProject(recovered);
    return [held, (await db.loadProject(p.id))?.name, await db.loadDraft(p.id)];
  });
  expect(result).toEqual([true, "Unfinished", null]);
});
