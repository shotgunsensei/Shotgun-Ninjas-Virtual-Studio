import { expect, test } from "@playwright/test";
import type { MixerBusAutomationLane, MixerBusInsert, Track } from "../src/types";

test.use({ serviceWorkers: "block" });

test("dry voices defer unused feedback and sends, then reuse each enabled graph", async ({page}) => {
  await openStudio(page);
  await page.getByRole("button", {name:"Tap to Enable Audio",exact:true}).first().click();
  const snapshots = await page.evaluate(async () => {
    const {audio} = await import("/src/lib/audio/engine.ts");
    const {getStore,resetStore} = await import("/src/store.ts");
    const original = getStore().state.project.tracks.find(t => t.kind === "piano")!;
    const track = {...original, id:"deferred-effects", sound:undefined, sends:{}, fxRack:{}, fx:{filter:1,reverb:0,delay:0}};
    resetStore({...getStore().state.project, tracks:[track]});
    audio.ensureTrack(track, {mode:"tone",reason:"dry-channel-test",allowHeavy:true});
    const snapshot = () => audio.getVoiceMixSnapshot().find(v => v.trackId === track.id);
    const initial = snapshot();
    audio.setTrackSend(track.id, "tapeDelay", 0);
    audio.setSoundParams(track.id,{delaySend:0});
    const dry = snapshot();
    for (const amount of [.42,0,.33]) {
      audio.setTrackSend(track.id,"tapeDelay",amount);
      audio.setEffectModule(track.id,"delay",{enabled:amount>0,amount});
    }
    await new Promise(r=>setTimeout(r,300));
    return [initial,dry,snapshot()];
  });
  for (const state of snapshots.slice(0,2)) expect(state).toMatchObject({hasDelay:false,allocatedSends:0});
  expect(snapshots[2]).toMatchObject({hasDelay:true,allocatedSends:1});
  expect(snapshots[2]?.sends.tapeDelay).toBeCloseTo(.33, 2);
});

async function openStudio(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, autosaveEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio");
  await page.getByRole("button", { name: "Add auxiliary bus" }).waitFor();
}

test("track pre-fader sends remain audible with a closed fader and keep trim and polarity in bounce", async ({ page }, testInfo) => {
  await openStudio(page);
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();
  const rendered = await page.evaluate(async () => {
    const [{ getStore, resetStore }, { renderProjectPcm }, { instrumentWave }, { DEFAULT_MASTER_BUS }, { audio }] = await Promise.all([
      import("/src/store.ts"), import("/src/lib/audio/export.ts"), import("/tests/helpers/instrumentWaveFixture.ts"),
      import("/src/lib/audio/master-defaults.ts"), import("/src/lib/audio/engine.ts"),
    ]);
    const base = getStore().state.project;
    const source = base.tracks.find((track) => track.kind === "vocals")!;
    const track: Track = { ...source, id: "trim-source", name: "Trim fixture", volume: 0, pan: 1, muted: false, solo: false,
      reference: false, sound: undefined, eq: undefined, fxRack: {}, noteClips: [],
      fx: { reverb: 0, delay: 0, filter: 1 }, sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
      auxSends: { ret: 0.5 }, preFaderAuxSends: ["ret"],
      audioClips: [{ id: "trim-tone", blobKey: "trim-media", start: 0.5, durationSec: 1.4,
        blob: instrumentWave("pre-fader.wav", 1.4, [440], 3200) }],
    };
    const project = { ...base, tracks: [track], samples: [], bars: 1, bpm: 120, metronome: false,
      loopEnabled: false, masterVolume: 1, masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false },
      mixerBuses: [{ id: "ret", kind: "aux" as const, name: "Pre-fader return", volume: 1, pan: 0, muted: false }],
    };
    const options = { customStartBeat: 0, customEndBeat: 4, tailSeconds: 0 };
    const bounce = async (patch: Partial<typeof track>) =>
      (await renderProjectPcm({ ...project, tracks: [{ ...track, ...patch }] }, options)).buffer;
    const pre = await bounce({});
    const post = await bounce({ preFaderAuxSends: undefined });
    const inverted = await bounce({ trimDb: -6, polarityInverted: true });
    const muted = await bounce({ muted: true });
    const peak = (buffer: AudioBuffer, channel: number) => buffer.getChannelData(channel).reduce((value, sample) => Math.max(value, Math.abs(sample)), 0);
    const phaseError = pre.getChannelData(0).reduce((max, sample, frame) =>
      Math.max(max, Math.abs(inverted.getChannelData(0)[frame] + sample * 10 ** (-6 / 20))), 0);
    resetStore(project);
    audio.setBpm(120);
    audio.setLoop(false, 0, 4);
    audio.ensureTrack(track, { mode: "tone", reason: "project-schedule", allowHeavy: true });
    const scheduled = audio.scheduleAudioClip(track, track.audioClips[0]);
    if (!scheduled) throw new Error("Unable to prepare the live pre-fader fixture.");
    await scheduled.ready;
    audio.refreshAllMutes([track]);
    audio.seekToBeat(0);
    if (!audio.play()) throw new Error("Unable to start the live pre-fader fixture.");
    try {
      const deadline = performance.now() + 4_000;
      let livePeak = [-Infinity, -Infinity];
      while (performance.now() < deadline && Math.min(...livePeak) <= -43) {
        await new Promise((resolve) => window.setTimeout(resolve, 24));
        livePeak = [...audio.getMasterLevels().peakDb];
      }
      return { pre: [peak(pre, 0), peak(pre, 1)], post: peak(post, 0), muted: peak(muted, 0), phaseError,
        livePeak, trackMeter: audio.getTrackLevels(track.id)?.peakDb.map((peak) => Number.isFinite(peak) ? peak : -120) };
    } finally {
      audio.stop();
    }
  });
  expect(rendered.pre[0]).toBeGreaterThan(0.015);
  expect(rendered.pre[0]).toBeCloseTo(rendered.pre[1], 3);
  expect(rendered.post).toBeLessThan(0.0001);
  expect(rendered.muted).toBeLessThan(0.0001);
  expect(rendered.phaseError).toBeLessThan(0.0005);
  expect(Math.min(...rendered.livePeak)).toBeGreaterThan(-43);
  expect(rendered.trackMeter).toBeDefined();
  expect(Math.max(...rendered.trackMeter!)).toBeLessThan(-70);
  await testInfo.attach("track-routing-pcm", { body: JSON.stringify(rendered), contentType: "application/json" });
});

test("channel controls and insert presets are editable from the resizable mixer", async ({ page }) => {
  await page.setViewportSize({ width: 1460, height: 960 });
  await openStudio(page);
  const resize = page.getByRole("separator", { name: "Mixer height" });
  await resize.press("Home");
  await expect(resize).toHaveAttribute("aria-valuenow", "160");
  await resize.press("End");
  await expect(resize).toHaveAttribute("aria-valuenow", (await resize.getAttribute("aria-valuemax"))!);
  await expect(page.getByRole("meter", { name: "Master output level" })).toBeVisible();
  await page.getByRole("button", { name: "Add auxiliary bus" }).click();
  const strip = page.locator("[data-mixer-bus-id]").first();
  const busName = await strip.getByRole("textbox", { name: "Bus name" }).inputValue();
  const track = page.locator("[data-testid^='channel-strip-']").first();
  await track.getByRole("slider", { name: /mixer trim/ }).press("End");
  await expect(track.getByRole("slider", { name: /mixer trim/ })).toHaveValue("24");
  await track.getByRole("checkbox", { name: /invert polarity/ }).check();
  await track.getByText("Aux sends", { exact: true }).click();
  await track.getByRole("slider", { name: new RegExp(`send to ${busName}`) }).press("End");
  await track.getByRole("checkbox", { name: new RegExp(`pre-fader send to ${busName}`) }).check();
  await expect(track.getByRole("checkbox", { name: /pre-fader send/ })).toBeChecked();

  await strip.getByRole("button", { name: `Settings for ${busName}` }).click();
  await strip.getByText("Inserts", { exact: true }).click();
  await strip.getByRole("combobox", { name: /Insert type for/ }).selectOption("notch");
  await strip.getByRole("button", { name: "Add insert" }).click();
  await strip.getByRole("combobox", { name: "Preset for Notch insert 1" }).selectOption("60 Hz hum");
  const frequency = strip.getByRole("spinbutton", { name: "Notch insert 1 frequency" });
  await expect(frequency).toHaveValue("60");
  await strip.getByRole("button", { name: "Copy Notch insert 1" }).click();
  await strip.getByRole("button", { name: "Reset Notch insert 1" }).click();
  await expect(frequency).toHaveValue("1000");
  await strip.getByRole("button", { name: "Paste into Notch insert 1" }).click();
  await expect(frequency).toHaveValue("60");
});

test("adding a guitar amplifier preserves downstream routing and undoes as one edit", async ({ page }) => {
  await page.setViewportSize({ width: 1460, height: 960 });
  await openStudio(page);
  const setup = await page.evaluate(async () => {
    const { getStore } = await import("/src/store.ts");
    const store = getStore();
    const guitar = store.state.project.tracks.find(({ kind }) => kind === "guitar")!;
    const group = store.addMixerBus("group", "Guitar subgroup")!;
    store.setTrackOutputBus(guitar.id, group);
    store.set({ selectedTrackId: guitar.id });
    return { guitar: guitar.id, group };
  });
  await page.getByRole("combobox", { name: "Amplifier preset" }).selectOption("High gain");
  await page.getByRole("button", { name: "Add amplifier", exact: true }).click();
  const route = () => page.evaluate(async (id) => {
    const { getStore } = await import("/src/store.ts");
    const { tracks, mixerBuses } = getStore().state.project;
    const track = tracks.find((track) => track.id === id)!;
    const bus = mixerBuses?.find((bus) => bus.id === track.outputBusId);
    return { output: track.outputBusId, next: bus?.outputBusId, inserts: bus?.inserts };
  }, setup.guitar);
  expect(await route()).toMatchObject({ next: setup.group,
    inserts: [{ kind: "amp", drive: 30, frequency: 4400, enabled: true, parameterVersion: 1 }] });
  await page.keyboard.press("Control+z");
  expect(await route()).toMatchObject({ output: setup.group });
  await expect(page.getByRole("button", { name: "Add amplifier", exact: true })).toBeVisible();
});

test("native inserts change measured bands and compensate the compressor dry blend", async ({ page }, testInfo) => {
  await openStudio(page);
  const result = await page.evaluate(async () => {
    const { createMixerBusProcessing } = await import("/src/lib/audio/mixerBusProcessing.ts");
    const { measureSignalWindow } = await import("/src/lib/audio/meterTypes.ts");
    const rate = 48_000;
    async function render(frequencies: number[], inserts: MixerBusInsert[], automationLanes?: MixerBusAutomationLane[]) {
      const context = new OfflineAudioContext(2, rate / 2, rate);
      const bus = createMixerBusProcessing(context, { id: "bus", kind: "group", name: "Fixture", volume: 1, pan: 0, muted: false, inserts, automationLanes });
      const source = context.createBufferSource();
      const signal = context.createBuffer(2, rate / 2, rate);
      for (let i = 0; i < signal.length; i++) {
        signal.getChannelData(0)[i] = signal.getChannelData(1)[i] = frequencies.reduce((sum, frequency) =>
          sum + 0.2 * Math.sin(2 * Math.PI * frequency * i / rate), 0);
      }
      source.buffer = signal;
      source.connect(bus.input);
      bus.output.connect(context.destination);
      source.start();
      bus.schedule(0, 2, 0, 0.25);
      return (await context.startRendering()).getChannelData(0);
    }
    const slot = { id: "effect", enabled: true };
    const frequencies = [100, 1000, 6000];
    const samples = await Promise.all([
      render(frequencies, []), render(frequencies, [{ ...slot, kind: "bandpass", frequency: 1000, q: 2 }]),
      render(frequencies, [{ ...slot, kind: "notch", frequency: 1000, q: 2 }]),
      render(frequencies, [{ ...slot, kind: "peaking", frequency: 1000, q: 2, gain: 9 }]),
      render(frequencies, [{ ...slot, kind: "lowshelf", frequency: 300, gain: -9 }]),
      render(frequencies, [{ ...slot, kind: "highshelf", frequency: 3500, gain: -9 }]),
      render([1000], [{ ...slot, kind: "compressor", threshold: -30, ratio: 8, mix: 0 }]),
      render([1000], [{ ...slot, kind: "compressor", threshold: -30, ratio: 8, mix: 0.5 }]),
      render([1000], [{ ...slot, kind: "compressor", threshold: -30, ratio: 8, mix: 1 }]),
    ]);
    const levels = samples.slice(0, 6).map((pcm) => frequencies.map((frequency) => {
      let real = 0;
      let imaginary = 0;
      for (let i = rate / 4; i < rate / 2; i++) {
        const angle = 2 * Math.PI * frequency * i / rate;
        real += pcm[i] * Math.cos(angle);
        imaginary += pcm[i] * Math.sin(angle);
      }
      return Math.hypot(real, imaginary) * 8 / rate;
    }));
    const comp = samples.slice(6).map((pcm) => measureSignalWindow(pcm.subarray(rate / 4)));
    const [dryComp, blended, wetComp] = samples.slice(6);
    const blendError = blended.reduce((error, sample, index) =>
      Math.max(error, Math.abs(sample - (dryComp[index] + wetComp[index]) / 2)), 0);
    const smooth = await render([6000], [{ ...slot, kind: "lowpass", frequency: 100 }], [
      { param: "mix", interpolation: "smooth", targetId: "effect", breakpoints: [{ beat: 0, value: 0 }, { beat: 2, value: 1 }] },
    ]);
    const mixEnvelope = [0.125, 0.25, 0.375].map((center) =>
      measureSignalWindow(smooth.subarray(Math.round((center - 0.002) * rate), Math.round((center + 0.002) * rate))).rmsDb);
    return { levels, comp, blendError, dryOnset: dryComp.findIndex((value) => Math.abs(value) > 0.0001), mixEnvelope };
  });
  const [dry, band, notch, param, low, high] = result.levels;
  expect(band[1] / dry[1]).toBeGreaterThan(0.9);
  expect(band[0] / dry[0]).toBeLessThan(0.1);
  expect(band[2] / dry[2]).toBeLessThan(0.1);
  expect(notch[1] / dry[1]).toBeLessThan(0.01);
  expect(notch[0] / dry[0]).toBeGreaterThan(0.9);
  expect(param[1] / dry[1]).toBeGreaterThan(2.6);
  expect(low[0] / dry[0]).toBeLessThan(0.45);
  expect(low[2] / dry[2]).toBeGreaterThan(0.9);
  expect(high[0] / dry[0]).toBeGreaterThan(0.9);
  expect(high[2] / dry[2]).toBeLessThan(0.5);
  const [dryComp, , wetComp] = result.comp;
  expect(dryComp.peakDb).toBeCloseTo(20 * Math.log10(0.2), 2);
  expect(Math.abs(wetComp.peakDb - dryComp.peakDb)).toBeGreaterThan(1);
  expect(result.blendError).toBeLessThan(0.00005);
  expect(Math.abs(result.dryOnset - 289)).toBeLessThanOrEqual(1);
  expect(dryComp.peakDb - dryComp.rmsDb).toBeCloseTo(3.01, 2);
  const dryRms = 20 * Math.log10(0.2 / Math.SQRT2);
  [0.84375, 0.5, 0.15625].forEach((dry, index) => {
    expect(Math.abs(result.mixEnvelope[index] - (dryRms + 20 * Math.log10(dry)))).toBeLessThan(0.35);
  });
  await testInfo.attach("insert-response-pcm", { body: JSON.stringify(result), contentType: "application/json" });
});
