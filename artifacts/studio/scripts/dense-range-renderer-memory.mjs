import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const sampleIntervalMs = 15;

export async function resolveBenchmarkRendererPid(browser, page) {
  const session = await browser.newBrowserCDPSession();
  const marker = `studio-range-bench-${randomUUID()}`;
  const markedPids = new Set();
  session.on("Tracing.dataCollected", ({ value }) => {
    for (const event of value) {
      if (event.name === marker && event.cat === "blink.user_timing") markedPids.add(event.pid);
    }
  });
  const complete = new Promise((resolve) => session.once("Tracing.tracingComplete", resolve));
  try {
    await session.send("Tracing.start", { traceConfig: { includedCategories: ["blink.user_timing"] } });
    try {
      await page.evaluate((name) => {
        performance.mark(name);
        performance.clearMarks(name);
      }, marker);
    } finally {
      await session.send("Tracing.end");
      await complete;
    }
    const [pid] = markedPids;
    const { processInfo } = await session.send("SystemInfo.getProcessInfo");
    if (markedPids.size !== 1 || !processInfo.some((process) => process.type === "renderer" && process.id === pid)) {
      throw new Error("Could not identify the benchmark page's Chrome renderer process.");
    }
    return pid;
  } finally {
    await session.detach();
  }
}

const windowsSampler = `
$ErrorActionPreference = 'Stop'
$renderer = [System.Diagnostics.Process]::GetProcessById([int]$env:STUDIO_BENCH_RENDERER_PID)
$stopPath = $env:STUDIO_BENCH_RENDERER_STOP_PATH
$interval = [int]$env:STUDIO_BENCH_RENDERER_INTERVAL_MS
$clock = [System.Diagnostics.Stopwatch]::StartNew()
function Write-Reading {
  $renderer.Refresh()
  [Console]::WriteLine(('{0},{1},{2},{3}' -f $renderer.WorkingSet64, $renderer.PeakWorkingSet64, $renderer.PrivateMemorySize64, $clock.ElapsedMilliseconds))
}
Write-Reading
while (-not [System.IO.File]::Exists($stopPath)) {
  [System.Threading.Thread]::Sleep($interval)
  Write-Reading
}
Write-Reading
`;

export async function measureBenchmarkRenderer(pid, runExport) {
  if (process.platform !== "win32") {
    throw new Error("Renderer working-set measurement is available on Windows.");
  }
  const scratch = await mkdtemp(join(tmpdir(), "studio-range-bench-"));
  const stopPath = join(scratch, "stop");
  const samples = [];
  let errors = "";
  let markReady;
  const ready = new Promise((resolve) => { markReady = resolve; });
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", windowsSampler], {
    windowsHide: true,
    timeout: 180_000,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      STUDIO_BENCH_RENDERER_PID: String(pid),
      STUDIO_BENCH_RENDERER_STOP_PATH: stopPath,
      STUDIO_BENCH_RENDERER_INTERVAL_MS: String(sampleIntervalMs),
    },
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => { errors += chunk; });
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (!/^\d+,\d+,\d+,\d+$/.test(line)) return;
    samples.push(line.split(",").map(Number));
    if (samples.length === 1) markReady(null);
  });
  const done = new Promise((resolve) => {
    child.once("error", (error) => resolve(error));
    child.once("close", (code) => resolve(code === 0 ? null : new Error(`Renderer sampler exited with code ${code}. ${errors.trim()}`)));
  });
  let value;
  try {
    const failure = await Promise.race([ready, done]);
    if (failure) throw failure;
    if (samples.length === 0) throw new Error("Renderer sampler exited before taking a baseline.");
    value = await runExport();
  } finally {
    try {
      if (child.exitCode === null) await writeFile(stopPath, "");
    } catch (error) {
      child.kill();
      throw error;
    } finally {
      await done;
      await rm(stopPath, { force: true });
      await rmdir(scratch);
    }
  }
  const failure = await done;
  if (failure) throw failure;
  if (samples.length < 3) throw new Error("Renderer measurement needs at least one sample during export.");
  const [baselineWorkingSetBytes, kernelPeakWorkingSetBeforeBytes, baselinePrivateBytes] = samples[0];
  const maxSampleGapMs = Math.max(...samples.slice(1).map((sample, index) => sample[3] - samples[index][3]));
  return {
    value,
    rendererMemory: {
      pid, nominalSampleIntervalMs: sampleIntervalMs, sampleCount: samples.length, maxSampleGapMs,
      baselineWorkingSetBytes,
      sampledPeakWorkingSetBytes: Math.max(...samples.map(([workingSet]) => workingSet)),
      kernelPeakWorkingSetBeforeBytes,
      kernelPeakWorkingSetAfterBytes: samples.at(-1)[1],
      baselinePrivateBytes,
      sampledPeakPrivateBytes: Math.max(...samples.map(([, , privateBytes]) => privateBytes)),
    },
  };
}
