import { test, expect } from "@playwright/test";

test("local form builds allowed plans across every style, reviews offline and undoes all tracks together", async ({
  page,
}, info) => {
  test.setTimeout(90000);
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
  await page.goto("/studio");
  await page.getByTestId("project-name-input").waitFor();
  const stats = await page.evaluate(async () => {
    const { getStore, makeId, makeTrack } = await import("/src/store.ts");
    const { arrangement } = await import("/src/lib/producer/arrangement.ts");
    const { scores } = await import("/src/lib/creative/genreScores.ts");
    const { planChanges } = await import("/src/lib/producer/commands.ts");
    const { findPreset } = await import("/src/lib/audio/sounds/presets.ts");
    const s = getStore();
    s.patchProject({
      tracks: [],
      bpm: 120,
      bars: 1,
      loopEndBeat: 4,
      sections: [{ id: "existing", bar: 0, label: "Keep me" }],
    });
    const p = s.state.project;
    const host = {
      id: makeId,
      create: makeTrack,
      supports: (kind, id) =>
        findPreset(id)?.compatibleWith.includes(kind) ?? false,
    };
    let max = 0,
      plans = 0;
    for (let genre = 0; genre < scores.length; genre++)
      for (const bars of [8, 16, 24, 32]) {
        const settings = {
          genre,
          bars,
          bpm: 96,
          key: "D#-",
          include: [true, true, true, true],
          mood: "Driving",
          complexity: "Detailed",
          harmony: "Genre",
        } as const;
        const { commands, retained } = arrangement(
          { ...settings, include: [...settings.include] },
          p,
          0,
        );
        if (
          JSON.stringify(commands) !==
          JSON.stringify(
            arrangement({ ...settings, include: [...settings.include] }, p, 0)
              .commands,
          )
        )
          throw Error("Unstable plan");
        const { project: q } = planChanges(
          p,
          commands,
          { mode: "preview", projectId: p.id, editableIds: new Set() },
          host,
        );
        if (
          q.tracks.length !== 4 ||
          q.bars !== bars ||
          q.sections?.length !== 8 ||
          retained !== 1 ||
          q.sections[0].label !== "Keep me"
        )
          throw Error(scores[genre][0] + " · " + bars);
        max = Math.max(
          max,
          q.tracks.flatMap((t) => t.noteClips.flatMap((c) => c.notes)).length,
        );
        plans++;
      }
    return { plans, max };
  });
  console.log("Local song plans", stats);
  expect(stats.plans).toBe(100);
  await page
    .getByRole("navigation", { name: "Studio workspaces" })
    .getByRole("button", { name: "Ninja Producer", exact: true })
    .click();
  const panel = page.getByTestId("ninja-producer");
  await panel.getByText("Arrange a song · local").click();
  await panel.getByLabel("Song genre").selectOption({ label: "Jazz" });
  await panel.getByLabel("Song key").selectOption({ label: "G minor" });
  await panel.getByLabel("Song tempo").fill("99");
  await panel.getByLabel("Song length").selectOption("24");
  await panel.getByLabel("Harmony instrument").selectOption("guitar.clean");
  await panel.getByLabel("Mood").selectOption("Gentle");
  await panel.getByLabel("Complexity").selectOption("Sparse");
  await expect(panel.getByRole("listitem")).toHaveCount(8);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 1480, height: 940 });
  const align = () =>
    panel
      .locator(".np-song")
      .evaluate((el) => el.scrollIntoView({ block: "start" }));
  await align();
  await panel.screenshot({ path: info.outputPath("form.png") });
  await page.setViewportSize({ width: 320, height: 568 });
  await panel
    .getByRole("button", { name: "Review arrangement" })
    .scrollIntoViewIfNeeded({ timeout: 7000 });
  expect(
    await panel
      .locator(".np-scroll")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThan(2);
  await panel.screenshot({ path: info.outputPath("form-phone.png") });
  await page.setViewportSize(size);
  await page.context().setOffline(true);
  await panel.getByRole("button", { name: "Review arrangement" }).click();
  const review = panel.getByTestId("producer-review");
  await expect(review).toContainText("Jazz · G minor");
  const accept = panel.getByRole("button", { name: "Accept changes" });
  await expect(accept).toBeDisabled();
  await review.getByRole("checkbox").check();
  await accept.click();
  const state = () =>
    page.evaluate(async () => {
      const p = (await import("/src/store.ts")).getStore().state.project;
      return [
        p.tracks.length,
        p.bpm,
        p.bars,
        p.sections?.length,
        p.sections?.[0].label,
      ];
    });
  expect(await state()).toEqual([4, 99, 24, 8, "Keep me"]);
  await panel.getByRole("button", { name: "Revert last change" }).click();
  expect(await state()).toEqual([0, 120, 1, 1, "Keep me"]);
});
