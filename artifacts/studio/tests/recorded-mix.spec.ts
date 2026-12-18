import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

for (const [pack, group, study, file] of [
  ["Shogun Grand", "Blue Lantern", "Glass Steps", "piano"],
  ["Forge Room", "Backline", "Iron Gate", "drums"],
]) {
  test(
    pack + " creates one editable, undoable mix with real processor readouts",
    async ({ page }, info) => {
      test.setTimeout(120000);
      const dir = process.env.STUDIO_MIX_REPORT;
      if (dir) await mkdir(dir, { recursive: true });
      await page.setViewportSize({ width: 1480, height: 940 });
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
      await page.goto("/studio");
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true }).first();
      await button("Tap to Enable Audio").click();
      await button("Sound Vault").click();
      await button("Browse Sound Vault catalog").click();
      await page.locator("summary").filter({ hasText: pack }).click();
      if (file === "piano")
        await page.getByLabel("Resource profile").selectOption("Studio");
      const mix = page.getByLabel(pack + " track sound");
      await expect(mix).toHaveValue("dry");
      await mix.selectOption("mix");
      await button("Add with " + study + " MIDI").click();
      const bus = page.getByRole("region", { name: "Group " + group + " v1" });
      await bus
        .getByRole("button", { name: /Settings for/ })
        .click({ timeout: 45000 });
      await bus.getByText("Inserts (3)", { exact: true }).click();
      await bus
        .getByRole("button", {
          name: /Edit Parametric band insert 2 in a floating window/,
        })
        .click();
      const dialog = page.getByRole("dialog", {
        name: /Parametric band insert 2/,
      });
      const graph = dialog.getByRole("figure");
      await expect(graph).toContainText("Max ");
      const gain = dialog.getByRole("spinbutton", { name: /gain/i });
      const original = await gain.inputValue();
      await gain.fill("6");
      await gain.press("Enter");
      await expect(graph).toContainText(/Max (5\.9|6\.0)/);
      await dialog.screenshot({
        path: dir ? join(dir, file + "-eq.png") : info.outputPath("filter.png"),
      });
      await gain.fill(original);
      await gain.press("Enter");
      await expect(graph).toContainText(/Max -?0\.0/);
      await dialog.getByRole("button", { name: "Close plugin window" }).click();
      const result = await page.evaluate(async (file) => {
        const { getStore, makeId } = await import("/src/store.ts");
        const { saveProject, loadProject, projectToJson, parseProjectJson } =
          await import("/src/lib/storage/db.ts");
        const { renderProjectToWav } = await import("/src/lib/audio/export.ts");
        const { LiveMixerRouting } =
          await import("/src/lib/audio/liveMixerRouting.ts");
        const { resolveNativeAudioContext } =
          await import("/src/lib/audio/toneConnection.ts");
        const { makeRecordedGroup } =
          await import("/src/lib/creative/recordedMix.ts");
        const s = getStore();
        const before = s.state.project;
        const b = before.mixerBuses!.at(-1)!;
        const t = before.tracks.at(-1)!;
        if (b.id !== t.outputBusId) throw Error("Missing group");
        const duplicate = makeRecordedGroup(file === "drums", [b], makeId);
        if (duplicate.name === b.name || duplicate.id === b.id)
          throw Error("Repeated mix collision");
        for (let pass = 0; pass < 3; pass++)
          if (!s.replayTrackHistory("undo")) throw Error("Missing undo");
        const undone =
          !s.state.project.mixerBuses?.some((bus) => bus.id === b.id) &&
          !s.state.project.tracks.includes(t) &&
          !s.state.project.samples?.length;
        for (let pass = 0; pass < 3; pass++)
          if (!s.replayTrackHistory("redo")) throw Error("Missing redo");
        const next = s.state.project;
        const altered = next.mixerBuses!.at(-1)!;
        await saveProject({
          ...next,
          bpm: file === "drums" ? 108 : 100,
          bars: 4,
          tracks: [next.tracks.at(-1)!],
          loopEnabled: false,
        });
        const project = parseProjectJson(
          await projectToJson((await loadProject(next.id))!, "project-compact"),
        );
        const group = project.mixerBuses!.at(-1)!;
        const same =
          group.id === altered.id &&
          group.inserts!.every((slot, index) =>
            Object.entries(altered.inserts![index]).every(
              ([key, value]) => Reflect.get(slot, key) === value,
            ),
          );
        const ctx = resolveNativeAudioContext();
        const silent = ctx.createGain();
        silent.gain.value = 0;
        silent.connect(ctx.destination);
        const router = new LiveMixerRouting(() => silent);
        const tone = ctx.createOscillator();
        router.configure([group], project.tracks);
        const detach = router.attach(project.tracks[0], tone);
        tone.start();
        await new Promise((r) => setTimeout(r, 310));
        const hz = new Float32Array([file === "drums" ? 460 : 310]),
          db = new Float32Array(1),
          angle = new Float32Array(1);
        const band = group.inserts![1];
        if (!router.filterResponse(group.id, band.id, hz, db, angle))
          throw Error("Missing response");
        const response = db[0];
        const reduction = router.compressionDb(group.id, group.inserts![2].id);
        router.configure(
          [
            {
              ...group,
              inserts: group.inserts!.map((i) => ({ ...i, mix: 0 })),
            },
          ],
          project.tracks,
        );
        await new Promise((r) => setTimeout(r, 170));
        if (!router.filterResponse(group.id, band.id, hz, db, angle))
          throw Error("Missing dry response");
        const dryResponse = db[0];
        tone.stop();
        detach();
        router.dispose();
        silent.disconnect();
        const disposed = !router.filterResponse(
          group.id,
          band.id,
          hz,
          db,
          angle,
        );
        const bypass = {
          ...group,
          inserts: group.inserts!.map((i) => ({ ...i, enabled: false })),
        };
        const mixed = await renderProjectToWav(project);
        const dry = await renderProjectToWav({
          ...project,
          mixerBuses: [bypass],
        });
        const flat = await renderProjectToWav({
          ...project,
          mixerBuses: [],
          tracks: [{ ...project.tracks[0], outputBusId: undefined }],
        });
        const pcm = async (wav: Blob) =>
          new Int16Array(await wav.arrayBuffer(), 44);
        const x = await pcm(mixed),
          y = await pcm(dry),
          z = await pcm(flat);
        const diff = (a: Int16Array, b: Int16Array) =>
          Math.sqrt(
            a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0) / a.length,
          );
        const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
        Object.assign(window, { mixed, dry });
        return {
          undone,
          same,
          disposed,
          response,
          dryResponse,
          reduction,
          peak,
          rmsDelta: diff(x, y),
          bypassError: diff(y, z),
          frames: x.length / 2,
        };
      }, file);
      if (dir) {
        await writeFile(
          join(dir, file + ".json"),
          JSON.stringify(result, null, 2),
        );
        for (const key of ["mixed", "dry"]) {
          const bytes = await page.evaluate(async (key) => {
            const reader = new FileReader();
            const result = new Promise<string>((resolve, reject) => {
              reader.onload = () =>
                resolve(String(reader.result).split(",")[1]);
              reader.onerror = () => reject(reader.error);
            });
            reader.readAsDataURL(Reflect.get(window, key));
            return result;
          }, key);
          await writeFile(
            join(dir, file + "-" + key + ".wav"),
            Buffer.from(bytes, "base64"),
          );
        }
      }
      expect(result).toMatchObject({
        undone: true,
        same: true,
        disposed: true,
      });
      expect(result.response).toBeCloseTo(file === "drums" ? -3 : -2.5, 1);
      expect(result.dryResponse).toBeCloseTo(0, 2);
      if (file === "drums") expect(result.reduction).toBeLessThan(-1);
      expect(result.peak).toBeGreaterThan(1000);
      expect(result.peak).toBeLessThan(32767);
      expect(result.rmsDelta).toBeGreaterThan(20);
      expect(result.bypassError).toBeLessThan(1);
    },
  );
}
