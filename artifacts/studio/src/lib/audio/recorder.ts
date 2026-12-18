import * as Tone from "tone";
import type { PcmCapture } from "./pcmCapture";
import { audio } from "./engine";
import type { AudioClip, NoteEvent } from "../../types";
import { jamCapture } from "../performance/jamCapture";
import type { RecordingInputChannels } from "../settings";
import { readRecordingSource, recordingConstraints } from "./recordingInput";
import { resolveNativeAudioContext } from "./toneConnection";

/**
 * Note recorder. Captures attack/release events while transport is rolling
 * and converts them into a NoteClip starting at a given beat position.
 */

interface PendingNote {
  startBeat: number;
  velocity: number;
}

class NoteRecorder {
  private active = false;
  private trackId: string | null = null;
  private clipStartBeat = 0;
  private events: NoteEvent[] = [];
  private pending = new Map<string, PendingNote>();

  start(trackId: string, atBeat: number) {
    if (this.active) return false;
    this.active = true;
    this.trackId = trackId;
    this.clipStartBeat = atBeat;
    this.events = [];
    this.pending.clear();
    jamCapture.setFormalRecordingActive(true);
    return true;
  }

  isActive(): boolean {
    return this.active;
  }

  getTrackId(): string | null {
    return this.trackId;
  }

  cancel(): void {
    this.active = false;
    this.trackId = null;
    this.events = [];
    this.pending.clear();
    jamCapture.setFormalRecordingActive(false);
  }

  isActiveFor(trackId: string): boolean {
    return this.active && this.trackId === trackId;
  }

  noteOn(trackId: string, note: string, velocity = 0.9) {
    if (!this.active || this.trackId !== trackId) return;
    const beat = audio.positionBeats() - this.clipStartBeat;
    if (beat < 0) return;
    this.pending.set(note, { startBeat: beat, velocity });
  }

  noteOff(trackId: string, note: string) {
    if (!this.active || this.trackId !== trackId) return;
    const p = this.pending.get(note);
    if (!p) return;
    const endBeat = audio.positionBeats() - this.clipStartBeat;
    const duration = Math.max(0.1, endBeat - p.startBeat);
    this.events.push({
      time: p.startBeat,
      note,
      duration,
      velocity: p.velocity,
    });
    this.pending.delete(note);
  }

  /** One-shot drum hit: beat + zero duration. */
  hit(trackId: string, note: string, velocity = 0.9) {
    if (!this.active || this.trackId !== trackId) return;
    const beat = audio.positionBeats() - this.clipStartBeat;
    if (beat < 0) return;
    this.events.push({ time: beat, note, duration: 0.25, velocity });
  }

  stop(): { events: NoteEvent[]; startBeat: number; lengthBeats: number } | null {
    if (!this.active) return null;
    // close any dangling notes
    const endBeat = audio.positionBeats() - this.clipStartBeat;
    for (const [note, p] of this.pending.entries()) {
      this.events.push({
        time: p.startBeat,
        note,
        duration: Math.max(0.1, endBeat - p.startBeat),
        velocity: p.velocity,
      });
    }
    this.pending.clear();
    this.active = false;
    this.trackId = null;
    jamCapture.setFormalRecordingActive(false);
    const events = this.events;
    this.events = [];
    return {
      events,
      startBeat: this.clipStartBeat,
      lengthBeats: Math.max(1, endBeat),
    };
  }
}

export const noteRecorder = new NoteRecorder();

// A punch range uses quarter notes, like the arrangement and transport.
// This is an ephemeral arm setting. Loading a song never enables it.
export type PcmPlan = {
  trackId: string;
  punch?: { startBeat: number; endBeat: number };
};
type VocalRecordingResult = {
  punched?: boolean;
  blob: Blob;
  durationSec: number;
  startBeat: number;
  recording: NonNullable<AudioClip["recording"]>;
};

class VocalRecorder {
  private rec: MediaRecorder | null = null;
  private pcm: PcmCapture | null = null;
  private punched = false;
  private chunks: Blob[] = [];
  private startBeat = 0;
  private startTime = 0;
  private stream: MediaStream | null = null;
  private trackId: string | null = null;
  private starting = false;
  private generation = 0;
  private stopPromise: Promise<VocalRecordingResult | null> | null = null;
  private stopResolver: ((result: VocalRecordingResult | null) => void) | null = null;
  private inputMeter: { source: MediaStreamAudioSourceNode; analyser: AnalyserNode; muted: GainNode } | null = null;
  private inputSettings: Pick<NonNullable<AudioClip["recording"]>, "inputSampleRate" | "inputChannels"> = {};

  /** A false result permits a free take to fall back to MediaRecorder.
   * Punch must never silently expand its permission window to a free take.
   */
  async preparePcm(
    trackId: string,
    deviceId: string | undefined,
    channels: RecordingInputChannels,
    onEnd: (warning?: string) => void,
  ): Promise<boolean> {
    if (this.isBusy()) throw new Error("A vocal recording is already active.");
    const generation = ++this.generation;
    const check = () => {
      if (this.generation !== generation) throw new DOMException("Capture cancelled.", "AbortError");
    };
    this.starting = true;
    this.trackId = trackId;
    let stream: MediaStream | undefined;
    try {
      const context = resolveNativeAudioContext();
      if (!context.audioWorklet || typeof AudioWorkletNode === "undefined") return false;
      let capture: typeof import("./pcmCapture");
      try {
        capture = await import("./pcmCapture");
        check();
        await capture.preparePcmModule(context);
      } catch {
        check();
        return false;
      }
      check();
      const request = recordingConstraints(deviceId, channels);
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(typeof request.audio === "object" ? request.audio : {}),
          autoGainControl: { ideal: false },
          echoCancellation: { ideal: false },
          noiseSuppression: { ideal: false },
        },
      });
      check();
      const source = readRecordingSource(stream);
      const count = channels === "mono" || source.inputChannels === 1 ? 1 : 2;
      this.pcm = new capture.PcmCapture(context, stream, count, onEnd);
      this.stream = stream;
      this.inputSettings = source;
      this.attachInputMeter(stream);
      return true;
    } finally {
      if (stream && this.stream !== stream) stream.getTracks().forEach((track) => track.stop());
      if (this.generation === generation) {
        this.starting = false;
        if (!this.pcm) this.trackId = null;
      }
    }
  }

  armPcm(time: number, beat: number, bpm: number, compensationMs: number, punch?: PcmPlan["punch"]) {
    if (!this.pcm) throw new Error("No pending PCM input.");
    const secondsPerBeat = 60 / bpm;
    this.startBeat = punch?.startBeat ?? beat;
    this.punched = !!punch;
    const first = time + (this.startBeat - beat) * secondsPerBeat + compensationMs / 1000;
    this.pcm.arm(first, punch && (punch.endBeat - punch.startBeat) * secondsPerBeat);
  }

  async start(
    trackId: string,
    deviceId: string | undefined,
    positionAtStart: (audioTime: number) => number,
    channels: RecordingInputChannels = "device",
  ): Promise<void> {
    if (this.isBusy()) {
      throw new Error("A vocal recording is already active.");
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      throw new Error("Microphone capture is unavailable in this browser.");
    }
    const generation = ++this.generation;
    this.starting = true;
    this.trackId = trackId;
    const chunks: Blob[] = [];
    let stream: MediaStream | null = null;
    let recorder: MediaRecorder | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia(recordingConstraints(deviceId, channels));
      if (generation !== this.generation) {
        throw new DOMException("Vocal recording start was cancelled.", "AbortError");
      }
      const mime =
        MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : "";
      recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      // Permission can outlast several beats. Use the playhead at the capture
      // request, after granting access to the selected stream.
      const startTime = Tone.immediate();
      const startBeat = positionAtStart(startTime);
      recorder.start();
      if (generation !== this.generation) {
        throw new DOMException("Vocal recording start was cancelled.", "AbortError");
      }
      this.stream = stream;
      this.rec = recorder;
      this.chunks = chunks;
      this.startBeat = startBeat;
      this.startTime = startTime;
      this.inputSettings = readRecordingSource(stream);
      this.attachInputMeter(stream);
    } catch (error) {
      if (recorder?.state === "recording") {
        try { recorder.stop(); } catch { /* ignore */ }
      }
      stream?.getTracks().forEach((track) => track.stop());
      if (generation === this.generation) {
        this.trackId = null;
        this.chunks = [];
      }
      throw error;
    } finally {
      if (generation === this.generation) this.starting = false;
    }
  }

  isActive() {
    return !!this.pcm || this.rec?.state === "recording";
  }

  isPcm() {
    return !!this.pcm;
  }

  isBusy() {
    return this.starting || !!this.pcm || !!this.rec || !!this.stopPromise;
  }

  getTrackId(): string | null {
    return this.trackId;
  }

  getInputMeter(trackId: string): AnalyserNode | undefined {
    return this.trackId === trackId ? this.inputMeter?.analyser : undefined;
  }

  private attachInputMeter(stream: MediaStream) {
    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    let muted: GainNode | undefined;
    try {
      const context = resolveNativeAudioContext();
      source = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      muted = context.createGain();
      muted.gain.value = 0;
      source.connect(analyser).connect(muted).connect(context.destination);
      this.inputMeter = { source, analyser, muted };
    } catch {
      source?.disconnect();
      analyser?.disconnect();
      muted?.disconnect();
    }
  }

  private detachInputMeter() {
    if (!this.inputMeter) return;
    this.inputMeter.source.disconnect();
    this.inputMeter.analyser.disconnect();
    this.inputMeter.muted.disconnect();
    this.inputMeter = null;
  }

  async stop(): Promise<VocalRecordingResult | null> {
    // Stop is an idempotent ownership boundary. Desktop/mobile controls,
    // project replacement, and keyboard shortcuts can converge here within
    // the same event turn; every caller must await the same finalization.
    if (this.stopPromise) return this.stopPromise;
    this.generation += 1;
    this.starting = false;
    if (this.pcm) {
      const pcm = this.pcm;
      this.detachInputMeter();
      const stopped = pcm.stop().then((data): VocalRecordingResult | null => {
        if (pcm !== this.pcm) return null;
        this.stream?.getTracks().forEach((track) => track.stop());
        this.stream = null;
        this.pcm = null;
        this.stopPromise = null;
        this.trackId = null;
        if (!data) return null;
        return {
          blob: data.blob,
          durationSec: data.frames / data.sampleRate,
          startBeat: this.startBeat,
          punched: this.punched,
          recording: {
            ...this.inputSettings, mimeType: "audio/wav", pcmRate: data.sampleRate,
            pcmChannels: data.channels, pcmWarning: data.warning,
          },
        };
      });
      this.stopPromise = stopped;
      return stopped;
    }
    if (!this.rec) {
      this.stream?.getTracks().forEach((track) => track.stop());
      this.stream = null;
      this.trackId = null;
      return null;
    }
    const rec = this.rec;
    const stream = this.stream;
    const chunks = this.chunks;
    const startBeat = this.startBeat;
    const inputSettings = this.inputSettings;
    const durationSec = Math.max(0.1, Tone.immediate() - this.startTime);
    this.detachInputMeter();
    let resolveStop!: (result: VocalRecordingResult | null) => void;
    const stopPromise = new Promise<VocalRecordingResult | null>((resolve) => {
      resolveStop = resolve;
    });
    this.stopPromise = stopPromise;
    this.stopResolver = resolveStop;
    let finished = false;
    const finish = (result: VocalRecordingResult | null) => {
        if (finished) return;
        finished = true;
        stream?.getTracks().forEach((track) => track.stop());
        if (this.rec === rec) this.rec = null;
        if (this.stream === stream) this.stream = null;
        this.trackId = null;
        this.chunks = [];
        const resolver = this.stopResolver;
        this.stopResolver = null;
        if (this.stopPromise === stopPromise) this.stopPromise = null;
        resolver?.(result);
    };
    rec.onstop = () => {
      const mimeType = rec.mimeType || chunks.find((chunk) => chunk.type)?.type || undefined;
      const blob = new Blob(chunks, { type: mimeType });
      finish({ blob, durationSec, startBeat, recording: { ...inputSettings, mimeType } });
    };
    try {
      rec.stop();
    } catch {
      finish(null);
    }
    return stopPromise;
  }

  cancel(): void {
    this.generation += 1;
    this.starting = false;
    this.detachInputMeter();
    this.pcm?.cancel();
    this.pcm = null;
    const rec = this.rec;
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      try {
        if (rec.state !== "inactive") rec.stop();
      } catch {
        // best-effort recorder cancellation
      }
    }
    this.stream?.getTracks().forEach((track) => track.stop());
    this.rec = null;
    this.stream = null;
    this.trackId = null;
    this.chunks = [];
    const resolver = this.stopResolver;
    this.stopResolver = null;
    this.stopPromise = null;
    resolver?.(null);
  }
}

export const vocalRecorder = new VocalRecorder();

/** The count badge uses a browser interval. Capture starts on Tone's context clock. */
export function clearCountInTimers({ interval, timeout }: { interval: number | null; timeout: number | null }): void {
  if (interval !== null) window.clearInterval(interval);
  if (timeout !== null) Tone.getContext().clearTimeout(timeout);
}

/** Synchronous replacement/Panic barrier for every recorder-owned resource. */
export function cancelAllRecorders(): void {
  noteRecorder.cancel();
  vocalRecorder.cancel();
}
