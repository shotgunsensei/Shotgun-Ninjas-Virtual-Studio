// Opt-in production stress probe. See docs/STUDIO_STRESS.md.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cpus, totalmem } from "node:os";
import { chromium } from "@playwright/test";
import { createStaticReleaseServer, readDeployment } from "./static-release-server.mjs";

// Touch trials import via the desktop fixture loader before resizing.
// Report the observed layout separately from physical device acceptance.
const surface = process.env.STUDIO_BENCH_SURFACE ?? "desktop";
assert.ok(["phone", "tablet", "desktop"].includes(surface), "Choose desktop, phone or tablet");
const phone = surface === "phone";
const touch = surface !== "desktop";
const importViewport = { width: 1440, height: 980 };
const viewport = phone ? { width: 390, height: 844 }
  : touch ? { width: 1024, height: 768 } : importViewport;
const action = (locator) => touch ? locator.tap() : locator.click();
const projectAction = (page, name) => page.getByRole("navigation", { name: "Project actions", exact: true })
  .getByRole("button", { name, exact: true });

const mode = process.argv[2];
const stemMix = mode === "mix-wav";
assert.ok(["playback", "wav", "mix-wav"].includes(mode), "Specify playback, wav or mix-wav");
const seconds = Number(process.argv[3] || (stemMix ? 4 : 600));
if (stemMix) assert.equal(seconds, 4, "The multitrack fixture has four seconds of source audio");
else assert.ok(Number.isInteger(seconds) && seconds >= 10 && seconds <= (mode === "wav" ? 3600 : 1200) && seconds % 2 === 0);
const output = resolve(process.argv[4] || `studio-${mode}-${Date.now()}.json`);
const root = resolve(import.meta.dirname, "../../..");
const deployment = readDeployment(readFileSync(join(root, ".replit"), "utf8"), root);
if (process.env.STUDIO_BENCH_BUILD) deployment.publicDir = resolve(process.env.STUDIO_BENCH_BUILD);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const manifest = () => hash(readFileSync(join(deployment.publicDir, "studio-release-assets.json")));
const result = {
  mode,
  seconds,
  surface,
  importViewport,
  viewport,
  hasTouch: touch,
  qualification: touch ? "Desktop Chromium responsive viewport with emulated touch. No physical device."
    : "Desktop Chromium control.",
  manifest: manifest(),
  start: new Date(),
  os: process.platform,
  cpu: cpus()[0].model,
  logicalProcessors: cpus().length,
  installedRamGiB: Math.round(totalmem() / 1024 ** 3),
  errors: [],
  consoleErrors: [],
};
const save = () => writeFileSync(output, JSON.stringify(result, null, 2) + "\n");
const tracks = Number(process.env.STUDIO_BENCH_TRACKS ?? 128);
assert.ok([8,16,32,64,128].includes(tracks), "Choose 8, 16, 32, 64 or 128 playback tracks");
const frequencies = Array.from({ length: tracks }, (_, i) => 224 + 32 * i);
const inserts = mode === "playback" && process.env.STUDIO_BENCH_INSERTS === "1";
result.compressorTracks = inserts ? frequencies.length : 0;
const synths = mode === "playback" && process.env.STUDIO_BENCH_SYNTHS === "1";
result.synthTracks = synths ? 8 : 0;
const rapidMixer = mode === "playback" && process.env.STUDIO_BENCH_RAPID_MIXER === "1";
if (rapidMixer) result.mixerPauseMs = 1000;

// Four seconds at 12 kHz. Every channel gets one exact, separate frequency.
function tone(frequency, index) {
  const rate = 12000,
    samples = 4 * rate;
  const bytes = Buffer.alloc(44 + 2 * samples);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(samples * 2, 40);
  for (let j = 0; j < samples; ++j) {
    bytes.writeInt16LE(
      Math.round(3000 * Math.sin(2 * Math.PI * ((j * frequency) / rate + (index * index) / 256))),
      44 + j * 2,
    );
  }
  return bytes.toString("base64");
}

function projectFixture() {
  const playback = mode === "playback" || stemMix;
  const bars = playback ? 2 : seconds / 2;
  const tracks = Array.from({ length: playback ? frequencies.length : 4 }, (_, i) => {
    const id = "channel-" + i;
    const layer = i < result.synthTracks;
    return {
      id,
      name: "Test " + i,
      kind: playback && !layer ? "vocals" : "piano",
      preset: layer ? "synth" : playback ? "clean" : "grand",
      volume: playback ? 0.1 : 0.35,
      pan: 0,
      muted: false,
      solo: false,
      armed: false,
      fx: { reverb: 0, delay: 0, filter: 1 },
      fxRack: inserts ? { compressor: { enabled: true, amount: 0.6, preset: "custom" } } : {},
      sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
      audioClips: playback
        ? [
            {
              id: "take-" + i,
              blobKey: "source-" + i,
              name: id + ".wav",
              start: 0,
              durationSec: 4,
              mimeType: "audio/wav",
              base64: tone(frequencies[i], i),
            },
          ]
        : [],
      noteClips: playback && !layer
        ? []
        : [
            {
              id: "pattern-" + i,
              start: 0,
              length: bars * 4,
              name: "Pulse",
              notes: Array.from({ length: bars * 2 }, (_, j) => ({
                time: 2 * j + (layer ? i / 8 : i / 2),
                duration: 1.5,
                note: (layer ? ["A1", "E2", "A2", "C3"] : ["C3", "G3", "C4", "E4"])[(j + i) % 4],
                velocity: layer ? 0.18 : 0.6,
              })),
            },
          ],
    };
  });
  const name = "Studio " + mode + " benchmark";
  return {
    format: "shotgun-ninjas-studio-project",
    version: 1,
    project: {
      id: "benchmark",
      name,
      bpm: 120,
      bars,
      loopEnabled: playback && !stemMix,
      loopStartBeat: 0,
      loopEndBeat: bars * 4,
      countIn: false,
      metronome: false,
      masterVolume: 0.6,
      midiMappings: [],
      tracks,
      updatedAt: 1,
    },
  };
}

function setup({ latencyMode, inserts, synths }) {
  if (synths) {
    const start = OscillatorNode.prototype.start;
    window.oscillatorStarts = 0;
    OscillatorNode.prototype.start = function (...args) {
      if (this.context instanceof AudioContext) window.oscillatorStarts++;
      return Reflect.apply(start, this, args);
    };
  }
  if (inserts) {
    const create = AudioContext.prototype.createDynamicsCompressor;
    window.compressorCount = 0;
    AudioContext.prototype.createDynamicsCompressor = function () {
      window.compressorCount++;
      return create.call(this);
    };
  }
  localStorage.setItem("studio.onboardingShown", "1");
  localStorage.setItem(
    "studio.settings.v1",
    JSON.stringify({ latencyMode, uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: true }),
  );
  Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: undefined });
  // A side tap on the destination feed. Preserve every existing connection and clock.
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (...args) {
    const target = args[0];
    const out = Reflect.apply(connect, this, args);
    if (target instanceof AudioDestinationNode && target.context instanceof AudioContext) {
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 8192;
      analyser.smoothingTimeConstant = 0;
      Reflect.apply(connect, this, [analyser]);
      (window.probes ??= []).push(analyser);
    }
    return out;
  };
}

// Measure the post-master frequencies in real Web Audio, independent of the track count UI.
function startMonitoring({ targets, phone }) {
  const drawer = '[role="dialog"][data-vaul-drawer]';
  const firstMute = "[data-console-strips] [aria-label='Mute Test 0']";
  const mixerVisible = () => !!document.querySelector(phone
    ? drawer + " [data-console-strips]" : "button[aria-label='Hide mixer']");
  // Desktop retains click-to-paint. A touch dismissal can remove the overlay
  // before a click is dispatched. Measure it from the real pointerdown.
  const markPaint = (open, e) => {
    window.mixerDelay = null;
    window.mixerOpen = open;
    window.mixerEvent = e.type;
    const painted = () => {
      let ready;
      if (phone) {
        const mute = document.querySelector(drawer + '[data-state="open"] ' + firstMute);
        ready = open ? mute && mute.getBoundingClientRect().top < window.innerHeight
          : !document.querySelector("[data-vaul-drawer], [data-vaul-overlay]") &&
            document.querySelector('nav[aria-label="Project actions"]');
      } else {
        ready = open ? document.querySelector(firstMute) : document.querySelector("button[aria-label='Show mixer']");
      }
      if (ready) requestAnimationFrame(() => { window.mixerDelay = performance.now() - e.timeStamp; });
      else requestAnimationFrame(painted);
    };
    requestAnimationFrame(painted);
  };
  function click(e) {
    const button = e.target.closest("button");
    if (phone) {
      if (button?.closest('nav[aria-label="Project actions"]') && button.textContent.trim() === "Mixer")
        markPaint(true, e);
      return;
    }
    const label = button?.getAttribute("aria-label");
    if (label === "Show mixer" || label === "Hide mixer") markPaint(label === "Show mixer", e);
  }
  function backdrop(e) {
    if (e.target.closest("[data-vaul-overlay]") && mixerVisible()) markPaint(false, e);
  }
  document.addEventListener("click", click, true);
  if (phone) window.addEventListener("pointerdown", backdrop, true);
  const state = (window.measurement = {
    ticks: 0,
    transportErrors: 0,
    allPresent: 0,
    histogram: {},
    worstGapMs: 0,
    maxLevelDb: -Infinity,
    missedByTrack: targets.map(() => 0),
    worstLongTaskMs: 0,
    longTasks: 0,
    maxJsHeapBytes: 0,
    positions: [],
  });
  const buffers = (window.probes ?? []).map((probe) => ({
    probe,
    data: new Float32Array(probe.frequencyBinCount),
    initial: probe.context.currentTime,
    stats: probe.context.playbackStats?.toJSON?.(),
    totalTones: 0, glitches: [], missed: 0,
  }));
  state.tapCount = buffers.length;
  const observed = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      state.worstLongTaskMs = Math.max(state.worstLongTaskMs, entry.duration);
      state.longTasks++;
    }
  });
  observed.observe({ type: "longtask" });
  let previous = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    state.worstGapMs = Math.max(state.worstGapMs, now - previous);
    previous = now;
    state.maxJsHeapBytes = Math.max(state.maxJsHeapBytes, performance.memory?.usedJSHeapSize ?? 0);
    const status = window.__SN_AUDIO_ENGINE_STATUS__.playback();
    if (status.transportState !== "started" || status.contextState !== "running") state.transportErrors++;
    state.maxLevelDb = Math.max(state.maxLevelDb, ...status.masterLevels.peakDb);
    if (state.ticks % 5 === 0) state.positions.push(Number(status.positionBeats.toFixed(3)));
    let best = [];
    for (const tap of buffers) {
      const { probe, data } = tap;
      const events = probe.context.playbackStats?.underrunEvents;
      if (events > tap.stats?.underrunEvents + tap.missed) {
        tap.missed = events - tap.stats.underrunEvents;
        if (tap.glitches.length < 200) tap.glitches.push({
          seconds: +(probe.context.currentTime - tap.initial).toFixed(2),
          beat: +status.positionBeats.toFixed(2), total: tap.missed,
          mixer: mixerVisible(),
        });
      }
      probe.getFloatFrequencyData(data);
      const scale = probe.fftSize / probe.context.sampleRate;
      const heard = targets.map((hz) => {
        const bin = Math.round(hz * scale);
        return (
          data[bin] > -75 &&
          data[bin] > Math.max(data[Math.round((hz - 16) * scale)], data[Math.round((hz + 16) * scale)]) + 9
        );
      });
      tap.totalTones += heard.filter(Boolean).length;
      if (heard.filter(Boolean).length >= best.filter(Boolean).length) best = heard;
    }
    const n = best.filter(Boolean).length;
    for (let i = 0; i < targets.length; ++i) if (!best[i]) state.missedByTrack[i]++;
    state.histogram[n] = (state.histogram[n] ?? 0) + 1;
    if (n === targets.length) state.allPresent++;
    state.ticks++;
  }, 200);
  window.finishMonitoring = () => {
    clearInterval(timer);
    document.removeEventListener("click", click, true);
    if (phone) window.removeEventListener("pointerdown", backdrop, true);
    observed.disconnect();
    const tap = buffers.sort((a, b) => b.totalTones - a.totalTones)[0];
    if (!tap) return state;
    const context = tap.probe.context;
    const stats = context.playbackStats?.toJSON?.();
    return {
      ...state,
      glitches: tap.glitches,
      baseLatency: context.baseLatency, outputLatency: context.outputLatency,
      quantumFrames: context.renderQuantumSize ?? null,
      rate: context.sampleRate,
      clockSeconds: context.currentTime - tap.initial,
      underruns: stats ? stats.underrunEvents - tap.stats.underrunEvents : null,
      underrunSeconds: stats ? stats.underrunDuration - tap.stats.underrunDuration : null,
    };
  };
}

async function selectSurface(page, name) {
  const began = performance.now();
  if (touch) await page.setViewportSize(viewport);
  // 1024 is the first full shell width in use-mobile.tsx. A 1024x768
  // touch trial uses the inline mixer, not the 600..1023 tablet drawer.
  await page.getByRole("group", { name: phone ? "Phone transport" : "Playback controls", exact: true }).waitFor();
  if (phone) {
    await projectAction(page, "Mixer").waitFor();
    assert.equal(await page.getByRole("textbox", { name: "Project name", exact: true }).inputValue(), name);
  } else {
    await page.locator("#studio-main-content").waitFor();
    assert.equal(await page.getByTestId("project-name-input").inputValue(), name);
  }
  result.layout = await page.evaluate(async () => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    return {
      width: innerWidth, height: innerHeight, maxTouchPoints: navigator.maxTouchPoints,
      devicePixelRatio, coarsePointer: matchMedia("(pointer: coarse)").matches,
      shell: document.querySelector('[aria-label="Phone transport"]') ? "phone" :
        document.querySelector("#workspace-editor, #workspace-browser, #workspace-inspector") ? "inline" : "drawer",
    };
  });
  result.layoutMs = Math.round(performance.now() - began);
  assert.equal(result.layout.width, viewport.width);
  assert.equal(result.layout.height, viewport.height);
  assert.equal(result.layout.shell, phone ? "phone" : "inline", "Unexpected responsive shell");
  if (touch) assert.ok(result.layout.maxTouchPoints > 0, "Touch emulation missing");
  console.log("surface", surface, result.layout);
}

async function playback(page) {
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const transport = page.getByRole("group", { name: phone ? "Phone transport" : "Playback controls", exact: true });
  const play = transport.getByRole("button", { name: "Play", exact: true });
  const stop = transport.getByRole("button", { name: "Stop", exact: true });
  const show = phone ? projectAction(page, "Mixer") : btn("Show mixer");
  const hide = btn("Hide mixer");
  const dialog = page.getByRole("dialog", { name: "Mixer", exact: true });
  async function closeMixer() {
    if (phone) {
      // MobileStudio has no close button. Vaul leaves the top 15% clear.
      const overlay = page.locator("[data-vaul-overlay]");
      await overlay.tap({ position: { x: Math.floor(viewport.width / 2), y: 12 } });
      await page.locator("[data-vaul-drawer]").waitFor({ state: "detached" });
      await overlay.waitFor({ state: "detached" });
    } else await action(hide);
    await show.waitFor();
  }
  if (!phone && await hide.isVisible()) await closeMixer();
  await show.waitFor();
  const enabledAt = performance.now();
  await action(btn("Tap to Enable Audio"));
  await action(play);
  await page.waitForFunction(
    () => window.__SN_AUDIO_ENGINE_STATUS__?.playback().transportState === "started",
  );
  result.startupMs = performance.now() - enabledAt;
  await page.waitForTimeout(850);
  result.voices = await page.evaluate(() => window.__SN_AUDIO_ENGINE_STATUS__.voiceModes().counts);
  if (inserts) {
    result.compressorNodesCreated = await page.evaluate(() => window.compressorCount);
    assert.ok(result.compressorNodesCreated >= frequencies.length, "Missing compressor inserts");
  }
  const initialStarts = synths ? await page.evaluate(() => window.oscillatorStarts) : 0;
  await page.evaluate(startMonitoring, { targets: frequencies, phone });
  const began = performance.now();
  const toggles = (result.mixer = []);
  console.log("playing", result.voices);
  while (performance.now() - began < seconds * 1000) {
    await page.waitForTimeout(
      Math.min(rapidMixer ? 1000 : 15000, seconds * 250, Math.max(0, seconds * 1000 - (performance.now() - began))),
    );
    if (performance.now() - began >= seconds * 1000) break;
    const tick = performance.now();
    const open = toggles.length % 2 === 0;
    if (open) {
      await action(show);
      if (phone) await dialog.waitFor();
      const strips = (phone ? dialog : page).locator("[data-console-strips] [data-testid^='channel-strip-']");
      await strips.first().waitFor();
      assert.equal(await strips.count(), frequencies.length);
    } else {
      await closeMixer();
    }
    await page.waitForFunction(expected => window.mixerOpen === expected && Number.isFinite(window.mixerDelay), open);
    const { paintMs, event } = await page.evaluate(() => ({
      paintMs: Math.round(window.mixerDelay), event: window.mixerEvent,
    }));
    if (readRender) await readRender();
    const toggle = {
      open,
      elapsedMs: Math.round(performance.now() - began),
      latencyMs: Math.round(performance.now() - tick),
      paintMs,
      event,
      target: phone ? (open ? "Mixer drawer" : "Mixer backdrop") : (open ? "Show mixer" : "Hide mixer"),
    };
    // Count descendants after recording both timings, only in the rapid trial.
    if (rapidMixer && open) {
      toggle.elements = await page.locator("[data-console-strips] [data-console-channel] *").count();
    }
    toggles.push(toggle);
    result.signal = await page.evaluate(() => window.measurement);
    save();
    console.log(toggle, result.signal.histogram);
  }
  result.signal = await page.evaluate(() => window.finishMonitoring());
  result.playedMs = performance.now() - began;
  result.clockRatio = (result.signal.clockSeconds * 1000) / result.playedMs;
  if (synths) {
    result.oscillatorStarts = (await page.evaluate(() => window.oscillatorStarts)) - initialStarts;
    assert.ok(result.oscillatorStarts >= (seconds - 1) * result.synthTracks, "Missing synth retriggers");
  }
  // A final open phone drawer occludes the transport. Close outside timing.
  if (phone && toggles.at(-1)?.open) await closeMixer();
  await action(stop);
  await play.waitFor();
  const { ticks, allPresent, transportErrors, positions } = result.signal;
  assert.ok(toggles.length >= 2);
  assert.equal(transportErrors, 0);
  assert.ok(ticks >= seconds * 3 && new Set(positions).size >= 3, "Too few measurements or stalled playhead");
  assert.ok(allPresent > 0, "Never detected all frequencies at once");
  assert.ok(allPresent / ticks >= 0.95, "Less than 95% of observations contained all tones");
  assert.ok(
    result.clockRatio >= 0.98 && result.clockRatio <= 1.02,
    "Master audio clock drifted more than 2%",
  );
  assert.equal(
    result.signal.underruns,
    0,
    "Detected audio underruns or browser does not report playback statistics",
  );
}

async function wav(page) {
  await action(phone ? projectAction(page, "Export") : page.getByTestId("open-export"));
  await page.getByRole("dialog", { name: "Export song", exact: true }).waitFor();
  await page.getByLabel("Effect tail").selectOption("0");
  await page.getByLabel("WAV sample rate").selectOption("44100");
  await page.getByLabel("WAV bit depth").selectOption("16");
  await page.evaluate(() => {
    const measurement = (window.renderStats = { maxJsHeapBytes: 0, maxTaskMs: 0, longTasks: 0, offline: [] });
    const watcher = new PerformanceObserver((list) => {
      for (const item of list.getEntries()) {
        measurement.maxTaskMs = Math.max(measurement.maxTaskMs, item.duration);
        measurement.longTasks++;
      }
    });
    watcher.observe({ type: "longtask" });
    setInterval(() => {
      measurement.maxJsHeapBytes = Math.max(
        measurement.maxJsHeapBytes,
        performance.memory?.usedJSHeapSize ?? 0,
      );
    }, 100);
    const render = OfflineAudioContext.prototype.startRendering;
    OfflineAudioContext.prototype.startRendering = function (...args) {
      const record = { frames: this.length, rate: this.sampleRate, elapsedMs: null };
      measurement.offline.push(record);
      const start = performance.now();
      return render.apply(this, args).then((buffer) => {
        record.elapsedMs = Math.round(performance.now() - start);
        record.pcmBytes = buffer.length * buffer.numberOfChannels * 4;
        return buffer;
      });
    };
  });
  const began = performance.now();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: Math.max(180000, seconds * 2000) }),
    action(page.getByTestId("export-wav")),
  ]);
  const path = await download.path();
  result.exportMs = Math.round(performance.now() - began);
  result.renderStats = await page.evaluate(() => window.renderStats);
  console.log("exported", result.exportMs);
  result.wave = await inspect(path);
  if (seconds > 180) {
    assert.ok(result.renderStats.offline.length > 1, "Expected multiple rendering windows");
    assert.ok(result.renderStats.offline.every(item => item.pcmBytes < 64 * 1024 ** 2),
      "The four-piano benchmark should stay below 64 MiB per render");
  }
}

async function inspect(path) {
  const digest = createHash("sha256");
  const stream = createReadStream(path, { highWaterMark: 65536 });
  let headerSize = 0,
    riffSize = 0,
    dataSize = 0,
    bytes = 0,
    peak = 0,
    clipped = 0;
  // Inspect a central one-second window in each channel. The reference
  // frequencies are integer Hz, so each occupies a different Fourier bin.
  const probe = stemMix ? [new Float32Array(44100),new Float32Array(44100)] : null;
  const power = Array.from({ length: seconds }, () => [0, 0]);
  for await (const chunk of stream) {
    digest.update(chunk);
    if (!bytes) {
      assert.equal(chunk.toString("ascii", 0, 4), "RIFF");
      assert.equal(chunk.toString("ascii", 8, 16), "WAVEfmt ");
      assert.equal(chunk.readUInt16LE(20), 1);
      assert.equal(chunk.readUInt16LE(22), 2);
      assert.equal(chunk.readUInt32LE(24), 44100);
      assert.equal(chunk.readUInt16LE(34), 16);
      riffSize = chunk.readUInt32LE(4) + 8;
      for (let i = 12; i < chunk.length - 8; ) {
        const size = chunk.readUInt32LE(i + 4);
        if (chunk.toString("ascii", i, i + 4) === "data") {
          headerSize = i + 8;
          dataSize = size;
          break;
        }
        i += 8 + size + (size % 2);
      }
      assert.equal(dataSize, seconds * 44100 * 4);
    }
    assert.equal(chunk.length % 2, 0);
    for (
      let i = Math.max(0, headerSize - bytes);
      i < chunk.length && bytes + i < headerSize + dataSize;
      i += 2
    ) {
      const sample = chunk.readInt16LE(i);
      const idx = (bytes + i - headerSize) / 2;
      if(probe && idx >= 88200 && idx < 176400) probe[idx % 2][(idx >> 1) - 44100] = sample / 32768;
      peak = Math.max(peak, Math.abs(sample));
      if (sample === 32767 || sample === -32768) clipped++;
      power[Math.floor(idx / 88200)][idx % 2] += sample * sample;
    }
    bytes += chunk.length;
  }
  assert.equal(bytes, riffSize);
  assert.ok(bytes >= headerSize + dataSize);
  assert.equal(clipped, 0);
  const minRms = Math.min(...power.flat().map((n) => Math.sqrt(n / 44100) / 32768));
  assert.ok(minRms > 0.0001, "Silent one-second output window");
  if (probe) {
    const channels = probe.map(samples => frequencies.map(f => {
      const coefficient = 2 * Math.cos(2 * Math.PI * f / samples.length);
      let a = 0, b = 0;
      for(const v of samples) {
        const c = v + coefficient * a - b;
        b = a;
        a = c;
      }
      return 20 * Math.log10(2 * Math.sqrt(a*a + b*b - coefficient*a*b) / samples.length);
    }));
    const lowestDb = Math.min(...channels.flat());
    assert.ok(lowestDb > -72, "A reference tone is missing from the stereo export");
    result.spectrum = { tonesPerChannel: frequencies.length, lowestDb, highestDb: Math.max(...channels.flat()) };
  }
  return { bytes, sha256: digest.digest("hex"), frames: dataSize / 4, peak: peak / 32768, clipped, minRms };
}

const server = createStaticReleaseServer(deployment);
let browser, page, cpu, readRender;
try {
  const fixture = projectFixture();
  const buffer = Buffer.from(JSON.stringify(fixture));
  result.input = {
    bytes: buffer.length,
    sha256: hash(buffer),
    tracks: fixture.project.tracks.length,
    bars: fixture.project.bars,
  };
  server.listen(Number(process.env.STUDIO_TEST_PORT ?? 0), "127.0.0.1");
  await once(server, "listening");
  browser = await chromium.launch({
    executablePath: process.env.STUDIO_CHROMIUM_EXECUTABLE_PATH,
    chromiumSandbox: true,
  });
  result.browser = browser.version();
  const cdp = await browser.newBrowserCDPSession();
  cpu = async () =>
    (await cdp.send("SystemInfo.getProcessInfo")).processInfo.filter((p) => p.type === "renderer");
  const context = await browser.newContext({
    viewport: importViewport,
    hasTouch: touch,
    serviceWorkers: "block",
    acceptDownloads: true,
  });
  page = await context.newPage();
  if (mode === "playback" && process.env.STUDIO_BENCH_PROFILE === "1") {
    // CDP instrumentation itself has a cost, so keep the acceptance trial clean.
    const inspector = await context.newCDPSession(page);
    const active = new Set();
    inspector.on("WebAudio.contextCreated", ({ context }) => {
      if (context.contextType === "realtime") active.add(context.contextId);
    });
    inspector.on("WebAudio.contextWillBeDestroyed", ({ contextId }) => active.delete(contextId));
    inspector.on("Page.frameNavigated", ({ frame }) => { if (!frame.parentId) active.clear(); });
    await inspector.send("Page.enable");
    await inspector.send("WebAudio.enable");
    result.renderSamples = [];
    readRender = async () => {
      const before = result.renderSamples.length;
      for (const contextId of active) {
        try {
          const { realtimeData } = await inspector.send("WebAudio.getRealtimeData", { contextId });
          if (realtimeData.currentTime > 0) result.renderSamples.push({ contextId, ...realtimeData });
        } catch (error) {
          // Navigation during project import can retire a context before CDP
          // delivers its destruction event. Keep errors on the live graph.
          if (!error.message.includes("Cannot find BaseAudioContext")) throw error;
          active.delete(contextId);
        }
      }
      assert.ok(result.renderSamples.length > before, "No live Web Audio timing sample");
    };
  }
  page.on("pageerror", (e) => result.errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && result.consoleErrors.length < 10)
      result.consoleErrors.push(m.text().slice(0, 200));
  });
  page.setDefaultTimeout(60000);
  result.latencyMode = process.env.STUDIO_BENCH_LATENCY ?? "balanced";
  assert.ok(["low", "balanced", "playback", "dense"].includes(result.latencyMode));
  await page.addInitScript(setup, { latencyMode: result.latencyMode, inserts, synths });
  await page.goto("http://127.0.0.1:" + server.address().port + "/studio");
  const id = (x) => page.getByTestId(x);
  await id("open-load-dialog").click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), id("load-project-backup").click()]);
  const began = performance.now();
  await chooser.setFiles({ name: "bench.snproj.json", mimeType: "application/json", buffer });
  await Promise.all([page.waitForEvent("load"), id("import-summary-confirm").click()]);
  await page.waitForFunction(
    (name) => document.querySelector('[data-testid="project-name-input"]')?.value === name,
    fixture.project.name,
  );
  result.importMs = Math.round(performance.now() - began);
  await selectSurface(page, fixture.project.name);
  result.rendererStart = await cpu();
  console.log("imported", result.input, result.importMs);
  save();
  if (mode === "playback") await playback(page);
  else await wav(page);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.consoleErrors, []);
  assert.equal(manifest(), result.manifest);
  result.passed = true;
} catch (error) {
  result.passed = false;
  result.failure = error.message;
  result.page = await page
    ?.locator("body")
    .innerText({ timeout: 2000 })
    .then((s) => s.slice(-800))
    .catch(() => null);
  throw error;
} finally {
  if (browser?.isConnected() && cpu) result.rendererEnd = await cpu().catch(() => null);
  result.finish = new Date();
  save();
  await browser?.close();
  server.close();
}
