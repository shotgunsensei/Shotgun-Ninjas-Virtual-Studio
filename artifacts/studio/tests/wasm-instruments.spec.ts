import { expect, test, type Page } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { bank } from "../../../scripts/shogun/soundfont-fixture.mjs";
import { waveHeader } from "../src/lib/export/wav";

const root = process.env.STUDIO_WASM_FIXTURES;
const external = /^https:\/\/(?:cdn\.jsdelivr\.net|sfztools\.github\.io)\//;
async function prepare(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        tutorEnabled: false,
        restoreLastProjectOnLaunch: false,
      }),
    );
  });
  await page.goto("/studio");
  await page.locator("header").waitFor({ state: "visible", timeout: 40000 });
  await page.evaluate(async () => {
    const { getStore, resetStore } = await import("/src/store.ts");
    const { project } = getStore().state;
    const piano = project.tracks.find((t) => t.kind === "piano")!;
    resetStore({
      ...project,
      bars: 2,
      bpm: 120,
      samples: [],
      tracks: [
        {
          ...piano,
          volume: 1,
          muted: false,
          solo: false,
          noteClips: [],
          audioClips: [],
          automationLanes: [],
          fxRack: {},
          fx: { reverb: 0, delay: 0, filter: 1 },
        },
      ],
    });
  });
  await page
    .getByRole("button", { name: "Tap to Enable Audio", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Import SF2 or SFZ", exact: true })
    .click();
  return page.getByRole("dialog", { name: "Import multisample instrument" });
}

async function input(page: Page, kind: string, folder: string) {
  const dialog = await prepare(page);
  const file = dialog.getByLabel("Instrument file", { exact: true });
  if (kind === "FluidSynth") {
    await file.setInputFiles({
      name: "test.sf2",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(bank),
    });
    await expect(dialog.getByLabel("SoundFont preset")).toBeVisible();
  } else {
    await mkdir(folder, { recursive: true });
    const wave = Buffer.alloc(48000 * 2);
    for (let i = 0; i < 48000; i++)
      wave.writeInt16LE(
        Math.round(13000 * Math.sin((2 * Math.PI * 440 * i) / 48000)),
        i * 2,
      );
    await writeFile(
      join(folder, "sine.wav"),
      Buffer.concat([Buffer.from(waveHeader(48000, 1, 48000, 16)), wave]),
    );
    await file.setInputFiles({
      name: "test.sfz",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "<group> key=69 sample=sine.wav\n<region> lovel=1 hivel=64 pan=-95 cutoff=1400\n<region> lovel=65 hivel=127 pan=95\n",
      ),
    });
    await dialog.getByLabel("Folder containing the SFZ").setInputFiles(folder);
  }
  const wasm = dialog.getByRole("checkbox", { name: /Render with/ });
  await expect(wasm).not.toBeChecked();
  await wasm.check();
  if (kind === "FluidSynth") {
    await dialog.getByLabel("Last MIDI key").fill("120");
    await expect(
      dialog.getByText("Import to track", { exact: true }),
    ).toBeDisabled();
    await dialog.getByLabel("First MIDI key").fill("69");
    await dialog.getByLabel("Last MIDI key").fill("69");
    await dialog.getByLabel("Capture length").selectOption("1");
  }
  return dialog;
}

for (const kind of ["FluidSynth", "sfizz"]) {
  test(
    kind + " renders verified stereo voices and plays and exports offline",
    async ({ page }, info) => {
      test.skip(
        !root,
        "Point STUDIO_WASM_FIXTURES at the external reviewed package and sfizz directories",
      );
      test.setTimeout(120000);
      let requests = 0;
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route(external, async (route) => {
        requests++;
        const file = route.request().url().split("/").pop()!;
        const path =
          file === "js-synthesizer.min.js"
            ? "package/dist"
            : file === "libfluidsynth-2.4.6.js"
              ? "package/externals"
              : "sfizz";
        const body = await readFile(join(root!, path, file));
        await route.fulfill({
          body,
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
      const dialog = await input(page, kind, info.outputPath("sfz"));
      expect(requests).toBe(0);
      const started = Date.now();
      await dialog
        .getByRole("button", { name: "Import to track", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            !(await dialog.isVisible()) ||
            (await dialog.getByRole("alert").count()) > 0,
          { timeout: 20000 },
        )
        .toBe(true);
      expect(await dialog.getByRole("alert").allTextContents()).toEqual([]);
      const cold = Date.now() - started;
      await expect(page.getByTestId("sample-instrument-status")).toHaveText(
        "Multisample instrument ready",
        { timeout: 15000 },
      );
      expect(requests).toBe(2);
      const snapshot = await page.evaluate(async () => {
        const { getStore } = await import("/src/store.ts");
        const { audio } = await import("/src/lib/audio/engine.ts");
        const { MultisamplePlayback } =
          await import("/src/lib/audio/multisamplePlayback.ts");
        const { project } = getStore().state;
        const track = project.tracks[0],
          id = track.id;
        const def = track.sampleInstrument!.definition!;
        const pcm = [];
        for (const asset of def.assets) {
          const encoded = await project
            .samples!.find((s) => s.blobKey === asset.blobKey)!
            .blob!.arrayBuffer();
          const view = new DataView(encoded);
          const energy = [0, 0];
          let crossings = 0;
          for (let j = 44; j < encoded.byteLength; j += 6) {
            for (let c = 0; c < 2; c++)
              energy[c] += view.getInt16(j + 1 + c * 3, true) ** 2;
            const k = j + (energy[0] > energy[1] ? 1 : 4);
            if (
              j > 44 &&
              view.getInt16(k, true) > 0 &&
              view.getInt16(k - 6, true) <= 0
            )
              crossings++;
          }
          pcm.push({ bits: view.getUint16(34, true), energy, crossings });
        }
        const peaks = [];
        for (const v of [56, 112]) {
          audio.startNote(id, "A4", v / 127);
          let peak = -Infinity;
          for (let i = 0; i < 15; i++) {
            await new Promise((r) => setTimeout(r, 20));
            peak = Math.max(
              peak,
              ...[audio.getTrackMeter(id)?.getValue() ?? -Infinity].flat(),
            );
          }
          audio.endNote(id, "A4");
          audio.stop();
          peaks.push(peak);
        }
        const play = async (offset: number) => {
          const context = new OfflineAudioContext(2, 24000, 48000);
          const buffers = new Map<string, AudioBuffer>();
          for (const asset of def.assets) {
            const bytes = await project
              .samples!.find((s) => s.blobKey === asset.blobKey)!
              .blob!.arrayBuffer();
            buffers.set(asset.id, await context.decodeAudioData(bytes));
          }
          const voice = new MultisamplePlayback(
            context,
            context.destination,
            def,
            buffers,
            true,
          );
          const note = voice.noteOn(69, 112 / 127, (1280 + offset) / 48000)!;
          voice.noteOff(note, 0.1 + offset / 48000);
          const buffer = await context.startRendering();
          const data = buffer.getChannelData(1);
          return {
            onset: data.findIndex((x) => Math.abs(x) > 1e-6),
            hash: Array.from(
              new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
            ),
          };
        };
        const base = await play(0),
          shifted = await play(37),
          repeated = await play(0);
        getStore().patchTrack(id, {
          noteClips: [
            {
              id: "notes",
              start: 0,
              length: 4,
              notes: [
                { note: "A4", time: 0.2, duration: 0.5, velocity: 112 / 127 },
              ],
            },
          ],
        });
        return {
          name: def.name,
          pcm,
          peaks,
          base: base.onset,
          shifted: shifted.onset,
          exact: JSON.stringify(base) === JSON.stringify(repeated),
        };
      });
      console.log(kind, JSON.stringify({ cold, ...snapshot }));
      expect(snapshot.name).toContain(kind);
      expect(snapshot.base).toBeGreaterThanOrEqual(1280);
      expect(snapshot.shifted - snapshot.base).toBe(37);
      expect(snapshot.exact).toBeTruthy();
      expect(snapshot.pcm).toHaveLength(2);
      for (const { bits, crossings } of snapshot.pcm) {
        expect(bits).toBe(24);
        expect(Math.abs(440 - crossings)).toBeLessThan(5);
      }
      for (const peak of snapshot.peaks) expect(peak).toBeGreaterThan(-65);
      if (kind === "sfizz") {
        const [low, high] = snapshot.pcm;
        expect(low.energy[0]).toBeGreaterThan(low.energy[1] * 10);
        expect(high.energy[1]).toBeGreaterThan(high.energy[0] * 10);
      } else
        expect(snapshot.pcm[1].energy[0]).toBeGreaterThan(
          snapshot.pcm[0].energy[0],
        );
      const cached = await page.evaluate(async () => {
        const { moduleCache } =
          await import("/src/lib/audio/instrumentModules.ts");
        const cache = await caches.open(moduleCache);
        const n = (await cache.keys()).length;
        await caches.delete(moduleCache);
        const { renderProjectPcm } = await import("/src/lib/audio/export.ts");
        const { getStore } = await import("/src/store.ts");
        const { buffer, startFrame, warnings } = await renderProjectPcm(
          getStore().state.project,
          { wav: { sampleRate: 96000 } },
        );
        return {
          n,
          rate: buffer.sampleRate,
          warnings,
          signal: buffer
            .getChannelData(1)
            .slice(startFrame)
            .some((v) => Math.abs(v) > 0.001),
        };
      });
      expect(cached).toMatchObject({ n: 2, rate: 96000, signal: true });
      expect(requests).toBe(2);
      expect(errors).toEqual([]);
    },
  );
}

test("a corrupt engine download and a cancelled worker leave the source track intact", async ({
  page,
}, info) => {
  const dialog = await input(page, "sfizz", info.outputPath("broken"));
  let corrupt = true;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(external, async (route) => {
    if (!corrupt) await gate;
    const length = route.request().url().endsWith(".wasm") ? 1420940 : 60483;
    await route
      .fulfill({
        body: Buffer.alloc(length),
        headers: { "Access-Control-Allow-Origin": "*" },
      })
      .catch(() => {});
  });
  const button = dialog.getByRole("button", {
    name: "Import to track",
    exact: true,
  });
  await button.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "integrity verification failed",
  );
  corrupt = false;
  try {
    const requested = page.waitForRequest(external);
    await button.click();
    await requested;
    await dialog.getByRole("button", { name: "Cancel import" }).click();
    await expect(button).toBeEnabled();
  } finally {
    release();
  }
  await dialog.getByRole("checkbox", { name: /Render with/ }).uncheck();
  await button.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Unsupported SFZ opcode",
  );
  expect(
    await page.evaluate(async () => {
      const { getStore } = await import("/src/store.ts");
      const { project } = getStore().state;
      return [project.samples?.length, !!project.tracks[0].sampleInstrument];
    }),
  ).toEqual([0, false]);
});

for (const [name, count] of [
  ["Neon-Keys", 48],
  ["Shogun-Grand-Reference", 80],
] as const) {
  test(
    "sfizz prepares " +
      name +
      " under the existing limits and reuses verified modules",
    async ({ page }) => {
      test.skip(
        !root,
        "Requires the external modules and portable keyboard fixtures",
      );
      test.setTimeout(150000);
      let requests = 0;
      await page.route(external, async (route) => {
        requests++;
        const file = route.request().url().split("/").pop()!;
        await route.fulfill({
          body: await readFile(join(root!, "sfizz", file)),
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
      const dialog = await prepare(page);
      for (const pass of [1, 2]) {
        if (pass === 2)
          await page
            .getByRole("button", { name: "Import SF2 or SFZ", exact: true })
            .click();
        const folder = join(root!, name);
        await dialog
          .getByLabel("Instrument file", { exact: true })
          .setInputFiles(join(folder, name + ".sfz"));
        await dialog
          .getByLabel("Folder containing the SFZ")
          .setInputFiles(folder);
        await dialog.getByRole("checkbox", { name: /Render with/ }).check();
        const started = Date.now();
        await dialog
          .getByRole("button", { name: "Import to track", exact: true })
          .click();
        await expect
          .poll(
            async () =>
              !(await dialog.isVisible()) ||
              (await dialog.getByRole("alert").count()) > 0,
            { timeout: 60000 },
          )
          .toBe(true);
        expect(await dialog.getByRole("alert").allTextContents()).toEqual([]);
        await expect(page.getByTestId("sample-instrument-status")).toHaveText(
          "Multisample instrument ready",
          { timeout: 25000 },
        );
        const result = await page.evaluate(async () => {
          const { getStore } = await import("/src/store.ts");
          const { audio } = await import("/src/lib/audio/engine.ts");
          const track = getStore().state.project.tracks[0];
          const def = track.sampleInstrument!.definition!;
          audio.startNote(track.id, "A3", 0.9);
          await audio.whenMappedInstrumentReady(track.id);
          let peak = -Infinity;
          for (let i = 0; i < 30; i++) {
            await new Promise((r) => setTimeout(r, 15));
            peak = Math.max(
              peak,
              ...[
                audio.getTrackMeter(track.id)?.getValue() ?? -Infinity,
              ].flat(),
            );
          }
          audio.endNote(track.id, "A3");
          audio.stop();
          return {
            zones: def.zones.length,
            releases: def.zones.filter((z) => z.trigger === "release").length,
            bytes: def.assets.reduce((n, a) => n + a.bytes, 0),
            peak,
          };
        });
        console.log(
          name,
          JSON.stringify({
            pass,
            requests,
            ms: Date.now() - started,
            ...result,
          }),
        );
        expect(result.bytes).toBeLessThanOrEqual(48 * 1024 * 1024);
        expect(result.zones).toBe(count);
        expect(result.releases).toBe(count === 80 ? 16 : 0);
        expect(result.peak).toBeGreaterThan(-65);
        expect(requests).toBe(2);
      }
    },
  );
}
