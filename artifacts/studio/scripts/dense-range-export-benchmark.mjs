import { chromium } from "@playwright/test";
import { cpus, platform, release, totalmem } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { applyBenchmarkMobileProfile, benchmarkCpuThrottlingRate, benchmarkMobileContextOptions } from "./dense-range-mobile-profile.mjs";
import { measureBenchmarkRenderer, resolveBenchmarkRendererPid } from "./dense-range-renderer-memory.mjs";

const repetitions = Number(process.env.STUDIO_RANGE_BENCH_REPETITIONS ?? 3);
if (!Number.isInteger(repetitions) || repetitions < 1) {
  throw new Error("STUDIO_RANGE_BENCH_REPETITIONS must be a positive integer.");
}
const profile = process.env.STUDIO_RANGE_BENCH_PROFILE ?? "desktop";
const cpuThrottlingRate = benchmarkCpuThrottlingRate(profile);
const measureRendererMemory = process.env.STUDIO_RANGE_BENCH_RENDERER_MEMORY === "1";

const studio = fileURLToPath(new URL("../", import.meta.url));
const probe = "globalThis.__studioMappedExportBenchmark";
const cases = [
  { name: "ordered-attacks", notes: 16_384, retrigger: 4, sequencedReleases: false, shuffled: false },
  { name: "shuffled-attacks-and-releases", notes: 65_536, retrigger: 8, sequencedReleases: true, shuffled: true },
];

// Instrument the production scheduler in this loopback-only Vite process.
// Keep the probes at sort and yield boundaries rather than in the comparator.
const instrumentExport = {
  name: "dense-range-export-benchmark",
  enforce: "pre",
  configureServer(server) {
    server.middlewares.use("/__dense-range-export-benchmark", (_request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Dense range export benchmark</title>');
    });
  },
  transform(source, id) {
    if (!id.replaceAll("\\", "/").endsWith("/src/lib/audio/export.ts")) return;
    const schedule = /async function scheduleMappedExportNotes\([\s\S]*?\): Promise<void> \{\r?\n([\s\S]*?)\r?\n\}/;
    const sort = /\b(\w+)\.sort\(compareMappedArrangementEvents\);/g;
    const yieldBoundary = /await yieldToMain\(\);/g;
    const match = source.match(schedule);
    if (!match || !match[1].match(sort) || !match[1].match(yieldBoundary)) {
      throw new Error("Dense range benchmark needs updated scheduler probe anchors.");
    }
    const body = match[1]
      .replace(sort, (call, items) => `${probe}.sortStart(${items}.length); ${call} ${probe}.sortEnd();`)
      .replace(yieldBoundary, (call) => `${probe}.beforeYield(); ${call} ${probe}.afterYield();`);
    return {
      code: source.replace(schedule, (method) => method.replace(match[1],
        `${probe}.scheduleStart(); try {\n${body}\n} finally { ${probe}.scheduleEnd(); }`)),
      map: null,
    };
  },
};

const server = await createServer({
  configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
  root: studio,
  plugins: [instrumentExport],
  logLevel: "warn",
  server: { host: "127.0.0.1", strictPort: false, watch: null, hmr: false },
});
let browser;

try {
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("Expected a loopback Vite address.");
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    chromiumSandbox: true,
    args: ["--enable-precise-memory-info", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({ ...benchmarkMobileContextOptions(profile), serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${address.port}/__dense-range-export-benchmark`);
  const cdp = await context.newCDPSession(page);
  const mobile = await applyBenchmarkMobileProfile(cdp, profile);
  const supportsSchedulerPostTask = await page.evaluate(() => typeof globalThis.scheduler?.postTask === "function");
  const runs = [];
  await page.evaluate(installFixture, { ...cases[0], notes: 1024 });
  await page.evaluate(measureRange, "custom");
  await page.evaluate(inspectWav);
  const rendererPid = measureRendererMemory ? await resolveBenchmarkRendererPid(browser, page) : undefined;

  for (const fixture of cases) {
    await page.evaluate(installFixture, fixture);
    const samples = [];
    for (let run = 0; run < repetitions; run++) {
      await cdp.send("HeapProfiler.collectGarbage");
      const mode = run % 2 === 0 ? "custom" : "loop";
      const measured = rendererPid
        ? await measureBenchmarkRenderer(rendererPid, () => page.evaluate(measureRange, mode))
        : { value: await page.evaluate(measureRange, mode) };
      samples.push({
        ...measured.value,
        ...(measured.rendererMemory && { rendererMemory: measured.rendererMemory }),
        ...await page.evaluate(inspectWav),
      });
    }
    const expectedSources = fixture.sequencedReleases ? 8 : 4;
    if (samples.some((sample) => sample.wavSha256 !== samples[0].wavSha256 ||
        sample.sources !== expectedSources || sample.preNotePeak !== 0 || sample.peak === 0)) {
      throw new Error(`Non-deterministic, silent, or leaking WAV for ${fixture.name}: ${JSON.stringify(samples)}`);
    }
    runs.push({ ...fixture, samples });
  }
  console.log(JSON.stringify({
    host: { platform: platform(), release: release(), cpu: cpus()[0]?.model, logicalCpus: cpus().length, ramBytes: totalmem() },
    browser: browser.version(),
    profile,
    cpuThrottlingRate,
    supportsSchedulerPostTask,
    ...(mobile && { mobile }),
    runs,
  }, null, 2));
} finally {
  await browser?.close();
  await server.close();
}

async function installFixture(fixture) {
  const [{ defaultProject }, { renderProject }, { importSfz }, { instrumentWave },
    { normalizeInstrumentDefinition }, { DEFAULT_MASTER_BUS }] = await Promise.all([
    import("/src/store.ts"), import("/src/lib/audio/export.ts"), import("/src/lib/audio/instrumentImport.ts"),
    import("/tests/helpers/instrumentWaveFixture.ts"), import("/src/lib/audio/multisampleDefinition.ts"),
    import("/src/lib/audio/master-defaults.ts"),
  ]);

  const waves = [220, 310, 390, 470].map((hz, i) => ({ name: `attack-${i + 1}.wav`, hz }));
  const releases = fixture.sequencedReleases
    ? [510, 580, 660, 740].map((hz, i) => ({ name: `release-${i + 1}.wav`, hz }))
    : [];
  const regions = [
    "<global> sw_lokey=24 sw_hikey=25 sw_default=24 ampeg_release=0.008",
    ...waves.map(({ name }, i) => `<region> key=60 seq_length=4 seq_position=${i + 1} sample=${name}`),
    ...releases.map(({ name }) => `<region> key=60 trigger=release sample=${name}`),
  ];
  const installed = await importSfz(new File([regions.join("\n")], "Dense range fixture.sfz"),
    [...waves, ...releases].map(({ name, hz }) => instrumentWave(name, 0.12, [hz])));
  const input = installed.instrument.definition;
  const definition = normalizeInstrumentDefinition({
    ...input,
    zones: input.zones.map((zone) => zone.trigger === "release"
      ? { ...zone, sequence: { length: 4, position: releases.findIndex(({ name }) => name === zone.sampleId) + 1 } }
      : zone),
  });

  let seed = 0x124e6a2b;
  function shuffle(items) {
    if (!fixture.shuffled) return;
    for (let i = items.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [items[i], items[j]] = [items[j], items[i]];
    }
  }
  const notesPerClip = 512;
  const clipCount = fixture.notes / notesPerClip;
  const clips = Array.from({ length: clipCount }, (_, i) => {
    const notes = Array.from({ length: notesPerClip }, (_, j) => ({
      note: "C4", time: (j + 1) * 4 / (notesPerClip + 1), duration: 0.12,
      velocity: 0.5, microTiming: j % 9 * 0.0005, retrigger: fixture.retrigger,
    }));
    shuffle(notes);
    return { id: `history-${i}`, start: i * 4, length: 4, notes };
  });
  shuffle(clips);
  const rangeStart = clipCount * 4 + 4;
  clips.push({ id: "overlapping-history", start: rangeStart - 0.25, length: 1, notes: [
    { note: "C4", time: 0.1, duration: 0.55, velocity: 0.55, retrigger: fixture.retrigger },
  ] });
  clips.push({ id: "range", start: rangeStart, length: 2, notes: [0.25, 0.75, 1.25, 1.75].map((time) => ({
    note: "C4", time, duration: 0.22, velocity: 0.65,
  })) });
  const project = defaultProject();
  const piano = project.tracks.find((track) => track.kind === "piano");
  if (!piano) throw new Error("Default project must have a piano track.");
  globalThis.__studioDenseRangeFixture = {
    renderProject,
    rangeStart,
    project: {
      ...project, id: "dense-range-benchmark", name: "Dense range benchmark", bpm: 120,
      bars: Math.ceil((rangeStart + 4) / 4), loopEnabled: true, loopStartBeat: rangeStart, loopEndBeat: rangeStart + 2,
      masterVolume: 1, masterBus: { ...DEFAULT_MASTER_BUS, glueEnabled: false }, globalGroove: undefined,
      samples: installed.samples,
      tracks: [{
        ...piano, id: "dense-mapped-track", armed: false, muted: false, solo: false, volume: 0.85,
        presetId: undefined, sampleInstrument: { ...installed.instrument, definition }, sound: undefined,
        groove: undefined, automationLanes: [], audioClips: [], fx: { reverb: 0, delay: 0, filter: 1 },
        fxRack: {}, sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
        noteClips: clips,
      }],
    },
  };
}

async function measureRange(mode) {
  const { renderProject, rangeStart, project } = globalThis.__studioDenseRangeFixture;
  const { performance } = globalThis;
  const heapBytes = () => performance.memory.usedJSHeapSize;
  const baselineHeapBytes = heapBytes();
  let peakHeapBytes = baselineHeapBytes;
  const sampleHeap = () => { peakHeapBytes = Math.max(peakHeapBytes, heapBytes()); };
  let planningStart;
  let sliceStart;
  let sortStart;
  let yieldStarted;
  const metrics = { planningMs: 0, maxPlanningSliceMs: 0, sortCalls: 0, totalSortMs: 0, maxSortMs: 0,
    largestSortItems: 0, planningYields: 0, planningYieldWaitMs: 0 };
  function endSlice() {
    metrics.maxPlanningSliceMs = Math.max(metrics.maxPlanningSliceMs, performance.now() - sliceStart);
    sampleHeap();
  }
  globalThis.__studioMappedExportBenchmark = {
    scheduleStart() { planningStart = sliceStart = performance.now(); },
    scheduleEnd() { endSlice(); metrics.planningMs = performance.now() - planningStart; },
    sortStart(items) {
      metrics.sortCalls++;
      metrics.largestSortItems = Math.max(metrics.largestSortItems, items);
      sampleHeap();
      sortStart = performance.now();
    },
    sortEnd() {
      const elapsed = performance.now() - sortStart;
      metrics.totalSortMs += elapsed;
      metrics.maxSortMs = Math.max(metrics.maxSortMs, elapsed);
      sampleHeap();
    },
    beforeYield() {
      metrics.planningYields++;
      endSlice();
      yieldStarted = performance.now();
    },
    afterYield() {
      sliceStart = performance.now();
      metrics.planningYieldWaitMs += sliceStart - yieldStarted;
    },
  };

  const proto = OfflineAudioContext.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "createBufferSource");
  const createBufferSource = proto.createBufferSource;
  let sources = 0;
  proto.createBufferSource = function () {
    sources++;
    return createBufferSource.call(this);
  };
  const options = mode === "loop" ? { loopOnly: true } : { customStartBeat: rangeStart, customEndBeat: rangeStart + 2 };
  const start = performance.now();
  let result;
  try {
    result = await renderProject(project, "wav", sampleHeap, options);
  } finally {
    if (descriptor) Object.defineProperty(proto, "createBufferSource", descriptor);
    else Reflect.deleteProperty(proto, "createBufferSource");
    delete globalThis.__studioMappedExportBenchmark;
  }
  const elapsedMs = performance.now() - start;
  sampleHeap();
  if (metrics.sortCalls === 0 || metrics.planningMs === 0 || result.route !== "native-wav") {
    throw new Error("The mapped native WAV scheduler was not measured.");
  }
  globalThis.__studioRangeBenchmarkWav = result.blob;
  return { mode, sources, elapsedMs, baselineHeapBytes, peakHeapBytes, peakHeapDeltaBytes: peakHeapBytes - baselineHeapBytes,
    ...metrics };
}

async function inspectWav() {
  const blob = globalThis.__studioRangeBenchmarkWav;
  delete globalThis.__studioRangeBenchmarkWav;
  const wav = await blob.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", wav);
  const wavSha256 = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const pcm = new DataView(wav, 44);
  let peak = 0;
  let preNotePeak = 0;
  for (let offset = 0; offset < pcm.byteLength; offset += 2) {
    const magnitude = Math.abs(pcm.getInt16(offset, true));
    peak = Math.max(peak, magnitude);
    if (offset < 0.1 * 44_100 * 2 * 2) preNotePeak = Math.max(preNotePeak, magnitude);
  }
  return { preNotePeak, peak, wavSha256 };
}
