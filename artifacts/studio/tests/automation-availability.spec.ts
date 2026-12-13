import { expect, test } from "@playwright/test";

test("Advanced Studio offers live automation and retains unsupported settings from saved projects", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1480, height: 940 });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false }));
  });
  await page.goto("/studio?disableAudio=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("header")).toBeVisible({ timeout: 45_000 });

  const fixture = await page.evaluate(async () => {
    const [{ getStore, resetStore }, { parseProjectJson, projectToJson }] = await Promise.all([
      import("/src/store.ts"),
      import("/src/lib/storage/db.ts"),
    ]);
    const store = getStore();
    const [legacyTrack, editableTrack] = store.state.project.tracks;
    if (!legacyTrack || !editableTrack) throw new Error("Default tracks are missing");

    store.patchProject({ modulationSources: [], modulationRoutings: [] });
    store.patchTrack(legacyTrack.id, { automationLanes: [] });
    store.patchTrack(editableTrack.id, { automationLanes: [] });
    store.addAutomationLane(legacyTrack.id, "pitch");
    const pitchLane = store.state.project.tracks[0]?.automationLanes?.[0];
    if (!pitchLane) throw new Error("Could not prepare saved pitch lane");
    store.setAutomationBreakpoints(legacyTrack.id, pitchLane.id, [{ beat: 1, value: 0.25 }]);
    store.addAutomationLane(legacyTrack.id, "sampleStart");

    const follower = store.addModulationSource("envelopeFollower");
    const sidechain = store.addModulationSource("sidechainEnv");
    const fixedRoute = store.addModulationRouting({
      sourceId: follower,
      trackId: editableTrack.id,
      param: "volume",
      depth: 0.75,
    });
    const unsupportedRoute = store.addModulationRouting({
      sourceId: sidechain,
      trackId: legacyTrack.id,
      param: "pitch",
      depth: -0.25,
    });

    const saved = parseProjectJson(await projectToJson(store.state.project, "project-only"));
    resetStore(saved);
    const piano = saved.tracks.find((track) => track.kind === "piano");
    if (!piano) throw new Error("Tall sample inspector fixture is missing");
    store.set({ selectedTrackId: piano.id });
    return {
      editableTrackId: editableTrack.id,
      legacyTrackId: legacyTrack.id,
      lanes: saved.tracks[0]?.automationLanes,
      sources: saved.modulationSources,
      routes: saved.modulationRoutings,
      fixedRoute,
      unsupportedRoute,
    };
  });

  await expect(page.getByText("Pitch automation is unavailable in playback. Saved points are kept.")).toBeVisible();
  await expect(page.getByText("Sample Start automation is unavailable in playback. Saved points are kept.")).toBeVisible();
  const editableTrack = page.locator(`[data-track-row][data-track-id="${fixture.editableTrackId}"]`).locator("..");
  await editableTrack.getByRole("button", { name: /add automation lane/i }).click();
  await expect(editableTrack.getByRole("button", { name: "Pitch", exact: true })).toHaveCount(0);
  await expect(editableTrack.getByRole("button", { name: "Sample Start", exact: true })).toHaveCount(0);
  await editableTrack.getByRole("button", { name: "Volume", exact: true }).click();
  await editableTrack.locator('canvas[title*="add/drag point"]').click({ position: { x: 44, y: 18 } });

  const mod = page.getByRole("button", { name: "MOD", exact: true });
  await expect(page.getByTestId("sample-instrument-panel")).toBeVisible();
  await expect(mod).toBeInViewport({ ratio: 1 });
  await mod.click();
  await expect(mod).toHaveAttribute("aria-pressed", "true");
  await mod.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(mod).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(mod).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Live signal tracking is unavailable. Saved fixed-offset settings are kept.")).toHaveCount(2);
  await expect(page.getByText("Fixed offset", { exact: true })).toBeVisible();
  await expect(page.getByText("Playback unavailable", { exact: true })).toBeVisible();
  await expect(page.getByTitle("Expand settings")).toHaveCount(0);
  await expect(page.getByTitle("Add routing")).toHaveCount(0);

  await page.getByTitle("Add modulation source").click();
  await expect(page.getByRole("button", { name: /env follower|sidechain/i })).toHaveCount(0);
  await page.getByRole("button", { name: /\bLFO\b/ }).click();
  await expect(page.getByTitle("Expand settings")).toHaveCount(1);
  await page.getByTitle("Add routing").click();
  await expect(page.getByRole("combobox", { name: "Source", exact: true }).locator("option")).toHaveCount(1);
  const parameter = page.getByRole("combobox", { name: "Parameter", exact: true });
  await expect(parameter.locator('option[value="pitch"], option[value="sampleStart"]')).toHaveCount(0);
  await page.getByRole("combobox", { name: "Track", exact: true }).selectOption(fixture.editableTrackId);
  await page.getByRole("button", { name: "Add", exact: true }).last().click();

  const saved = await page.evaluate(async ({ legacyTrackId, editableTrackId, fixedRoute, unsupportedRoute }) => {
    const [{ getStore }, { parseProjectJson, projectToJson }] = await Promise.all([
      import("/src/store.ts"),
      import("/src/lib/storage/db.ts"),
    ]);
    const project = parseProjectJson(await projectToJson(getStore().state.project, "project-only"));
    const liveSource = project.modulationSources?.find((source) => source.type === "lfo");
    return {
      legacyLanes: project.tracks.find((track) => track.id === legacyTrackId)?.automationLanes,
      legacySources: project.modulationSources?.filter((source) => source.type !== "lfo"),
      legacyRoutes: project.modulationRoutings?.filter((route) => route.id === fixedRoute || route.id === unsupportedRoute),
      volumePoints: project.tracks.find((track) => track.id === editableTrackId)?.automationLanes?.find((lane) => lane.param === "volume")?.breakpoints,
      liveRoute: project.modulationRoutings?.find((route) => route.sourceId === liveSource?.id),
    };
  }, fixture);

  expect(saved.legacyLanes).toEqual(fixture.lanes);
  expect(saved.legacySources).toEqual(fixture.sources);
  expect(saved.legacyRoutes).toEqual(fixture.routes);
  expect(saved.volumePoints).toHaveLength(1);
  expect(saved.liveRoute).toMatchObject({ trackId: fixture.editableTrackId, param: "volume", depth: 0.5 });
});
