import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const stage = process.env.STUDIO_KEYBOARD_SFZ;
for (const [name, files, velocities] of [
  ["Shogun-Grand-Reference", 80, [38, 56, 87, 114]],
  ["Neon-Keys", 48, [38, 76, 114]],
] as const) {
  test(
    name + " standalone pack reproduces the project map and plays each layer",
    async ({ page }, info) => {
      test.skip(
        !stage,
        "Use scripts/keys/sfz_packs.py on the exported songs first",
      );
      test.setTimeout(90000);
      const folder = join(stage!, name);
      const manifest = JSON.parse(
        await readFile(join(folder, "manifest.json"), "utf8"),
      );
      expect(manifest.assets).toHaveLength(files);
      await page.setViewportSize({ width: 1500, height: 1000 });
      await page.addInitScript(() => {
        localStorage.setItem("studio.onboardingShown", "1");
        localStorage.setItem(
          "studio.settings.v1",
          JSON.stringify({
            uiMode: "expert",
            tutorEnabled: false,
            autosaveEnabled: false,
            restoreLastProjectOnLaunch: false,
          }),
        );
      });
      await page.goto("/studio");
      await page.locator("header").waitFor({ state: "visible" });
      await page.evaluate(async () => {
        const { getStore, resetStore } = await import("/src/store.ts");
        const { project } = getStore().state;
        const piano = project.tracks.find((t) => t.kind === "piano")!;
        resetStore({
          ...project,
          masterVolume: 1,
          masterBus: undefined,
          mixerBuses: [],
          modulationRoutings: [],
          modulationSources: [],
          samples: [],
          tracks: [
            {
              ...piano,
              volume: 1,
              pan: 0,
              noteClips: [],
              audioClips: [],
              muted: false,
              solo: false,
              automationLanes: [],
              fxRack: {},
              eq: undefined,
              sends: undefined,
              fx: { reverb: 0, delay: 0, filter: 1 },
            },
          ],
        });
      });
      const requests: string[] = [];
      page.on("request", (r) => {
        if (/\.(flac|ogg)$/.test(r.url())) requests.push(r.url());
      });
      await page
        .getByRole("button", { name: "Tap to Enable Audio", exact: true })
        .first()
        .click();
      const panel = page.getByTestId("sample-instrument-panel");
      await panel
        .getByRole("button", { name: "Import SF2 or SFZ", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Import multisample instrument",
      });
      await dialog
        .getByLabel("Instrument file", { exact: true })
        .setInputFiles(join(folder, name + ".sfz"));
      await dialog
        .getByLabel("Folder containing the SFZ and WAV files")
        .setInputFiles(folder);
      await dialog
        .getByRole("button", { name: "Import to track", exact: true })
        .click();
      await expect(dialog).toBeHidden({ timeout: 15000 });
      await expect(panel).toContainText(name + " · " + files + " sample zones");
      const result = await page.evaluate(async (velocities) => {
        const { getStore } = await import("/src/store.ts");
        const { audio } = await import("/src/lib/audio/engine.ts");
        const state = getStore().state;
        const track = state.project.tracks[0];
        const id = track.id;
        const def = track.sampleInstrument!.definition!;
        const hashes = [];
        for (const asset of def.assets) {
          const blob = state.project.samples!.find(
            (s) => s.blobKey === asset.blobKey,
          )!.blob!;
          const digest = new Uint8Array(
            await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
          );
          hashes.push(
            Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join(""),
          );
        }
        const wait = (ms: number) =>
          new Promise((resolve) => setTimeout(resolve, ms));
        audio.startNote(id, "A3");
        await audio.whenMappedInstrumentReady(id);
        audio.stop();
        await wait(450);
        const readings = [];
        for (const velocity of velocities) {
          audio.startNote(id, "A3", velocity / 127);
          let peak = -Infinity;
          for (let i = 0; i < 20; ++i) {
            await wait(20);
            peak = Math.max(
              peak,
              ...[audio.getTrackMeter(id)?.getValue() ?? -Infinity].flat(),
            );
          }
          audio.endNote(id, "A3");
          await wait(900);
          readings.push({
            velocity,
            peak,
            remaining: audio.getSampleInstrumentSnapshot()[0].activeSources,
          });
        }
        audio.stop();
        return { zones: def.zones, hashes, readings };
      }, velocities);
      expect(result.zones).toEqual(
        manifest.assets.map((a: { zone: unknown }) => a.zone),
      );
      expect(result.hashes).toEqual(
        manifest.assets.map((a: { sha256: string }) => a.sha256),
      );
      expect(requests).toEqual([]);
      await info.attach("layers", {
        body: JSON.stringify(result.readings),
        contentType: "application/json",
      });
      console.log(
        "SFZ layers",
        JSON.stringify({ name, files, readings: result.readings }),
      );
      for (const reading of result.readings) {
        expect(reading.peak).toBeGreaterThan(-65);
        expect(reading.remaining).toBe(0);
      }
    },
  );
}
