import { devices } from "@playwright/test";

const mobileDevice = devices["Pixel 7"];

export function benchmarkCpuThrottlingRate(profile) {
  if (profile === "desktop") return 1;
  if (profile === "mobile") return 4;
  throw new Error("STUDIO_RANGE_BENCH_PROFILE must be desktop or mobile.");
}

export function benchmarkMobileContextOptions(profile) {
  if (benchmarkCpuThrottlingRate(profile) === 1) return {};
  const { defaultBrowserType, ...options } = mobileDevice;
  return options;
}

export async function applyBenchmarkMobileProfile(cdp, profile) {
  const rate = benchmarkCpuThrottlingRate(profile);
  if (rate === 1) return;

  const { result } = await cdp.send("Runtime.evaluate", {
    expression: "({ width: innerWidth, height: innerHeight, touchPoints: navigator.maxTouchPoints, dpr: devicePixelRatio })",
    returnByValue: true,
  });
  const actual = result.value;
  if (actual?.width !== mobileDevice.viewport.width || actual.height !== mobileDevice.viewport.height ||
      !(actual.touchPoints > 0) || actual.dpr !== mobileDevice.deviceScaleFactor) {
    throw new Error(`Expected a Pixel 7 mobile viewport and touch input. Received ${JSON.stringify(actual)}.`);
  }

  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  return actual;
}
