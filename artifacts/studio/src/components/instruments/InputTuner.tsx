import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { resolveNativeAudioContext } from "../../lib/audio/toneConnection";
import { detectInstrumentPitch } from "../../lib/audio/vocalPitch";
import { midiNoteToName } from "../../lib/midi/midi";
import { visualTicker } from "../../lib/visualTicker";
import { getStore, useStore } from "../../store";

export function InputTuner({ trackId }: { trackId: string }) {
  const generation = useRef(0);
  const release = useRef<(() => void) | null>(null);
  const [state, setState] = useState<"idle" | "connecting" | "reading">("idle");
  const [reading, setReading] = useState<ReturnType<typeof detectInstrumentPitch>>(null);
  const [error, setError] = useState<string>();
  const projectRevision = useStore((store) => store.projectLoadRevision);
  const panicRevision = useStore((store) => store.panicRevision);
  const recording = useStore((store) => store.isRecording || store.countingIn);

  const cleanup = useCallback(() => {
    generation.current++;
    release.current?.();
    release.current = null;
  }, []);

  const stop = useCallback(() => {
    cleanup();
    setState("idle");
    setReading(null);
  }, [cleanup]);

  useEffect(() => {
    stop();
    return cleanup;
  }, [trackId, projectRevision, panicRevision, recording, stop, cleanup]);

  async function start() {
    if (state !== "idle" || recording) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Microphone access needs a supported browser and a secure connection.");
      return;
    }
    const request = ++generation.current;
    const current = () => request === generation.current;
    setState("connecting");
    setError(undefined);
    let stream: MediaStream | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    try {
      const context = resolveNativeAudioContext();
      if (context.state !== "running") await context.resume();
      if (!current()) return;
      const deviceId = getStore().state.vocalDeviceId;
      stream = await navigator.mediaDevices.getUserMedia({ audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      } });
      const tracks = stream.getTracks();
      if (!current()) {
        tracks.forEach((track) => track.stop());
        return;
      }
      source = context.createMediaStreamSource(stream);
      const samples = context.createAnalyser();
      analyser = samples;
      samples.fftSize = Math.min(32768, 2 ** Math.ceil(Math.log2(context.sampleRate * 0.12)));
      // Measure input without a connection to any audible destination.
      source.connect(samples);
      const pcm = new Float32Array(samples.fftSize);
      let last = -Infinity;
      const ended = () => {
        if (!current()) return;
        stop();
        setError("The tuner input disconnected.");
      };
      tracks.forEach((track) => track.addEventListener("ended", ended));
      const unsubscribe = visualTicker.subscribe((timestamp) => {
        if (timestamp - last < 120) return;
        last = timestamp;
        samples.getFloatTimeDomainData(pcm);
        setReading(detectInstrumentPitch(pcm, context.sampleRate));
      });
      release.current = () => {
        unsubscribe();
        tracks.forEach((track) => {
          track.removeEventListener("ended", ended);
          track.stop();
        });
        source?.disconnect();
        samples.disconnect();
      };
      setState("reading");
    } catch (cause) {
      stream?.getTracks().forEach((track) => track.stop());
      source?.disconnect();
      analyser?.disconnect();
      if (current()) {
        setState("idle");
        setError(cause instanceof Error ? cause.message : "The tuner could not open the selected input.");
      }
    }
  }

  const description = reading ? `${midiNoteToName(reading.note)} · ${reading.frequency.toFixed(2)} Hz · ${
    Math.abs(reading.cents) <= 2 ? "In tune" : `${Math.abs(reading.cents)} cents ${reading.cents > 0 ? "sharp" : "flat"}`
  }` : "Play one string";
  return (
    <details className="mt-3 border-t border-border pt-2" onToggle={(event) => { if (!event.currentTarget.open) stop(); }}>
      <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest">Input tuner</summary>
      <div className="mt-2 space-y-2">
        <Button size="sm" variant="outline" onClick={state === "idle" ? () => void start() : stop}
          disabled={recording}>{state === "reading" ? "Stop tuner" : state === "connecting" ? "Cancel tuner" : "Start tuner"}</Button>
        {recording && <p className="text-xs text-muted-foreground">Stop recording before opening the tuner.</p>}
        {state === "reading" && <>
          <p className="text-xs font-mono" data-testid="input-tuner-reading">{description}</p>
          {reading && <meter aria-label="Pitch deviation in cents" className="block w-full" value={reading.cents} min={-50} max={50} low={-5} high={5} optimum={0} />}
        </>}
        {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
      </div>
    </details>
  );
}
