import { readFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

async function prepare(context: BrowserContext) {
  await context.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
}

async function addComment(page: Page, author: string, body: string) {
  const dialog = page.getByRole("dialog", { name: "Dojo Sessions" });
  await dialog.getByLabel("Author name").fill(author);
  await dialog.getByLabel("Beat", { exact: true }).fill("3.5");
  await dialog.getByLabel("Comment", { exact: true }).fill(body);
  await dialog.getByRole("button", { name: "Add comment" }).click();
  await expect(dialog.getByText(body, { exact: true })).toBeVisible();
}

test("Dojo Sessions shares a fixed project with audio and merges reviewer feedback across profiles", async ({ browser, baseURL }, info) => {
  const owner = await browser.newContext({ baseURL, serviceWorkers: "block" });
  const reviewer = await browser.newContext({
    baseURL, serviceWorkers: "block", viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true,
  });
  await Promise.all([prepare(owner), prepare(reviewer)]);
  try {
    const page = await owner.newPage();
    await page.goto("/studio?disableAudio=1");
    const open = page.getByRole("button", { name: "Dojo Sessions", exact: true });
    await expect(open).toBeVisible();
    await page.evaluate(async () => {
      const [{ getStore }, { instrumentWave }] = await Promise.all([
        import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
      ]);
      const store = getStore();
      const track = store.state.project.tracks.find((entry) => entry.kind === "vocals")!;
      store.addAudioClip(track.id, { id: "review-audio", start: 0, durationSec: 0.25, blob: instrumentWave("review.wav", 0.25, [330], 6400) });
    });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "Dojo Sessions" });
    await dialog.getByRole("button", { name: "Create review" }).click();
    await addComment(page, "Producer", "Check the harmony.");
    const reviewPath = info.outputPath("session.sndojo");
    const [reviewDownload] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Download project review" }).click()]);
    await reviewDownload.saveAs(reviewPath);

    const phone = await reviewer.newPage();
    await phone.goto("/studio?disableAudio=1");
    await phone.getByRole("button", { name: "Menu", exact: true }).tap();
    await phone.getByRole("button", { name: "Dojo Sessions", exact: true }).tap();
    const mobile = phone.getByRole("dialog", { name: "Dojo Sessions" });
    await mobile.locator('input[type="file"]').setInputFiles(reviewPath);
    await expect(mobile.getByText("Check the harmony.", { exact: true })).toBeVisible();
    await expect.poll(() => mobile.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    await addComment(phone, "Reviewer", "<b>Leave more room for the lead.</b>");
    await mobile.getByRole("button", { name: "Save project copy" }).tap();
    await expect(mobile.getByRole("status")).toContainText("Cyber Dojo Demo (Review)");
    const backup = await phone.evaluate(async () => {
      const [{ listProjects, loadProject }, { getStore }] = await Promise.all([
        import("/src/lib/storage/db.ts"), import("/src/store.ts"),
      ]);
      const saved = (await listProjects()).find(({ name }) => name.endsWith("(Review)"))!;
      const project = await loadProject(saved.id);
      const clip = project?.tracks.flatMap((track) => track.audioClips).find(({ id }) => id === "review-audio");
      return { bytes: clip?.blob?.size ?? 0, duration: clip?.durationSec, activeProject: getStore().state.project.name };
    });
    expect(backup.bytes).toBeGreaterThan(500);
    expect(backup.duration).toBe(0.25);
    expect(backup.activeProject).toBe("Cyber Dojo Demo");

    const feedbackPath = info.outputPath("feedback.sndojo-feedback");
    const [feedback] = await Promise.all([phone.waitForEvent("download"), mobile.getByRole("button", { name: "Download feedback only" }).tap()]);
    await feedback.saveAs(feedbackPath);
    const notesOnly = await readFile(feedbackPath);
    expect(notesOnly.indexOf(10)).toBe(notesOnly.length - 1);
    const input = dialog.locator('input[type="file"]');
    for (let attempt = 0; attempt < 2; attempt++) {
      await input.setInputFiles(feedbackPath);
      await expect(dialog.getByRole("status")).toHaveText("Review and comments imported.");
      await expect(dialog.getByText("<b>Leave more room for the lead.</b>", { exact: true })).toHaveCount(1);
    }

    const sibling = await owner.newPage();
    await sibling.goto("/studio?disableAudio=1");
    await sibling.getByRole("button", { name: "Dojo Sessions", exact: true }).click();
    await expect(sibling.getByText("Check the harmony.", { exact: true })).toBeVisible();
    await Promise.all([
      addComment(page, "Producer", "Keep the second chorus."),
      addComment(sibling, "Engineer", "Ready for the next pass."),
    ]);
    await expect(sibling.getByText("Keep the second chorus.", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Ready for the next pass.", { exact: true })).toBeVisible();

    const tampered = await readFile(reviewPath);
    tampered[tampered.length - 1] ^= 1;
    await input.setInputFiles({ name: "tampered.sndojo", mimeType: "application/octet-stream", buffer: tampered });
    await expect(dialog.getByRole("alert")).toContainText("does not match the review fingerprint");
    await expect(dialog.getByRole("list", { name: "Review comments" }).getByRole("listitem")).toHaveCount(4);
  } finally {
    await Promise.all([owner.close(), reviewer.close()]);
  }
});
