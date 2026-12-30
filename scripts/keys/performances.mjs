// Original studies through the existing Studio importer, scheduler and WAV export.
// Run in isolation, without a local development server or other audio load.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compareKeyboard } from "./parity.mjs";

const target = resolve(process.argv[2]);
mkdirSync(target, { recursive: true });
const studio = resolve(import.meta.dirname, "../../artifacts/studio");
const require = createRequire(join(studio, "package.json"));
const { createServer } = await import(pathToFileURL(require.resolve("vite")));
const { chromium } = require("@playwright/test");
process.env.BASE_PATH = "/";
process.env.REPL_ID = "";
process.chdir(studio);
const server = await createServer({
  root: studio,
  configFile: join(studio, "vite.config.ts"),
  server: { port: 5738, host: "127.0.0.1", strictPort: true },
  logLevel: "error",
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });
  const page = await browser.newPage({ serviceWorkers: "block" });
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
  await page.goto("http://127.0.0.1:5738/studio");
  await page
    .getByRole("button", { name: "Tap to Enable Audio", exact: true })
    .first()
    .click();
  if (process.argv[3] === "--parity") {
    await page.evaluate(async () => {
      const { addRecordedBank } = await import("/src/lib/creative/shogun.ts");
      const { getStore } = await import("/src/store.ts");
      await addRecordedBank(
        "Reference",
        "playable",
        new AbortController().signal,
        () => {},
      );
      window.parts = { Reference: getStore().state.project.tracks.at(-1) };
    });
    const parity = await page.evaluate(compareKeyboard);
    writeFileSync(
      join(target, "parity.json"),
      JSON.stringify(parity, null, 2) + "\n",
    );
    for (const ch of parity.channels) {
      assert.ok(ch.onset[0] >= 0 && Math.abs(ch.onset[0] - ch.onset[1]) <= 1);
      assert.ok(
        ch.correlation > 0.999 &&
          ch.relativeRms < 0.01 &&
          Math.abs(ch.energyDb) < 0.1,
      );
      assert.ok(Math.abs(ch.firstDifferenceEnergyDb) < 0.2);
    }
    for (const ch of parity.singleRepeat) {
      assert.ok(ch.onset[0] >= 0);
      assert.equal(ch.worst, 0);
    }
    // Native graph summing can change the low bits of overlapping float sources.
    for (const ch of parity.repeat) assert.ok(ch.worst <= 1.2e-7);
  } else {
    const results = {};
    // New original ensemble score, independent of the individual MIDI studies.
    // Both keyboards use the same notes for the soft-to-hard and decay A/B.
    for (const name of [
      "Studio",
      "Reference",
      "neon",
      "Forge",
      "finger",
      "nylon",
      "violin",
      "ensemble",
      "strings",
    ]) {
      const { data, ...metrics } = await page.evaluate(async (name) => {
        const { addRecordedBank } = await import("/src/lib/creative/shogun.ts");
        const { getStore } = await import("/src/store.ts");
        const { renderProject } = await import("/src/lib/audio/export.ts");
        const store = getStore();
        const start = performance.now();
        const needed =
          name === "strings"
            ? ["viola", "cello", "bass"]
            : name === "ensemble"
              ? []
              : [name];
        for (const profile of needed) {
          await addRecordedBank(
            profile,
            "study",
            new AbortController().signal,
            () => {},
          );
          window.parts ??= {};
          window.parts[profile] = store.state.project.tracks.at(-1);
        }
        const prepareMs = performance.now() - start;
        const project = store.state.project;
        const parts = window.parts;
        let tracks = [parts[name]],
          bpm = 98;
        const events = (track, notes, volume, pan) => ({
          ...track,
          volume,
          pan,
          noteClips: [{ ...track.noteClips[0], notes }],
        });
        const note = (note, time, duration, velocity) => ({
          note,
          time,
          duration,
          velocity,
        });
        if (name === "Studio" || name === "Reference") {
          bpm = 84;
          const velocities = [0.32, 0.47, 0.69, 0.91];
          const notes = velocities.flatMap((v, i) => [
            note("A3", i * 2, 0.8, v),
            note(["C4", "D4", "E4", "G4"][i], i * 2 + 1, 0.8, v + 0.03),
          ]);
          notes.push(
            note("D3", 8, 5.6, 0.76),
            note("A3", 8.05, 5.5, 0.74),
            note("F4", 8.1, 5.4, 0.81),
            note("E4", 14, 0.4, 0.49),
            note("D4", 14.75, 0.95, 0.68),
          );
          tracks = [events(parts[name], notes, 0.8, 0)];
        }
        if (name === "strings") {
          bpm = 72;
          tracks = [
            events(
              parts.violin,
              [
                note("B4", 0, 7.78, 0.61),
                note("C5", 8, 3.85, 0.77),
                note("A4", 12, 3.58, 0.56),
              ],
              0.51,
              -0.35,
            ),
            events(
              parts.viola,
              [
                note("G4", 0.04, 3.86, 0.52),
                note("F#4", 4, 3.93, 0.59),
                note("E4", 8, 7.62, 0.71),
              ],
              0.47,
              -0.1,
            ),
            events(
              parts.cello,
              [
                note("D3", 0.09, 3.84, 0.55),
                note("B2", 4, 3.87, 0.58),
                note("G3", 8, 3.83, 0.82),
                note("C3", 12, 3.7, 0.63),
              ],
              0.52,
              0.29,
            ),
            events(
              parts.bass,
              [
                note("E1", 0, 7.84, 0.57),
                note("C2", 8, 3.96, 0.65),
                note("A1", 12, 3.55, 0.56),
              ],
              0.45,
              0.08,
            ),
          ];
        }
        if (name === "ensemble") {
          bpm = 106;
          const chords = [
            "D3 F3 A3 C4 E4",
            "G2 D3 A3 Bb3 F4",
            "Bb2 F3 A3 D4 G4",
            "A2 E3 G3 C#4 E4",
          ];
          const bars = (fn) =>
            chords.flatMap((c, i) => fn(c.split(" "), i * 4, i));
          tracks = [
            events(
              parts.Reference,
              bars((chord, t) =>
                chord.map((n, j) =>
                  note(n, t + 0.017 * j, 3.72 - j * 0.016, 0.63 + j * 0.055),
                ),
              ),
              0.56,
              -0.18,
            ),
            events(
              parts.neon,
              bars((chord, t) =>
                [1.5, 2.75].flatMap((b) =>
                  chord.slice(2).map((n) => note(n, t + b, 0.73, 0.7)),
                ),
              ),
              0.68,
              0.27,
            ),
            events(
              parts.finger,
              bars((c, t, i) =>
                [0, 0.75, 2, 3.5].map((b, j) =>
                  note(
                    ["D2", "G1", "Bb1", "A1"][i],
                    t + b,
                    [0.65, 0.85, 1, 0.45][j],
                    [0.93, 0.59, 0.84, 0.67][j],
                  ),
                ),
              ),
              0.58,
              0,
            ),
            events(
              parts.nylon,
              bars((c, t) =>
                [0, 1, 2, 3, 4, 3, 2, 1].map((j, k) =>
                  note(c[j], t + k * 0.5, 1.13, 0.7),
                ),
              ),
              0.52,
              0.36,
            ),
            events(
              parts.violin,
              bars((c, t, i) => [
                note(["A4", "Bb4", "D5", "C#5"][i], t, 3.66, 0.8),
              ]),
              0.46,
              -0.28,
            ),
            events(
              parts.Forge,
              bars((c, t) => [
                ...[0, 1.5, 2.5].map((b) => note("C2", t + b, 0.1, 0.79)),
                ...[1, 3].map((b) => note("D2", t + b, 0.1, 0.75)),
                ...Array.from({ length: 8 }, (_, j) =>
                  note("F#2", t + j * 0.5, 0.1, j % 2 ? 0.46 : 0.58),
                ),
              ]),
              0.55,
              0,
            ),
          ];
        }
        const keys = new Set(
          tracks.flatMap((t) =>
            t.sampleInstrument.definition.assets.map((a) => a.blobKey),
          ),
        );
        const song = {
          ...project,
          bpm,
          bars: 4,
          tracks,
          samples: project.samples.filter((s) => keys.has(s.blobKey)),
          modulationSources: [],
          modulationRoutings: [],
          mixerBuses: [],
        };
        if (name === "Reference" || name === "neon") {
          const db = await import("/src/lib/storage/db.ts");
          const id = crypto.randomUUID();
          const rename = (key) =>
            id + ":sample:" + key.split(":sample:").at(-1);
          const portable = {
            ...song,
            id,
            name: name === "Reference" ? "Shogun Grand Reference" : "Neon Keys",
            samples: song.samples.map((s) => ({
              ...s,
              blobKey: rename(s.blobKey),
            })),
            tracks: tracks.map((t) => ({
              ...t,
              sampleInstrument: {
                ...t.sampleInstrument,
                blobKey: rename(t.sampleInstrument.blobKey),
                definition: {
                  ...t.sampleInstrument.definition,
                  assets: t.sampleInstrument.definition.assets.map((a) => ({
                    ...a,
                    blobKey: rename(a.blobKey),
                  })),
                },
              },
            })),
          };
          const json = await db.projectToJson(portable, "project-compact");
          const restored = db.parseProjectJson(json);
          if (
            restored.samples.length !== keys.size ||
            restored.samples.some((s) => !s.blob?.size) ||
            restored.tracks.length !== 1 ||
            restored.id === id ||
            !restored.tracks[0].sampleInstrument.definition.assets.every((a) =>
              restored.samples.some(
                (s) =>
                  s.blobKey === a.blobKey &&
                  a.blobKey.startsWith(restored.id + ":sample:"),
              ),
            )
          )
            throw Error("Incomplete keyboard transfer");
          window.keyboardFile = json;
        }
        const before = performance.now();
        const { blob, warnings } = await renderProject(song, "wav", undefined, {
          wav: { bitDepth: 16, sampleRate: 48000 },
        });
        if (warnings.length) throw Error(warnings.join(" "));
        const renderMs = performance.now() - before;
        const data = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.readAsDataURL(blob);
        });
        return {
          data,
          bpm,
          tracks: tracks.length,
          events: tracks.reduce((n, t) => n + t.noteClips[0].notes.length, 0),
          prepareMs,
          renderMs,
          bytes: blob.size,
        };
      }, name);
      const wav = Buffer.from(data, "base64");
      assert.equal(wav.length, metrics.bytes);
      assert.equal(wav.readUInt32LE(24), 48000);
      writeFileSync(join(target, name + ".wav"), wav);
      if (name === "Reference" || name === "neon") {
        const length = await page.evaluate(() => window.keyboardFile.length);
        for (let i = 0; i < length; i += 2 ** 20) {
          const part = await page.evaluate(
            (start) => window.keyboardFile.slice(start, start + 2 ** 20),
            i,
          );
          writeFileSync(join(target, name + ".snproj.json"), part, {
            flag: i ? "a" : "w",
          });
        }
        await page.evaluate(() => {
          delete window.keyboardFile;
        });
      }
      results[name] = metrics;
      console.log(name, metrics);
    }
    writeFileSync(
      join(target, "studies.json"),
      JSON.stringify({ browser: browser.version(), results }, null, 2) + "\n",
    );
  }
} finally {
  await browser?.close();
  await server.close();
}
