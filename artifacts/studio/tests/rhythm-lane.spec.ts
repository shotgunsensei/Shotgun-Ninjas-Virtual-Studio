import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("Beat Forge writes phase-aligned Euclidean triplets, undoes one bank and exports the restored pattern", async ({ page }) => {
  await page.setViewportSize({ width: 1480, height: 940 });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false, autosaveEnabled: false,
    }));
  });
  await page.goto("/studio?snExportTrace=1", { waitUntil: "domcontentloaded" });
  await page.getByTestId("open-export").waitFor();
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const store = getStore();
    const drums = store.state.project.tracks.find(t => t.kind === "drums")!;
    store.patchProject({
      bpm: 120, bars: 2, globalGroove: undefined,
      tracks: [{ ...drums, muted: false, solo: false, groove: undefined, noteClips: [{
        id: "test-grid", name: "Five over triplets", start: 0, length: 8, division: "1/16T",
        notes: [
          { note: "kick", time: 0, velocity: .72, duration: .25 },
          { note: "hat", time: 0, velocity: .6, duration: .15 },
          { note: "hat", time: 2, velocity: .5, duration: .15, retrigger: 2 },
          { note: "hat", time: 4, velocity: .45, duration: .15 },
        ],
      }] }],
    });
    store.set({ selectedTrackId: drums.id, selectedClipId: "test-grid" });
  });
  const grid = page.locator("[data-step-sequencer]");
  await grid.getByRole("button", { name: "Next steps" }).click();
  const trigger = grid.getByRole("button", { name: "Euclidean rhythms", exact: true });
  await trigger.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  const panel = grid.locator("[data-rhythm-lane]");
  const select = (name: string, value: string) => panel.getByRole("combobox", { name, exact: true }).selectOption(value);
  await select("Cycle", "5");
  await select("Hits", "2");
  await select("Rotate", "1");
  await select("Accents", "1");
  expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  const state = () => page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const notes = getStore().state.project.tracks[0].noteClips[0].notes;
    return notes.filter(n => n.note === "hat").map(n => Math.round(n.time * 6)).sort((a, b) => a - b);
  });
  expect(await state()).toEqual([0, 12, 24]);
  await expect(panel.getByRole("img")).toHaveAccessibleName(/steps 13 to 24.*rest, rest, hit, rest, accent/);
  await panel.getByRole("button", { name: "Replace Hat · steps 13–24" }).click();
  expect(await state()).toEqual([0, 14, 16, 19, 21, 24]);
  await page.keyboard.press("Control+z");
  expect(await state()).toEqual([0, 12, 24]);
  await page.keyboard.press("Control+Shift+z");
  expect(await state()).toEqual([0, 14, 16, 19, 21, 24]);
  await panel.getByLabel("All banks in this pattern").check();
  await panel.getByRole("button", { name: "Replace Hat · steps 1–48" }).click();
  expect(await state()).toHaveLength(19);

  const midiDownload = page.waitForEvent("download");
  await grid.getByRole("button", { name: "Pattern MIDI" }).click();
  const bytes = await readFile(await (await midiDownload).path());
  const velocities = [];
  for (let i = 0; i < bytes.length - 2; i++) {
    if (bytes[i] === 0x99 && bytes[i + 1] === 42) velocities.push(bytes[i + 2]);
  }
  expect(velocities.filter(v => v === 127)).toHaveLength(10);
  expect(velocities.filter(v => v === 83)).toHaveLength(9);

  const result = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const db = await import("/src/lib/storage/db.ts");
    const { renderProject } = await import("/src/lib/audio/export.ts");
    const project = db.parseProjectJson(await db.projectToJson(getStore().state.project, "project-compact"));
    const notes = project.tracks[0].noteClips[0].notes;
    const trace = window.__SN_EXPORT_TRACE__!;
    trace.clear();
    const wav = await renderProject(project, "wav", undefined, { tailSeconds: 0 });
    const ctx = new OfflineAudioContext(1, 1, 48000);
    const decoded = await ctx.decodeAudioData(await wav.blob.arrayBuffer());
    const pcm = decoded.getChannelData(0);
    const activeWindows = notes.filter(n => {
      const start = Math.round(n.time * 60 / project.bpm * decoded.sampleRate);
      // The closest two attacks are 83 ms apart. Inspect disjoint 50 ms windows.
      return pcm.subarray(start, start + Math.floor(.05 * decoded.sampleRate)).some(v => Math.abs(v) > .003);
    }).length;
    return {
      kicks: notes.filter(n => n.note === "kick"),
      hats: notes.filter(n => n.note === "hat").length,
      activeWindows,
      hits: trace.snapshot().counters.nativeDrumHitsScheduled,
    };
  });
  expect(result).toEqual({ kicks: [{ note: "kick", time: 0, velocity: .72, duration: .25 }], hats: 19, activeWindows: 20, hits: 20 });
});
