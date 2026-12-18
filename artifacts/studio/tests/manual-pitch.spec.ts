import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const evidence = process.env.STUDIO_MANUAL_EVIDENCE;
async function capture(name: string, bytes: string | Buffer) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await writeFile(join(evidence, name), bytes);
}

test.use({ viewport: { width: 1480, height: 940 }, serviceWorkers: "block" });

async function openEditor(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  const phone = page.viewportSize()!.width < 600;
  if (phone) await page.getByRole("navigation", { name: "Phone workspaces" }).waitFor();
  else await page.getByTestId("open-export").waitFor();
  await page.evaluate(async () => {
    const { getStore, makeTrack } = await import("/src/store.ts");
    const { DEFAULT_MASTER_BUS } = await import("/src/lib/audio/master-defaults.ts");
    const { pitchFixture } = await import("/tests/helpers/pitch-recording.ts");
    const { encodeWav } = await import("/src/lib/export/wav.ts");
    const data = pitchFixture(48000);
    const { blob } = await encodeWav({
      length: data.length, sampleRate: 48000, numberOfChannels: 1, getChannelData: () => data,
    }, 0, { bitDepth: 24 });
    const store = getStore();
    const track = makeTrack("vocals", "Solo line", "clean");
    const take = {
      id: "voice", name: "Three harmonics", start: 0, durationSec: 2, sourceDurationSec: 2,
      envelope: { gainDb: -1, inSec: .06, outSec: .07 },
      blobKey: store.state.project.id + ":" + track.id + ":voice", blob,
    };
    Reflect.set(window, "fixtureSource", blob);
    store.patchProject({ name: "Pitch study", bpm: 120, bars: 1, tracks: [{ ...track, audioClips: [take] }],
      masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false } });
    store.set({ selectedTrackId: track.id, selectedClipId: take.id });
  });
  const summary = page.getByRole("button", { name: /Vocal pitch.*Cleanup/i });
  if (phone) await summary.tap();
  else {
    await page.getByRole("navigation", { name: "Studio workspaces" }).getByRole("button", { name: "Vocal Lab", exact: true }).click();
    const fit = page.getByRole("button", { name: "Fit song to timeline" });
    if ((await fit.getAttribute("aria-pressed")) !== "true") await fit.click();
    await page.getByRole("separator", { name: "Track editor height" }).first().press("End");
    await summary.press("Enter");
  }
  const panel = page.getByTestId("vocal-take-tools");
  await panel.getByLabel("Vocal take mode", { exact: true }).selectOption("manual");
  const render = panel.getByRole("button", { name: "Render preview", exact: true });
  await expect(render).toBeDisabled();
  await panel.getByRole("button", { name: "Analyze pitch" }).click();
  const trace = panel.getByRole("group", { name: "Pitch trace" });
  await expect(trace).toBeVisible();
  await expect(panel.getByLabel("Edit start (s)")).toBeDisabled();
  await expect(render).toBeDisabled();
  await expect(trace).toBeInViewport({ ratio: .99 });
  await expect(panel.getByLabel("Measured note", { exact: true }).locator("option")).toHaveCount(3);
  await expect(trace.locator("path")).toHaveAttribute("d", /^M.+M.+M/);
  return { panel, trace, render, target: panel.getByLabel("Target note", { exact: true }) };
}

async function screenshot(page: Page, info: TestInfo) {
  const name = "manual-" + page.viewportSize()!.width + ".png";
  const editor = page.getByTestId("manual-pitch-editor");
  await expect(editor.getByRole("group")).toBeInViewport({ ratio: .99 });
  await expect(editor.getByLabel("Target note")).toBeInViewport({ ratio: .99 });
  const bytes = await page.screenshot({ path: info.outputPath(name), animations: "disabled" });
  await capture(name, bytes);
}

test("measured pitch edits survive undo, IndexedDB, portable restore and isolated WAV export", async ({ page, browser }, info) => {
  test.setTimeout(45000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  const { panel, trace, target, render } = await openEditor(page);
  await trace.scrollIntoViewIfNeeded();
  const chart = (await trace.boundingBox())!;
  await page.mouse.move(chart.x + chart.width * .12, chart.y + 78);
  await page.mouse.down();
  await page.mouse.move(chart.x + chart.width * .12, chart.y + 38, { steps: 4 });
  await page.mouse.up();
  expect(Number(await target.inputValue())).toBeGreaterThan(57);
  await trace.press("ArrowUp");
  await trace.press("Delete");
  await expect(render).toBeDisabled();
  await target.selectOption("60");
  const bounds = async (a: string, b: string) => {
    for (const [side, value] of [["start", a], ["end", b]]) {
      const input = panel.getByLabel("Edit " + side + " (s)");
      await input.fill(value);
      await input.press("Enter");
      await expect(input).toHaveValue(Number(value).toFixed(2));
    }
  };
  const startBox = panel.getByLabel("Edit start (s)");
  await startBox.fill("0.68");
  await startBox.press("Enter");
  await expect(panel.getByRole("alert")).toHaveText(/Use 0.00 to/);
  await bounds("0.10", "0.48");
  await trace.press("ArrowRight");
  await trace.press("ArrowDown");
  await trace.press("ArrowDown");
  await expect(target).toHaveValue("58");
  await bounds("0.80", "1.20");
  await screenshot(page, info);
  const preview = panel.getByLabel("Pitch edited take preview");
  const add = panel.getByRole("button", { name: "Add muted take track" });
  await render.click();
  await expect(preview).toBeVisible();
  await trace.press("ArrowUp");
  await expect(add).toHaveCount(0);
  await trace.press("ArrowDown");
  await render.click();
  await expect(preview).toBeVisible();
  await panel.getByRole("button", { name: "Original", exact: true }).click();
  await expect(panel.getByLabel("Original take preview")).toBeVisible();
  await panel.getByRole("button", { name: "Pitch edited", exact: true }).click();
  await add.click();
  await panel.getByRole("button", { name: "Undo added take" }).click();
  expect(await page.evaluate(async () => (await import("/src/store.ts")).getStore().state.project.tracks.length)).toBe(1);
  await page.keyboard.press("Control+Shift+z");
  const result = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const db = await import("/src/lib/storage/db.ts");
    const { renderProject } = await import("/src/lib/audio/export.ts");
    const { measurePitches } = await import("/tests/helpers/pitch-recording.ts");
    const project = getStore().state.project;
    await db.saveProject(project);
    const opened = (await db.loadProject(project.id))!;
    const restored = db.parseProjectJson(await db.projectToJson(opened, "project-compact"));
    const [dry, wet] = restored.tracks;
    const original = new Uint8Array(await Reflect.get(window, "fixtureSource").arrayBuffer());
    const saved = new Uint8Array(await dry.audioClips[0].blob!.arrayBuffer());
    const edited = wet.audioClips[0].blob!;
    const isolated = { ...restored, tracks: [{ ...dry, muted: true }, { ...wet, muted: false }] };
    const { blob } = await renderProject(isolated, "wav", undefined,
      { tailSeconds: 0, wav: { sampleRate: 48000, bitDepth: 24 } });
    const context = new OfflineAudioContext(2, 1, 48000);
    const decode = async (input: Blob) => (await context.decodeAudioData(await input.arrayBuffer())).getChannelData(0);
    const source = await decode(dry.audioClips[0].blob!);
    const take = await decode(edited);
    let changedOutside = 0;
    for (let i = 0; i < source.length; i++) {
      if (i >= 4800 && i < 23040 || i >= 38400 && i < 57600) continue;
      if (source[i] !== take[i]) changedOutside++;
    }
    return {
      originalBytesIdentical: saved.length === original.length && saved.every((b, i) => b === original[i]),
      muted: wet.muted, wetTrack: wet.name, gain: wet.audioClips[0].envelope?.gainDb,
      frames: take.length, changedOutside, bits: new DataView(await edited.arrayBuffer()).getUint16(34, true),
      originalHz: measurePitches(source, 48000), editedHz: measurePitches(take, 48000),
      exportedHz: measurePitches(await decode(blob), 48000),
    };
  });
  expect(result).toMatchObject({ originalBytesIdentical: true, muted: true, wetTrack: "Solo line · Pitch edited",
    gain: -1, frames: 96000, changedOutside: 0, bits: 32 });
  for (const pitches of [result.editedHz, result.exportedHz]) {
    for (const [i, hz] of [261.625565, 233.08188, 196].entries()) expect(Math.abs(pitches[i] - hz)).toBeLessThan(.6);
  }
  expect(errors).toEqual([]);
  if (evidence) {
    const recordings = await page.evaluate(async () => {
      const { getStore } = await import("/src/store.ts");
      return Promise.all(getStore().state.project.tracks.map(track => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(track.audioClips[0].blob!);
      })));
    });
    await capture("original.wav", Buffer.from(recordings[0], "base64"));
    await capture("edited.wav", Buffer.from(recordings[1], "base64"));
  }
  await capture("signal.json", JSON.stringify({ browser: browser.version(), ...result }, null, 2) + "\n");
});

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
  test.describe("phone " + viewport.width, () => {
    test.use({ viewport, isMobile: true, hasTouch: true });
    test("tap a measured note, edit and add the rendered take without clipping", async ({ page }, info) => {
      const { panel, trace, target, render } = await openEditor(page);
      await trace.scrollIntoViewIfNeeded();
      const box = (await trace.boundingBox())!;
      await trace.tap({ position: { x: box.width * .5, y: box.height * .5 } });
      await expect(panel.getByLabel("Measured note", { exact: true })).toHaveValue("1");
      await target.selectOption("58");
      await screenshot(page, info);
      expect(await panel.evaluate(n => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1);
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await render.tap();
      await expect(panel.getByLabel("Pitch edited take preview")).toBeVisible();
      await panel.getByRole("button", { name: "Add muted take track" }).tap();
      await expect(panel.getByRole("button", { name: "Undo added take" })).toBeVisible();
    });
  });
}
