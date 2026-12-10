import { expect, test } from "@playwright/test";
import type { MixerBus } from "../src/types";

test.use({ serviceWorkers: "block" });

test("native lean kick follows the group and independent aux routes", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("spinbutton", { name: "BPM — project tempo" }).first().waitFor();
  const enableAudio = page.getByRole("button", { name: /Tap to Enable Audio/i }).first();
  if (await enableAudio.isVisible()) await enableAudio.click();

  const measured = await page.evaluate(async () => {
    const [{ audio }, { makeTrack }, { resolveNativeAudioContext }] = await Promise.all([
      import("/src/lib/audio/engine.ts"), import("/src/store.ts"), import("/src/lib/audio/toneConnection.ts"),
    ]);
    await audio.unlock();
    const context = resolveNativeAudioContext();
    const master = audio.getMasterContextInput();
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    const sink = context.createGain();
    sink.gain.value = 0;
    master.connect(analyser);
    analyser.connect(sink);
    sink.connect(context.destination);

    const track = makeTrack("drums", "Routed native drums", "acoustic");
    track.kitId = "trap";
    track.volume = 0.65;
    track.fx = { reverb: 0, delay: 0, filter: 1 };
    track.pieceSettings = { kick: { reverbSend: 0, delaySend: 0 } };
    track.outputBusId = "group";
    const group: MixerBus = { id: "group", name: "Group", kind: "group", volume: 0.7, pan: 0, muted: false };
    const aux: MixerBus = { id: "aux", name: "Aux", kind: "aux", volume: 0.7, pan: 0, muted: false };
    const solo = { ...makeTrack("piano", "Solo without notes", "clean"), solo: true };
    const samples = new Float32Array(analyser.fftSize);
    const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
    async function kick() {
      await wait(90);
      audio.triggerDrumAt(track.id, "kick", 0.8, context.currentTime + 0.035);
      let peak = 0;
      for (let i = 0; i < 14; i++) {
        await wait(15);
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        peak = Math.max(peak, Math.sqrt(sum / samples.length));
      }
      return peak;
    }

    try {
      audio.setMasterBus({ glueEnabled: false, limiterThresholdDb: 0 });
      await wait(60);
      audio.setMasterBus({ glueEnabled: true, glueThresholdDb: -14, limiterThresholdDb: -0.6 });
      audio.setProjectTrackSnapshots([track], [group, aux]);
      audio.ensureTrack(track, { mode: "lean", reason: "lean-mixer-test" });
      const dry = await kick();

      const muted = { ...group, muted: true };
      audio.setProjectTrackSnapshots([track], [muted, aux]);
      const groupMuted = await kick();

      const sent = { ...track, auxSends: { aux: 0.8 } };
      audio.setProjectTrackSnapshots([sent], [muted, aux]);
      const auxReturn = await kick();

      audio.setProjectTrackSnapshots([{ ...sent, muted: true }], [group, aux]);
      const trackMuted = await kick();

      audio.setProjectTrackSnapshots([sent, solo], [group, aux]);
      const otherTrackSolo = await kick();
      return { dry, groupMuted, auxReturn, trackMuted, otherTrackSolo };
    } finally {
      audio.removeTrack(track.id);
      audio.setProjectTrackSnapshots([], []);
      master.disconnect(analyser);
      analyser.disconnect();
      sink.disconnect();
    }
  });

  expect(measured.dry).toBeGreaterThan(0.005);
  expect(measured.auxReturn).toBeGreaterThan(0.005);
  expect(measured.groupMuted).toBeLessThan(measured.dry * 0.02);
  expect(measured.trackMuted).toBeLessThan(measured.dry * 0.02);
  expect(measured.otherTrackSolo).toBeLessThan(measured.dry * 0.02);
});
