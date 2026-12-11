import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("native amp voicings add real harmonics, shape tone, and expose gain automation", async ({ page }, testInfo) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const measured = await page.evaluate(async () => {
    const { AMP_PRESETS, ampParameterToNative, createAmpProcessing } = await import("/src/lib/audio/ampProcessing.ts");
    type Settings = Record<keyof typeof AMP_PRESETS.Clean, number>;
    async function render(settings: Settings, tones: number[][], amplitude: number, rate = 48_000, automate = false, dispose = false) {
      const context = new OfflineAudioContext(tones.length, rate, rate);
      const amp = createAmpProcessing(context);
      for (const parameter of Object.keys(amp.params) as (keyof Settings)[]) {
        amp.params[parameter].setValueAtTime(ampParameterToNative(parameter, settings[parameter]), 0);
      }
      if (automate) {
        amp.params.gain.setValueAtTime(ampParameterToNative("gain", settings.gain), 0.4);
        amp.params.gain.linearRampToValueAtTime(ampParameterToNative("gain", settings.gain - 12), 0.6);
      }
      const source = context.createBufferSource();
      const buffer = context.createBuffer(tones.length, rate, rate);
      for (let channel = 0; channel < tones.length; channel++) {
        const wave = buffer.getChannelData(channel);
        for (let frame = 0; frame < rate; frame++) {
          // Original deterministic tones, with no recorded material or IR.
          const envelope = Math.min(1, frame / 1024, (rate - frame - 1) / 1024);
          wave[frame] = amplitude * envelope * tones[channel].reduce((sum, hz) => sum + Math.sin(2 * Math.PI * hz * frame / rate), 0);
        }
      }
      source.buffer = buffer;
      source.connect(amp.input);
      amp.output.connect(context.destination);
      if (dispose) amp.dispose();
      source.start();
      return context.startRendering();
    }
    function projection(buffer: AudioBuffer, hz: number, channel = 0, from = 0.2, to = 0.6) {
      const wave = buffer.getChannelData(channel);
      const start = Math.round(from * buffer.sampleRate);
      const end = Math.round(to * buffer.sampleRate);
      let real = 0;
      let imaginary = 0;
      for (let frame = start; frame < end; frame++) {
        const phase = 2 * Math.PI * hz * frame / buffer.sampleRate;
        real += wave[frame] * Math.cos(phase);
        imaginary += wave[frame] * Math.sin(phase);
      }
      return 2 * Math.hypot(real, imaginary) / (end - start);
    }
    const [clean, crunch, highGain, cleanBassProbe, bassProbe, opened, dark, automated, silence, disposed, stereo] = await Promise.all([
      render(AMP_PRESETS.Clean, [[200]], 0.45),
      render(AMP_PRESETS.Crunch, [[200]], 0.45),
      render(AMP_PRESETS["High gain"], [[200]], 0.45),
      render(AMP_PRESETS.Clean, [[55, 850]], 0.1),
      render(AMP_PRESETS.Bass, [[55, 850]], 0.1),
      render(AMP_PRESETS.Clean, [[3600]], 0.1, 44_100),
      render({ ...AMP_PRESETS.Clean, frequency: 800 }, [[3600]], 0.1, 44_100),
      render(AMP_PRESETS.Clean, [[200]], 0.12, 48_000, true),
      render(AMP_PRESETS["High gain"], [[], []], 0),
      render(AMP_PRESETS.Clean, [[200]], 0.45, 48_000, false, true),
      render(AMP_PRESETS.Crunch, [[220], [375]], 0.18),
    ]);
    const harmonics = (buffer: AudioBuffer) => {
      const fundamental = projection(buffer, 200);
      return { fundamental, even: projection(buffer, 400) / fundamental, odd: projection(buffer, 600) / fundamental };
    };
    const peak = (buffer: AudioBuffer) => {
      let amplitude = 0;
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        for (const value of buffer.getChannelData(channel)) amplitude = Math.max(amplitude, Math.abs(value));
      }
      return amplitude;
    };
    return {
      clean: harmonics(clean), crunch: harmonics(crunch), highGain: harmonics(highGain),
      cleanBassBalance: projection(cleanBassProbe, 55) / projection(cleanBassProbe, 850),
      bassBalance: projection(bassProbe, 55) / projection(bassProbe, 850),
      darkRatio: projection(dark, 3600) / projection(opened, 3600),
      gainRatio: projection(automated, 200, 0, 0.7, 0.9) / projection(automated, 200, 0, 0.15, 0.35),
      silence: peak(silence), disposed: peak(disposed), highGainPeak: peak(highGain),
      stereoLeak: Math.max(projection(stereo, 375, 0), projection(stereo, 220, 1)),
    };
  });

  expect(measured.clean.fundamental).toBeGreaterThan(0.18);
  expect(measured.clean.even).toBeLessThan(0.04);
  expect(measured.clean.odd).toBeLessThan(0.015);
  expect(measured.crunch.even).toBeGreaterThan(measured.clean.even * 2);
  expect(measured.crunch.odd).toBeGreaterThan(measured.clean.odd * 5);
  expect(measured.highGain.odd).toBeGreaterThan(measured.crunch.odd * 1.25);
  expect(measured.highGainPeak).toBeLessThan(1);
  expect(measured.bassBalance).toBeGreaterThan(measured.cleanBassBalance * 1.8);
  expect(measured.darkRatio).toBeLessThan(0.15);
  expect(measured.gainRatio).toBeCloseTo(10 ** (-12 / 20), 2);
  expect(measured.silence).toBe(0);
  expect(measured.disposed).toBe(0);
  expect(measured.stereoLeak).toBeLessThan(0.0001);
  await testInfo.attach("amp-pcm-measurements", { body: JSON.stringify(measured, null, 2), contentType: "application/json" });
});
