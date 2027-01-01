import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const output = process.env.STUDIO_KEYS_REPORT;

test("Data Saver auditions verified compressed excerpts with duration-checked FLAC fallback", async ({
  page,
}) => {
  const r = await page.evaluate(async () => {
    const { mixPreview, decodePreview } =
      await import("/src/lib/creative/mixAudition.ts");
    const item = mixPreview("neon", false)!;
    const ac = new OfflineAudioContext(2, 1, 48000);
    const signal = new AbortController().signal;
    const seen: number[] = [];
    const decode = (data: ArrayBuffer) => {
      seen.push(data.byteLength);
      return ac.decodeAudioData(data);
    };
    const lossless = await decodePreview(item, signal, decode, false);
    const opus = await decodePreview(item, signal, decode, true);
    const vorbis = await decodePreview(
      { ...item, alternates: { vorbis: item.alternates!.vorbis } },
      signal,
      decode,
      true,
    );
    const fallback = await decodePreview(
      item,
      signal,
      async (bytes) =>
        bytes.byteLength === item.bytes
          ? decode(bytes)
          : ac.createBuffer(2, 10, 48000),
      true,
    );
    return {
      seen,
      durations: [lossless, opus, vorbis, fallback].map((b) => b.duration),
      expected: [
        item.bytes,
        item.alternates!.opus!.bytes,
        item.alternates!.vorbis!.bytes,
        item.bytes,
      ],
    };
  });
  expect(r.durations).toEqual([6, 6, 6, 6]);
  expect(r.seen).toEqual(r.expected);
});
test.beforeEach(async ({ page }) => {
  if (process.env.STUDIO_KEYS_RATE === "44100") {
    await page.addInitScript(() => {
      window.AudioContext = new Proxy(window.AudioContext, {
        construct(target, [options]) {
          return new target({ ...options, sampleRate: 44100 });
        },
      });
    });
  }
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
  await page
    .getByRole("button", { name: "Tap to Enable Audio", exact: true })
    .first()
    .click();
});

for (const profile of ["Reference", "neon"] as const) {
  test(
    profile +
      " installs, restores independently, plays and exports up to 96 kHz",
    async ({ page, context, browser }) => {
      test.setTimeout(150000);
      const requests: string[] = [];
      page.on("request", (r) => {
        if (r.url().endsWith(".flac")) requests.push(r.url());
      });
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true }).first();
      await button("Sound Vault").click();
      await button("Browse Sound Vault catalog").click();
      const piano = profile === "Reference";
      const name = piano ? "Shogun Grand" : "Neon Keys";
      await page.locator("summary").filter({ hasText: name }).click();
      if (piano)
        await page.getByLabel("Resource profile").selectOption("Reference");
      const sound = page.getByLabel(name + " track sound");
      await expect(sound).toHaveValue("dry");
      await sound.selectOption("mix");
      expect(requests).toHaveLength(0);
      const result = await page.evaluate(async (profile) => {
        const { addRecordedBank, installed, profileInfo } =
          await import("/src/lib/creative/shogun.ts");
        const { packReceipt, audioFormatHints } =
          await import("/src/lib/creative/packReceipt.ts");
        const verify = async () => {
          const start = performance.now();
          await addRecordedBank(
            profile,
            "install",
            new AbortController().signal,
            () => {},
          );
          return performance.now() - start;
        };
        const cold = await verify(),
          warm = await verify();
        const receipt = await packReceipt(
          "sn-instruments-keys-" + profile + "-v1",
        );
        await Promise.all([
          import("/src/lib/audio/export.ts"),
          import("/src/lib/storage/db.ts"),
        ]);
        return {
          cold,
          warm,
          ...profileInfo(profile),
          stored: await installed(profile),
          receipt: receipt?.files.length,
          rate: receipt?.sampleRate,
          codecs: audioFormatHints(),
        };
      }, profile);
      const count = piano ? 80 : 48;
      expect(result).toMatchObject({ count, receipt: count, stored: count });
      expect(result.pcm).toBeLessThan(96 * 1024 ** 2);
      if (process.env.STUDIO_KEYS_RATE === "44100") expect(result.rate).toBe(44100);
      expect(requests).toHaveLength(count);
      await context.setOffline(true);
      await button(
        piano ? "Add with Glass Steps MIDI" : "Add with Last Train MIDI",
      ).click();
      await expect(
        page.getByRole("dialog", { name: "Sound Vault catalog" }),
      ).toBeHidden({ timeout: 45000 });
      const stats = await page.evaluate(async (profile) => {
        const { getStore } = await import("/src/store.ts");
        const { audio } = await import("/src/lib/audio/engine.ts");
        const db = await import("/src/lib/storage/db.ts");
        const { removeShogun, installed } =
          await import("/src/lib/creative/shogun.ts");
        const { packReceipt } =
          await import("/src/lib/creative/packReceipt.ts");
        const { renderProject } = await import("/src/lib/audio/export.ts");
        const current = getStore().state.project;
        // The starter's modulation routings belong only to its discarded tracks.
        const song = {
          ...current,
          modulationRoutings: [],
          modulationSources: [],
          bpm: 98,
          bars: 4,
          tracks: [current.tracks.at(-1)!],
        };
        await db.saveProject(song);
        await removeShogun(profile);
        const p = db.parseProjectJson(
          await db.projectToJson(
            (await db.loadProject(song.id))!,
            "project-compact",
          ),
        );
        const track = p.tracks[0];
        const def = track.sampleInstrument!.definition!;
        for (let key = 21; key <= (profile === "neon" ? 96 : 108); key++) {
          const zones = def.zones.filter(
            (z) => z.lowKey <= key && z.highKey >= key,
          );
          for (let velocity = 1; velocity <= 127; velocity++) {
            const matches = zones.filter(
              (z) =>
                z.trigger !== "release" &&
                z.lowVelocity <= velocity &&
                z.highVelocity >= velocity,
            );
            if (matches.length !== 1)
              throw Error(
                "Missing or overlapping layer " + key + " " + velocity,
              );
          }
          if (
            zones.filter((z) => z.trigger === "release").length !==
            Number(profile === "Reference")
          )
            throw Error("Release map");
        }
        audio.setProjectSampleLibrary(p.samples);
        audio.ensureTrack(track, { reason: "custom-instrument-selected" });
        audio.startNote(track.id, "A3");
        await audio.whenMappedInstrumentReady(track.id);
        audio.startNote(track.id, "A3");
        let peak = -Infinity;
        for (let i = 0; i < 24; ++i) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          peak = Math.max(
            peak,
            Number(audio.getTrackMeter(track.id)?.getValue() ?? -Infinity),
          );
        }
        audio.stop();
        const dry = {
          ...p,
          tracks: [{ ...track, outputBusId: undefined }],
          mixerBuses: [],
        };
        const prints: Record<string, Blob> = {};
        const renders = [];
        for (const [label, song, sampleRate] of [
          ["mixed", p, 44100],
          ["dry", dry, 44100],
          ["high", dry, 96000],
        ] as const) {
          const started = performance.now();
          const { blob, warnings } = await renderProject(
            song,
            "wav",
            undefined,
            { wav: { bitDepth: 16, sampleRate } },
          );
          if (warnings.length) throw Error(warnings.join(" "));
          const bytes = await blob.arrayBuffer();
          const max = new Int16Array(bytes, 44).reduce(
            (a, b) => Math.max(a, Math.abs(b)),
            0,
          );
          if (
            max < 300 ||
            new DataView(bytes).getUint32(24, true) !== sampleRate
          )
            throw Error("Silent or wrong rate");
          renders.push({
            label,
            sampleRate,
            max,
            ms: performance.now() - started,
          });
          prints[label] = blob;
        }
        (window as any).prints = prints;
        return {
          peak,
          renders,
          zones: def.zones.length,
          files: p.samples?.length,
          mix: p.mixerBuses?.at(-1)?.name,
          removed:
            (await installed(profile)) === 0 &&
            !(await packReceipt("sn-instruments-keys-" + profile + "-v1")),
        };
      }, profile);
      expect(stats.peak).toBeGreaterThan(-60);
      expect(stats).toMatchObject({
        zones: count,
        files: count,
        removed: true,
        mix: piano ? "Blue Lantern v1" : "Night Shift v1",
      });
      expect(requests).toHaveLength(count);
      if (output) {
        await mkdir(output, { recursive: true });
        for (const label of ["dry", "mixed"]) {
          const data = await page.evaluate(
            (label) =>
              new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onload = () =>
                  resolve(String(reader.result).split(",")[1]);
                reader.readAsDataURL((window as any).prints[label]);
              }),
            label,
          );
          await writeFile(
            join(output, profile + "-" + label + ".wav"),
            Buffer.from(data, "base64"),
          );
        }
        await writeFile(
          join(output, profile + ".json"),
          JSON.stringify(
            { browser: browser.version(), ...result, ...stats },
            null,
            2,
          ) + "\n",
        );
      }
    },
  );
}

test("unreadable cache commits and insufficient remaining quota never qualify a partial pack", async ({
  page,
}) => {
  const r = await page.evaluate(async () => {
    const { addRecordedBank, installed } =
      await import("/src/lib/creative/shogun.ts");
    const install = (
      signal = new AbortController().signal,
      onProgress = (_n: number) => {},
    ) =>
      addRecordedBank("neon", "install", signal, onProgress).catch(
        (e) => e.message,
      );
    const put = Cache.prototype.put;
    Cache.prototype.put = async () => {};
    const unreadable = await install();
    Cache.prototype.put = put;
    const controller = new AbortController();
    await install(controller.signal, () => controller.abort());
    let remaining = 1;
    Object.defineProperty(navigator.storage, "estimate", {
      value: async () => ({ quota: remaining + 99, usage: 99 }),
    });
    const quota = await install();
    const files = await installed("neon");
    const cache = await caches.open("sn-instruments-keys-neon-v1");
    const first = await cache.match((await cache.keys())[0]);
    const { profileInfo } = await import("/src/lib/creative/shogun.ts");
    remaining = profileInfo("neon").bytes - (await first!.arrayBuffer()).byteLength;
    await install();
    return { unreadable, quota, files, complete: await installed("neon") };
  });
  expect(r.unreadable).toContain("did not retain");
  expect(r.quota).toContain("Insufficient browser space");
  expect(r.files).toBe(1);
  expect(r.complete).toBe(48);
});
