import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { instrumentWave } from "./helpers/instrumentWaveFixture";

declare global {
  interface Window {
    __masteringPreviewStarts?: Array<{ when: number; duration: number }>;
  }
}

test.use({ serviceWorkers: "block" });

test("the mastering workspace measures real master PCM and a reference WAV", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio");
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
  const openMastering = page.getByTestId("open-mastering");
  await expect(openMastering).toBeVisible();

  await page.evaluate(async () => {
    const [{ getStore }, { instrumentWave }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
    ]);
    const studio = getStore();
    const track = studio.state.project.tracks.find(({ kind }) => kind === "vocals");
    if (!track) throw new Error("Expected an audio track in the fixture project.");
    studio.patchProject({
      bars: 3, bpm: 120, masterVolume: 1, mixerBuses: [],
      tracks: [{
        ...track, muted: false, solo: false, volume: 1, pan: 0, automationLanes: [], fxRack: {},
        fx: { reverb: 0, delay: 0, filter: 1 }, noteClips: [],
        audioClips: [{ id: "mastering-tone", blobKey: "mastering-tone", start: 0, durationSec: 4,
          blob: instrumentWave("mix.wav", 4, [1000, 1000], 7000) }],
      }],
    });
  });

  await openMastering.click();
  const dialog = page.getByRole("dialog", { name: "Mastering" });
  await dialog.getByTestId("analyze-master").click();
  await expect(dialog.getByTestId("mastering-mix-integratedLufs")).toHaveText(/^-?\d+\.\d LUFS$/);
  await expect(dialog.getByTestId("mastering-mix-maxShortTermLufs")).toHaveText(/LUFS/);
  await expect(dialog.getByTestId("mastering-mix-truePeakDbtp")).toHaveText(/dBTP/);
  await expect(dialog.getByTestId("mastering-mix-stereoCorrelation")).toHaveText("1.00");
  await dialog.getByLabel("Profile").selectOption("cinematic");
  await expect(dialog.getByLabel("Loudness target (LUFS)")).toHaveValue("-18");
  await dialog.getByLabel("Loudness target (LUFS)").fill("-20");
  await expect(dialog.getByLabel("Profile")).toHaveValue("custom");
  await expect(dialog.getByTestId("mastering-suggestion")).toContainText("Peak headroom");

  const wav = instrumentWave("reference.wav", 4, [1000, 1000], Math.round(32768 * 10 ** (-23 / 20)));
  await dialog.getByLabel("Reference WAV").setInputFiles({ name: wav.name, mimeType: wav.type, buffer: Buffer.from(await wav.arrayBuffer()) });
  await expect(dialog.getByRole("columnheader", { name: "Reference · reference.wav" })).toBeVisible();
  await expect(dialog.getByRole("row", { name: /^Integrated / }).getByRole("cell").last()).toHaveText("-23.0 LUFS");
  await expect(dialog.getByRole("figure", { name: "Relative frequency spectrum" })).toBeVisible();

  await page.evaluate(async () => {
    const { resolveNativeAudioContext } = await import("/src/lib/audio/toneConnection.ts");
    const shared = resolveNativeAudioContext();
    const start = AudioBufferSourceNode.prototype.start;
    const starts: NonNullable<Window["__masteringPreviewStarts"]> = [];
    window.__masteringPreviewStarts = starts;
    AudioBufferSourceNode.prototype.start = function (when?: number, offset?: number, duration?: number) {
      if (this.context === shared && when !== undefined && duration !== undefined) starts.push({ when, duration });
      Reflect.apply(start, this, arguments);
    };
  });
  const mix = dialog.getByRole("button", { name: "A · Mix" });
  const comparison = dialog.getByRole("button", { name: "B · Reference" });
  await mix.click();
  await expect(mix).toHaveAttribute("aria-pressed", "true");
  await comparison.click();
  await expect(comparison).toHaveAttribute("aria-pressed", "true");
  const starts = await page.evaluate(() => window.__masteringPreviewStarts);
  expect(starts).toHaveLength(2);
  expect(starts![0]).toEqual(starts![1]);
  expect(starts![0].duration).toBeCloseTo(4);
  await page.evaluate(async () => {
    const [{ getStore }, { audio }] = await Promise.all([import("/src/store.ts"), import("/src/lib/audio/engine.ts")]);
    audio.panicStopAll();
    getStore().set((state) => ({ panicRevision: state.panicRevision + 1 }));
  });
  await expect(comparison).toHaveAttribute("aria-pressed", "false");

  await dialog.getByLabel("Loudness target (LUFS)").fill("-6");
  await dialog.getByLabel("Peak ceiling (dBTP)").fill("-18");
  await dialog.getByRole("button", { name: "Prepare targeted WAV" }).click();
  await expect(dialog.getByTestId("targeted-wav-result")).toContainText("Peak headroom limited this adjustment.");
  const downloadEvent = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download targeted WAV" }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toMatch(/master.*\.wav$/);
  const targeted = await readFile(await download.path());
  expect(targeted.subarray(0, 4).toString()).toBe("RIFF");
  expect(targeted.readUInt16LE(22)).toBe(2);
  expect(targeted.readUInt32LE(24)).toBe(44100);
  expect(targeted.readUInt16LE(34)).toBe(24);
  expect((targeted.length - 44) / (6 * 44100)).toBeCloseTo(9, 1);
  await dialog.getByLabel("Reference WAV").setInputFiles({ name: "targeted.wav", mimeType: "audio/wav", buffer: targeted });
  await expect(dialog.getByRole("columnheader", { name: "Reference · targeted.wav" })).toBeVisible();
  await expect(dialog.getByRole("row", { name: /^Estimated true peak \(8×\)/ }).getByRole("cell").last()).toHaveText("-18.0 dBTP");
  const targetedLoudness = await dialog.getByRole("row", { name: /^Integrated / }).getByRole("cell").last().textContent();
  expect(Number.parseFloat(targetedLoudness ?? "")).toBeLessThan(-10);

  await dialog.getByLabel("Current loop only").check();
  await expect(dialog.getByRole("status")).toContainText("Mix or range changed");
  await expect(dialog.getByTestId("mastering-suggestion")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Download targeted WAV" })).toHaveCount(0);
});
