import { expect, test } from "@playwright/test";

test("saved input compensation places fresh vocal takes and preserves their source at project zero", async ({ page }) => {
  test.setTimeout(60_000);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    if (localStorage.getItem("studio.settings.v1") === null) {
      localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false }));
    }
  });
  await page.goto("/studio?snDisableProjectSchedules=1", { waitUntil: "domcontentloaded" });
  const more = page.getByRole("button", { name: "More studio commands" });
  const settings = page.getByRole("dialog", { name: /Settings/ });
  const compensation = settings.getByRole("spinbutton", { name: "Input latency compensation (ms)" });
  await more.click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await expect(compensation).toHaveValue("0");
  await compensation.fill("200");
  await expect(compensation).toHaveValue("200");

  await page.reload({ waitUntil: "domcontentloaded" });
  await more.click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await expect(compensation).toHaveValue("200");
  await settings.getByRole("button", { name: "Close", exact: true }).click();

  type CaptureProbe = {
    beat: number;
    grant: (() => void) | null;
    source: Blob;
    transportTime: number;
    clockDifference: number;
  };
  const owner = await page.evaluate(async () => {
    const [Tone, { getStore }, { sampleRecording }] = await Promise.all([
      import("/node_modules/.vite/deps/tone.js"),
      import("/src/store.ts"),
      import("/tests/helpers/sample-recording.ts"),
    ]);
    const store = getStore();
    const track = store.state.project.tracks.find((item) => item.kind === "vocals");
    if (!track) throw new Error("Expected a vocal track.");
    store.patchProject({ bpm: 120, countIn: false });
    store.patchTrack(track.id, { armed: true });
    const probe: CaptureProbe = {
      beat: 1,
      grant: null,
      source: sampleRecording(44_100, 0.1, 233),
      transportTime: 0,
      clockDifference: 0,
    };
    Object.assign(window, { studioInputLatencyProbe: probe });
    const transport = Tone.getTransport();
    transport.getTicksAtTime = (time: number) => {
      probe.transportTime = time;
      return probe.beat * transport.PPQ;
    };
    transport.bpm.getValueAtTime = () => 120;
    const fakeStream = { getTracks: () => [{ stop() {} }] } as unknown as MediaStream;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: () => new Promise<MediaStream>((resolve) => {
        probe.grant = () => {
          probe.grant = null;
          resolve(fakeStream);
        };
      }),
    });
    class SyntheticMediaRecorder {
      static isTypeSupported() { return false; }
      mimeType = "audio/wav";
      state: RecordingState = "inactive";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        probe.clockDifference = Tone.immediate() - probe.transportTime;
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        queueMicrotask(() => {
          this.ondataavailable?.({ data: probe.source });
          this.onstop?.();
        });
      }
    }
    Object.defineProperty(window, "MediaRecorder", { configurable: true, value: SyntheticMediaRecorder });
    return track.id;
  });

  async function take(beatAtCaptureStart: number, expectedStart: number) {
    await page.getByRole("button", { name: "Record", exact: true }).first().click();
    await expect.poll(() => page.evaluate(() => Boolean((window as typeof window & {
      studioInputLatencyProbe: CaptureProbe;
    }).studioInputLatencyProbe.grant))).toBe(true);
    await page.evaluate((beat) => {
      const probe = (window as typeof window & { studioInputLatencyProbe: CaptureProbe }).studioInputLatencyProbe;
      if (!probe.grant) throw new Error("Expected microphone permission to be pending.");
      probe.beat = beat;
      probe.grant();
    }, beatAtCaptureStart);
    await expect.poll(() => page.evaluate(async () => (await import("/src/store.ts")).getStore().state.isRecording)).toBe(true);
    await page.getByRole("button", { name: "Stop", exact: true }).first().click();
    const review = page.getByRole("dialog", { name: "Review recorded take" });
    await expect(review).toBeVisible();
    const clip = await page.evaluate(async (trackId) => {
      const { getStore } = await import("/src/store.ts");
      const track = getStore().state.project.tracks.find((item) => item.id === trackId);
      const recorded = track?.audioClips.at(-1);
      if (!recorded?.blob) throw new Error("Expected a recorded audio clip.");
      const { source, clockDifference } = (window as typeof window & { studioInputLatencyProbe: CaptureProbe }).studioInputLatencyProbe;
      const expected = new Uint8Array(await source.arrayBuffer());
      const actual = new Uint8Array(await recorded.blob.arrayBuffer());
      return {
        start: recorded.start,
        offsetSec: recorded.offsetSec ?? 0,
        visibleDuration: recorded.durationSec,
        sourceDuration: recorded.sourceDurationSec,
        identical: actual.length === expected.length && actual.every((byte, index) => byte === expected[index]),
        clockDifference,
      };
    }, owner);
    expect(clip.start).toBeCloseTo(expectedStart, 9);
    expect(clip.identical).toBe(true);
    expect(clip.offsetSec).toBe(0);
    expect(clip.visibleDuration).toBeGreaterThan(0);
    expect(clip.visibleDuration).toBe(clip.sourceDuration);
    expect(Math.abs(clip.clockDifference)).toBeLessThan(0.025);
    await review.getByRole("button", { name: "Close", exact: true }).click();
  }

  await take(4, 3.6);
  await take(0.1, 0);
});
