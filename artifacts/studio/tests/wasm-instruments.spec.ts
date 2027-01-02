import { expect, test, type Page } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { bank } from "../../../scripts/shogun/soundfont-fixture.mjs";
import { waveHeader } from "../src/lib/export/wav";

const root = process.env.STUDIO_WASM_FIXTURES;
const external = /^https:\/\/(?:cdn\.jsdelivr\.net|sfztools\.github\.io)\//;
async function prepare(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.addInitScript((dense) => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        latencyMode: dense ? "dense" : "balanced",
        uiMode: "expert",
        tutorEnabled: false,
        restoreLastProjectOnLaunch: false,
      }),
    );
  }, process.env.STUDIO_MIXER_DENSE === "1");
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

async function input(page: Page, kind: string, folder: string, envelope = "") {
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
        "<group> key=69 sample=sine.wav\n<region> lovel=1 hivel=64 pan=-95 cutoff=1400\n<region> lovel=65 hivel=127 pan=95 " +
          envelope +
          "\n",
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
for (const kind of ["FluidSynth", "sfizz"]) {
  test(
    kind +
      " direct live stream matches independent offline WASM and exports through Studio",
    async ({ page }, info) => {
      test.skip(!root, "Supply the external reviewed module files");
      test.setTimeout(120000);
      const errors: string[] = [];
      const downloads: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route(external, async (route) => {
        const file = route.request().url().split("/").pop()!;
        downloads.push(file);
        const path =
          file === "js-synthesizer.min.js"
            ? "package/dist"
            : file === "libfluidsynth-2.4.6.js"
              ? "package/externals"
              : "sfizz";
        await route.fulfill({
          body: await readFile(join(root!, path, file)),
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
      if (process.env.STUDIO_KEYS_RATE === "44100") {
        await page.addInitScript(() => {
          window.AudioContext = new Proxy(window.AudioContext, {
            construct(target, [opts]) {
              return new target({ ...opts, sampleRate: 44100 });
            },
          });
        });
      }
      const dialog = await input(
        page,
        kind,
        info.outputPath("direct"),
        "ampeg_attack=0.025 ampeg_decay=0.010 ampeg_sustain=25",
      );
      const option = dialog.getByRole("checkbox", { name: /Play directly/ });
      await expect(option).not.toBeChecked();
      await option.check();
      await dialog
        .getByRole("button", { name: "Import to track", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            !(await dialog.isVisible()) ||
            !!(await dialog.getByRole("alert").count()),
          { timeout: 40000 },
        )
        .toBe(true);
      expect(await dialog.getByRole("alert").allTextContents()).toEqual([]);
      await expect(page.getByTestId("sample-instrument-status")).toHaveText(
        "Direct WASM ready",
        { timeout: 20000 },
      );
      const signal = await page.evaluate(async () => {
        const { getStore } = await import("/src/store.ts");
        const { audio } = await import("/src/lib/audio/engine.ts");
        const { renderDirect, openDirectBounce } =
          await import("/src/lib/audio/directInstrument.ts");
        const { MultisamplePlayback } =
          await import("/src/lib/audio/multisamplePlayback.ts");
        const { project } = getStore().state;
        const track = project.tracks[0],
          id = track.id,
          def = track.sampleInstrument!.definition!;
        const files = def.assets.map(
          (a) => project.samples!.find((s) => s.blobKey === a.blobKey)!.blob!,
        );
        const voice = (audio as any).voices.get(id).poly;
        const output = voice.output as GainNode;
        const ctx = output.context,
          rate = ctx.sampleRate,
          frames = 48000;
        const code = `class Capture extends AudioWorkletProcessor {
        constructor(){super(); this.start=Infinity;this.pos=0;this.data=new Float32Array(96000);
        this.port.onmessage=({data})=>this.start=data}
        process(inputs){
          if(currentFrame+inputs[1][0]?.length<=this.start||!inputs[1][0])return true;
          const clock=inputs[1][0];
          for(let i=0;i<clock.length;i++){
            if(this.pos===0 && !clock[i])continue;
            if(Math.round(clock[i]*65536)!==this.pos+1){this.port.postMessage({gap:this.pos});return false}
            this.data[2*this.pos]=inputs[0][0]?.[i]??0;
            this.data[2*this.pos+1]=inputs[0][1]?.[i]??0;
            if(++this.pos===48000){this.port.postMessage({pcm:this.data},[this.data.buffer]);return false}
          }
          return true
        }
      } registerProcessor('direct-capture',Capture)`;
        const url = URL.createObjectURL(
          new Blob([code], { type: "text/javascript" }),
        );
        await ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        const tap = new AudioWorkletNode(ctx, "direct-capture", {
          numberOfInputs: 2,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        const clock = ctx.createBuffer(1, frames, rate);
        const ids = clock.getChannelData(0);
        for (let i = 0; i < frames; i++) ids[i] = (i + 1) / 65536;
        const counter = ctx.createBufferSource();
        counter.buffer = clock;
        counter.connect(tap, 0, 1);
        output.connect(tap, 0, 0);
        tap.connect(ctx.destination);
        const captured = new Promise<Float32Array>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(Error("Incomplete direct capture")),
            6000,
          );
          tap.port.onmessage = ({ data }) => {
            clearTimeout(timeout);
            if (data.pcm) resolve(data.pcm);
            else reject(Error("Dropped sample " + data.gap));
          };
        });
        const events: any[] = [];
        const planned = new MultisamplePlayback(
          ctx,
          output,
          def,
          new Map(),
          true,
          { send: (e) => events.push(e), active: () => 0, stop: () => {} },
        );
        const before = await audio.directInstrumentStats(id);
        const at = Math.ceil(ctx.currentTime * rate) + Math.ceil(0.24 * rate);
        tap.port.postMessage(at);
        counter.start(at / rate);
        function play(mapped: typeof planned, base: number) {
          const time = (n: number) => (base + n) / rate;
          mapped.release = 0.013;
          mapped.attack = 0.002;
          mapped.noteOn(69, 0, time(701));
          for (const f of [1280, 11520 + 37]) {
            const n = mapped.noteOn(69, 112 / 127, time(f))!;
            mapped.noteOff(n, time(f + 4709));
          }
          mapped.keyDown(69, 56 / 127, time(20103));
          mapped.setSustain(true, time(21303));
          mapped.keyUp(69, time(21907));
          mapped.setPitchBend(1, time(22723));
          mapped.setModWheel(0.33, time(25113));
          mapped.setSustain(false, time(27209));
          mapped.setPitchBend(0, time(28319));
          mapped.setModWheel(0, time(28635));
          const chord = [];
          for (let i = 0; i < 6; i++)
            chord.push(
              mapped.noteOn(69, (64 + i * 10) / 127, time(30100 + i * 377))!,
            );
          for (let i = 0; i < chord.length; i++)
            mapped.noteOff(chord[i], time(37000 + i * 153));
        }
        play(voice.mapped, at);
        play(planned, 0);
        const live = await captured;
        output.disconnect(tap);
        tap.disconnect();
        counter.disconnect();
        const after = await audio.directInstrumentStats(id);
        const { pcm } = await renderDirect(def, files, rate, frames, events);
        const repeat = await renderDirect(def, files, rate, frames, events);
        const shifted = await renderDirect(
          def,
          files,
          rate,
          frames,
          events.map((e) => ({ ...e, time: e.time + 37 / rate })),
        );
        const chunks = await openDirectBounce(def, files, rate, events);
        let joined = true;
        try {
          let p = 0;
          for (const size of [1317, 3333, 21017, 22333]) {
            const window = await chunks.next(size);
            joined &&= window.pcm.every((v, i) => v === pcm[p + i]);
            p += size * 2;
          }
        } finally {
          chunks.dispose();
        }
        function onset(from: number) {
          for (let i = from; i < from + 3000; i++)
            if (Math.abs(live[i * 2 + 1]) > 1e-6) return i;
          return -1;
        }
        const metrics = [0, 1].map((c) => {
          let difference = 0,
            energy = 0,
            signal = 0,
            cross = 0,
            highA = 0,
            highB = 0;
          for (let i = c; i < pcm.length; i += 2) {
            difference += (live[i] - pcm[i]) ** 2;
            energy += pcm[i] ** 2;
            signal += live[i] ** 2;
            cross += live[i] * pcm[i];
            if (i > 1) {
              highA += (pcm[i] - pcm[i - 2]) ** 2;
              highB += (live[i] - live[i - 2]) ** 2;
            }
          }
          return {
            energy,
            relative: Math.sqrt(difference / energy),
            correlation: cross / Math.sqrt(signal * energy),
            spectral: 10 * Math.log10(highB / highA),
            level: 10 * Math.log10(signal / energy),
          };
        });
        const peak = (start: number, end: number, c: number) =>
          live
            .slice(start * 2, end * 2)
            .reduce(
              (m, x, i) => (i % 2 === c ? Math.max(m, Math.abs(x)) : m),
              0,
            );
        function pitch(start: number, end: number) {
          const edges: number[] = [];
          for (let i = start; i < end; i++) {
            const a = live[i * 2 - 1],
              b = live[i * 2 + 1];
            if (b > 0 && a <= 0) edges.push(i - 1 - a / (b - a));
          }
          return ((edges.length - 1) * rate) / (edges.at(-1)! - edges[0]);
        }
        getStore().patchTrack(id, {
          noteClips: [
            {
              id: "direct-notes",
              start: 0,
              length: 4,
              notes: [
                { note: "A4", time: 0.2, duration: 0.5, velocity: 112 / 127 },
              ],
            },
          ],
        });
        const storage = await import("/src/lib/storage/db.ts");
        const { renderProjectPcm, renderProject } =
          await import("/src/lib/audio/export.ts");
        await storage.saveProject(getStore().state.project);
        const saved = (await storage.loadProject(project.id))!;
        const restored = storage.parseProjectJson(
          await storage.projectToJson(saved),
        );
        if (
          restored.tracks[0].sampleInstrument?.definition?.direct?.engine !==
          def.direct!.engine
        )
          throw Error("Missing direct program after reload");
        const { buffer, startFrame, warnings } = await renderProjectPcm(
          restored,
          { wav: { sampleRate: 96000 } },
        );
        const { blob } = await renderProject(restored, "wav", undefined, {
          wav: { sampleRate: 48000, bitDepth: 16 },
        });
        const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
        const renderedSignal = decoded
          .getChannelData(1)
          .some((x) => Math.abs(x) > 0.0001);
        const ready = await audio.directInstrumentStats(id);
        const scheduled = getStore().state.project.tracks[0];
        const idsPlayed = audio.scheduleClip(scheduled, scheduled.noteClips[0]);
        if (!idsPlayed.length) throw Error("Missing transport schedule");
        if (!audio.play()) throw Error("Transport did not start");
        let transportPeak = -Infinity;
        for (let i = 0; i < 55; i++) {
          await new Promise((r) => setTimeout(r, 20));
          transportPeak = Math.max(
            transportPeak,
            ...[audio.getTrackMeter(id)?.getValue() ?? -Infinity].flat(),
          );
        }
        const transport = await audio.directInstrumentStats(id);
        audio.stop();
        audio.cancelScheduledForTrack(id);
        await new Promise((r) => setTimeout(r, 200));
        audio.startNote(id, "A4", 0.89);
        let livePeak = -Infinity;
        for (let i = 0; i < 15; i++) {
          await new Promise((r) => setTimeout(r, 20));
          livePeak = Math.max(
            livePeak,
            ...[audio.getTrackMeter(id)?.getValue() ?? -Infinity].flat(),
          );
        }
        const playing = {
          state: audio.getSampleInstrumentSnapshot()[0],
          snapshot: await audio.directInstrumentStats(id),
          same: voice === (audio as any).voices.get(id).poly,
        };
        audio.endNote(id, "A4");
        audio.stop();
        await new Promise((r) => setTimeout(r, 100));
        const stopped = await audio.directInstrumentStats(id);
        audio.startNote(id, "A4", 0.82);
        await new Promise((r) => setTimeout(r, 240));
        const held = await audio.directInstrumentStats(id);
        audio.panicStopAll();
        await new Promise((r) => setTimeout(r, 200));
        const panic = await audio.directInstrumentStats(id);
        const bounce = buffer.getChannelData(1).slice(startFrame);
        return {
          rate,
          before,
          after,
          playing,
          joined,
          livePeak,
          transportPeak,
          ready,
          transport,
          held: held?.active,
          panic,
          stopped: stopped?.active,
          renderedSignal,
          shifted: pcm.every(
            (v, i) => i + 74 >= pcm.length || v === shifted.pcm[i + 74],
          ),
          onsets: [onset(0), onset(10000)],
          metrics,
          repeat: pcm.every((v, i) => v === repeat.pcm[i]),
          attackRatio:
            peak(
              1280 + Math.floor(0.022 * rate),
              1280 + Math.floor(0.025 * rate),
              1,
            ) /
            peak(
              1280 + Math.floor(0.05 * rate),
              1280 + Math.floor(0.07 * rate),
              1,
            ),
          pitch: pitch(2400, 5600),
          bent: pitch(23000, 25000),
          hold: peak(24000, 26700, 0),
          quiet: peak(41000, 48000, 1),
          softRight: peak(24000, 26700, 1),
          exportRate: buffer.sampleRate,
          bounce: bounce.some((x) => Math.abs(x) > 0.0001),
          warnings,
        };
      });
      console.log(kind, "direct", JSON.stringify(signal));
      expect(errors).toEqual([]);
      expect(downloads).toHaveLength(2);
      expect(signal.onsets[0]).toBeGreaterThanOrEqual(1280);
      expect(signal.onsets[1] - signal.onsets[0]).toBe(10277);
      expect(signal.repeat).toBe(true);
      expect(signal.shifted).toBe(true);
      expect(signal.livePeak).toBeGreaterThan(-65);
      expect(signal.stopped).toBe(0);
      expect(signal.held).toBe(1);
      expect(signal.panic?.active).toBe(0);
      expect(signal.panic?.pending).toBe(0);
      expect(signal.transportPeak).toBeGreaterThan(-65);
      expect(signal.panic!.late - signal.ready!.late).toBe(0);
      expect(signal.panic!.missing - signal.ready!.missing).toBe(0);
      expect(signal.joined).toBe(true);
      expect(signal.renderedSignal).toBe(true);
      if (process.env.STUDIO_MIXER_DENSE === "1")
        expect(signal.after!.quantum).toBe(768);
      if (process.env.STUDIO_KEYS_RATE === "44100")
        expect(signal.rate).toBe(44100);
      expect(signal.after!.late - signal.before!.late).toBe(0);
      expect(signal.after!.missing - signal.before!.missing).toBe(0);
      expect(signal.after!.stolen).toBe(2);
      expect(signal.after!.active).toBe(0);
      expect(signal.hold).toBeGreaterThan(0.0001);
      if (kind === "sfizz")
        expect(signal.hold).toBeGreaterThan(signal.softRight * 3);
      if (kind === "sfizz") {
        expect(signal.attackRatio).toBeGreaterThan(3.7);
        expect(signal.attackRatio).toBeLessThan(4.1);
      }
      expect(signal.quiet).toBe(0);
      expect(Math.abs(signal.pitch - 440)).toBeLessThan(2);
      expect(Math.abs(signal.bent - 493.883)).toBeLessThan(3);
      for (const m of signal.metrics) {
        expect(m.energy).toBeGreaterThan(0);
        expect(m.relative).toBeLessThan(0.01);
        expect(m.correlation).toBeGreaterThan(0.999);
        expect(Math.abs(m.level)).toBeLessThan(0.1);
        expect(Math.abs(m.spectral)).toBeLessThan(0.2);
      }
      expect(signal.exportRate).toBe(96000);
      expect(signal.bounce).toBe(true);
    },
  );
}

for (const engine of ["FluidSynth", "sfizz"]) {
  test(
    engine +
      " direct Copper Keys uses all ten source regions through a windowed mix",
    async ({ page }) => {
      const dir = process.env.STUDIO_COPPER_KEYS;
      test.skip(
        !dir || !root,
        "Supply Copper Keys and the verified engine fixtures",
      );
      test.setTimeout(120000);
      const fluid = engine === "FluidSynth";
      await page.route(external, async (route) => {
        const file = route.request().url().split("/").pop()!;
        const path =
          file === "js-synthesizer.min.js"
            ? "package/dist"
            : file === "libfluidsynth-2.4.6.js"
              ? "package/externals"
              : "sfizz";
        await route.fulfill({
          body: await readFile(join(root!, path, file)),
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
      const dialog = await prepare(page);
      await dialog
        .getByLabel("Instrument file", { exact: true })
        .setInputFiles(
          fluid
            ? join(dir!, "Copper-Keys.sf2")
            : join(dir!, "SFZ", "Copper-Keys.sfz"),
        );
      if (!fluid)
        await dialog
          .getByLabel("Folder containing the SFZ")
          .setInputFiles(join(dir!, "SFZ"));
      else await dialog.getByLabel("SoundFont preset").waitFor();
      await dialog.getByRole("checkbox", { name: /Render with/ }).check();
      await dialog.getByRole("checkbox", { name: /Play directly/ }).check();
      await dialog
        .getByRole("button", { name: "Import to track", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            !(await dialog.isVisible()) ||
            !!(await dialog.getByRole("alert").count()),
          { timeout: 50000 },
        )
        .toBe(true);
      expect(await dialog.getByRole("alert").allTextContents()).toEqual([]);
      await expect(page.getByTestId("sample-instrument-status")).toHaveText(
        "Direct WASM ready",
        { timeout: 20000 },
      );
      const data = await page.evaluate(async () => {
        const { getStore } = await import("/src/store.ts");
        const { renderProjectPcm } = await import("/src/lib/audio/export.ts");
        const { audio } = await import("/src/lib/audio/engine.ts");
        const { project } = getStore().state;
        const track = project.tracks[0],
          id = track.id;
        const names = ["D3", "G3", "C4", "F4", "A#4"];
        const notes = names.flatMap((note, i) =>
          [0, 1].map((j) => ({
            note,
            time: 1 + 5 * i * 2 + j * 5,
            duration: 1,
            velocity: (j ? 112 : 55) / 127,
          })),
        );
        notes.push({ note: "C4", time: 23.8, duration: 1, velocity: 0.93 });
        const clip = { id: "copper", length: 56, start: 0, notes };
        audio.startNote(id, "C4", 0.9);
        let peak = -Infinity;
        for (let i = 0; i < 20; i++) {
          await new Promise((r) => setTimeout(r, 20));
          peak = Math.max(
            peak,
            ...[audio.getTrackMeter(id)?.getValue() ?? -Infinity].flat(),
          );
        }
        audio.endNote(id, "C4");
        audio.stop();
        const { buffer, startFrame } = await renderProjectPcm(
          { ...project, bars: 14, tracks: [{ ...track, noteClips: [clip] }] },
          { wav: { sampleRate: 48000 } },
        );
        const samples = buffer.getChannelData(0).slice(startFrame);
        const level = (at: number, n: number) =>
          samples
            .slice(at, at + n)
            .reduce((max, v) => Math.max(max, Math.abs(v)), 0);
        return {
          peak,
          rate: buffer.sampleRate,
          regions: notes.map((note) =>
            level(Math.round(note.time * 24000), 12000),
          ),
          join: [level(576000 - 1024, 1024), level(576000, 1024)],
        };
      });
      console.log(engine, "Copper", JSON.stringify(data));
      expect(data.rate).toBe(48000);
      expect(data.peak).toBeGreaterThan(-65);
      for (const n of [...data.regions, ...data.join])
        expect(n).toBeGreaterThan(0.0001);
    },
  );
}
