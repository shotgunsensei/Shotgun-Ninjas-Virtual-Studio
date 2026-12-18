import { test, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { checkStudy } from "./recordedStudy";

for (const [id, bank, demo, count, group] of [
  ["violin", "Solstice", "Ascending Glass", 90, "Silk"],
  ["viola", "Amber Row", "Paper Garden", 90, "Meadow"],
  ["cello", "Ember Row", "Tide Marks", 72, "Cinder"],
  ["bass", "Bedrock", "Quarry Walk", 55, "Foundation"],
] as const)
  checkStudy(id, bank, demo, count, group);
test.describe("compact orchestra", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });
  test("the smallest touch layout can select, insert and play bowed recordings", async ({
    page,
  }) => {
    test.setTimeout(90000);
    const out = process.env.STUDIO_BOW_REPORT;
    if (out) await mkdir(out, { recursive: true });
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
    const button = (name: string | RegExp) =>
      page
        .getByRole("button", { name, exact: typeof name === "string" })
        .first();
    await page.goto("/studio");
    await button("Tap to Enable Audio").tap();
    await button("Menu").tap();
    await button("Sound Vault").tap();
    const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
    await vault.locator("summary").filter({ hasText: "Bowed strings" }).tap();
    await vault
      .getByLabel("Orchestral instrument", { exact: true })
      .selectOption("cello");
    await button("Add Ember Row").scrollIntoViewIfNeeded();
    await expect
      .poll(() => vault.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBe(0);
    if (out) await page.screenshot({ path: join(out, "small-catalog.png") });
    await button("Add Ember Row").tap();
    await expect(vault).toBeHidden({ timeout: 40000 });
    const board = page
      .getByRole("group", { name: "Ember Row articulations" })
      .first()
      .locator("..");
    await expect(board).toBeVisible();
    await board.getByRole("button", { name: "Spiccato · C♯0" }).tap();
    const note = board.getByRole("button", { name: "E2", exact: true });
    await note.tap();
    await expect(note).toHaveAttribute("data-held", "false");
    await board.getByRole("button", { name: "Bow · C0" }).tap();
    await board.getByLabel("Bow velocity").scrollIntoViewIfNeeded();
    await expect
      .poll(() => board.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBe(0);
    await expect(
      page
        .getByText("Added Ember Row. Undo removes the track.", { exact: true })
        .first(),
    ).toBeHidden();
    await expect(note).toBeInViewport({ ratio: 0.98 });
    if (out) await page.screenshot({ path: join(out, "small-board.png") });
  });
});

test("orchestral studies export and reimport their MIDI and key switches", async ({
  page,
}) => {
  await page.goto("/studio");
  const performances = await page.evaluate(async () => {
    const { bowIds } = await import("/src/lib/creative/bowNames.ts");
    const { bowStudy } = await import("/src/lib/creative/bowStudy.ts");
    const { encodeMelodicClipMidi, noteNameToMidi } =
      await import("/src/lib/export/midi.ts");
    const { parseMidiFile } = await import("/src/lib/import/midi.ts");
    return bowIds.map((id) => {
      const study = bowStudy(id);
      const data = encodeMelodicClipMidi(104, study.name!, study);
      const read = parseMidiFile(data.slice().buffer);
      const events = read.tracks[0].notes.sort(
        (a, b) => a.startBeat - b.startBeat,
      );
      const exact =
        events.length === study.notes.length &&
        events.every((n, i) => {
          const source = study.notes[i];
          return (
            Math.abs(n.startBeat - source.time) <= 1 / 480 &&
            Math.abs(n.velocity - source.velocity) <= 1 / 127 &&
            noteNameToMidi(n.note) === noteNameToMidi(source.note)
          );
        });
      return {
        id,
        exact,
        bpm: read.bpm,
        switches: events
          .map((n) => noteNameToMidi(n.note))
          .filter((k) => k <= 14),
        data: Array.from(data),
      };
    });
  });
  const out = process.env.STUDIO_BOW_REPORT;
  if (out) await mkdir(out, { recursive: true });
  for (const item of performances) {
    expect(item.exact, item.id).toBe(true);
    expect(item.bpm).toBeCloseTo(104, 1);
    expect(item.switches).toEqual([12, 13, 14, 12]);
    const midi = Buffer.from(item.data);
    if (out) await writeFile(join(out, item.id + ".mid"), midi);
    const archived = await readFile(
      new URL(
        "../../../docs/evidence/bow/" + item.id + ".mid",
        import.meta.url,
      ),
    );
    expect(midi).toEqual(archived);
  }
});
