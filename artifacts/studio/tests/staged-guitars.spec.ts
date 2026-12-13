import { join } from "node:path";
import { expect, test } from "@playwright/test";

const stage = process.env.STUDIO_TEST_GUITAR_STAGE;
const selections = [
  ["freepats-stage", "spanish-classical", "C4", 38, 1],
  ["karoryfer-stage", "growlybass", "A1", 36, 2],
  ["karoryfer-stage", "emilyguitar", "A2", 52, 2],
] as const;

for (const [folder, name, note, count, takes] of selections) {
  test(`reviewed ${name} imports, plays velocity changes and releases on key-up`, async ({ page }, info) => {
    test.skip(!stage, "Requires the reviewed guitar packs with held-note SFZ mappings");
    test.setTimeout(75_000);
    await page.setViewportSize({ width: 1500, height: 1000 });
    await page.addInitScript(() => {
      localStorage.setItem("studio.onboardingShown", "1");
      localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false, autosaveEnabled: false }));
    });
    await page.goto("/studio");
    await page.locator("header").waitFor({ state: "visible" });
    await page.evaluate(async () => {
      const { getStore, resetStore } = await import("/src/store.ts");
      const { project } = getStore().state;
      const track = project.tracks.find(item => item.kind === "piano")!;
      resetStore({ ...project, masterVolume: 1, masterBus: undefined, mixerBuses: [], tracks: [{
        ...track, muted: false, solo: false, volume: 1, pan: 0, noteClips: [], audioClips: [], automationLanes: [],
        fx: { reverb: 0, delay: 0, filter: 1 }, fxRack: {}, eq: undefined, sends: undefined,
      }] });
    });
    await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
    const panel = page.getByTestId("sample-instrument-panel");
    await panel.getByRole("button", { name: "Import SF2 or SFZ", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Import multisample instrument", exact: true });
    const path = join(stage!, folder);
    await dialog.getByLabel("Instrument file", { exact: true }).setInputFiles(join(path, `${name}.sfz`));
    await dialog.getByLabel("Folder containing the SFZ and WAV files", { exact: true }).setInputFiles(path);
    await dialog.getByRole("button", { name: "Import to track", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(panel).toContainText(`${name} · ${count} sample zones`);

    const result = await page.evaluate(async ({ note, takes }) => {
      const [{ getStore }, { audio }] = await Promise.all([import("/src/store.ts"), import("/src/lib/audio/engine.ts")]);
      const state = getStore().state;
      const id = state.selectedTrackId;
      const zones = state.project.tracks.find(track => track.id === id)!.sampleInstrument!.definition!.zones;
      const snapshot = () => audio.getSampleInstrumentSnapshot().find(track => track.trackId === id)!;
      const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const readings = [];
      audio.startNote(id, note);
      await audio.whenMappedInstrumentReady(id);
      audio.stop();
      await delay(450);
      for (const velocity of [50, 108]) {
        for (let i = 0; i < takes; i++) {
          audio.startNote(id, note, velocity / 127);
          let peak = -Infinity;
          for (let frame = 0; frame < 25; frame++) {
            await delay(16);
            const value = audio.getTrackMeter(id)?.getValue() ?? -Infinity;
            peak = Math.max(peak, ...[value].flat());
          }
          const rates = snapshot().playbackRates;
          audio.endNote(id, note);
          await delay(550);
          readings.push({ velocity, peak, rates, remaining: snapshot().activeSources });
        }
      }
      return {
        readings,
        ranges: [...new Set(zones.map(zone => `${zone.lowVelocity}:${zone.highVelocity}`))].sort(),
        positions: [...new Set(zones.map(zone => zone.sequence?.position))].sort(),
        held: zones.every(zone => zone.trigger === "attack" && zone.envelope?.release === 0.25),
      };
    }, { note, takes });
    await info.attach(`${name}-meter`, { body: JSON.stringify(result, null, 2), contentType: "application/json" });
    expect(result.held).toBe(true);
    expect(result.ranges).toEqual(takes === 1 ? ["1:127"] : ["1:75", "76:127"]);
    expect(result.positions).toEqual(takes === 1 ? [1] : [1, 2]);
    for (const sample of result.readings) {
      expect(sample.rates).toEqual([1]);
      expect(sample.remaining).toBe(0);
      expect(sample.peak).toBeGreaterThan(-70);
    }
    const levels = (velocity: number) => result.readings.filter(r => r.velocity === velocity).map(r => r.peak);
    expect(Math.min(...levels(108))).toBeGreaterThan(Math.max(...levels(50)) + 3);
  });
}
