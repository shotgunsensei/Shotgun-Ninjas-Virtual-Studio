import { useEffect, useRef, useState } from "react";
import * as Tone from "tone";
import { Mic, MicOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { audio } from "../../lib/audio/engine";
import { vocalRecorder } from "../../lib/audio/recorder";
import { visualTicker } from "../../lib/visualTicker";
import { setSettings, useSettings } from "../../lib/settings";
import { useStore, getStore } from "../../store";
import type { Track } from "../../types";
import { CapturePanel } from "./CapturePanel";
import { VocalPitchPanel } from "./VocalPitchPanel";
import { vocalMixPresetPatch, VOCAL_MIX_PRESETS } from "../../lib/audio/vocalMixPresets";
import {
  deviceSelectId,
  deviceSelectValue,
  selectValueOrNone,
  SELECT_NONE,
} from "../../lib/ui/selectSentinels";

export function VocalsPanel({ track }: { track: Track }) {
  if (track.reference) {
    return (
      <div className="panel space-y-2 p-3">
        <h2 className="font-mono text-xs uppercase tracking-widest">{track.name}</h2>
        <p className="text-sm text-muted-foreground">Import a comparison recording and choose this track as its destination. Reference audio plays in Studio and stays out of mixdown and stems.</p>
      </div>
    );
  }
  return <RecordingPanel track={track} />;
}

function RecordingPanel({ track }: { track: Track }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const deviceId = useStore((s) => s.vocalDeviceId) ?? "";
  const setDeviceId = (id: string) =>
    getStore().set({ vocalDeviceId: id || null });
  const [monitoring, setMonitoring] = useState(false);
  const [mixPreset, setMixPreset] = useState("Podcast");
  const recording = useStore((s) => s.isRecording);
  const channelPreference = useSettings((s) => s.recordingInputChannels);
  const panicRevision = useStore((s) => s.panicRevision);
  const projectId = useStore((s) => s.project.id);
  const [permError, setPermError] = useState<string | null>(null);
  const meterRef = useRef<Tone.Meter | null>(null);
  const levelBarRef = useRef<HTMLDivElement>(null);
  const clippingRef = useRef<HTMLParagraphElement>(null);
  const latestRecording = track.audioClips.findLast((clip) => clip.recording)?.recording;

  // populate devices once we have permissions
  const refreshDevices = async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list.filter((d) => d.kind === "audioinput"));
    } catch (err) {
      setPermError((err as Error).message);
    }
  };

  useEffect(() => {
    refreshDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", refreshDevices);
    };
  }, []);

  // Record metering uses the capture stream with a muted output. Explicit
  // monitoring remains a separate connection through the track's FX chain.
  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    const renderLevel = (db: number) => {
      if (levelBarRef.current) {
        const norm = Math.max(0, Math.min(1, (db + 60) / 60));
        levelBarRef.current.style.width = `${norm * 100}%`;
        levelBarRef.current.style.background = db >= -0.1 ? "hsl(var(--blood))" : "hsl(var(--neon))";
      }
      if (db >= -0.1 && clippingRef.current) clippingRef.current.hidden = false;
    };
    const analyser = recording ? vocalRecorder.getInputMeter(track.id) : undefined;
    if (analyser) {
      const data = new Float32Array(analyser.fftSize);
      unsubscribe = visualTicker.subscribe(() => {
        analyser.getFloatTimeDomainData(data);
        let peak = 0;
        for (const sample of data) peak = Math.max(peak, Math.abs(sample));
        renderLevel(20 * Math.log10(Math.max(peak, 0.001)));
      });
    } else if (monitoring) {
      const mic = audio.getMic(track.id);
      if (mic) {
        const meter = new Tone.Meter({ smoothing: 0.7 });
        mic.connect(meter);
        meterRef.current = meter;
        const tick = () => {
          const v = meter.getValue();
          const db = typeof v === "number" ? v : v[0];
          renderLevel(db);
        };
        unsubscribe = visualTicker.subscribe(tick);
      }
    }
    return () => {
      unsubscribe?.();
      if (meterRef.current) {
        meterRef.current.dispose();
        meterRef.current = null;
      }
      if (levelBarRef.current) {
        levelBarRef.current.style.width = "0%";
      }
      if (clippingRef.current) clippingRef.current.hidden = true;
    };
  }, [monitoring, recording, track.id]);

  // Panic and project replacement are absolute microphone boundaries. Keep
  // the local button/meter state honest when the engine closes monitoring.
  useEffect(() => {
    setMonitoring(false);
  }, [panicRevision, projectId, track.id]);

  const startMon = async (inputId = deviceId) => {
    setPermError(null);
    try {
      await audio.startVocalMonitor(track.id, inputId || undefined);
      window.requestAnimationFrame(() => {
        getStore().set({ audioUnlocked: true });
      });
      setMonitoring(true);
      // After permission, device labels become available
      refreshDevices();
    } catch (err) {
      setPermError((err as Error).message);
    }
  };
  const stopMon = () => {
    audio.stopVocalMonitor(track.id);
    setMonitoring(false);
  };

  return (
    <div className="p-3 panel">
      <div className="flex items-center justify-between mb-3">
        <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
          {track.name} · Vocals
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">
          Arm + record to capture a take
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-2">
          <label className="font-mono text-[10px] uppercase text-muted-foreground tracking-widest">
            Input Device
          </label>
          <Select
            disabled={recording}
            value={selectValueOrNone(deviceId)}
            onValueChange={(v) => {
              const inputId = v === SELECT_NONE ? "" : deviceSelectId(v);
              setDeviceId(inputId);
              if (monitoring) {
                stopMon();
                void startMon(inputId);
              }
            }}
          >
            <SelectTrigger className="bg-background h-8 text-xs">
              <SelectValue placeholder="System default" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SELECT_NONE}>System default</SelectItem>
              {devices.map((d, index) => (
                <SelectItem
                  key={d.deviceId || `audioinput-${index}`}
                  value={deviceSelectValue(d.deviceId, index)}
                  className="text-xs"
                >
                  {d.label || `Mic (${d.deviceId.slice(0, 6)})`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <label className="font-mono text-[10px] uppercase text-muted-foreground tracking-widest">
            Capture channels
            <select className="mt-1 block w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground"
              disabled={recording} value={channelPreference} onChange={(event) => {
                const next = event.target.value;
                if (next === "device" || next === "mono" || next === "stereo") setSettings({ recordingInputChannels: next });
              }}>
              <option value="device">Device default</option>
              <option value="mono">Prefer mono</option>
              <option value="stereo">Prefer stereo</option>
            </select>
          </label>

          <Button
            onClick={monitoring ? stopMon : () => void startMon()}
            variant={monitoring ? "destructive" : "default"}
            className="w-full"
            size="sm"
          >
            {monitoring ? (
              <>
                <MicOff className="w-4 h-4 mr-2" />
                Stop Monitor
              </>
            ) : (
              <>
                <Mic className="w-4 h-4 mr-2" />
                Start Monitor
              </>
            )}
          </Button>

          {permError && (
            <div className="text-[11px] text-destructive font-mono border border-destructive/40 bg-destructive/10 rounded p-2">
              {permError}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <label className="font-mono text-[10px] uppercase text-muted-foreground tracking-widest">
            Input Level
          </label>
          <div className="h-6 panel-inset rounded overflow-hidden relative">
            <div
              ref={levelBarRef}
              className="h-full transition-all"
              style={{ width: "0%", background: "hsl(var(--neon) / 0.5)" }}
            />
            <div className="absolute inset-0 grid grid-cols-12 pointer-events-none">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="border-r border-background/40" />
              ))}
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground font-mono">
            {monitoring ? "Input monitoring is on." : "Use headphones before enabling input monitoring."}
          </p>
          <p ref={clippingRef} hidden role="status" className="font-mono text-[10px] text-destructive">
            Input near clipping. Lower the gain on your microphone or audio interface.
          </p>
          {latestRecording && (
            <p className="text-[10px] text-muted-foreground font-mono">
              Last take · {latestRecording.pcmRate ? `PCM 24 · ${latestRecording.pcmRate.toLocaleString()} Hz · ${latestRecording.pcmChannels} ch` : "MediaRecorder"}
              {latestRecording.mimeType ? ` · ${latestRecording.mimeType}` : ""}
              {latestRecording.inputSampleRate || latestRecording.inputChannels ? " · Input" : ""}
              {latestRecording.inputSampleRate ? ` ${latestRecording.inputSampleRate.toLocaleString()} Hz` : ""}
              {latestRecording.inputChannels ? ` · ${latestRecording.inputChannels} ch` : ""}
            </p>
          )}
          {latestRecording?.pcmWarning && (
            <p className="text-xs text-amber-400">Partial recording · {latestRecording.pcmWarning}</p>
          )}
          {track.audioClips.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              disabled={recording}
              onClick={() => getStore().clearTrackClips(track.id)}
            >
              Clear all track clips
            </Button>
          )}
        </div>
      </div>
      <CapturePanel key={projectId + ":" + track.id} track={track} />
      <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3">
        <label className="min-w-[8rem] flex-1 text-xs">Vocal mix preset
          <select aria-label="Vocal mix preset" className="mt-1 block w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground"
            value={mixPreset} onChange={(event) => setMixPreset(event.target.value)}>
            {VOCAL_MIX_PRESETS.map(({ name }) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <Button size="sm" variant="outline" onClick={() => {
          const store = getStore();
          const current = store.state.project.tracks.find(({ id }) => id === track.id);
          const preset = VOCAL_MIX_PRESETS.find(({ name }) => name === mixPreset);
          if (current && preset && store.editTrack(track.id, vocalMixPresetPatch(current, preset), `Apply ${preset.name} vocal preset`)) {
            store.setStatus(`${preset.name} vocal mix applied.`, "info");
          }
        }}>Apply</Button>
      </div>
      <VocalPitchPanel key={track.id} track={track} />
    </div>
  );
}
