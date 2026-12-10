import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });

test("the final bank of a selected drum pattern can be edited, undone, and exported", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio?snExportTrace=1", { waitUntil: "domcontentloaded" });
  await page.getByTestId("open-export").waitFor();

  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const store = getStore();
    const track = store.state.project.tracks.find((candidate) => candidate.kind === "drums");
    if (!track) throw new Error("The demo must contain a drum track.");
    store.patchProject({
      bpm: 120,
      bars: 10,
      globalGroove: undefined,
      tracks: [{
        ...track,
        muted: false,
        solo: false,
        groove: undefined,
        noteClips: [
          {
            id: "intro-pattern", name: "Intro beat", start: 0, length: 4, division: "1/16",
            notes: [{ note: "kick", time: 0, duration: 0.25, velocity: 0.72 }],
          },
          {
            id: "final-pattern", name: "Final beat", start: 8, length: 32, division: "1/16",
            notes: [{ note: "hat", time: 0, duration: 0.25, velocity: 0.61 }],
          },
        ],
      }],
    });
    store.set({ selectedTrackId: track.id, selectedClipId: null });
  });

  const sequencer = page.locator("[data-step-sequencer]");
  await expect(sequencer).toHaveAttribute("data-pattern-clip-id", "intro-pattern");
  await expect(sequencer).toHaveAttribute("data-total-steps", "16");
  await page.getByTestId("note-clip").filter({ hasText: "Final beat" }).getByText("Final beat", { exact: true }).click();
  await expect(sequencer).toHaveAttribute("data-pattern-clip-id", "final-pattern");
  await expect(sequencer).toHaveAttribute("data-total-steps", "128");
  await expect(sequencer.getByRole("combobox", { name: "Pattern clip" })).toHaveValue("final-pattern");
  await expect(sequencer.locator("[data-step]")).toHaveCount(9 * 16);

  const next = sequencer.getByRole("button", { name: "Next steps" });
  for (let bank = 1; bank < 8; bank++) await next.click();
  await expect(next).toBeDisabled();
  await expect(sequencer.getByText("Steps 113–128")).toBeVisible();
  const step = sequencer.getByRole("button", { name: "Kick step 128" });
  await step.press("Shift+F10");
  await expect(step).toHaveAttribute("aria-pressed", "true");

  const editor = page.locator("[data-step-editor]");
  await editor.getByRole("button", { name: "×4" }).click();
  await expect(step.locator("[data-marker='retrigger']")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(step.locator("[data-marker='retrigger']")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(step).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Control+Shift+z");
  await page.keyboard.press("Control+Shift+z");
  await expect(step.locator("[data-marker='retrigger']")).toBeVisible();
  const midi = page.waitForEvent("download");
  await sequencer.getByRole("button", { name: "Pattern MIDI" }).click();
  expect((await midi).suggestedFilename()).toBe("Final_beat.mid");

  const rendered = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const { renderProject } = await import("/src/lib/audio/export.ts");
    const project = getStore().state.project;
    const [intro, final] = project.tracks[0].noteClips;
    const trace = window.__SN_EXPORT_TRACE__;
    if (!trace) throw new Error("The offline export trace must be enabled.");
    trace.clear();
    const result = await renderProject(project, "wav", undefined, { customStartBeat: 39.5, customEndBeat: 40 });
    const pcm = new Int16Array(await result.blob.arrayBuffer(), 44);
    return {
      introNotes: intro.notes,
      finalNotes: final.notes,
      scheduledHits: trace.snapshot().counters.nativeDrumHitsScheduled,
      audible: pcm.some((value) => Math.abs(value) > 10),
    };
  });
  expect(rendered.introNotes).toEqual([{ note: "kick", time: 0, duration: 0.25, velocity: 0.72 }]);
  expect(rendered.finalNotes).toEqual([
    { note: "hat", time: 0, duration: 0.25, velocity: 0.61 },
    { note: "kick", time: 31.75, duration: 0.25, velocity: 0.85, retrigger: 4 },
  ]);
  expect(rendered.scheduledHits).toBe(4);
  expect(rendered.audible).toBe(true);
});
