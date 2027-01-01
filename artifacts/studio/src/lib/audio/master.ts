import * as Tone from "tone";
import type { MasterBusSettings, SendBusId } from "../../types";
import { SEND_BUS_IDS } from "../../types";
import { describeError, workletManager } from "./worklet-manager";
import { trackInterval } from "../../utils/performanceDiagnostics";
import { DEFAULT_MASTER_BUS } from "./master-defaults";
import { connectToneCompatible, resolveToneContextInput } from "./toneConnection";
import { createSendEffect, type NativeSendEffect } from "./spatialEffects";
import { MIXER_EDIT_FADE_SECONDS, scheduleMixerCleanup } from "./mixerTransitions";

export { DEFAULT_MASTER_BUS } from "./master-defaults";

/**
 * Master safety chain (v2, Phase 6 upgrade).
 *
 * Every track channel feeds into `input`. The chain then runs:
 *   input -> glueComp -> softClip -> [saturation*] -> width -> safetyComp -> limiter -> makeup -> Destination
 *
 * (* saturation stage added in Phase 6 when AudioWorklet is available)
 *
 * Phase 6 additions:
 *   - Three AudioWorkletProcessor nodes (SoftClipper, Saturation, Limiter) inserted
 *     when worklets are available, keeping the Tone.js nodes as fallback.
 *   - 2× oversampling option for the saturation stage (CPU-intensive — warn in diagnostics).
 *   - All parameter changes use linearRampToValueAtTime / rampTo for anti-click.
 *
 * In addition, the master owns 4 named global send buses (Room Reverb, Neon Hall,
 * Tape Delay, Dark Slapback). Each track taps its post-fader signal into any
 * combination of these buses via dedicated send gains.
 *
 * `getClipped()` returns a latched flag set whenever the post-limiter peak ever
 * crosses -0.1 dBFS. The UI calls `resetClip()` to clear it.
 */

export interface SendBusNode {
  id: SendBusId;
  input: Tone.Gain;
  fx: NativeSendEffect;
}

interface FixedReturnPath {
  seconds: number;
  gain: GainNode;
  delay?: DelayNode;
}

export class MasterChain {
  readonly input: Tone.Channel;
  private glueComp: Tone.Compressor;
  private safetyComp: Tone.Compressor;
  private limiter: Tone.Limiter;
  private makeup: Tone.Gain;
  private softClipper: Tone.WaveShaper;
  private widener: Tone.StereoWidener;
  private meter: Tone.Meter;
  private peakMeter: Tone.Meter;
  private readonly inputActivationSource: Tone.Signal | null;
  private buses: Map<SendBusId, SendBusNode>;
  private readonly fixedReturn: GainNode;
  private fixedReturnsMuted = false;
  private fixedReturnPath: FixedReturnPath;
  private nextFixedReturnPath?: FixedReturnPath;
  private fixedReturnDelay = 0;
  private cancelFixedReturnFade?: () => void;
  private settings: MasterBusSettings = { ...DEFAULT_MASTER_BUS };
  private clipped = false;
  private clipCheckId: number | null = null;
  private untrackClipCheckInterval: (() => void) | null = null;

  private levels: { peakDb: [number, number]; rmsDb: [number, number] } = {
    peakDb: [-Infinity, -Infinity],
    rmsDb: [-Infinity, -Infinity],
  };

  // Phase 6: AudioWorklet DSP nodes (null = worklets not yet registered / unsupported)
  private softClipperWorklet: AudioWorkletNode | null = null;
  private saturationWorklet: AudioWorkletNode | null = null;
  private limiterWorklet: AudioWorkletNode | null = null;
  private workletsActive = false;
  private workletParamTimer: number | null = null;
  private disposed = false;

  constructor() {
    this.input = new Tone.Channel({ volume: 0 });
    this.glueComp = new Tone.Compressor({
      threshold: this.settings.glueThresholdDb,
      ratio: this.settings.glueRatio,
      attack: this.settings.glueAttack,
      release: this.settings.glueRelease,
      knee: 8,
    });
    this.safetyComp = new Tone.Compressor({
      threshold: -6,
      ratio: 4,
      attack: 0.005,
      release: 0.1,
      knee: 4,
    });
    this.limiter = new Tone.Limiter(this.settings.limiterThresholdDb);
    this.makeup = new Tone.Gain(1);
    this.softClipper = new Tone.WaveShaper(makeIdentityCurve(), 2048);
    this.widener = new Tone.StereoWidener({ width: 0.5 });
    this.meter = new Tone.Meter({ smoothing: 0.7 });
    this.peakMeter = new Tone.Meter({ smoothing: 0 });

    this.input.chain(
      this.glueComp,
      this.softClipper,
      this.widener,
      this.safetyComp,
      this.limiter,
      this.makeup,
      Tone.getDestination(),
    );
    this.makeup.connect(this.meter);
    this.makeup.connect(this.peakMeter);

    const nativeContext = resolveToneContextInput(this.input).context;
    // A native voice can feed the wrapped master without registering with
    // standardized-audio-context. A tracked zero source keeps the downstream
    // connections active without contributing to the signal.
    this.inputActivationSource = Tone.getContext().rawContext === nativeContext
      ? null
      : new Tone.Signal(0).connect(this.input);

    this.buses = new Map();
    this.fixedReturn = nativeContext.createGain();
    this.fixedReturnPath = this.createFixedReturnPath(0, 1);
    for (const id of SEND_BUS_IDS) {
      const input = new Tone.Gain(1);
      const fx = createSendEffect(resolveToneContextInput(input).context, id, Tone.getTransport().bpm.value);
      connectToneCompatible(input, fx.input);
      fx.output.connect(this.fixedReturn);
      this.buses.set(id, { id, input, fx });
    }

    this.applySettings(this.settings);
    this.startClipWatcher();
  }

  /** Native clips and samples enter below Tone's wrappers. Register the track
   * with the same silent source that keeps the wrapped master graph active. */
  activateTrackInput(input: Tone.BiquadFilter | Tone.Channel): (() => void) | undefined {
    const source = this.inputActivationSource;
    if (!source) return;
    source.connect(input);
    return () => source.disconnect(input);
  }

  setFixedReturnsMuted(muted: boolean): void {
    if (this.fixedReturnsMuted === muted) return;
    this.fixedReturnsMuted = muted;
    const time = this.fixedReturn.context.currentTime;
    this.fixedReturn.gain.cancelScheduledValues(time);
    this.fixedReturn.gain.setTargetAtTime(muted ? 0 : 1, time, 0.008);
  }

  /** Keep the built-in wet FX in sync with the custom mixer at Master. */
  setFixedReturnDelay(seconds: number): void {
    if (this.disposed) return;
    this.fixedReturnDelay = seconds;
    if (this.nextFixedReturnPath || this.fixedReturnPath.seconds === seconds) return;

    const context = this.fixedReturn.context;
    const previous = this.fixedReturnPath;
    if (context.state !== "running") {
      this.fixedReturnPath = this.createFixedReturnPath(seconds, 1);
      this.disposeFixedReturnPath(previous);
      return;
    }
    const next = this.createFixedReturnPath(seconds, 0);
    this.nextFixedReturnPath = next;
    // Warm the new delay line before raising its gain. Coalesce later edits
    // so the wet return owns at most two paths during a transition.
    const start = context.currentTime + seconds;
    const end = start + MIXER_EDIT_FADE_SECONDS;
    previous.gain.gain.setValueAtTime(1, start).linearRampToValueAtTime(0, end);
    next.gain.gain.setValueAtTime(0, start).linearRampToValueAtTime(1, end);
    this.cancelFixedReturnFade = scheduleMixerCleanup(context, end, () => {
      this.cancelFixedReturnFade = undefined;
      this.disposeFixedReturnPath(previous);
      this.fixedReturnPath = next;
      this.nextFixedReturnPath = undefined;
      this.setFixedReturnDelay(this.fixedReturnDelay);
    });
  }

  private createFixedReturnPath(seconds: number, level: number): FixedReturnPath {
    const context = this.fixedReturn.context;
    const gain = context.createGain();
    gain.gain.value = level;
    const delay = seconds > 0 ? context.createDelay(seconds + 1 / context.sampleRate) : undefined;
    if (delay) {
      delay.delayTime.value = seconds;
      delay.connect(gain);
    }
    this.fixedReturn.connect(delay ?? gain);
    connectToneCompatible(gain, this.input);
    return { seconds, gain, delay };
  }

  private disposeFixedReturnPath(path: FixedReturnPath): void {
    this.fixedReturn.disconnect(path.delay ?? path.gain);
    path.delay?.disconnect();
    path.gain.disconnect();
  }

  // ── Phase 6: AudioWorklet integration ───────────────────────────────────

  /**
   * Call after AudioWorklet registration succeeds. Inserts a single warmth
   * processor into the master chain while keeping Tone's native WaveShaper
   * and Limiter as the safety-critical clip/ceiling owners. A previous three-
   * node graph exhausted constrained Chromium worklet implementations before
   * the metronome could be created; one bounded node preserves headroom for
   * timing and sampled-instrument worklets.
   */
  initWorklets(): void {
    if (workletManager.fallback || !workletManager.ready) return;
    const toneCtx = Tone.getContext() as unknown as AudioContext;

    const sat  = workletManager.createNode("saturation",   toneCtx);

    if (!sat) {
      workletManager.disposeNode(sat);
      workletManager.markUnavailable(
        workletManager.lastNodeCreationError ?? "Master worklet node creation returned null",
      );
      return;
    }

    this.saturationWorklet  = sat;

    try {
      // Rewire only the warmth stage. Tone's WaveShaper and Limiter remain in
      // place so a worklet failure cannot remove clipping/ceiling protection.
      this.glueComp.disconnect(this.softClipper);
      try {
        connectToneCompatible(this.glueComp, this.saturationWorklet);
      } catch (error) {
        throw new Error("glue-to-saturation routing failed", { cause: error });
      }
      try {
        connectToneCompatible(this.saturationWorklet, this.softClipper);
        this.inputActivationSource?.connect(this.softClipper);
      } catch (error) {
        throw new Error("saturation-to-soft-clip routing failed", { cause: error });
      }

      this.softClipper.curve = this.settings.softClip
        ? makeSoftClipCurve()
        : makeIdentityCurve();

      this.workletsActive = true;

      // Sync initial settings to worklet parameters.
      this._applyWorkletParams();
    } catch (err) {
      const details = describeError(err);
      console.warn("[MasterChain] Worklet rewire failed — keeping Tone.js chain.", details, err);
      this.cleanupFailedWorklets();
      this.restoreToneFallbackChain();
      workletManager.markUnavailable(
        `MasterChain worklet rewire failed: ${details.name}: ${details.message}`,
      );
    }
  }

  private cleanupFailedWorklets(): void {
    this.workletsActive = false;
    if (this.workletParamTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.workletParamTimer);
      this.workletParamTimer = null;
    }
    workletManager.disposeNode(this.softClipperWorklet);
    workletManager.disposeNode(this.saturationWorklet);
    workletManager.disposeNode(this.limiterWorklet);
    this.softClipperWorklet = null;
    this.saturationWorklet = null;
    this.limiterWorklet = null;
  }

  private restoreToneFallbackChain(): void {
    const nodes: Tone.ToneAudioNode[] = [
      this.input,
      this.glueComp,
      this.softClipper,
      this.widener,
      this.safetyComp,
      this.limiter,
      this.makeup,
    ];
    for (const node of nodes) {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.limiter.threshold.value = this.settings.limiterThresholdDb;
    this.softClipper.curve = this.settings.softClip
      ? makeSoftClipCurve()
      : makeIdentityCurve();
    this.input.chain(
      this.glueComp,
      this.softClipper,
      this.widener,
      this.safetyComp,
      this.limiter,
      this.makeup,
      Tone.getDestination(),
    );
    this.makeup.connect(this.meter);
    this.makeup.connect(this.peakMeter);
  }

  /** Sync current settings to worklet AudioParams. */
  private _applyWorkletParams(): void {
    if (!this.workletsActive) return;
    if (this.workletParamTimer !== null) return;
    this.workletParamTimer = window.setTimeout(() => {
      this.workletParamTimer = null;
      this.flushWorkletParams();
    }, 33);
  }

  private flushWorkletParams(): void {
    if (!this.workletsActive) return;
    const s = this.settings;

    // Soft clipper: enable only when softClip setting is on.
    if (this.softClipperWorklet) {
      const p = this.softClipperWorklet.parameters as unknown as Map<string, AudioParam>;
      const enabled = p.get("enabled");
      const drive   = p.get("drive");
      if (enabled) enabled.value = s.softClip ? 1 : 0;
      if (drive)   drive.value   = 1.6;
    }

    // Saturation: always mildly active for warmth; oversample controls 2× mode.
    if (this.saturationWorklet) {
      const p = this.saturationWorklet.parameters as unknown as Map<string, AudioParam>;
      const enabled    = p.get("enabled");
      const drive      = p.get("drive");
      const mix        = p.get("mix");
      const oversample = p.get("oversample");
      if (enabled)    enabled.value    = 1;
      if (drive)      drive.value      = 1.3;
      if (mix)        mix.value        = 0.15; // mild default warmth
      if (oversample) oversample.value = s.oversample ? 1 : 0;
    }

    // Limiter: threshold + enabled.
    if (this.limiterWorklet) {
      const p = this.limiterWorklet.parameters as unknown as Map<string, AudioParam>;
      const threshold = p.get("threshold");
      const enabled   = p.get("enabled");
      if (threshold) threshold.value = clamp(s.limiterThresholdDb, -24, 0);
      if (enabled)   enabled.value   = 1;
    }
  }

  /** Enable or disable 2× oversampling on the saturation worklet. */
  setOversampling(on: boolean): void {
    this.settings = { ...this.settings, oversample: on };
    this._applyWorkletParams();
  }

  // ── send buses ──────────────────────────────────────────────────────────

  getBus(id: SendBusId): SendBusNode | undefined {
    return this.buses.get(id);
  }

  getBuses(): SendBusNode[] {
    return SEND_BUS_IDS.map((id) => this.buses.get(id)!).filter(Boolean);
  }

  // ── meter ───────────────────────────────────────────────────────────────

  getMeter(): Tone.Meter {
    return this.meter;
  }

  /** Attach/detach visual taps after master processing and limiting. */
  connectPostMaster(destination: Tone.InputNode): void {
    this.makeup.connect(destination);
  }

  disconnectPostMaster(destination: Tone.InputNode): void {
    this.makeup.disconnect(destination);
  }

  getLevels(): { peakDb: [number, number]; rmsDb: [number, number] } {
    const rms  = this.meter.getValue();
    const peak = this.peakMeter.getValue();
    if (typeof rms === "number") {
      this.levels.rmsDb[0] = rms;
      this.levels.rmsDb[1] = rms;
    } else {
      this.levels.rmsDb[0] = rms[0] ?? -Infinity;
      this.levels.rmsDb[1] = rms[1] ?? this.levels.rmsDb[0];
    }
    if (typeof peak === "number") {
      this.levels.peakDb[0] = peak;
      this.levels.peakDb[1] = peak;
    } else {
      this.levels.peakDb[0] = peak[0] ?? -Infinity;
      this.levels.peakDb[1] = peak[1] ?? this.levels.peakDb[0];
    }
    return this.levels;
  }

  // ── clipping latch ──────────────────────────────────────────────────────

  getClipped(): boolean {
    return this.clipped;
  }
  resetClip() {
    this.clipped = false;
  }

  private startClipWatcher() {
    if (typeof window === "undefined") return;
    const tick = () => {
      // Skip when tab is hidden — the user cannot observe a clip indicator
      // in a hidden tab, so there is no value in burning CPU for it.
      if (document.hidden) return;
      const peak = this.peakMeter.getValue();
      const p = typeof peak === "number" ? peak : Math.max(peak[0] ?? -Infinity, peak[1] ?? -Infinity);
      if (p > -0.1) this.clipped = true;
    };
    this.untrackClipCheckInterval = trackInterval("master-clip-watcher");
    this.clipCheckId = window.setInterval(tick, 80);
  }

  // ── master settings ─────────────────────────────────────────────────────

  setVolume(volume0to1: number) {
    const db = volume0to1 <= 0.005 ? -Infinity : 20 * Math.log10(volume0to1);
    if (this.panicHeldVolume !== null) {
      this.panicHeldVolume = db;
      return;
    }
    // Phase 6: short ramp for anti-click (3 ms).
    this.input.volume.rampTo(db, 0.003);
  }

  applySettings(s: Partial<MasterBusSettings>) {
    const next = { ...this.settings, ...s };
    this.settings = next;

    // Native compressor thresholds are raw, nonpositive dB. Hold and ramp
    // them linearly so 0 dB stays valid in either direction.
    const now = Tone.now();
    this.limiter.threshold.cancelAndHoldAtTime(now)
      .linearRampToValueAtTime(clamp(next.limiterThresholdDb, -24, 0), now + 0.01);
    const makeupLin = Math.pow(10, clamp(next.limiterGainDb, -12, 12) / 20);
    this.makeup.gain.rampTo(makeupLin, 0.05);

    // Glue comp — ramp parameters to avoid step-change clicks.
    this.glueComp.threshold.cancelAndHoldAtTime(now)
      .linearRampToValueAtTime(next.glueEnabled ? clamp(next.glueThresholdDb, -36, 0) : 0, now + 0.01);
    if (next.glueEnabled) {
      this.glueComp.ratio.rampTo(clamp(next.glueRatio, 1, 10), 0.01);
      this.glueComp.attack.rampTo(clamp(next.glueAttack, 0.001, 0.1), 0.01);
      this.glueComp.release.rampTo(clamp(next.glueRelease, 0.05, 1), 0.01);
    } else {
      this.glueComp.ratio.rampTo(1, 0.01);
    }

    // Soft clip remains owned by Tone unless a dedicated clipper worklet is
    // installed. The bounded worklet graph currently reserves node capacity
    // for metronome/sample timing and uses only the saturation stage.
    if (!this.softClipperWorklet) {
      this.softClipper.curve = next.softClip
        ? makeSoftClipCurve()
        : makeIdentityCurve();
    } else {
      // Toggle worklet soft clipper enabled param.
      this._applyWorkletParams();
    }

    // Stereo width.
    const w = clamp(next.width, 0, 2);
    this.widener.width.rampTo(Math.min(1, w * 0.5), 0.05);

    // Phase 6: oversample sync.
    if ("oversample" in next) {
      this.setOversampling(!!next.oversample);
    } else if (this.workletsActive) {
      this._applyWorkletParams();
    }
  }

  getSettings(): MasterBusSettings {
    return { ...this.settings };
  }

  // ── panic ────────────────────────────────────────────────────────────────

  private panicHeldVolume: number | null = null;

  duckForPanic() {
    const ctx = Tone.getContext();
    const now = ctx.currentTime;
    const v = this.input.volume;
    if (this.panicHeldVolume === null) {
      this.panicHeldVolume = v.value;
    }
    v.cancelScheduledValues(now);
    v.setValueAtTime(v.value, now);
    v.linearRampToValueAtTime(-60, now + 0.02);
  }

  releasePanicHold() {
    if (this.panicHeldVolume === null) return;
    const ctx = Tone.getContext();
    const now = ctx.currentTime;
    const v = this.input.volume;
    const target = this.panicHeldVolume;
    this.panicHeldVolume = null;
    v.cancelScheduledValues(now);
    v.setValueAtTime(v.value, now);
    v.linearRampToValueAtTime(target, now + 0.05);
  }

  setBpm(bpm: number) {
    for (const bus of this.buses.values()) bus.fx.setBpm(bpm);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.clipCheckId !== null && typeof window !== "undefined") {
      window.clearInterval(this.clipCheckId);
      this.clipCheckId = null;
      this.untrackClipCheckInterval?.();
      this.untrackClipCheckInterval = null;
    }
    if (this.workletParamTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.workletParamTimer);
      this.workletParamTimer = null;
    }
    this.cleanupFailedWorklets();
    for (const bus of this.buses.values()) {
      bus.fx.dispose();
      for (const node of [bus.input]) {
        try {
          node.disconnect();
        } catch {
          // already disconnected
        }
        try {
          node.dispose();
        } catch {
          // best-effort teardown
        }
      }
    }
    this.buses.clear();
    this.cancelFixedReturnFade?.();
    this.disposeFixedReturnPath(this.fixedReturnPath);
    if (this.nextFixedReturnPath) this.disposeFixedReturnPath(this.nextFixedReturnPath);
    for (const node of [
      this.inputActivationSource,
      this.input,
      this.glueComp,
      this.softClipper,
      this.widener,
      this.safetyComp,
      this.limiter,
      this.makeup,
      this.meter,
      this.peakMeter,
    ]) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        // already disconnected
      }
      try {
        node.dispose();
      } catch {
        // best-effort teardown
      }
    }
  }
}

function makeIdentityCurve(): Float32Array {
  const n = 2048;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = (i / (n - 1)) * 2 - 1;
  return c;
}

function makeSoftClipCurve(): Float32Array {
  const n = 2048;
  const c = new Float32Array(n);
  const k = 1.6;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return c;
}

function clamp(x: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, x));
}
