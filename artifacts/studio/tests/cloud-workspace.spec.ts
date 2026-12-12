import { expect, test, type BrowserContext, type Page } from "@playwright/test";

async function prepare(context: BrowserContext) {
  await context.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false }));
  });
}

async function openCloud(page: Page, user: string) {
  await page.goto("/studio?disableAudio=1");
  await page.getByRole("button", { name: "Dojo Sessions", exact: true }).click();
  const dojo = page.getByRole("dialog", { name: "Dojo Sessions" });
  await dojo.getByRole("button", { name: "Cloud workspace", exact: true }).click();
  await dojo.getByLabel("Cloud email").fill(user);
  await dojo.getByRole("button", { name: "Send sign-in code" }).click();
  await dojo.getByLabel("Email code").fill("123456");
  await dojo.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(dojo.getByText(user, { exact: true })).toBeVisible();
  return dojo;
}

test("optional cloud workspace round-trips verified media, comments and local recovery", async ({ browser, baseURL }, info) => {
  test.skip(process.env.STUDIO_CLOUD_BROWSER_TEST !== "1", "Requires the loopback Auth fixture and disposable PostgreSQL");
  test.setTimeout(70_000);
  const owner = await browser.newContext({ baseURL, serviceWorkers: "block" });
  const editor = await browser.newContext({ baseURL, serviceWorkers: "block" });
  await Promise.all([prepare(owner), prepare(editor)]);
  try {
    const ownerPage = await owner.newPage();
    const editorPage = await editor.newPage();
    const first = await openCloud(ownerPage, `owner-${Date.now()}@example.invalid`);
    const wave = await ownerPage.evaluate(async () => {
      const [{ getStore }, { VAULT_ASSETS }, { insertVaultAsset }, { assetDigest }] = await Promise.all([
        import("/src/store.ts"), import("/src/lib/creative/vault.ts"), import("/src/lib/creative/vaultArrangement.ts"), import("/src/lib/storage/cloudProjects.ts"),
      ]);
      insertVaultAsset(VAULT_ASSETS.find(asset => asset.id === "sub-kick")!);
      const clip = getStore().state.project.tracks.at(-1)?.audioClips[0];
      return { id: clip!.id, digest: await assetDigest(clip!.blob!) };
    });
    await first.getByRole("button", { name: "Share current project" }).click();
    await expect(first.getByRole("status")).toHaveText("Synced revision 1.");
    await first.getByText("Invitations and access", { exact: true }).click();
    const recipient = `editor-${Date.now()}@example.invalid`;
    await first.getByLabel("Invitee email").fill(recipient);
    await first.getByRole("button", { name: "Create invitation code" }).click();
    const invite = first.getByLabel("Share this code privately");
    await expect(invite).not.toHaveValue("");
    const second = await openCloud(editorPage, recipient);
    await second.getByLabel("Invitation code").fill(await invite.inputValue());
    await second.getByRole("button", { name: "Join workspace" }).click();
    await second.getByRole("button", { name: "Save latest as local copy" }).click();
    await expect(second.getByRole("status")).toContainText("Saved revision 1 as a separate local project");
    const copied = await editorPage.evaluate(async ({ id }) => {
      const [{ listProjects, loadProject }, { getStore }, { assetDigest }] = await Promise.all([
        import("/src/lib/storage/db.ts"), import("/src/store.ts"), import("/src/lib/storage/cloudProjects.ts"),
      ]);
      const [saved] = await listProjects();
      const project = await loadProject(saved!.id);
      const clip = project?.tracks.flatMap(track => track.audioClips).find(item => item.id === id);
      return { localId: project?.id, activeId: getStore().state.project.id, digest: await assetDigest(clip!.blob!) };
    }, wave);
    expect(copied.digest).toBe(wave.digest);
    expect(copied.localId).not.toBe(copied.activeId);
    await second.getByLabel("Project chat or comment").fill("Keep the extra kick.");
    await second.getByRole("button", { name: "Send message" }).click();
    await expect(first.getByText("Keep the extra kick.", { exact: true })).toBeVisible();
    await first.screenshot({ path: info.outputPath("cloud-workspace.png"), animations: "disabled" });
    await editor.setOffline(true);
    await expect(second.getByRole("alert")).toContainText("Your local project is still available.");
    const recovered = await editorPage.evaluate(async (localId) => {
      const { loadProject } = await import("/src/lib/storage/db.ts");
      return (await loadProject(localId!))?.tracks.some(track => track.audioClips.some(clip => (clip.blob?.size ?? 0) > 0));
    }, copied.localId);
    expect(recovered).toBe(true);
    await editor.setOffline(false);
    await expect(second.getByRole("alert")).toBeHidden();
    await expect(second.getByText("Keep the extra kick.", { exact: true })).toBeVisible();
  } finally { await Promise.all([owner.close(), editor.close()]); }
});
