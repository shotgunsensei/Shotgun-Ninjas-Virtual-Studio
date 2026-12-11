import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import JSZip from "jszip";

test.use({ serviceWorkers: "block" });

test("dry-source ZIP preserves aligned decoded clips and sampler attacks before mixer processing", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByTestId("open-export").waitFor();
  await page.evaluate(async () => {
    const [{ defaultProject, resetStore }, { instrumentWave }, { importSfz }, { DEFAULT_MASTER_BUS }] = await Promise.all([
      import("/src/store.ts"), import("/tests/helpers/instrumentWaveFixture.ts"), import("/src/lib/audio/instrumentImport.ts"),
      import("/src/lib/audio/master-defaults.ts"),
    ]);
    const base = defaultProject();
    const audio = base.tracks.find((track) => track.kind === "vocals")!;
    const piano = base.tracks.find((track) => track.kind === "piano")!;
    const mapped = await importSfz(new File([
      "<region> key=60 sample=carrier.wav ampeg_attack=0.025 ampeg_release=0.05",
    ], "dry.sfz"), [
      instrumentWave("carrier.wav", 0.5, [660], 9500),
    ]);
    const channel = {
      volume: 0.25, trimDb: 6, polarityInverted: true, muted: false, solo: false, reference: false,
      pan: 0.25, eq: undefined, sound: undefined, groove: undefined, outputBusId: "fx-group",
      fxRack: {}, sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
      fx: { reverb: 0, delay: 0, filter: 1 },
    };
    const source = { ...audio, ...channel, id: "dry-clip", name: "Clip source", noteClips: [],
      audioClips: [{ id: "clip", blobKey: "clip-source", start: 4.5, durationSec: 0.35, offsetSec: 0.075,
        reversed: true, blob: instrumentWave("reversed.wav", 0.75, [240, 480], 9500) }],
    };
    resetStore({
      ...base, name: "Dry source test", bpm: 120, bars: 3, loopEnabled: false, masterVolume: 0.5,
      globalGroove: undefined, samples: mapped.samples,
      masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false },
      mixerBuses: [{
        id: "fx-group", name: "Processed group", kind: "group", volume: 0.65, pan: 1, muted: false, inserts: [
          { id: "hp", kind: "highpass", enabled: true, frequency: 300 },
        ],
      }],
      tracks: [
        source,
        { ...piano, ...channel, id: "dry-keys", name: "Keys source", sampleInstrument: mapped.instrument, audioClips: [],
          noteClips: [{ id: "played", start: 5.25, length: 1, notes: [
            { time: 0.125, microTiming: 0.125, note: "C4", duration: 0.3, velocity: 0.7 },
          ] }],
        },
        { ...source, id: "muted", name: "Muted source", muted: true },
        { ...source, id: "reference", name: "Reference source", reference: true },
      ],
    });
  });

  async function downloadArchive(label: RegExp) {
    await page.getByTestId("open-export").click();
    const dialog = page.getByRole("dialog", { name: "Export song" });
    await dialog.getByRole("radio", { name: /Custom range/ }).check();
    await dialog.getByRole("spinbutton", { name: "First bar to export" }).fill("2");
    await dialog.getByRole("spinbutton", { name: "Last bar to export" }).fill("2");
    await dialog.getByLabel("WAV bit depth").selectOption("24");
    await dialog.getByLabel("WAV sample rate").selectOption("48000");
    await dialog.getByLabel("Effect tail").selectOption("0");
    const downloaded = page.waitForEvent("download");
    await dialog.getByRole("button", { name: label }).click();
    const file = await downloaded;
    const zip = await JSZip.loadAsync(await readFile(await file.path()));
    return { zip, filename: file.suggestedFilename() };
  }

  const dry = await downloadArchive(/Export Dry Source Stems/);
  const processed = await downloadArchive(/Export Processed Stems/);
  expect(dry.filename).toBe("Dry_source_test_dry_source_stems.zip");
  expect(processed.filename).toBe("Dry_source_test_stems.zip");
  const wavNames = (zip: JSZip) => Object.keys(zip.files).filter((name) => name.endsWith(".wav")).sort();
  expect(wavNames(dry.zip)).toEqual(["Clip_source.wav", "Keys_source.wav", "Muted_source.wav"]);
  expect(wavNames(processed.zip)).toEqual(["Clip_source.wav", "Keys_source.wav", "Processed_group_Group.wav"]);

  const wavs = await Promise.all([
    dry.zip.file("Clip_source.wav")!.async("base64"), dry.zip.file("Keys_source.wav")!.async("base64"),
    processed.zip.file("Clip_source.wav")!.async("base64"), processed.zip.file("Keys_source.wav")!.async("base64"),
    dry.zip.file("Muted_source.wav")!.async("base64"),
  ]);
  const measured = await page.evaluate(async (files) => {
    const rate = 48_000;
    const decoder = new OfflineAudioContext(2, 1, rate);
    const { instrumentWave } = await import("/tests/helpers/instrumentWaveFixture.ts");
    const original = await decoder.decodeAudioData(await instrumentWave("reference.wav", 0.75, [240, 480], 9500).arrayBuffer());
    const sourceLeft = original.getChannelData(0);
    return Promise.all(files.map(async (file) => {
      const bytes = Uint8Array.from(atob(file), (character) => character.charCodeAt(0));
      const header = new DataView(bytes.buffer);
      const bitDepth = header.getUint16(34, true);
      const pcm = await decoder.decodeAudioData(bytes.buffer);
      const left = pcm.getChannelData(0);
      const right = pcm.getChannelData(1);
      const peak = (samples: Float32Array, from: number, to: number) =>
        samples.subarray(Math.round(from * rate), Math.round(to * rate)).reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
      const reverseError = Math.max(...[17, 151, 473, 959].map((frame) => {
        const oriented = sourceLeft.length - 1 - (3_600 + frame);
        return Math.abs(left[12_000 + frame] - sourceLeft[oriented]);
      }));
      return { bitDepth, rate: pcm.sampleRate, frames: pcm.length, stereo: pcm.numberOfChannels,
        first: left.findIndex((sample) => Math.abs(sample) > 0.0001) / rate,
        reverseError, clipL: peak(left, 0.28, 0.55), clipR: peak(right, 0.28, 0.55),
        keysAttack: peak(left, 0.751, 0.755), keysL: peak(left, 0.79, 0.86), keysR: peak(right, 0.79, 0.86),
      };
    }));
  }, wavs);
  await testInfo.attach("decoded-stem-measurements", { body: JSON.stringify(measured, null, 2), contentType: "application/json" });
  const [dryClip, dryKeys, mixedClip, mixedKeys, dryMuted] = measured;
  for (const file of measured) expect(file).toMatchObject({ bitDepth: 24, rate: 48_000, frames: 96_000, stereo: 2 });
  expect(dryClip.reverseError).toBeLessThan(0.000002);
  expect(dryClip.first).toBeCloseTo(0.25, 4);
  expect(dryClip.clipL).toBeGreaterThan(0.28);
  expect(dryClip.clipR).toBeGreaterThan(0.28);
  expect(dryMuted.reverseError).toBeLessThan(0.000002);
  expect(dryKeys.first).toBeCloseTo(0.75, 2);
  expect(dryKeys.keysL).toBeGreaterThan(0.04);
  expect(dryKeys.keysAttack).toBeLessThan(dryKeys.keysL * 0.25);
  expect(mixedClip.clipL).toBeLessThan(0.00002);
  expect(mixedKeys.keysL).toBeLessThan(0.00002);
  expect(mixedClip.clipR).toBeGreaterThan(0.003);
  expect(mixedKeys.keysR).toBeGreaterThan(0.002);
  expect(mixedClip.clipR).toBeLessThan(dryClip.clipR * 0.5);
  expect(mixedKeys.keysR).toBeLessThan(dryKeys.keysR * 0.5);
});
