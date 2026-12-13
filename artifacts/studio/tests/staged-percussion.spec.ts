import { join } from "node:path";
import { expect, test } from "@playwright/test";

const stage = process.env.STUDIO_TEST_PERCUSSION_STAGE;

for (const [name, count, files, first, last] of [
  ["World-48-58", 123, 119, 48, 58],
  ["World-59-71", 112, 112, 59, 71],
] as const) {
  test(`${name} imports, decodes every recording and plays each mapped key`, async ({ page }, info) => {
    test.skip(!stage, "Requires the reviewed FreePats percussion stage");
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1480, height: 940 });
    await page.addInitScript(() => {
      localStorage.setItem("studio.onboardingShown", "1");
      localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false, autosaveEnabled: false }));
    });
    await page.goto("/studio");
    await page.locator("header").waitFor();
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
    const dialog = page.getByRole("dialog", { name: "Import multisample instrument" });
    await dialog.getByLabel("Instrument file", { exact: true }).setInputFiles(join(stage!, `${name}.sfz`));
    await dialog.getByLabel("Folder containing the SFZ and WAV files", { exact: true }).setInputFiles(stage!);
    await dialog.getByRole("button", { name: "Import to track", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await expect(panel).toContainText(`${name} · ${count} sample zones`);

    const result = await page.evaluate(async ({ first, last }) => {
      const [{ getStore }, { audio }] = await Promise.all([import("/src/store.ts"), import("/src/lib/audio/engine.ts")]);
      const { selectedTrackId: id, project } = getStore().state;
      const { zones, assets } = project.tracks.find(t => t.id === id)!.sampleInstrument!.definition!;
      const decoder = new OfflineAudioContext(1, 1, 48000);
      const peaks = [];
      for (const asset of assets) {
        const sample = project.samples!.find(entry => entry.blobKey === asset.blobKey)!;
        const decoded = await decoder.decodeAudioData(await sample.blob!.arrayBuffer());
        const context = new OfflineAudioContext(1, decoded.length, decoded.sampleRate);
        const source = context.createBufferSource();
        source.buffer = decoded;
        source.connect(context.destination);
        source.start();
        const pcm = (await context.startRendering()).getChannelData(0);
        peaks.push(pcm.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0));
      }
      const readings = [];
      const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      for (let key: number = first; key <= last; key++) {
        const note = "C C# D D# E F F# G G# A A# B".split(" ")[key % 12]! + (Math.floor(key / 12) - 1);
        for (const velocity of key === 53 ? [55, 56] : [110]) {
          const matching = zones.filter(z => z.rootNote === key && z.lowVelocity <= velocity && z.highVelocity >= velocity);
          if (!matching.length || !matching.every(z => z.trigger === "one-shot" && z.lowKey === key &&
            z.highKey === key && z.sequence?.length === matching.length) ||
            new Set(matching.map(z => z.sequence!.position)).size !== matching.length) throw new Error(`Invalid cycle at ${key}`);
          audio.startNote(id, note, velocity / 127);
          await audio.whenMappedInstrumentReady(id);
          if (readings.length === 0) {
            audio.stop();
            await delay(150);
            audio.startNote(id, note, velocity / 127);
          }
          let peak = -Infinity;
          for (let frame = 0; frame < 15; frame++) {
            await delay(16);
            peak = Math.max(peak, ...[audio.getTrackMeter(id)?.getValue() ?? -Infinity].flat());
          }
          readings.push({ key, velocity, peak });
          audio.stop();
          await delay(80);
        }
      }
      return { peaks, readings };
    }, { first, last });
    await info.attach(name, { body: JSON.stringify(result), contentType: "application/json" });
    expect(result.peaks).toHaveLength(files);
    expect(result.peaks.every(peak => peak > .001 && Number.isFinite(peak))).toBe(true);
    for (const reading of result.readings) expect(reading.peak, String(reading.key)).toBeGreaterThan(-65);
  });
}
