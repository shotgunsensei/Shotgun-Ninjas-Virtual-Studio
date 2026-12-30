import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("hot mixer route and insert edits preserve waveform continuity and retire old paths", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "expert", tutorEnabled: false, restoreLastProjectOnLaunch: false,
    }));
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Tap to Enable Audio", exact: true }).first().click();

  const results = await page.evaluate(async () => {
    const [{ LiveMixerRouting }, { resolveNativeAudioContext }, { getStore }] = await Promise.all([
      import("/src/lib/audio/liveMixerRouting.ts"), import("/src/lib/audio/toneConnection.ts"), import("/src/store.ts"),
    ]);
    const context = resolveNativeAudioContext();
    const probeScript = URL.createObjectURL(new Blob([`
      class RouteTransitionProbe extends AudioWorkletProcessor {
        process(inputs, outputs) {
          const [left, right] = inputs[0];
          this.port.postMessage({
            frame: currentFrame, left: left ?? outputs[0][0], right: right ?? outputs[0][1],
          });
          return true;
        }
      }
      registerProcessor("route-transition-probe", RouteTransitionProbe);
    `], { type: "text/javascript" }));
    try { await context.audioWorklet.addModule(probeScript); } finally { URL.revokeObjectURL(probeScript); }

    const probe = new AudioWorkletNode(context, "route-transition-probe", {
      channelCount: 2, channelCountMode: "explicit", outputChannelCount: [2],
    });
    const master = context.createGain();
    const silence = context.createConstantSource();
    silence.offset.value = 0;
    silence.connect(master);
    silence.start();
    master.connect(probe);
    probe.connect(context.destination);
    const samples = new Map<number, { frame: number; left: Float32Array; right: Float32Array }>();
    let latestFrame = 0;
    probe.port.onmessage = ({ data }) => {
      samples.set(data.frame, data);
      latestFrame = Math.max(latestFrame, data.frame);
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
      while (latestFrame < endFrame) {
        if (performance.now() > deadline) throw new Error("Audio worklet did not deliver the transition window.");
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    };
    const analyze = (start: number, end: number, compareTail = false) => {
      const first = Math.floor(start * context.sampleRate);
      const last = Math.ceil(end * context.sampleRate);
      let previous: number[] | undefined;
      let peakJump = 0;
      let maxError = 0;
      let lateReferencePeak = 0;
      let samplesSeen = 0;
      const settled = [0, 0];
      let settledCount = 0;
      let previousFrame: number | undefined;
      for (const block of [...samples.values()].sort((a, b) => a.frame - b.frame)) {
        for (let i = Math.max(0, first - block.frame); i < Math.min(block.left.length, last - block.frame); i++) {
          const frame = block.frame + i;
          if (previousFrame !== undefined && frame !== previousFrame + 1) throw new Error(`Discontinuous audio probe capture from ${previousFrame} to ${frame}.`);
          const values = [block.left[i], block.right[i]];
          if (compareTail) {
            maxError = Math.max(maxError, Math.abs(values[0] - values[1]));
            if (frame >= last - context.sampleRate * 0.03) lateReferencePeak = Math.max(lateReferencePeak, Math.abs(values[1]));
          }
          if (previous) for (let side = 0; side < 2; side++) peakJump = Math.max(peakJump, Math.abs(values[side] - previous[side]));
          if (frame >= last - context.sampleRate * 0.012) {
            for (let side = 0; side < 2; side++) settled[side] += values[side];
            settledCount++;
          }
          samplesSeen++;
          previous = values;
          previousFrame = frame;
        }
      }
      if (samplesSeen !== last - first || !settledCount) throw new Error("The audio probe capture was incomplete.");
      return {
        peakJump, settled: settled.map((sum) => sum / settledCount),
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

    // Only the ringing filter can feed the left channel during these edits.
    // Mirror the post-pan half-level send on the right, outside the router.
    const ringingReturn = async () => {
      source.offset.setValueAtTime(0, context.currentTime);
      await waitUntil(context.currentTime + 0.04);
      const filter = { ...lp, frequency: 25, q: 18 };
      const ringingAux = { ...aux, pan: -1, inserts: [filter] };
      const refPan = context.createStereoPanner();
      refPan.pan.value = 1;
      const send = context.createGain();
      send.gain.value = 0.5;
      const reference = context.createBiquadFilter();
      reference.type = "lowpass";
      reference.frequency.value = filter.frequency;
      reference.Q.value = filter.q;
      trackPan.connect(refPan).connect(send).connect(reference).connect(master);
      const requireRoute = (from: string, to: string) => {
        const target = router.buses.get(to);
        for (const edge of router.buses.get(from)!.edges) {
          if (target && edge.targetBus === target && edge.desired && edge.connected) return;
        }
        throw new Error(`Missing live route from ${from} to ${to} during filter decay.`);
      };
      try {
        const sending = { ...group, auxSends: { [aux.id]: 0.5 } };
        router.configure([sending, ringingAux], [throughGroup]);
        const off = context.currentTime + 0.1;
        source.offset.setValueAtTime(0.2 * Math.SQRT2, off - 0.02);
        source.offset.setValueAtTime(0, off);
        await waitUntil(off + 0.015);
        requireRoute(group.id, aux.id);
        const editTime = context.currentTime;
        router.configure([group, { ...ringingAux, outputBusId: group.id }], [throughBoth]);
        await waitUntil(editTime + 0.06);
        requireRoute(aux.id, group.id);
        const returnTime = context.currentTime;
        router.configure([sending, ringingAux], [throughGroup]);
        await waitUntil(returnTime + 0.08);
        requireRoute(group.id, aux.id);
        const measurement = analyze(editTime - 0.005, returnTime + 0.07, true);
        router.configure([], [track]);
        await waitUntil(context.currentTime + 0.1);
        return measurement;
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
      return {
        results,
        remainingRoutes: [...router.tracks][0].edges.size,
        retiringBuses: router.retiringBuses.size,
        ringing: await ringingReturn(),
        retiringAfterTail: router.retiringBuses.size,
      };
    } finally {
      detach();
      router.dispose();
      source.stop();
      source.disconnect();
      trackPan.disconnect();
      silence.stop();
      silence.disconnect();
      master.disconnect();
      probe.disconnect();
      probe.port.close();
    }
  });

  await testInfo.attach("hot-mixer-pcm", { body: JSON.stringify(results, null, 2), contentType: "application/json" });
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
