import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("offline compact download restores eight edits and an independent v2 copy", async ({ page }, info) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: undefined });
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio");
  await page.getByTestId("open-export").waitFor();
  const digest = await page.evaluate(async () => {
    const [{ getStore }, { instrumentWave }, db, { assetDigest }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
      import("/src/lib/storage/db.ts"), import("/src/lib/storage/cloudProjects.ts"),
    ]);
    const store = getStore();
    store.patchProject({ bpm: 120 });
    const voice = store.state.project.tracks.find((t) => t.kind === "vocals")!;
    const blob = instrumentWave("shared.wav", 4, [330]);
    store.addAudioClip(voice.id, { id: "take", blob, start: 0, durationSec: 4 });
    for (let beat = 7; beat >= 1; beat--) {
      if (!store.splitAudioClip(voice.id, "take", beat)) throw new Error("Failed to split recording");
    }
    const original = store.state.project;
    await db.saveProject(original);
    // Vite serves test-only helpers on demand. Load them before disconnecting.
    (window as any).restoreCompact = async (text: string) => {
      const summary = db.summarizeProjectJson(text);
      const restored = db.parseProjectJson(text);
      await db.saveProject(restored);
      await db.deleteProject(original.id);
      const reloaded = (await db.loadProject(restored.id))!;
      const clips = reloaded.tracks.find((t) => t.id === voice.id)!.audioClips;
      const compatible = await db.projectToJson(reloaded, "project-with-samples");
      const prior = db.parseProjectJson(compatible);
      const priorClips = prior.tracks.find((t) => t.id === voice.id)!.audioClips;
      return {
        missing: summary.missingSampleNames,
        shared: clips.every((c) => c.blob === clips[0].blob && c.blobKey === clips[0].blobKey),
        owned: clips[0].blobKey?.startsWith(restored.id + ":"),
        offsets: clips.map((c) => c.offsetSec ?? 0),
        sourceHash: await assetDigest(clips[0].blob!),
        legacyHash: await assetDigest(priorClips[7].blob!),
        v2Bytes: new Blob([compatible]).size,
        v3Bytes: new Blob([text]).size,
      };
    };
    return assetDigest(blob);
  });
  await page.context().setOffline(true);
  await page.getByTestId("open-export").click();
  const pending = page.waitForEvent("download");
  await page.getByTestId("export-project-compact").click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.compact\.snproj\.json$/);
  const json = await readFile(await download.path(), "utf8");
  expect(JSON.parse(json).sources).toHaveLength(1);
  const result = await page.evaluate((text) => (window as any).restoreCompact(text), json);
  await info.attach("compact-roundtrip", { body: JSON.stringify(result), contentType: "application/json" });
  expect(result).toMatchObject({
    missing: [], shared: true, owned: true, sourceHash: digest, legacyHash: digest,
    offsets: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
  });
  expect(result.v3Bytes).toBeLessThan(result.v2Bytes / 6);
  // Exercise the first UI import without warming the confirmation dialog.
  await page.getByTestId("open-load-dialog").click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("load-project-backup").click()]);
  await chooser.setFiles({ name:download.suggestedFilename(), mimeType:"application/json", buffer:Buffer.from(json) });
  await expect(page.getByTestId("import-summary-confirm")).toBeVisible();
  expect(errors).toEqual([]);
});
