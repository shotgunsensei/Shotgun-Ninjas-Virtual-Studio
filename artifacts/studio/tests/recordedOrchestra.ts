import { test, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export function checkOrchestralControls(family: "bow" | "wind") {
  const wind = family === "wind";
  const name = wind ? "Copper Slide" : "Ember Row";
  const out = wind
    ? process.env.STUDIO_WIND_REPORT
    : process.env.STUDIO_BOW_REPORT;
  test.describe("compact " + family, () => {
    test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });
    test(
      "the smallest touch layout can select, insert and play " +
        family +
        " recordings",
      async ({ page }) => {
        test.setTimeout(90000);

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
        await vault
          .locator("summary")
          .filter({ hasText: wind ? "Brass & woodwinds" : "Bowed strings" })
          .tap();
        await vault
          .getByLabel(wind ? "Wind instrument" : "Orchestral instrument", {
            exact: true,
          })
          .selectOption(wind ? "trombone" : "cello");
        await button("Add " + name).scrollIntoViewIfNeeded();
        await expect
          .poll(() => vault.evaluate((el) => el.scrollWidth - el.clientWidth))
          .toBe(0);
        if (out)
          await page.screenshot({ path: join(out, "small-catalog.png") });
        await button("Add " + name).tap();
        await expect(vault).toBeHidden({ timeout: 40000 });
        const board = page
          .getByRole("group", { name: name + " articulations" })
          .first()
          .locator("..");
        await expect(board).toBeVisible();
        await board
          .getByRole("button", {
            name: wind ? "Short · C♯0" : "Spiccato · C♯0",
          })
          .tap();
        const note = board.getByRole("button", {
          name: wind ? "F3" : "E2",
          exact: true,
        });
        await note.tap();
        await expect(note).toHaveAttribute("data-held", "false");
        await board
          .getByRole("button", { name: wind ? "Hold · C0" : "Bow · C0" })
          .tap();
        await board
          .getByLabel(wind ? "Wind velocity" : "Bow velocity")
          .scrollIntoViewIfNeeded();
        await expect
          .poll(() => board.evaluate((el) => el.scrollWidth - el.clientWidth))
          .toBe(0);
        await expect(
          page
            .getByText("Added " + name + ". Undo removes the track.", {
              exact: true,
            })
            .first(),
        ).toBeHidden();
        await expect(note).toBeInViewport({ ratio: 0.98 });
        if (out) await page.screenshot({ path: join(out, "small-board.png") });
      },
    );
  });

  test(
    family + " studies export and reimport their MIDI and key switches",
    async ({ page }) => {
      await page.goto("/studio");
      const performances = await page.evaluate(async (wind) => {
        const { windIds } = await import("/src/lib/creative/windNames.ts");
        const { windStudy } = await import("/src/lib/creative/windStudy.ts");
        const { bowIds } = await import("/src/lib/creative/bowNames.ts");
        const { bowStudy } = await import("/src/lib/creative/bowStudy.ts");
        const { encodeMelodicClipMidi, noteNameToMidi } =
          await import("/src/lib/export/midi.ts");
        const { parseMidiFile } = await import("/src/lib/import/midi.ts");
        return (
          wind
            ? windIds.map((id) => ({ id, study: windStudy(id) }))
            : bowIds.map((id) => ({ id, study: bowStudy(id) }))
        ).map(({ id, study }) => {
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
      }, wind);
      if (out) await mkdir(out, { recursive: true });
      for (const item of performances) {
        expect(item.exact, item.id).toBe(true);
        expect(item.bpm).toBeCloseTo(104, 1);
        expect(item.switches).toEqual(
          item.id === "clarinet" ? [12, 13, 12] : [12, 13, 14, 12],
        );
        const midi = Buffer.from(item.data);
        if (out) await writeFile(join(out, item.id + ".mid"), midi);
        const archived = await readFile(
          new URL(
            "../../../docs/evidence/" + family + "/" + item.id + ".mid",
            import.meta.url,
          ),
        );
        expect(midi).toEqual(archived);
      }
    },
  );
}
