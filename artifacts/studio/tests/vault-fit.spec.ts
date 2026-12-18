import { test, expect } from "@playwright/test";

test("recorded Vault loops preview at project tempo, add in one step and reopen offline", async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        tutorEnabled: false,
        autosaveEnabled: false,
      }),
    );
  });
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/vault/audio/")) requests.push(r.url());
  });
  await page.goto("/studio");
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    getStore().patchProject({ bpm: 96, bars: 1, tracks: [], loopEndBeat: 4 });
  });
  await page
    .getByRole("button", { name: "Browse Sound Vault catalog" })
    .click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  await vault.getByLabel("Search catalog").fill("Crossed");
  await vault.getByLabel(/Fit preview and insert/).check();
  expect(requests.length).toBe(0);
  await vault.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(
    vault.getByRole("button", { name: "Stop preview" }),
  ).toBeEnabled();
  await expect(
    vault.getByRole("button", { name: "Add to project" }),
  ).toBeEnabled();
  await vault.getByRole("button", { name: "Add to project" }).click();
  await expect(vault).toBeHidden();
  expect(requests.length).toBe(1);
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { saveProject } = await import("/src/lib/storage/db.ts");
    await saveProject(getStore().state.project);
  });
  if (process.env.STUDIO_STRETCH_WAV) {
    const data = await page.evaluate(async () => {
      const { getStore } = await import("/src/store.ts");
      const blob = getStore().state.project.tracks[1].audioClips[0].blob!;
      const reader = new FileReader();
      const encoded = new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(reader.error);
      });
      reader.readAsDataURL(blob);
      return encoded;
    });
    const fs = await import("node:fs/promises");
    await fs.writeFile(
      process.env.STUDIO_STRETCH_WAV,
      Buffer.from(data, "base64"),
    );
  }
  await context.setOffline(true);
  const result = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { projectToJson, parseProjectJson, loadProject } =
      await import("/src/lib/storage/db.ts");
    const s = getStore();
    const saved = (await loadProject(s.state.project.id))!;
    const p = parseProjectJson(await projectToJson(saved, "project-compact"));
    s.replayTrackHistory("undo");
    return {
      bars: p.bars,
      undo: s.state.project.tracks.length,
      oldBars: s.state.project.bars,
      tracks: p.tracks.map((t) => [
        t.muted,
        t.audioClips[0].durationSec,
        !!t.audioClips[0].blob,
      ]),
    };
  });
  expect(result).toEqual({
    bars: 2,
    undo: 0,
    oldBars: 1,
    tracks: [
      [true, 4, true],
      [false, 5, true],
    ],
  });
});
