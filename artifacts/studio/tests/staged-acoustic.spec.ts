import { join } from "node:path";
import { expect, test } from "@playwright/test";

const stage = process.env.STUDIO_TEST_ACOUSTIC_STAGE;

test("reviewed clarinet and contrabass import with playable soft and loud takes", async ({ page }, info) => {
  test.skip(!stage, "Requires the reviewed VSCO staging directory and its generated SFZ mappings");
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

  for (const [name, note, count] of [["clarinet-staccato", "D4", 24], ["contrabass-pizzicato", "C2", 12]] as const) {
    await panel.getByRole("button", { name: "Import SF2 or SFZ", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Import multisample instrument", exact: true });
    await dialog.getByLabel("Instrument file", { exact: true }).setInputFiles(join(stage!, `${name}.sfz`));
    await dialog.getByLabel("Folder containing the SFZ and WAV files", { exact: true }).setInputFiles(stage!);
    await dialog.getByRole("button", { name: "Import to track", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(panel).toContainText(`${name} · ${count} sample zones`);

    const played = await page.evaluate(async ({ note }) => {
      const [{ getStore }, { audio }] = await Promise.all([import("/src/store.ts"), import("/src/lib/audio/engine.ts")]);
      const state = getStore().state;
      const trackId = state.selectedTrackId;
      const instrument = state.project.tracks.find(track => track.id === trackId)?.sampleInstrument?.definition;
      if (!instrument) throw new Error("No sampled instrument is active.");
      const velocityRanges = [...new Set(instrument.zones.map(zone => `${zone.lowVelocity}:${zone.highVelocity}`))].sort();
      const roundRobin = [...new Set(instrument.zones.map(zone => zone.sequence?.position))].sort();
      audio.startNote(trackId, note);
      await audio.whenMappedInstrumentReady(trackId);
      audio.stop();
      const audition = async (velocity: number) => {
        audio.startNote(trackId, note, velocity);
        let rates: number[] = [];
        let peak = -Infinity;
        for (let frame = 0; frame < 35; frame++) {
          const active = audio.getSampleInstrumentSnapshot().find(track => track.trackId === trackId);
          if (active?.playbackRates.length) rates = active.playbackRates;
          await new Promise(resolve => setTimeout(resolve, 16));
          const level = audio.getTrackMeter(trackId)?.getValue() ?? -Infinity;
          peak = Math.max(peak, ...[level].flat());
        }
        audio.stop();
        return { peak, rates };
      };
      return { velocityRanges, roundRobin, soft: await audition(50 / 127), loud: await audition(108 / 127) };
    }, { note });
    expect(played.velocityRanges).toEqual(["1:70", "71:127"]);
    expect(played.roundRobin).toEqual([1, 2]);
    expect(played.soft.rates).toEqual([1]);
    expect(played.loud.rates).toEqual([1]);
    await info.attach(`${name}-meter`, { body: JSON.stringify(played, null, 2), contentType: "application/json" });
    expect(played.soft.peak).toBeGreaterThan(-65);
    expect(played.loud.peak).toBeGreaterThan(played.soft.peak + 3);
  }
});
