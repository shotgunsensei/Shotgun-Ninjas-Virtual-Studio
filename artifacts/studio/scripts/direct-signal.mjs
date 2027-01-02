import assert from "node:assert/strict";
import { directMargins } from "../src/lib/audio/directTiming.ts";
import { directStreamCode } from "../src/lib/audio/directStream.ts";

// This function is serialized for both SafariDriver and Playwright. It uses
// the already unlocked Studio clock and the actual deployed synthesis worker.
async function probe({ file, engine, base64, stream, margins }) {
  const wrap = window.__SN_WRAPPED_TONE_CONTEXT__;
  const ctx =
    window.__SN_NATIVE_TONE_CONTEXT__ ??
    wrap?._nativeAudioContext ??
    wrap?._nativeContext ??
    wrap;
  if (!ctx || ctx.state !== "running")
    throw Error("Studio clock is not running");
  const rate = ctx.sampleRate;
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const request =
    engine === "fluidsynth"
      ? {
          engine,
          file: new File([bytes], "A.sf2"),
          preset: { name: "Test", bank: 0, program: 0 },
        }
      : {
          engine,
          file: new File(["<region> key=69 sample=A.wav cutoff=2100"], "A.sfz"),
          folder: [new File([bytes], "A.wav")],
        };
  let worker, node, tap, counter;
  function create() {
    worker?.terminate();
    worker = new Worker(file, { type: "module" });
  }
  function call(message, transfer = []) {
    return new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(Error(e.message));
      worker.onmessage = ({ data }) => {
        if (data.error) reject(Error(data.error));
        else if (!("active" in data)) resolve(data);
      };
      worker.postMessage(message, transfer);
    });
  }
  try {
    create();
    const { result } = await call({ type: "prepare", request, rate });
    const definition = result.instrument.definition,
      files = result.samples.map((s) => s.blob);
    const open = { type: "open", definition, files, rate };
    const frames = 20000;
    const events = [];
    for (const f of [1280, 11557]) {
      events.push({
        type: "on",
        id: f,
        time: f / rate,
        key: 69,
        zone: 0,
        limit: 4,
        velocity: 112,
        attack: 0.002,
        release: 0.013,
      });
      events.push({ type: "off", id: f, time: (f + 4709) / rate });
    }
    create();
    await call(open);
    const { pcm } = await call({ type: "offline", events, frames });
    create();
    const channel = new MessageChannel();
    await call({ ...open, port: channel.port1 }, [channel.port1]);
    if (!window.__directProbeInstalled) {
      const url = URL.createObjectURL(
        new Blob(
          [
            stream,
            `
      class Signal extends AudioWorkletProcessor {
        constructor(){super();this.data=new Float32Array(40000);this.pos=0}
        process(inputs){
          const clock=inputs[1][0];
          if(!clock)return true;
          for(let i=0;i<clock.length;i++){
            if(!clock[i]&&!this.pos)continue;
            if(Math.round(clock[i]*65536)!==this.pos+1){this.port.postMessage({gap:this.pos});return false;}
            this.data[2*this.pos]=inputs[0][0]?.[i]??0;
            this.data[2*this.pos+1]=inputs[0][1]?.[i]??0;
            if(++this.pos===20000){this.port.postMessage({samples:this.data},[this.data.buffer]);return false;}
          }
          return true;
        }
      }
      registerProcessor("sn-probe",Signal);`,
          ],
          { type: "text/javascript" },
        ),
      );
      try {
        await ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      window.__directProbeInstalled = true;
    }
    node = new AudioWorkletNode(ctx, "sn-direct-stream", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: {
        originFrame: Math.floor(ctx.currentTime * rate),
        bufferFrames: Math.ceil(
          rate *
            Math.max(
              navigator.vendor?.startsWith("Apple")
                ? margins.apple
                : margins.minimum,
              ctx.baseLatency || margins.unavailable,
            ),
        ),
      },
    });
    node.port.postMessage(channel.port2, [channel.port2]);
    tap = new AudioWorkletNode(ctx, "sn-probe", {
      numberOfInputs: 2,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    const clock = ctx.createBuffer(1, frames, rate);
    const track = clock.getChannelData(0);
    for (let i = 0; i < frames; i++) track[i] = (i + 1) / 65536;
    counter = ctx.createBufferSource();
    counter.buffer = clock;
    counter.connect(tap, 0, 1);
    node.connect(tap, 0, 0);
    tap.connect(ctx.destination);
    const capture = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Incomplete capture")), 6000);
      tap.port.onmessage = ({ data }) => {
        clearTimeout(timer);
        if (data.samples) resolve(data.samples);
        else reject(Error("Clock gap at " + data.gap));
      };
    });
    const start = Math.ceil((ctx.currentTime + 0.35) * rate) / rate;
    counter.start(start);
    for (const e of events)
      worker.postMessage({
        type: "event",
        event: { ...e, time: e.time + start },
      });
    const samples = await capture;
    const { stats } = await call({ type: "stats" });
    const timing = await new Promise((resolve) => {
      node.port.onmessage = ({ data }) => {
        if (typeof data !== "number") resolve(data);
      };
      node.port.postMessage("stats");
    });
    const channels = [0, 1].map((c) => {
      let energy = 0,
        diff = 0,
        first = -1,
        second = -1,
        tail = 0;
      for (let i = 0; i < frames; i++) {
        const j = i * 2 + c,
          x = samples[j],
          y = pcm[j];
        energy += y * y;
        diff += (x - y) ** 2;
        if (Math.abs(x) > 1e-6) {
          if (first < 0) first = i;
          if (i >= 10000 && second < 0) second = i;
        }
        if (i > 18500) tail = Math.max(tail, Math.abs(x));
      }
      return {
        first,
        second,
        energy,
        relative: Math.sqrt(diff / energy),
        tail,
      };
    });
    return { engine, rate, channels, stats, timing };
  } finally {
    worker?.terminate();
    counter?.disconnect();
    tap?.disconnect();
    if (node) {
      node.port.postMessage("close");
      node.disconnect();
      node.port.close();
    }
  }
}

export async function directSignal(executeAsync, file, engine, base64) {
  const result = await executeAsync(probe, {
    file,
    engine,
    base64,
    stream: directStreamCode,
    margins: directMargins,
  });
  console.log("Desktop direct signal", JSON.stringify(result));
  assert(!result.error, result.error);
  assert.equal(result.engine, engine);
  for (const ch of result.channels) {
    assert(ch.first >= 1280 && ch.first < 1312);
    assert.equal(ch.second - ch.first, 10277);
    assert(ch.energy > 0.00001 && ch.relative !== null && ch.relative < 0.01);
    assert.equal(ch.tail, 0);
  }
  assert.equal(result.stats.active, 0);
  assert.equal(result.stats.late, 0);
  assert.equal(result.timing.missing, 0);
  assert.equal(result.timing.gaps, 0);
  return result;
}
