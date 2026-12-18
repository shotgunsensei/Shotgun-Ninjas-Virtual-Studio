import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
const catalog = JSON.parse(
  await readFile(
    new URL("../src/lib/creative/sessions.json", import.meta.url),
    "utf8",
  ),
);

test("reference sessions keep playback running, save independent media and reject damage", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(12000);
  const files: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/sessions/")) files.push(r.url());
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
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/studio");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).first();
  await button("Tap to Enable Audio").click();
  await button("Play").click();
  const playback = () =>
    page.evaluate(async () => {
      const { getStore } = await import("/src/store.ts");
      const { audio } = await import("/src/lib/audio/engine.ts");
      return {
        id: getStore().state.project.id,
        playing: getStore().state.isPlaying,
        beat: audio.positionBeats(),
      };
    });
  const start = await playback();
  await button("Sound Vault").click();
  await button("Browse Sound Vault catalog").click();
  const title = page
    .locator("summary")
    .filter({ hasText: "Reference sessions" });
  await title.click();
  const selector = page.getByLabel("Reference session", { exact: true });
  await selector.selectOption("6");
  expect(files).toHaveLength(0);
  await button("Save session copy").click();
  await expect(page.getByText(/Saved 07 Field Notes separately/)).toBeVisible();
  await button("Save session copy").click();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await import("/src/lib/storage/db.ts");
        return (await db.listProjects()).filter(
          (p) => p.name === "07 Field Notes",
        ).length;
      }),
    )
    .toBe(2);
  const current = await playback();
  expect(current.id).toBe(start.id);
  expect(current.playing).toBe(true);
  expect(current.beat).not.toBe(start.beat);
  const saved = await page.evaluate(async () => {
    const db = await import("/src/lib/storage/db.ts");
    const items = (await db.listProjects()).filter(
      (p) => p.name === "07 Field Notes",
    );
    const data = await Promise.all(items.map((p) => db.loadProject(p.id)));
    return data.map((p) => {
      const clips = p!.tracks.flatMap((t) => t.audioClips);
      return {
        key: clips[0].blobKey,
        valid:
          clips.length === 6 && clips.every((c) => c.blob?.size && c.envelope),
      };
    });
  });
  expect(saved[0].key).not.toBe(saved[1].key);
  expect(saved.every((s) => s.valid)).toBe(true);
  await selector.selectOption("3");
  const download = page.waitForEvent("download");
  await button("Download session").click();
  const bytes = await readFile(await (await download).path());
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(
    catalog.sessions[3].sha256,
  );
  await expect(page.getByText("Downloaded 04 Skylight.")).toBeVisible();
  await page.evaluate(() => {
    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      // Ignore offline sources and subtract the render pre-roll from the scheduled buffer.
      if (
        this.buffer &&
        this.context instanceof AudioContext &&
        this.buffer.duration - (args[1] ?? 0) > 3.7 &&
        this.buffer.duration - (args[1] ?? 0) < 5 &&
        this.buffer
          .getChannelData(0)
          .subarray(Math.round((args[1] ?? 0) * this.buffer.sampleRate))
          .some((x) => Math.abs(x) > 0.001)
      )
        Reflect.set(window, "sessionPlayback", true);
      return original.apply(this, args);
    };
  });
  await button("Preview mix").click();
  await expect(button("Stop session preview")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { audio } = await import("/src/lib/audio/engine.ts");
        return Math.max(...audio.getMasterLevels().peakDb);
      }),
    )
    .toBeGreaterThan(-85);
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "sessionPlayback")))
    .toBe(true);
  await button("Stop session preview").click();
  await selector.selectOption("0");
  await title.locator("..").screenshot({
    path: process.env.STUDIO_SESSION_PNG ?? info.outputPath("session.png"),
  });
  await page.route("**/sessions/01-*.json", async (route) => {
    const bytes = Buffer.from(await (await route.fetch()).body());
    bytes[20] ^= 1;
    await route.fulfill({ body: bytes, contentType: "application/json" });
  });
  await button("Save session copy").click();
  await expect(page.getByText(/Session checksum mismatch/)).toBeVisible();
  expect((await playback()).id).toBe(start.id);
});

test("each reference opens, keeps processing and round-trips without aliasing keys", async ({
  page,
}) => {
  await page.goto("/studio");
  const rows = await page.evaluate(async () => {
    const { sessions, fetchSession } =
      await import("/src/lib/creative/referenceSessions.ts");
    const { parseProjectJson, projectToJson } =
      await import("/src/lib/storage/db.ts");
    const rows = [];
    for (const session of sessions) {
      const { project } = await fetchSession(
        session,
        new AbortController().signal,
      );
      project.tracks[1].pan = -0.12;
      const again = parseProjectJson(
        await projectToJson(project, "project-compact"),
      );
      const keys =
        again.mixerBuses
          ?.flatMap((b) => b.inserts ?? [])
          .filter((i) => i.kind === "sidechain") ?? [];
      rows.push(
        again.id !== project.id &&
          again.tracks[1].pan === -0.12 &&
          again.mixerBuses?.length === session.buses &&
          again.tracks.flatMap((t) => t.audioClips).length ===
            session.guideClips &&
          keys.every((k) => again.tracks.some((t) => t.id === k.keyTrackId)),
      );
    }
    return rows;
  });
  expect(rows).toEqual(Array(7).fill(true));
});
