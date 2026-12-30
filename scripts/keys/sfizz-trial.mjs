// External evaluation only. Standalone Node 24 CLI. No downloaded code is
// part of Studio, and all browser requests must match the local allowlist.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { instrumentTimeline } from "../../artifacts/studio/src/lib/audio/instrumentEvents.ts";

const files = new Map();
for (const [path, expected] of Object.entries({
  "engine.js": "13c6226bbed55034c1925ba946b9914608a5c834d6b9dda9b5b871623ff9b94c",
  "processor.js": "1f2f98a7e3a796364c494fbf37d766f035849b147adfc20df5fb9be6841dcd7d",
  "sfizz.js": "625c61b04e1d82c3aeb13d25542e2893dc5a22a69ef131db3fbc2987ba1d5c37",
  "sfizz.wasm": "71ed854cd876be83514b1767cd435313e146e15e166620f38a39cde8c039dd43",
})) {
  const bytes = readFileSync(join(process.argv[2], path));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), expected);
  files.set("/" + path, bytes);
}
const sha = "a10442c5b35084d2b71160a7114a71cbbc9aba6c271cbd8b6312ae80ca98d285";
const sample = readFileSync(new URL("../../artifacts/studio/public/keys/" + sha + ".flac", import.meta.url));
assert.equal(createHash("sha256").update(sample).digest("hex"), sha);
files.set("/note.flac", sample);
const timeline = instrumentTimeline([
  { at: 1280 / 48000, kind: "on", key: 60, velocity: 105 },
  { at: 12800 / 48000, kind: "control", control: "sustain", value: 1 },
  { at: 15360 / 48000, kind: "off", key: 60 },
  { at: 30720 / 48000, kind: "control", control: "sustain", value: 0 },
], 48000);
const driver = createRequire(new URL("../../artifacts/studio/package.json", import.meta.url))("@playwright/test");
const firefox = process.argv[3] === "firefox";
const browser = await (firefox ? driver.firefox : driver.chromium).launch(
  firefox ? {} : { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
const timeout = setTimeout(() => void browser.close(), 30000);
// Chrome's audio worklet module fetch can bypass Playwright interception.
// Serve only the hash-checked allowlist on an ephemeral loopback port.
const server = createServer((req, res) => {
  const path = req.url;
  if (path === "/") {
    res.writeHead(200, { "Content-Type": "text/html", "Content-Security-Policy":
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'" });
    return res.end("<button>Start</button>");
  }
  if (!files.has(path)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": path.endsWith("wasm") ? "application/wasm" :
    path.endsWith("flac") ? "audio/flac" : "text/javascript" });
  res.end(files.get(path));
});
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.on("pageerror", e => console.error(e.message));
  page.on("console", msg => console.error(msg.text().slice(0,300)));
  await page.goto("http://127.0.0.1:" + server.address().port + "/");
  await page.locator("button").click();
  const result = await page.evaluate(async timeline => {
    const { Engine } = await import("/engine.js");
    const { default: create } = await import("/sfizz.js");
    const rate = 48000;
    const sfz = "<region> sample=note.flac key=60 ampeg_release=0.08";
    const live = new AudioContext({ sampleRate: rate });
    await live.resume();
    const tap = live.createAnalyser(), muted = live.createGain();
    muted.gain.value = 0;
    tap.connect(muted).connect(live.destination);
    const engine = await Engine.create({ context: live, destination: tap });
    const signal = new Float32Array(tap.fftSize);
    const rms = x => Math.sqrt(x.reduce((n, v) => n + v*v, 0) / x.length);
    const read = async ms => {
      await new Promise(resolve => setTimeout(resolve, ms));
      tap.getFloatTimeDomainData(signal);
      return rms(signal);
    };
    let info, attack, pedal, tail;
    try {
      info = await engine.load(new URL("test.sfz", location.href).href, { text: sfz });
      engine.noteOn(60, 105/127);
      attack = await read(180);
      engine.cc(64, 1);
      engine.noteOff(60);
      pedal = await read(160);
      engine.cc(64, 0);
      tail = await read(420);
    } finally {
      engine.close();
      tap.disconnect();
      muted.disconnect();
      await live.close();
    }
    // Independent software render. The reviewed wrapper accepts zero delay
    // only. Reject off-grid times rather than shifting them to a block edge.
    const wasmBinary = new Uint8Array(await (await fetch("/sfizz.wasm")).arrayBuffer());
    const data = new Uint8Array(await (await fetch("/note.flac")).arrayBuffer());
    const render = async () => {
      const m = await create({ wasmBinary });
      m._engine_create(rate);
      for (const [path, bytes] of [["/test.sfz", new TextEncoder().encode(sfz)], ["/note.flac", data]]) {
        const ptr = m._malloc(bytes.length);
        if (!ptr) throw Error("sfizz allocation");
        m.HEAPU8.set(bytes, ptr);
        m.ccall("engine_add_file", null, ["string","number","number"], [path,ptr,bytes.length]);
        m._free(ptr);
      }
      if (!m.ccall("engine_load", "boolean", ["string"], ["/test.sfz"]) ||
          m.ccall("engine_missing_files", "string")) throw Error("Incomplete SFZ");
      const out = new Float32Array(rate);
      const start = m._engine_output(0) / 4;
      const began = performance.now();
      let next = 0;
      for (let frame = 0; frame < rate; frame += 128) {
        while (timeline[next]?.frame === frame) {
          const { event } = timeline[next++];
          if (event.kind === "on") m._engine_note_on(event.key, event.velocity / 127);
          else if (event.kind === "off") m._engine_note_off(event.key, 0);
          else if (event.control === "sustain") m._engine_cc(64, event.value);
          else throw Error("Unsupported controller");
        }
        m._engine_render();
        out.set(m.HEAPF32.subarray(start, start+128), frame);
      }
      if (next !== timeline.length) throw Error("Unsupported event offset");
      const ms = performance.now() - began;
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", out.buffer)),
        n => n.toString(16).padStart(2, "0")).join("");
      return { ms, hash, memory: m.HEAPU8.byteLength, onset: out.findIndex(v => Math.abs(v) > 1e-6),
        pedal: rms(out.slice(18000,27000)), tail: rms(out.slice(-4800)) };
    };
    return { regions: info.regions, missing: info.missing, attack, pedal, tail,
      software: await render(), repeat: await render() };
  }, timeline);
  console.log(JSON.stringify({ browser: browser.version(), sha, ...result }, null, 2));
  assert.equal(result.regions, 1);
  assert.deepEqual(result.missing, []);
  assert.ok(result.attack > 1e-4 && result.pedal > 1e-4 && result.tail < 1e-4);
  assert.ok(result.software.onset >= 1280 && result.software.onset < 1700);
  assert.ok(result.software.pedal > 1e-4 && result.software.tail < 1e-4);
  assert.equal(result.software.hash, result.repeat.hash);
} finally {
  clearTimeout(timeout);
  server.close();
  await browser.close();
}
