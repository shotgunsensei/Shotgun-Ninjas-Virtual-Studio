import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false, autosaveEnabled: false }));
  });
});

test("Sound Vault supports search, preferences, MIDI downloads and arrangement insertion", async ({ page }, info) => {
  await page.goto("/studio?disableAudio=1");
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  const browse = page.getByRole("button", { name: "Browse Sound Vault catalog" });
  await browse.click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  await vault.getByLabel("Search catalog").fill("blue light");
  await expect(vault.getByRole("img", { name: "Blue light motif preview waveform" })).toBeVisible();
  await vault.getByRole("button", { name: "Favorite", exact: true }).click();
  await vault.getByLabel("Custom tag").fill("lead-idea");
  await vault.getByRole("button", { name: "Add tag" }).click();
  await vault.getByLabel("Collection name").fill("Draft ideas");
  await vault.getByRole("button", { name: "Add to collection" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), vault.getByRole("button", { name: "Download", exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("bluelight-motif.mid");
  await vault.getByLabel("Transpose preview and insert (semitones)").fill("7");
  await vault.screenshot({ path: info.outputPath("vault-desktop.png"), animations: "disabled" });
  await vault.getByRole("button", { name: "Add to project" }).click();
  await expect(vault).toBeHidden();
  const placed = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const track = getStore().state.project.tracks.find(item => item.name === "Blue light motif");
    return { first: track?.noteClips[0]?.notes[0]?.note, undo: getStore().state.undoTrackLabel };
  });
  expect(placed).toEqual({ first: "E5", undo: "Vault: Blue light motif" });
  await page.locator('input[accept^=".mid,"]').setInputFiles(await download.path());
  await expect(page.getByText("Imported 1 track from MIDI", { exact: true })).toBeVisible();
  expect(await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    return getStore().state.project.tracks.at(-1)?.noteClips[0]?.notes[0]?.note;
  })).toBe("A4");
  await browse.click();
  await vault.getByRole("combobox", { name: "View", exact: true }).selectOption("collection:Draft ideas");
  await vault.getByLabel("Search catalog").fill("lead-idea");
  await expect(vault.getByRole("button", { name: "Remove favorite" })).toBeVisible();
});

for (const zoom of ["fit", "reset"]) {
  test(`Sound Vault drops on the compatible track at beat offset 2 with ${zoom} zoom`, async ({ page }) => {
    await page.goto("/studio?disableAudio=1");
    if (zoom === "reset") await page.getByRole("button", { name: "Reset timeline zoom" }).click();
    await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
    await page.getByText("Drag sounds to tracks", { exact: true }).click();
    const row = page.locator('[data-track-row][data-track-kind="drums"]').first();
    // The fitted width depends on the open side panels. Aim from the visible score geometry.
    const bars = await page.evaluate(async () => (await import("/src/store.ts")).getStore().state.project.bars);
    const x = await row.evaluate((element, bars) => element.getBoundingClientRect().width / (bars * 2), bars);
    if (zoom === "reset") expect(x).toBeCloseTo(64, 0);
    await page.getByText("Signal house", { exact: true }).dragTo(row, { targetPosition: { x, y: 15 } });
    await expect.poll(() => page.evaluate(async () => {
      const { getStore } = await import("/src/store.ts");
      const clip = getStore().state.project.tracks.find(item => item.kind === "drums")?.noteClips.find(item => item.name === "Signal house");
      return clip?.start;
    })).toBe(2);
  });
}

test("Sound Vault catalog fits and works at a 320px phone viewport", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/studio?disableAudio=1");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  await expect.poll(() => vault.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
  await vault.getByLabel("Search catalog").fill("SUB KICK");
  await expect(vault.getByRole("img", { name: "Sub kick preview waveform" })).toBeVisible();
  await vault.screenshot({ path: info.outputPath("vault-phone.png"), animations: "disabled" });
  await vault.getByLabel("Search catalog").fill("Summit strings");
  await expect(vault.getByRole("button", { name: "Add as MIDI" })).toBeVisible();
  await expect.poll(() => vault.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
});

test("original loops insert editable instrument clips at project tempo with reversible timeline extension", async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  const recordings: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (request.url().includes("/vault/audio/")) recordings.push(request.url()); });
  await page.goto("/studio?disableAudio=1");
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  const examples = [
    ["Summit march", "drums", 0, "tomLow", "cinematic"],
    ["Copper twang", "guitar", 2, "C#4", "guitar.clean"],
    ["Velvet voicings", "piano", 0, "F3", "keys.electric"],
    ["Quarry floor", "bass", 7, "G#1", "bass.808"],
  ] as const;
  await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    getStore().patchProject({ bars: 1, loopEndBeat: 4, bpm: 109, tracks: [] });
  });
  for (const [name, kind, transpose, note, preset] of examples) {
    await page.getByRole("button", { name: "Browse Sound Vault catalog" }).click();
    await vault.getByLabel("Search catalog").fill(name);
    if (kind !== "drums") await vault.getByLabel("Transpose preview and insert (semitones)").fill(String(transpose));
    await vault.getByRole("button", { name: "Add as MIDI", exact: true }).click();
    await expect(vault).toBeHidden();
    const score = await page.evaluate(async () => {
      const store = (await import("/src/store.ts")).getStore();
      const project = store.state.project;
      const track = project.tracks.at(-1)!;
      const clip = track.noteClips[0]!;
      const undo = store.replayTrackHistory("undo");
      const oldBars = store.state.project.bars;
      const removed = !store.state.project.tracks.some(t => t.id === track.id);
      const redo = store.replayTrackHistory("redo");
      return {
        name: track.name, kind: track.kind, preset: track.presetId ?? track.kitId, audio: track.audioClips.length,
        note: clip.notes[0]?.note, beats: clip.length, bpm: project.bpm, undo, oldBars, removed, redo,
        bars: store.state.project.bars, retained: store.state.project.tracks.at(-1)?.id === track.id,
      };
    });
    expect(score).toEqual({ name, kind, preset, audio: 0, note, beats: 8, bpm: 109, undo: true, removed: true,
      oldBars: kind === "drums" ? 1 : 2, redo: true, bars: 2, retained: true });
  }
  const recovered = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const db = await import("/src/lib/storage/db.ts");
    const project = getStore().state.project;
    await db.saveProject(project);
    const loaded = (await db.loadProject(project.id))!;
    const imported = db.parseProjectJson(await db.projectToJson(loaded, "project-compact"));
    return imported.tracks.map(t => [t.name, t.kind, t.noteClips[0]?.notes[0]?.note]);
  });
  expect(recovered).toEqual(examples.map(([name, kind, , note]) => [name, kind, note]));
  expect(recordings).toEqual([]);
  expect(errors).toEqual([]);
});

test("a Vault preview reaches the master bus and stops without touching the arrangement", async ({ page }) => {
  await page.goto("/studio");
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  await page.getByRole("button", { name: "Browse Sound Vault catalog" }).click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  await vault.getByLabel("Search catalog").fill("paper lanterns");
  const before = await page.evaluate(async () => (await import("/src/store.ts")).getStore().state.project.updatedAt);
  await vault.getByRole("button", { name: "Preview", exact: true }).click();
  await expect.poll(() => page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    return Math.max(...audio.getMasterLevels().peakDb);
  })).toBeGreaterThan(-45);
  await vault.getByRole("button", { name: "Stop preview", exact: true }).click();
  await expect.poll(() => page.evaluate(async () => {
    const { audio } = await import("/src/lib/audio/engine.ts");
    return Math.max(...audio.getMasterLevels().peakDb);
  })).toBeLessThan(-60);
  expect(await page.evaluate(async () => (await import("/src/store.ts")).getStore().state.project.updatedAt)).toBe(before);
});

test("Porch and Relay parts preview, insert and reopen together at the project tempo", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/studio");
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  const parts = ["Porch pocket", "Porch steps", "Porch glass", "Relay pulse", "Relay current", "Relay sparks"];
  for (const name of parts) {
    await page.getByRole("button", { name: "Browse Sound Vault catalog" }).click();
    await vault.getByLabel("Search catalog").fill(name);
    await expect(vault.getByRole("img", { name: `${name} preview waveform` })).toBeVisible();
    await vault.getByRole("button", { name: "Preview", exact: true }).click();
    const level = () => page.evaluate(async () => Math.max(...(await import("/src/lib/audio/engine.ts")).audio.getMasterLevels().peakDb));
    await expect.poll(level).toBeGreaterThan(-45);
    await vault.getByRole("button", { name: "Stop preview", exact: true }).click();
    await expect.poll(level).toBeLessThan(-60);
    await vault.getByRole("button", { name: "Add to project" }).click();
    await expect(vault).toBeHidden();
  }
  const reopened = await page.evaluate(async names => {
    const [{ getStore }, { saveProject, loadProject }, { VAULT_ASSETS, vaultFile }, { assetDigest }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"), import("/src/lib/creative/vault.ts"), import("/src/lib/storage/cloudProjects.ts"),
    ]);
    const project = getStore().state.project;
    await saveProject(project);
    const saved = (await loadProject(project.id))!;
    return Promise.all(names.map(async name => {
      const clip = saved.tracks.find(track => track.name === name)!.audioClips[0]!;
      const asset = VAULT_ASSETS.find(item => item.name === name)!;
      const file = vaultFile(asset, false, saved.bpm, 0);
      return { beats: clip.durationSec * saved.bpm / 60,
        matches: await assetDigest(clip.blob!) === await assetDigest(new Blob([file.bytes])) };
    }));
  }, parts);
  for (const part of reopened) {
    expect(part.beats).toBeCloseTo(8, 4);
    expect(part.matches).toBe(true);
  }
});

test("Vault WAV loops download at source tempo and insert a project-tempo audio clip that survives save", async ({ page }) => {
  await page.goto("/studio?disableAudio=1");
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  await page.getByRole("button", { name: "Browse Sound Vault catalog" }).click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  await vault.getByLabel("Search catalog").fill("neon conduit");
  await expect(vault.getByText("Synth bass · Tense · 132 BPM · F minor · CC0-1.0")).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), vault.getByRole("button", { name: "Download", exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("neon-conduit.wav");
  await vault.getByLabel("Transpose preview and insert (semitones)").fill("5");
  await vault.getByRole("button", { name: "Add to project" }).click();
  const actual = await page.evaluate(async () => {
    const [{ getStore }, { loadProject, saveProject }, { VAULT_ASSETS, vaultFile }, { assetDigest }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/storage/db.ts"), import("/src/lib/creative/vault.ts"), import("/src/lib/storage/cloudProjects.ts"),
    ]);
    const project = getStore().state.project;
    await saveProject(project);
    const saved = await loadProject(project.id);
    const clip = saved?.tracks.find(track => track.name === "Neon conduit")?.audioClips[0];
    const authored = VAULT_ASSETS.find(asset => asset.id === "neon-conduit")!;
    const expectedFile = vaultFile(authored, false, project.bpm, 5);
    return { beats: clip!.durationSec * project.bpm / 60,
      matchingBytes: await assetDigest(clip!.blob!) === await assetDigest(new Blob([expectedFile.bytes])),
      undo: getStore().state.undoTrackLabel };
  });
  expect(actual.beats).toBeCloseTo(4, 4);
  expect(actual.matchingBytes).toBe(true);
  expect(actual.undo).toBe("Vault: Neon conduit");
});
