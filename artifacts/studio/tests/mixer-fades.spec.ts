import { expect, test } from "@playwright/test";

test("an interrupted mixer fade keeps every sample up to the reversal", async ({ page }, testInfo) => {
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  const results = await page.evaluate(async () => {
    const { createMixerFade, setMixerFade } = await import("/src/lib/audio/mixerTransitions.ts");
    const rate = 48_000;
    const start = 1152;
    const duration = 576; // 12 ms
    const nativeHold = typeof AudioParam.prototype.cancelAndHoldAtTime === "function";
    const trials = [];
    const edits = [
      ...[0, 144, 288, 432, 576, 720].map(offset => ({ offset, repeat: false, hold: 0 })),
      { offset: 288, repeat: true, hold: 0 },
      { offset: 576, repeat: true, hold: 0 },
      { offset: 144, repeat: false, hold: 384 },
    ];
    for (const fallback of nativeHold ? [false, true] : [true]) {
      for (const { offset, repeat, hold } of edits) {
        const interrupt = start + offset;
        const reverse = interrupt + hold;
        const context = new OfflineAudioContext(2, 3072, rate);
        const stereo = context.createChannelMerger(2);
        stereo.connect(context.destination);
        const source = context.createConstantSource();
        for (const initial of [0, 1]) {
          const gate = context.createGain();
          source.connect(gate).connect(stereo, 0, initial);
          const param = gate.gain;
          if (fallback && nativeHold) Object.defineProperty(param, "cancelAndHoldAtTime", { value: undefined });
          param.value = initial;
          const fade = createMixerFade(initial);
          setMixerFade(param, fade, 1 - initial, start / rate);
          // Delay compensation can hold both gains while a replacement path fills.
          if (hold) setMixerFade(param, fade, initial ? 0.75 : 0.25, interrupt / rate, 0);
          // Two UI edits can target the same future audio frame.
          if (repeat) setMixerFade(param, fade, 0.5, reverse / rate);
          setMixerFade(param, fade, initial, reverse / rate);
        }
        source.start();
        const rendered = await context.startRendering();
        const left = rendered.getChannelData(0);
        const right = rendered.getChannelData(1);
        const peak = Math.min(offset / duration, 1);
        let error = 0, sumError = 0, step = 0;
        for (let i = 0; i < left.length; i++) {
          const expected = i < reverse
            ? Math.max(0, Math.min(peak, (i - start) / duration))
            : peak * Math.max(0, 1 - (i - reverse) / duration);
          error = Math.max(error, Math.abs(left[i] - expected), Math.abs(right[i] - (1 - expected)));
          sumError = Math.max(sumError, Math.abs(left[i] + right[i] - 1));
          if (i) step = Math.max(step, Math.abs(left[i] - left[i - 1]), Math.abs(right[i] - right[i - 1]));
        }
        trials.push({ native: !fallback, offset, repeat, hold, error, step, sumError });
      }
    }
    return trials;
  });
  await testInfo.attach("mixer-fades", { body: JSON.stringify(results), contentType: "application/json" });
  expect(results.filter(row => !row.native)).toHaveLength(9);
  for (const trial of results) {
    expect.soft(trial.error, JSON.stringify(trial)).toBeLessThan(0.00001);
    expect.soft(trial.sumError).toBeLessThan(0.00001);
    expect.soft(trial.step).toBeLessThan(0.00175);
  }
});
