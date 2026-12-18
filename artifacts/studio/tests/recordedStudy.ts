import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isWind, type Wind } from "../src/lib/creative/windNames";
import type { Fret } from "../src/lib/creative/fretNames";
import { isBow, type Bow } from "../src/lib/creative/bowNames";

export function checkStudy(
  id: Fret | Bow | Wind,
  bank: string,
  demo: string,
  count: number,
  group: string,
) {
  const bow = isBow(id);
  const wind = isWind(id);
  const family = wind ? "wind" : bow ? "bow" : "fret";
  const summary = wind
    ? "Brass & woodwinds"
    : bow
      ? "Bowed strings"
      : "Bass & guitar";
  test(
    bank +
      " installs verified takes and renders its study after offline save and portable restore",
    async ({ page, context }, info) => {
      test.setTimeout(120000);
      const out = wind
        ? process.env.STUDIO_WIND_REPORT
        : bow
          ? process.env.STUDIO_BOW_REPORT
          : process.env.STUDIO_FRET_REPORT;
      if (out) await mkdir(out, { recursive: true });
      page.setDefaultTimeout(15000);
      const paths: string[] = [];
      page.on("request", (r) => {
        if (r.url().endsWith(".flac")) paths.push(new URL(r.url()).pathname);
      });
      await page.addInitScript(() => {
        localStorage.setItem("studio.onboardingShown", "1");
        localStorage.setItem(
          "studio.settings.v1",
          JSON.stringify({
            uiMode: "expert",
            tutorEnabled: false,
            autosaveEnabled: false,
          }),
        );
        const start = AudioBufferSourceNode.prototype.start;
        Reflect.set(window, "plays", []);
        AudioBufferSourceNode.prototype.start = function (...args) {
          if (this.buffer && Math.abs(this.buffer.duration - 6) < 0.001)
            Reflect.get(window, "plays").push(
              this.buffer.getChannelData(0).reduce((s, x) => s + x * x, 0),
            );
          const watch = Reflect.get(window, "watchedNotes");
          if (
            watch &&
            this.buffer &&
            this.buffer.numberOfChannels === 1 &&
            this.buffer.duration > 0.1
          ) {
            const data = this.buffer.getChannelData(0);
            watch.push({
              loop: this.loop,
              loopStart: this.loopStart,
              loopEnd: this.loopEnd,
              rate: this.buffer.sampleRate,
              frames: this.buffer.length,
              detune: this.detune.value,
              playbackRate: this.playbackRate.value,
              pcm: Array.from(
                { length: 128 },
                (_, i) => data[Math.floor((i * data.length) / 128)],
              ),
            });
          }
          return start.apply(this, args);
        };
      });
      await page.setViewportSize({ width: 1480, height: 940 });
      await page.goto("/studio");
      const button = (name: string | RegExp) =>
        page
          .getByRole("button", { name, exact: typeof name === "string" })
          .first();
      await button("Tap to Enable Audio").click({ timeout: 30000 });
      await button("Sound Vault").click();
      await button("Browse Sound Vault catalog").click();
      await page.locator("summary").filter({ hasText: summary }).click();
      await page
        .getByLabel(
          wind
            ? "Wind instrument"
            : bow
              ? "Orchestral instrument"
              : "Recorded instrument",
          {
            exact: true,
          },
        )
        .selectOption(id);
      const sound = page.getByLabel(bank + " track sound");
      await expect(sound).toHaveValue("dry");
      expect(paths).toEqual([]);
      await button(new RegExp("Hear " + demo + " ")).click();
      await expect
        .poll(() => page.evaluate(() => Reflect.get(window, "plays").length))
        .toBe(1);
      await sound.selectOption("mix");
      await button(new RegExp("Hear " + group + " ")).click();
      await expect
        .poll(() => page.evaluate(() => Reflect.get(window, "plays").length))
        .toBe(2);
      const energies = (await page.evaluate(() =>
        Reflect.get(window, "plays"),
      )) as number[];
      expect(Math.min(...energies)).toBeGreaterThan(0);
      expect(new Set(energies).size).toBe(2);
      await button(new RegExp("Stop " + group + " ")).click();
      expect(paths).toEqual([
        "/demos/" + family + "-" + id + "-dry.flac",
        "/demos/" + family + "-" + id + "-mixed.flac",
      ]);
      if (out)
        await page
          .locator("summary")
          .filter({ hasText: summary })
          .locator("..")
          .screenshot({ path: join(out, id + "-catalog.png") });
      await expect(sound).toHaveValue("mix");
      const cold = Date.now();
      await button("Keep instrument offline").click();
      await expect(button("Verify instrument")).toBeVisible({ timeout: 45000 });
      const coldMs = Date.now() - cold;
      expect(paths.filter((p) => p.includes("/" + family + "/"))).toHaveLength(
        count,
      );
      if (id === "violin") {
        // A same-size corrupt first take must trigger a new verified request.
        const tampered = await page.evaluate(async () => {
          const cache = await caches.open("sn-instruments-bow-violin-v1");
          const [first] = await cache.keys();
          const data = new Uint8Array(
            await (await cache.match(first))!.arrayBuffer(),
          );
          data[24] ^= 1;
          await cache.put(first, new Response(data));
          return new URL(first.url).pathname;
        });
        await button("Verify instrument").click();
        await expect(button("Verify instrument")).toBeVisible({
          timeout: 45000,
        });
        const requests = paths.filter((p) => p.includes("/bow/"));
        expect(requests).toHaveLength(count + 1);
        expect(requests.at(-1)).toBe(tampered);
      }
      const warm = Date.now();
      await button("Verify instrument").click();
      await expect(button("Verify instrument")).toBeVisible({ timeout: 45000 });
      const warmMs = Date.now() - warm;
      await page.evaluate(async () => {
        await Promise.all([
          import("/src/lib/audio/export.ts"),
          import("/src/lib/storage/db.ts"),
          import("/src/components/instruments/Keyboard.tsx"),
          import("/src/components/instruments/Fretboard.tsx"),
          import("/src/lib/audio/multisamplePlayback.ts"),
        ]);
      });
      await context.setOffline(true);
      await button("Add with " + demo + " MIDI").click();
      await expect(
        page.getByRole("dialog", { name: "Sound Vault catalog" }),
      ).toBeHidden({ timeout: 45000 });
      if (bow || wind) {
        const switches = page
          .getByRole("group", { name: bank + " articulations" })
          .first();
        await expect(switches).toBeVisible();
        await switches
          .getByLabel(wind ? "Wind velocity" : "Bow velocity")
          .press("End");
        const key = (
          {
            violin: "C4",
            viola: "C3",
            cello: "C2",
            bass: "A#1",
            flute: "C5",
            horn: "F3",
            clarinet: "F4",
            trumpet: "C4",
            trombone: "F3",
          } as Record<string, string>
        )[id];
        const board = switches.locator("..");
        await page.evaluate(async () => {
          const { audio } = await import("/src/lib/audio/engine.ts");
          const { getStore } = await import("/src/store.ts");
          const track = getStore().state.project.tracks.at(-1)!;
          audio.ensureTrack(track, { reason: "custom-instrument-selected" });
          await audio.whenMappedInstrumentReady(track.id);
          Reflect.set(window, "watchedNotes", []);
        });
        if (wind) {
          const down = board.getByRole("button", { name: "Octave down" });
          const up = board.getByRole("button", { name: "Octave up" });
          const edge = {
            flute: "G4",
            clarinet: "D3",
            horn: "G2",
            trumpet: "A3",
            trombone: "F2",
          }[id];
          await down.click();
          await expect(
            board.getByRole("button", { name: edge, exact: true }),
          ).toBeVisible();
          await expect(down).toBeDisabled();
          await up.click();
        }
        const arts = wind
          ? ["Short · C♯0", "Hold · C0"]
          : ["Pizzicato · D0", "Spiccato · C♯0", "Bow · C0"];
        if (wind && id !== "clarinet")
          arts.unshift(
            id === "flute" || id === "trombone" ? "Vibrato · D0" : "Mute · D0",
          );
        if (id === "clarinet")
          await expect(switches.getByRole("button")).toHaveCount(2);
        for (const art of arts) {
          await switches.getByRole("button", { name: art }).click();
          const face = board.getByRole("button", { name: key, exact: true });
          await face.hover();
          await page.mouse.down();
          await expect(face).toHaveAttribute("data-held", "true");
          await page.mouse.up();
          await expect(face).toHaveAttribute("data-held", "false");
        }
        expect(
          await page.evaluate(() => {
            const sources = Reflect.get(window, "watchedNotes");
            Reflect.set(window, "pointers", sources);
            Reflect.deleteProperty(window, "watchedNotes");
            return sources.map((row: { loop: boolean }) => row.loop);
          }),
        ).toEqual(
          wind
            ? id === "clarinet"
              ? [false, true]
              : [true, false, true]
            : [false, false, true],
        );
        await board.screenshot({
          path: out ? join(out, id + ".png") : info.outputPath(id + ".png"),
        });
      } else {
        const board = page
          .getByRole("region", { name: bank + " fretboard" })
          .first();
        await expect(board).toBeVisible();
        await board.getByLabel("String velocity").press("End");
        const travel = board.getByLabel("First fret");
        await travel.press("End");
        await expect(
          board.getByRole("button", { name: /String 1, fret (14|15),/ }).last(),
        ).toBeVisible();
        await travel.press("Home");
        const string = board.getByRole("button", { name: /String 1, fret 0,/ });
        await string.hover();
        await page.mouse.down();
        await expect(string).toHaveAttribute("data-held", "true");
        await page.mouse.up();
        await expect(string).toHaveAttribute("data-held", "false");
        if (id === "finger") {
          await button("Short · C♯4").click();
          await button("Pluck · C4").click();
        }
        await board.screenshot({
          path: out ? join(out, id + ".png") : info.outputPath(id + ".png"),
        });
      }
      const metrics = await page.evaluate(async (id) => {
        const { getStore, resetStore } = await import("/src/store.ts");
        const { audio } = await import("/src/lib/audio/engine.ts");
        const { renderProjectToWav } = await import("/src/lib/audio/export.ts");
        const { installed, removeShogun } =
          await import("/src/lib/creative/shogun.ts");
        const { saveProject, loadProject, projectToJson, parseProjectJson } =
          await import("/src/lib/storage/db.ts");
        const { MultisamplePlayback } =
          await import("/src/lib/audio/multisamplePlayback.ts");
        const p = getStore().state.project;
        const t = p.tracks.at(-1)!;
        await saveProject({
          ...p,
          bpm: 104,
          bars: 4,
          tracks: [{ ...t, pan: 0.04 }],
          loopEnabled: false,
        });
        await removeShogun(id);
        const restored = parseProjectJson(
          await projectToJson((await loadProject(p.id))!, "project-compact"),
        );
        const track = restored.tracks[0],
          def = track.sampleInstrument!.definition!;
        // Check every velocity for every playable note, including switches
        // and both passes of two-take groups. Never double-trigger an attack.
        const bass = id === "finger" || id === "pick";
        const orchestra = (
          {
            violin: [55, 81, 60, "C4"],
            viola: [48, 77, 48, "C3"],
            cello: [36, 65, 36, "C2"],
            bass: [28, 46, 34, "A#1"],
            flute: [67, 93, 72, "C5"],
            clarinet: [50, 86, 65, "F4"],
            horn: [43, 62, 53, "F3"],
            trumpet: [57, 84, 60, "C4"],
            trombone: [41, 65, 53, "F3"],
          } as Record<string, [number, number, number, string]>
        )[id];
        const isWind = [
          "flute",
          "clarinet",
          "horn",
          "trumpet",
          "trombone",
        ].includes(id);
        const switches = id === "clarinet" ? [12, 13] : [12, 13, 14];
        for (
          let midi = orchestra ? orchestra[0] : bass ? 23 : 40;
          midi <= (orchestra ? orchestra[1] : bass ? 57 : 79);
          midi++
        ) {
          const zones = def.zones.filter(
            (z) =>
              z.lowKey <= midi && z.highKey >= midi && z.trigger !== "release",
          );
          for (const sw of orchestra
            ? switches
            : id === "finger"
              ? [60, 61]
              : [undefined]) {
            for (let velocity = 1; velocity <= 127; velocity++) {
              const matching = zones.filter(
                (z) =>
                  z.switchNote === sw &&
                  velocity >= z.lowVelocity &&
                  velocity <= z.highVelocity,
              );
              for (const take of [1, 2]) {
                if (
                  matching.filter(
                    (z) => !z.sequence || z.sequence.position === take,
                  ).length !== 1
                )
                  throw Error(
                    "Ambiguous note " + [midi, velocity, take, sw].join("/"),
                  );
              }
            }
          }
        }
        const group = restored.mixerBuses!.find(
          (b) => b.id === track.outputBusId,
        )!;
        resetStore(restored);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        audio.ensureTrack(track, { reason: "custom-instrument-selected" });
        const note = orchestra
          ? orchestra[3]
          : id === "finger" || id === "pick"
            ? "E1"
            : "E3";
        await audio.whenMappedInstrumentReady(track.id);
        const status = audio
          .getSampleInstrumentSnapshot()
          .find((item) => item.trackId === track.id);
        if (status?.status !== "ready")
          throw Error(
            "Instrument failed to load on restore " + JSON.stringify(status),
          );
        audio.startNote(track.id, note, 0.9);
        let meter = -Infinity;
        for (let i = 0; i < 60; i++) {
          await new Promise((r) => setTimeout(r, 20));
          meter = Math.max(
            meter,
            Number(audio.getTrackMeter(track.id)?.getValue() ?? -Infinity),
          );
          if (i > 14 && meter > -70) break;
        }
        audio.stop();
        const start = performance.now();
        const mixed = await renderProjectToWav(restored);
        const dry = await renderProjectToWav({
          ...restored,
          mixerBuses: [],
          tracks: [{ ...track, outputBusId: undefined }],
        });
        const bypass = await renderProjectToWav({
          ...restored,
          mixerBuses: [
            {
              ...group,
              inserts: group.inserts!.map((slot) => ({
                ...slot,
                enabled: false,
              })),
            },
          ],
        });
        const exportMs = Math.round(performance.now() - start);
        Reflect.set(window, "renders", { dry, mixed });
        const pcm = async (file: Blob) =>
          new Int16Array(await file.arrayBuffer(), 44);
        const x = await pcm(dry),
          y = await pcm(mixed),
          z = await pcm(bypass);
        const delta = (x: Int16Array, y: Int16Array) =>
          Math.sqrt(x.reduce((s, v, i) => s + (v - y[i]) ** 2, 0) / x.length);
        const peak = (a: Int16Array) =>
          a.reduce((s, v) => Math.max(s, Math.abs(v)), 0);
        const key = orchestra
          ? orchestra[2]
          : id === "finger" || id === "pick"
            ? 28
            : 52;
        const pointers = Reflect.get(window, "pointers");
        const rate = pointers?.[0].rate ?? 48000;
        const decode = new OfflineAudioContext(2, 1, rate);
        const buffers = new Map();
        for (const z of def.zones.filter((r) => r.rootNote === key)) {
          const a = def.assets.find((a) => a.id === z.sampleId)!;
          const file = restored.samples!.find((f) => f.blobKey === a.blobKey)!;
          buffers.set(
            a.id,
            await decode.decodeAudioData(await file.blob!.arrayBuffer()),
          );
        }
        async function hits(
          velocity: number,
          sw = isWind ? 13 : orchestra ? 14 : 60,
        ) {
          const ctx = new OfflineAudioContext(2, 3 * rate, rate);
          const player = new MultisamplePlayback(
            ctx,
            ctx.destination,
            def,
            buffers,
            true,
          );
          if (orchestra || id === "finger") player.noteOn(sw, 0.6, 0);
          for (const t of [0, 1, 2]) {
            const event = player.noteOn(key, velocity, t)!;
            player.noteOff(event, t + 0.42);
          }
          const b = await ctx.startRendering();
          player.stopAll();
          return b.getChannelData(0);
        }
        const rms = (a: Float32Array) =>
          Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
        const quiet = await hits(0.34),
          hard = await hits(0.88);
        const a = hard.slice(0, rate);
        let articulationMetrics;
        if (orchestra) {
          // Recreate the three pointer presses after restoring the project.
          // Verify identical sampled PCM positions, pitch, duration and looping.
          Reflect.set(window, "watchedNotes", []);
          const c = new OfflineAudioContext(2, 3 * rate, rate);
          const compare = new MultisamplePlayback(
            c,
            c.destination,
            def,
            buffers,
            true,
          );
          [...switches].reverse().forEach((sw, i) => {
            compare.noteOn(sw, 1, i);
            const e = compare.noteOn(key, 1, i)!;
            compare.noteOff(e, i + 0.35);
          });
          await c.startRendering();
          compare.stopAll();
          const replay = Reflect.get(window, "watchedNotes");
          Reflect.deleteProperty(window, "watchedNotes");
          if (JSON.stringify(replay) !== JSON.stringify(pointers))
            throw Error(
              "Restored note selection differs between live and offline schedulers",
            );
          const spic = isWind ? hard : await hits(0.88, 13);
          const alternate = !isWind
            ? hard
            : id === "clarinet"
              ? undefined
              : await hits(0.88, 14);
          const bowed = await hits(0.88, 12);
          const ctx = new OfflineAudioContext(2, 4 * rate, rate);
          const player = new MultisamplePlayback(
            ctx,
            ctx.destination,
            def,
            buffers,
            true,
          );
          player.setSustain(true, 0);
          player.keyDown(key, 0.82, 0);
          player.keyUp(key, 0.25);
          player.setSustain(false, 3.1);
          const rendered = await ctx.startRendering();
          const sustain = rendered.getChannelData(0);
          player.stopAll();
          articulationMetrics = {
            liveReplayMatches: replay.length,
            sustain: rms(sustain.slice(2.65 * rate, 3.05 * rate)),
            tail: rms(sustain.slice(3.6 * rate)),
            short: rms(spic),
            held: rms(bowed),
            alternate: alternate && rms(alternate),
            alternateVsShort:
              alternate && rms(alternate.map((v, i) => v - spic[i])),
            alternateVsHeld:
              alternate && rms(alternate.map((v, i) => v - bowed[i])),
            shortVsHeld: rms(spic.map((v, i) => v - bowed[i])),
            medium: rms(await hits(0.59)),
            allLoops: def.zones.filter((z) => z.loop).length,
            loops: def.zones.filter((z) => z.switchNote === 12 && z.loop)
              .length,
            disposed: player.snapshot().activeSources,
          };
        }
        return {
          articulationMetrics,
          name: def.name,
          zones: def.zones.length,
          count: def.assets.length,
          cache: await installed(id),
          pan: track.pan,
          study: track.noteClips[0].name,
          notes: track.noteClips[0].notes.length,
          group: group.name,
          meter,
          decoded: status.decodedPcmBytes,
          exportMs,
          mixed: peak(y),
          dry: peak(x),
          delta: delta(x, y),
          bypass: delta(x, z),
          quiet: rms(quiet),
          hard: rms(hard),
          variation: rms(a.map((v, i) => v - hard[i + rate])),
          cycle: rms(a.map((v, i) => v - hard[i + 2 * rate])),
          articulation:
            id === "finger"
              ? rms((await hits(0.88, 61)).map((v, i) => v - hard[i]))
              : undefined,
          release:
            id === "finger"
              ? rms(hard.slice(0.55 * rate, 0.73 * rate))
              : undefined,
        };
      }, id);
      if (out) {
        await writeFile(
          join(out, id + ".json"),
          JSON.stringify({ ...metrics, coldMs, warmMs }, null, 2),
        );
        for (const sound of ["dry", "mixed"]) {
          const encoded = await page.evaluate(
            async (k) =>
              new Promise<string>((resolve) => {
                const r = new FileReader();
                r.onload = () => resolve(String(r.result).split(",")[1]);
                r.readAsDataURL(Reflect.get(window, "renders")[k]);
              }),
            sound,
          );
          await writeFile(
            join(out, id + "-" + sound + ".wav"),
            Buffer.from(encoded, "base64"),
          );
        }
      }
      expect(paths.filter((p) => p.includes("/" + family + "/"))).toHaveLength(
        count + (id === "violin" ? 1 : 0),
      );
      expect(metrics).toMatchObject({
        name: bank,
        zones: count,
        count,
        cache: 0,
        pan: 0.04,
        study: demo,
        group: group + " v1",
      });
      if (bow || wind) {
        const m = metrics.articulationMetrics!;
        expect(m.liveReplayMatches).toBe(id === "clarinet" ? 2 : 3);
        expect(m.sustain).toBeGreaterThan(0.001);
        expect(m.tail).toBeLessThan(0.000001);
        expect(m.short).toBeGreaterThan(0.001);
        expect(m.held).toBeGreaterThan(0.001);
        if (id !== "clarinet") {
          expect(m.alternate).toBeGreaterThan(0.001);
          expect(m.alternateVsShort).toBeGreaterThan(0.001);
          expect(m.alternateVsHeld).toBeGreaterThan(0.001);
        }
        expect(m.shortVsHeld).toBeGreaterThan(0.001);
        expect(m.medium).toBeGreaterThan(metrics.quiet);
        expect(m.medium).toBeLessThan(metrics.hard);
        if (wind)
          expect(m.allLoops).toBe(
            { flute: 21, clarinet: 30, horn: 22, trumpet: 34, trombone: 27 }[
              id
            ],
          );
        else expect(m.loops).toBe(id === "bass" ? 14 : 18);
        expect(m.disposed).toBe(0);
      }
      expect(metrics.meter).toBeGreaterThan(-70);
      expect(metrics.dry).toBeGreaterThan(700);
      expect(metrics.mixed).toBeGreaterThan(700);
      expect(Math.max(metrics.mixed, metrics.dry)).toBeLessThan(32767);
      expect(metrics.delta).toBeGreaterThan(1);
      expect(metrics.bypass).toBeLessThan(1);
      expect(metrics.quiet).toBeGreaterThan(0);
      expect(metrics.hard).toBeGreaterThan(metrics.quiet);
      expect(metrics.cycle).toBeLessThan(0.00001);
      if (id !== "nylon") expect(metrics.variation).toBeGreaterThan(0.0001);
      if (id === "finger") {
        expect(metrics.articulation).toBeGreaterThan(0.001);
        expect(metrics.release).toBeGreaterThan(0.000001);
      }
    },
  );
}
