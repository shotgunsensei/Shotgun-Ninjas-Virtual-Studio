// Opt-in offline lab. Load only reviewed local bytes and a generated SoundFont.
// No product imports, media capture, microphone, remote scripts or installation.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { bank } from "./soundfont-fixture.mjs";

const dir = resolve(process.argv[2]);
const { chromium, firefox } = createRequire(
  new URL("../../artifacts/studio/package.json", import.meta.url),
)("@playwright/test");
const files = new Map();
for (const [path, hash] of [
  [
    "externals/libfluidsynth-2.4.6.js",
    "42ece3b53ef3289a3b30e0e1ebb4951e9da9987ae6ca975c57a0aabc91237f66",
  ],
  [
    "dist/js-synthesizer.min.js",
    "ea3932ef941246960064817bced92ab80a17d9c9e8404cc59fee6cacd1acb6d7",
  ],
  [
    "dist/js-synthesizer.worklet.min.js",
    "e9d8ba0d01c164ee92bb2d25c40986591386e6e6b2d9f424613d2c7828d612fd",
  ],
]) {
  const bytes = await readFile(resolve(dir, path));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hash);
  files.set("/" + path, bytes);
}
const useFirefox = process.argv[3] === "firefox";
const browser = await (useFirefox ? firefox : chromium).launch(
  useFirefox
    ? {}
    : { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
);
const deadline = setTimeout(() => void browser.close(), 30000);
try {
  const page = await browser.newPage();
  const origin = "http://localhost:7474";
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<button>Run</button><script src="/externals/libfluidsynth-2.4.6.js"></script><script src="/dist/js-synthesizer.min.js"></script>',
      });
    if (url.pathname === "/fixture.sf2")
      return route.fulfill({
        contentType: "application/octet-stream",
        body: Buffer.from(bank),
      });
    if (!files.has(url.pathname)) return route.abort();
    return route.fulfill({
      contentType: "text/javascript",
      body: files.get(url.pathname),
    });
  });
  await page.goto(origin);
  await page.evaluate(() => {
    document.querySelector("button").onclick = () => {
      window.ctx = new AudioContext({ sampleRate: 48000 });
      void window.ctx.resume();
    };
  });
  await page.click("button");
  const data = await page.evaluate(async () => {
    const ctx = window.ctx;
    const sf = await (await fetch("/fixture.sf2")).arrayBuffer();
    await JSSynth.waitForReady();
    const options = { polyphony: 16, reverbActive: false, chorusActive: false };
    const run = async (velocity) => {
      const s = new JSSynth.Synthesizer();
      s.init(ctx.sampleRate, options);
      try {
        s.midiProgramSelect(0, await s.loadSFont(sf.slice(0)), 0, 0);
        const out = new Float32Array(48000),
          channels = [new Float32Array(128), new Float32Array(128)];
        const start = performance.now();
        for (let i = 0; i < out.length; i += 128) {
          if (i === 1280) s.midiNoteOn(0, 69, velocity);
          if (i === 25600) s.midiNoteOff(0, 69);
          s.render(channels);
          out.set(channels[0], i);
        }
        const ms = performance.now() - start;
        return {
          velocity,
          ms,
          onset: out.findIndex((v) => Math.abs(v) > 0.00001),
          rms: Math.sqrt(out.reduce((a, b) => a + b * b, 0) / out.length),
          hash: Array.from(
            new Uint8Array(await crypto.subtle.digest("SHA-256", out.buffer)),
            (v) => v.toString(16).padStart(2, "0"),
          ).join(""),
        };
      } finally {
        s.close();
      }
    };
    const soft = await run(48),
      hard = await run(110),
      repeat = await run(110);
    for (const path of [
      "/externals/libfluidsynth-2.4.6.js",
      "/dist/js-synthesizer.worklet.min.js",
    ]) {
      // Chromium's worklet loader can bypass page-level request interception.
      const url = URL.createObjectURL(await (await fetch(path)).blob());
      try {
        await ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    const w = new JSSynth.AudioWorkletNodeSynthesizer();
    w.init(ctx.sampleRate, options);
    const node = w.createAudioNode(ctx),
      meter = ctx.createAnalyser(),
      mute = ctx.createGain();
    mute.gain.value = 0;
    meter.fftSize = 4096;
    node.connect(meter).connect(mute).connect(ctx.destination);
    try {
      const id = await w.loadSFont(sf.slice(0));
      w.midiProgramSelect(0, id, 0, 0);
      w.midiNoteOn(0, 69, 110);
      const measure = async (ms) => {
        await new Promise((done) => setTimeout(done, ms));
        const data = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(data);
        let n = 0,
          first = 0,
          last = 0;
        for (let i = 1; i < data.length; i++) {
          if (data[i - 1] < 0 && data[i] >= 0) {
            last = i - data[i] / (data[i] - data[i - 1]);
            if (n++ === 0) first = last;
          }
        }
        return {
          rms: Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length),
          hz: n < 2 ? 0 : ((n - 1) * ctx.sampleRate) / (last - first),
        };
      };
      const audio = await measure(180);
      w.midiControl(0, 64, 127);
      w.midiNoteOff(0, 69);
      w.midiPitchBend(0, 16383);
      const pedalAndBend = await measure(180);
      w.midiControl(0, 64, 0);
      const tail = await measure(320);
      return {
        soft,
        hard,
        repeat,
        audio,
        pedalAndBend,
        tail,
        rate: ctx.sampleRate,
      };
    } finally {
      w.close();
      node.disconnect();
      meter.disconnect();
      mute.disconnect();
      await ctx.close();
    }
  });
  console.log(
    JSON.stringify(
      {
        engine: useFirefox ? "firefox" : "chromium",
        browser: browser.version(),
        ...data,
      },
      null,
      2,
    ),
  );
  assert.equal(data.hard.hash, data.repeat.hash);
  assert.ok(data.hard.rms > data.soft.rms && data.soft.rms > 0.0001);
  assert.ok(
    data.audio.rms > 0.001 &&
      Math.abs(data.audio.hz - 440) < 1 &&
      data.pedalAndBend.rms > 0.001 &&
      Math.abs(data.pedalAndBend.hz - 493.88) < 1 &&
      data.tail.rms < 0.0001,
  );
} finally {
  clearTimeout(deadline);
  await browser.close();
}
