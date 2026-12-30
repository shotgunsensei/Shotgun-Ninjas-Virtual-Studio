import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("hot mixer route and insert edits preserve waveform continuity and retire old paths", async ({ page }, testInfo) => {
  const dense = process.env.STUDIO_MIXER_DENSE === "1";
  await page.addInitScript((latencyMode) => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false, latencyMode,
    }));
  }, dense ? "dense" : "balanced");
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();

  const results = await page.evaluate(async () => {
    const [{ LiveMixerRouting }, { resolveNativeAudioContext }, { getStore }] = await Promise.all([
      import("/src/lib/audio/liveMixerRouting.ts"), import("/src/lib/audio/toneConnection.ts"), import("/src/store.ts"),
    ]);
    const context = resolveNativeAudioContext();
    const probeScript = URL.createObjectURL(new Blob([`
      class RouteTransitionProbe extends AudioWorkletProcessor {
        // Four default blocks fit in 11 ms at 48 kHz. Send larger blocks
        // individually and preserve every original frame number.
        count = 0;
        process(inputs, outputs) {
          const size = outputs[0][0].length;
          if (!this.left || this.left.length !== size * this.frames.length) {
            if (this.count) this.flush();
            this.frames = new Float64Array(size > 128 ? 1 : 4);
            this.left = new Float32Array(size * this.frames.length);
            this.right = new Float32Array(size * this.frames.length);
            this.index = new Float32Array(size * this.frames.length);
          }
          this.left.set(inputs[0][0] ?? outputs[0][0], this.count * size);
          this.right.set(inputs[0][1] ?? outputs[0][1], this.count * size);
          this.index.set(inputs[1][0] ?? outputs[0][0], this.count * size);
          this.frames[this.count++] = currentFrame;
          if (this.count === this.frames.length) this.flush();
          return true;
        }
        flush() {
          this.port.postMessage({ frames: this.frames, count: this.count, left: this.left, right: this.right, index: this.index });
          this.count = 0;
        }
      }
      registerProcessor("route-transition-probe", RouteTransitionProbe);
    `], { type: "text/javascript" }));
    try { await context.audioWorklet.addModule(probeScript); } finally { URL.revokeObjectURL(probeScript); }

    const probe = new AudioWorkletNode(context, "route-transition-probe", {
      numberOfInputs: 2, channelCount: 2, channelCountMode: "explicit", outputChannelCount: [2],
    });
    const master = context.createGain();
    const silence = context.createConstantSource();
    silence.offset.value = 0;
    silence.connect(master);
    silence.start();
    master.connect(probe);
    // Chrome can repeat currentFrame for a quantum even when samples advance.
    // Number every sample on a separate probe input using exact binary fractions.
    // This source shares the Studio clock and never enters the mix or speakers.
    const scale = 2 ** 22;
    const sequence = context.createBuffer(1, 10 * context.sampleRate, context.sampleRate);
    const channel = sequence.getChannelData(0);
    for (let i = 0; i < channel.length; i++) channel[i] = (i + 1) / scale;
    const counter = context.createBufferSource();
    counter.buffer = sequence;
    counter.connect(probe, 0, 1);
    const quantum = (context as BaseAudioContext & { renderQuantumSize?: number }).renderQuantumSize ?? 128;
    const origin = Math.ceil((context.currentTime + 0.05) * context.sampleRate / quantum) * quantum;
    counter.start(origin / context.sampleRate);
    probe.connect(context.destination);
    const samples: { frame: number; left: Float32Array; right: Float32Array }[] = [];
    const repeatedTimestamps: { reported: number; frame: number }[] = [];
    let latestFrame = origin;
    let previousReported: number | undefined;
    let awaitingConfirmation = false;
    let captureError: Error | undefined;
    probe.port.onmessage = ({ data }) => {
      if (captureError) return;
      const size = data.left.length / data.frames.length;
      for (let i = 0; i < data.count; i++) {
        const reported = data.frames[i];
        if (!samples.length && reported < origin && data.index[i * size] === 0) continue;
        const frame = origin + data.index[i * size] * scale - 1;
        for (let j = 0; j < size; j++) {
          const observed = origin + data.index[i * size + j] * scale - 1;
          if (observed !== latestFrame + j) {
            captureError = Error(`Discontinuous probe samples. Expected ${latestFrame + j}, received ${observed} at clock ${reported}.`);
            return;
          }
        }
        // Only accept one repeated timestamp between two matching readings.
        // Never synthesize, drop, sort or replace any of the captured samples.
        if (reported !== frame) {
          if (awaitingConfirmation || reported !== previousReported || reported + size !== frame) {
            captureError = Error(`Unexpected probe clock ${reported} at sample ${frame}.`);
            return;
          }
          repeatedTimestamps.push({ reported, frame });
        }
        awaitingConfirmation = reported !== frame;
        previousReported = reported;
        samples.push({ frame, left: data.left.subarray(i * size, (i + 1) * size),
          right: data.right.subarray(i * size, (i + 1) * size) });
        latestFrame = frame + size;
      }
    };
    const router = new LiveMixerRouting(() => master);
    // DC makes an edit-induced step distinct from each sample of the source.
    // The probe records its input only, so this signal never reaches speakers.
    const source = context.createConstantSource();
    source.offset.value = 0.2 * Math.SQRT2;
    // The Studio routes native and Tone tracks after their stereo panners.
    const trackPan = context.createStereoPanner();
    source.connect(trackPan);
    const track = { ...getStore().state.project.tracks[0], id: "edit-source", outputBusId: undefined, auxSends: undefined };
    const detach = router.attach(track, trackPan);
    source.start();
    const waitUntil = async (at: number) => {
      const endFrame = Math.ceil(at * context.sampleRate);
      const deadline = performance.now() + 4_000;
      while (latestFrame < endFrame || awaitingConfirmation) {
        if (captureError) throw captureError;
        if (performance.now() > deadline) throw new Error("Audio worklet did not deliver the transition window.");
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      if (captureError) throw captureError;
    };
    const analyze = (start: number, end: number, compareTail = false) => {
      const first = Math.floor(start * context.sampleRate);
      const last = Math.ceil(end * context.sampleRate);
      const previous = [0, 0];
      let peakJump = 0;
      const minimum = [Infinity, Infinity];
      const maximum = [-Infinity, -Infinity];
      let maxError = 0;
      let lateReferencePeak = 0;
      let samplesSeen = 0;
      const settled = [0, 0];
      let settledCount = 0;
      let previousFrame: number | undefined;
      for (const block of samples) {
        for (let i = Math.max(0, first - block.frame); i < Math.min(block.left.length, last - block.frame); i++) {
          const frame = block.frame + i;
          if (previousFrame !== undefined && frame !== previousFrame + 1) throw new Error(`Discontinuous audio probe capture from ${previousFrame} to ${frame}.`);
          const settling = frame >= last - context.sampleRate * 0.012;
          for (let side = 0; side < 2; side++) {
            const value = side === 0 ? block.left[i] : block.right[i];
            minimum[side] = Math.min(minimum[side], value);
            maximum[side] = Math.max(maximum[side], value);
            if (samplesSeen) peakJump = Math.max(peakJump, Math.abs(value - previous[side]));
            if (settling) settled[side] += value;
            previous[side] = value;
          }
          if (compareTail) {
            maxError = Math.max(maxError, Math.abs(block.left[i] - block.right[i]));
            if (frame >= last - context.sampleRate * 0.03) lateReferencePeak = Math.max(lateReferencePeak, Math.abs(block.right[i]));
          }
          if (settling) settledCount++;
          samplesSeen++;
          previousFrame = frame;
        }
      }
      if (samplesSeen !== last - first || !settledCount) throw new Error("The audio probe capture was incomplete.");
      return {
        peakJump, minimum, maximum, settled: settled.map((sum) => sum / settledCount),
        tail: compareTail ? { maxError, lateReferencePeak, samplesSeen } : undefined,
      };
    };
    const results: Record<string, ReturnType<typeof analyze>> = {};
    const edit = async (label: string, change: () => void) => {
      const time = context.currentTime;
      change();
      const end = time + 0.09;
      await waitUntil(end + 0.01);
      try { results[label] = analyze(time - 0.005, end); }
      catch (error) { throw new Error(`${label}: ${String(error)}`, { cause: error }); }
    };

    const group = { id: "group", name: "Group", kind: "group" as const, volume: 1, pan: -1, muted: false };
    const aux = { id: "aux", name: "Aux", kind: "aux" as const, volume: 1, pan: 1, muted: false };
    const throughGroup = { ...track, outputBusId: group.id };
    const throughBoth = { ...throughGroup, auxSends: { [aux.id]: 0.5 } };
    const hp = { id: "hp", kind: "highpass" as const, enabled: true, frequency: 450 };
    const lp = { id: "lp", kind: "lowpass" as const, enabled: true, frequency: 2_000 };

    // Only the stored processor history can feed the left channel during these edits.
    // Mirror the post-pan half-level send on the right, outside the router.
    const ringingReturn = async (kind: "filter" | "cabinet") => {
      source.offset.setValueAtTime(0, context.currentTime);
      await waitUntil(context.currentTime + 0.04);
      const filter = { ...lp, frequency: 25, q: 18 };
      // One unit tap lets a plain DelayNode serve as an independent reference
      // for the convolver, even after all live input has stopped.
      const responseRate = Math.min(context.sampleRate, 96_000);
      const tap = Math.round(0.075 * responseRate);
      const taps = new Uint8Array((tap + 16) * 4);
      new DataView(taps.buffer).setFloat32(tap * 4, 1, true);
      const cabinet = { id: "cab", kind: "cabinet" as const, enabled: true, response: {
        name: "single-tap.wav", sampleRate: responseRate, channels: 1 as const,
        samples: btoa(String.fromCharCode(...taps)),
      } };
      const ringingAux = { ...aux, pan: -1, inserts: [kind === "filter" ? filter : cabinet] };
      const refPan = context.createStereoPanner();
      refPan.pan.value = 1;
      const send = context.createGain();
      send.gain.value = 0.5;
      const reference = kind === "filter" ? context.createBiquadFilter() : context.createDelay(0.1);
      if ("delayTime" in reference) reference.delayTime.value = tap / responseRate;
      else {
        reference.type = "lowpass";
        reference.frequency.value = filter.frequency;
        reference.Q.value = filter.q;
      }
      trackPan.connect(refPan).connect(send).connect(reference).connect(master);
      const requireRoute = (from: string, to: string) => {
        const target = router.buses.get(to);
        for (const edge of router.buses.get(from)!.edges) {
          if (target && edge.targetBus === target && edge.desired && edge.connected) return;
        }
        throw new Error(`Missing live route from ${from} to ${to} during ${kind} decay.`);
      };
      try {
        const sending = { ...group, auxSends: { [aux.id]: 0.5 } };
        const forward = () => router.configure([sending, ringingAux], [throughGroup]);
        const reverse = () => router.configure([group, { ...ringingAux, outputBusId: group.id }], [throughBoth]);
        forward();
        if (kind === "cabinet") {
          const processor = router.buses.get(aux.id)!.processing;
          const measurements = [];
          for (const [from, to, change] of [[group.id, aux.id, reverse], [aux.id, group.id, forward]] as const) {
            // With 80 ms output buffers a fixed 100 ms stop can put the next
            // callback 60 ms after stop, already inside the delayed pulse.
            // Move the input, keeping the edit deadline and the 75 ms tap.
            const off = context.currentTime + Math.max(0.1, 2 * context.baseLatency - 0.02);
            source.offset.setValueAtTime(0, off - 0.02);
            source.offset.linearRampToValueAtTime(0.2 * Math.SQRT2, off - 0.017);
            source.offset.setValueAtTime(0.2 * Math.SQRT2, off - 0.003);
            source.offset.linearRampToValueAtTime(0, off);
            await waitUntil(off + 0.015);
            requireRoute(from, to);
            change();
            const editAfterOff = context.currentTime - off;
            if (editAfterOff < 0.015 || editAfterOff >= 0.055) throw Error(`Missed the cabinet edit window at ${editAfterOff}s`);
            if (router.buses.get(aux.id)?.processing !== processor) throw Error("Replaced the cabinet processor");
            await waitUntil(off + 0.1);
            requireRoute(to, from);
            measurements.push({ ...analyze(off + 0.005, off + 0.082, true), editAfterOff });
          }
          router.configure([], [track]);
          await waitUntil(context.currentTime + 0.1);
          return measurements;
        }
        const off = context.currentTime + 0.1;
        source.offset.setValueAtTime(0.2 * Math.SQRT2, off - 0.02);
        source.offset.setValueAtTime(0, off);
        await waitUntil(off + 0.015);
        requireRoute(group.id, aux.id);
        const editTime = context.currentTime;
        reverse();
        await waitUntil(editTime + 0.06);
        requireRoute(aux.id, group.id);
        const returnTime = context.currentTime;
        forward();
        await waitUntil(returnTime + 0.08);
        requireRoute(group.id, aux.id);
        const measurement = analyze(editTime - 0.005, returnTime + 0.07, true);
        router.configure([], [track]);
        await waitUntil(context.currentTime + 0.1);
        return [measurement];
      } finally {
        trackPan.disconnect(refPan);
        refPan.disconnect();
        send.disconnect();
        reference.disconnect();
      }
    };

    try {
      await waitUntil(context.currentTime + 0.1);
      await edit("first group", () => router.configure([group, aux], [throughGroup]));
      await edit("track send", () => router.configure([group, aux], [throughBoth]));
      await edit("bus send", () => router.configure([{ ...group, auxSends: { [aux.id]: 0.5 } }, aux], [throughGroup]));
      // Old Group → Aux and new Aux → Group are each valid, but their union forms feedback.
      await edit("edge reversal", () => router.configure([group, { ...aux, outputBusId: group.id }], [throughBoth]));
      await edit("restore bus send", () => router.configure([{ ...group, auxSends: { [aux.id]: 0.5 } }, aux], [throughGroup]));
      await edit("repeat reversal", () => router.configure([group, { ...aux, outputBusId: group.id }], [throughBoth]));
      await edit("bus solo", () => router.configure([group, { ...aux, outputBusId: group.id, solo: true }], [throughBoth]));
      await edit("remove buses", () => router.configure([], [track]));
      const processedAux = { ...aux, inserts: [lp], automationLanes: [{
        param: "volume" as const, interpolation: "linear" as const,
        breakpoints: [{ beat: 0, value: 1 }, { beat: 1, value: 0.5 }],
      }] };
      await edit("processed send", () => router.configure([
        { ...group, auxSends: { [aux.id]: 0.5 } }, processedAux,
      ], [throughGroup]));
      const returnProcessor = router.buses.get(aux.id)!.processing;
      await edit("automated reversal", () => {
        // Schedule before the edit. Rebuilding the filter bus would lose
        // this ramp and the final left channel would be 0.60 instead of 0.50.
        router.scheduleAutomation(0, 1, context.currentTime + 0.01, 0.04);
        router.configure([group, { ...processedAux, outputBusId: group.id }], [throughBoth]);
        if (router.buses.get(aux.id)?.processing !== returnProcessor) throw Error("Replaced an active return processor");
      });
      await edit("remove automated return", () => router.configure([], [track]));
      await edit("inserts added", () => router.configure([{ ...group, inserts: [hp, lp] }], [throughGroup]));
      await edit("insert reorder", () => router.configure([{ ...group, inserts: [lp, hp] }], [throughGroup]));
      await edit("insert bypass", () => router.configure([{ ...group, inserts: [lp, { ...hp, enabled: false }] }], [throughGroup]));
      await edit("rapid edits", () => {
        for (let index = 0; index < 30; index++) {
          const next = index % 2 ? [lp, hp] : [lp];
          router.configure([{ ...group, inserts: next }, aux], [index % 2 ? throughGroup : throughBoth]);
        }
        router.configure([], [track]);
      });
      // A second track changes the latency plan but contributes no signal.
      // The existing dry path and send must stay flat as their delays fill.
      const parallel = { ...group, id: "parallel", auxSends: { [aux.id]: 1 } };
      const other = { ...track, id: "silent", outputBusId: parallel.id };
      const inserts = Array.from({ length: 4 }, (_, i) => ({
        id: "compressor-" + i, kind: "compressor" as const, enabled: true, threshold: -24, ratio: 4,
      }));
      const setCount = (count: number) => router.configure([
        group, aux, { ...parallel, inserts: inserts.slice(0, count) },
      ], [throughBoth, other]);
      await edit("parallel setup", () => setCount(0));
      for (const count of [4, 1, 0]) {
        await edit("parallel " + count, () => setCount(count));
      }
      const burst = context.currentTime;
      setCount(4);
      await waitUntil(burst + 0.014);
      setCount(1);
      await waitUntil(context.currentTime + 0.018);
      setCount(4);
      await waitUntil(context.currentTime + 0.08);
      results["parallel burst"] = analyze(burst - 0.005, latestFrame / context.sampleRate - 0.01);
      await edit("parallel reset", () => setCount(0));
      // Exercise the insert branch itself. A fully dry compressor still has
      // lookahead compensation, so a constant signal must remain flat.
      const swaps = [4, 1, 0, 4, 0, 4, 1, 4, 0];
      for (const [i, count] of swaps.entries()) {
        const dry = inserts.slice(0, count).map(insert => ({ ...insert, mix: 0 }));
        await edit("audible " + i, () => router.configure([{ ...group, inserts: dry }, aux], [throughBoth]));
      }
      await edit("parallel removal", () => router.configure([], [track]));
      return {
        sampleRate: context.sampleRate,
        baseLatency: context.baseLatency,
        blockFrames: [...new Set(samples.map(block => block.left.length))],
        repeatedTimestamps,
        swaps,
        results,
        remainingRoutes: [...router.tracks][0].edges.size,
        retiringBuses: router.retiringBuses.size,
        ringing: (await ringingReturn("filter"))[0],
        cabinet: await ringingReturn("cabinet"),
        retiringAfterTail: router.retiringBuses.size,
      };
    } finally {
      detach();
      router.dispose();
      source.stop();
      source.disconnect();
      trackPan.disconnect();
      counter.stop();
      counter.disconnect();
      silence.stop();
      silence.disconnect();
      master.disconnect();
      probe.disconnect();
      probe.port.close();
    }
  });

  await testInfo.attach("hot-mixer-pcm", { body: JSON.stringify(results, null, 2), contentType: "application/json" });
  if (dense) expect(results.blockFrames, "Dense Mix must exercise the requested render size").toEqual([768]);
  if (results.repeatedTimestamps.length) {
    const description = JSON.stringify(results.repeatedTimestamps);
    testInfo.annotations.push({ type: "Repeated worklet timestamps with continuous samples", description });
    console.warn("Repeated worklet timestamps with continuous samples", description);
  }
  const steady = [
    "parallel 4", "parallel 1", "parallel 0", "parallel burst", "parallel reset",
    ...results.swaps.map((_, i) => "audible " + i),
  ];
  for (const name of steady) {
    const measured = results.results[name];
    for (const side of [0, 1]) {
      const level = side === 0 ? 0.4 : 0.2;
      expect(measured.minimum[side], `${name} minimum, channel ${side}`).toBeCloseTo(level, 3);
      expect(measured.maximum[side], `${name} maximum, channel ${side}`).toBeCloseTo(level, 3);
    }
  }
  expect(results.cabinet).toHaveLength(2);
  for (const measurement of results.cabinet) {
    expect(measurement.tail!.lateReferencePeak).toBeCloseTo(0.2, 3);
    expect(measurement.tail!.maxError).toBeLessThan(0.0001);
    expect(measurement.peakJump).toBeLessThan(0.004);
  }
  expect(results.ringing.tail!.lateReferencePeak).toBeGreaterThan(0.02);
  expect(results.ringing.tail!.maxError).toBeLessThan(0.0001);
  expect(results.ringing.peakJump).toBeLessThan(0.004);
  const levels: Record<string, [number, number]> = {
    "first group": [0.4, 0], "track send": [0.4, 0.2], "bus send": [0.4, 0.2],
    "edge reversal": [0.6, 0], "restore bus send": [0.4, 0.2], "repeat reversal": [0.6, 0],
    "bus solo": [0.2, 0], "remove buses": [0.2, 0.2],
    "processed send": [0.4, 0.2], "automated reversal": [0.5, 0], "remove automated return": [0.2, 0.2],
    "inserts added": [0, 0], "insert reorder": [0, 0], "insert bypass": [0.4, 0], "rapid edits": [0.2, 0.2],
  };
  for (const [name, expected] of Object.entries(levels)) {
    const measured = results.results[name];
    expect(measured.peakJump, name).toBeLessThan(0.004);
    expect(measured.settled[0], name).toBeCloseTo(expected[0], 2);
    expect(measured.settled[1], name).toBeCloseTo(expected[1], 2);
  }
  expect(results.remainingRoutes).toBe(1);
  expect(results.retiringBuses).toBe(0);
  expect(results.retiringAfterTail).toBe(0);
});
