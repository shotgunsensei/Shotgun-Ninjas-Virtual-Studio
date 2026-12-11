import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { NOTE_NAMES, SCALE_LABELS, type ScaleId } from "../../lib/performance/scaleUtils";
import { processVocalPitch, type VocalPitchSummary } from "../../lib/audio/vocalPitchJob";
import type { VocalPitchSettings } from "../../lib/audio/vocalPitch";
import type { VocalTakeRecipe } from "../../lib/audio/vocalTakeRender";
import { getStore, makeId, useStore } from "../../store";
import type { AudioClip, Track } from "../../types";

const initialSettings: VocalPitchSettings = {
  mode: "natural", root: 0, scale: "chromatic", amount: 0.75, speedMs: 95, transpose: 0,
};
const fieldStyle = "mt-1 block w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground";
const intervals = Array.from({ length: 25 }, (_, index) => index - 12);
const intervalLabel = (interval: number) => `${interval > 0 ? "+" : ""}${interval} semitones`;

function usePreviewUrl(blob?: Blob): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) {
      setUrl(undefined);
      return;
    }
    const nextUrl = URL.createObjectURL(blob);
    setUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [blob]);
  return url;
}

function detectedNote(midi: number): string {
  const note = Math.round(midi);
  const cents = Math.round((midi - note) * 100);
  return `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1} (${cents >= 0 ? "+" : ""}${cents} cents)`;
}

export function VocalPitchPanel({ track }: { track: Track }) {
  const selectedClipId = useStore((state) => state.selectedClipId);
  const loadRevision = useStore((state) => state.projectLoadRevision);
  const [pitchClipId, setPitchClipId] = useState<string>();
  const current = track.audioClips.find(({ id }) => id === pitchClipId)
    ?? track.audioClips.find(({ id }) => id === selectedClipId)
    ?? track.audioClips.at(-1);

  return (
    <details className="mt-3 border-t border-border pt-3">
      <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest">Vocal pitch</summary>
      <div className="mt-2 space-y-2 overflow-y-auto pr-1" style={{ maxHeight: "min(50dvh, 26rem)" }}>
        {current ? (
          <>
            <label className="block text-xs">
              Take
              <select aria-label="Take" className={fieldStyle} value={current.id} onChange={(event) => setPitchClipId(event.target.value)}>
                {track.audioClips.map((clip, index) => (
                  <option key={clip.id} value={clip.id}>{clip.name || `Take ${index + 1}`} · beat {(clip.start + 1).toFixed(1)}{clip.blob ? "" : " · missing audio"}</option>
                ))}
              </select>
            </label>
            <VocalPitchTake key={`${loadRevision}:${track.id}:${current.id}`} trackId={track.id} clip={current} />
          </>
        ) : <p className="text-xs text-muted-foreground">Record a vocal take or import audio into this track to analyze its pitch.</p>}
      </div>
    </details>
  );
}

function VocalPitchTake({ trackId, clip }: { trackId: string; clip: AudioClip }) {
  const [mode, setMode] = useState<VocalTakeRecipe["kind"]>("correction");
  const [settings, setPitchSettings] = useState(initialSettings);
  const [harmony, setHarmony] = useState(3);
  const [double, setDouble] = useState({ delayMs: 24, detuneCents: 8, level: 0.45 });
  const [analysis, setAnalysis] = useState<{ source: Blob; summary: VocalPitchSummary }>();
  const [processed, setProcessed] = useState<{ source: Blob; blob: Blob; recipe: VocalTakeRecipe }>();
  const [audition, setAudition] = useState<"original" | "corrected">("original");
  const [phase, setPhase] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const pending = useRef<AbortController | null>(null);
  const recording = useStore((state) => state.isRecording || state.countingIn);
  const originalUrl = usePreviewUrl(clip.blob);
  const summary = analysis?.source === clip.blob ? analysis?.summary : undefined;
  const wet = processed?.source === clip.blob && (processed?.recipe.kind !== "double" || processed.recipe.reversed === Boolean(clip.reversed))
    ? processed?.blob : undefined;
  const correctedUrl = usePreviewUrl(wet);
  const supported = typeof Worker !== "undefined" && (typeof AudioContext !== "undefined" || "webkitAudioContext" in window);
  const blocked = !supported || !clip.blob || recording;
  const previewLabel = mode === "double" ? "Double" : mode === "harmony" ? "Harmony" : "Corrected";
  const validRegion = mode !== "correction" || !settings.region || (
    Number.isFinite(settings.region.startSec) && Number.isFinite(settings.region.endSec) &&
    settings.region.startSec >= 0 && settings.region.endSec - settings.region.startSec >= 0.05
  );

  useEffect(() => () => pending.current?.abort(), [clip.blob]);

  function invalidatePreview() {
    setProcessed(undefined);
    setAudition("original");
    setNotice(undefined);
    setError(undefined);
  }

  function updateSettings(patch: Partial<VocalPitchSettings>) {
    setPitchSettings((previous) => ({ ...previous, ...patch }));
    invalidatePreview();
  }

  async function run(render: boolean) {
    const source = clip.blob;
    if (!source || pending.current || blocked || (render && !validRegion)) return;
    const operation = new AbortController();
    pending.current = operation;
    setPhase("Decoding take");
    setError(undefined);
    setNotice(undefined);
    let recipe: VocalTakeRecipe | undefined;
    if (render) {
      if (mode === "correction") recipe = { kind: "correction", pitch: settings };
      else if (mode === "harmony") recipe = { kind: "harmony", semitones: harmony };
      else recipe = { kind: "double", ...double, reversed: Boolean(clip.reversed) };
    }
    try {
      const result = await processVocalPitch(source, operation.signal, setPhase, recipe);
      if (operation.signal.aborted) return;
      setAnalysis({ source, summary: result.summary });
      if (recipe && result.blob) {
        setProcessed({ source, blob: result.blob, recipe });
        setAudition("corrected");
        setNotice(`${previewLabel} preview is ready.`);
      } else if (result.summary.medianMidi === null) {
        setNotice("No stable singing pitch detected. Try a dry recording of one voice.");
      } else if (render) {
        setNotice("The chosen settings made no audible pitch change.");
      }
    } catch (cause) {
      if (!operation.signal.aborted) setError(cause instanceof Error ? cause.message : "The take could not be processed.");
    } finally {
      if (pending.current === operation) {
        pending.current = null;
        setPhase(undefined);
      }
    }
  }

  function addTake() {
    if (!wet || !processed || blocked) return;
    const store = getStore();
    const { project } = store.state;
    const trackIndex = project.tracks.findIndex(({ id }) => id === trackId);
    const sourceTrack = project.tracks[trackIndex];
    const sourceClip = sourceTrack?.audioClips.find(({ id }) => id === clip.id);
    if (!sourceTrack || !sourceClip || sourceClip.blob !== processed?.source) {
      setError("The source take changed. Render it again before adding a new track.");
      return;
    }

    const trackKey = makeId();
    const clipKey = makeId();
    const { recipe } = processed;
    const label = recipe.kind === "harmony" ? `Harmony ${recipe.semitones > 0 ? "+" : ""}${recipe.semitones}`
      : recipe.kind === "double" ? "Double" : recipe.pitch.transpose !== 0 ? "Pitch-shifted" : "Tuned";
    const rendered: Track = {
      ...sourceTrack,
      id: trackKey,
      name: `${sourceTrack.name.slice(0, 65)} · ${label}`,
      muted: true,
      solo: false,
      armed: false,
      noteClips: [],
      automationLanes: undefined,
      audioClips: [{
        ...sourceClip,
        id: clipKey,
        blobKey: `${project.id}:${trackKey}:${clipKey}`,
        blob: wet,
        name: `${(sourceClip.name || "Vocal take").slice(0, 70)} · ${label}`,
        recording: undefined,
      }],
    };
    const tracks = project.tracks.slice();
    tracks.splice(trackIndex + 1, 0, rendered);
    if (store.commitTrackEdit(tracks, `Add ${label.toLowerCase()} vocal take`, trackId)) {
      setNotice("Take added on a muted track at the original position. Unmute it in the mixer to use it.");
    }
  }

  if (!clip.blob) return <p className="text-xs text-muted-foreground">This take is missing audio. Relink it before processing.</p>;
  if (!supported) return <p className="text-xs text-muted-foreground">This browser needs Web Audio and Web Workers to process a take.</p>;

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Offline processing for a single sung voice. The original recording stays in the project.</p>
      <fieldset disabled={Boolean(phase) || recording} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="text-xs" style={{ gridColumn: "1 / -1" }}>Vocal take mode
          <select aria-label="Vocal take mode" className={fieldStyle} value={mode} onChange={(event) => {
            setMode(event.target.value as VocalTakeRecipe["kind"]);
            invalidatePreview();
          }}>
            <option value="correction">Pitch correction</option>
            <option value="harmony">Harmony</option>
            <option value="double">Double</option>
          </select>
        </label>
        {mode === "correction" && <>
        <label className="text-xs">Correction mode
          <select aria-label="Correction mode" className={fieldStyle} value={settings.mode} onChange={(event) => {
            const hard = event.target.value === "hard";
            updateSettings({ mode: hard ? "hard" : "natural", speedMs: hard ? 12 : 95, amount: hard ? 1 : 0.75 });
          }}>
            <option value="natural">Natural</option>
            <option value="hard">Hard-tuned</option>
          </select>
        </label>
        <label className="text-xs">Scale
          <select aria-label="Scale" className={fieldStyle} value={settings.scale} onChange={(event) => updateSettings({ scale: event.target.value as ScaleId })}>
            {Object.entries(SCALE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="text-xs">Key
          <select aria-label="Key" disabled={settings.scale === "chromatic"} className={fieldStyle} value={settings.root} onChange={(event) => updateSettings({ root: Number(event.target.value) })}>
            {NOTE_NAMES.map((name, index) => <option key={name} value={index}>{name}</option>)}
          </select>
        </label>
        <label className="text-xs">Correction strength · {Math.round(settings.amount * 100)}%
          <input type="range" aria-label="Correction strength" className="mt-1 block w-full" min="0" max="100" value={Math.round(settings.amount * 100)} onChange={(event) => updateSettings({ amount: Number(event.target.value) / 100 })} />
        </label>
        <label className="text-xs">Retune speed · {settings.speedMs} ms
          <input type="range" aria-label="Retune speed" className="mt-1 block w-full" min="5" max="250" value={settings.speedMs} onChange={(event) => updateSettings({ speedMs: Number(event.target.value) })} />
        </label>
        <label className="text-xs">Transpose voiced audio
          <select aria-label="Transpose voiced audio" className={fieldStyle} value={settings.transpose} onChange={(event) => updateSettings({ transpose: Number(event.target.value) })}>
            {intervals.map((interval) => (
              <option key={interval} value={interval}>{interval === 0 ? "Original octave and pitch" : intervalLabel(interval)}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs" style={{ gridColumn: "1 / -1" }}>
          <input type="checkbox" checked={Boolean(settings.region)} onChange={(event) => updateSettings({
            region: event.target.checked ? { startSec: 0, endSec: clip.sourceDurationSec ?? clip.durationSec } : undefined,
          })} />
          Restrict to a source time range
        </label>
        {settings.region && (["startSec", "endSec"] as const).map((boundary) => (
          <label key={boundary} className="text-xs">{boundary === "startSec" ? "Source start, seconds" : "Source end, seconds"}
            <input type="number" min="0" step="0.01" className={fieldStyle} value={settings.region?.[boundary] ?? ""}
              onChange={(event) => {
                if (settings.region) updateSettings({ region: { ...settings.region, [boundary]: Number(event.target.value) } });
              }} />
          </label>
        ))}
        </>}
        {mode === "harmony" && <label className="text-xs">Harmony interval
          <select aria-label="Harmony interval" className={fieldStyle} value={harmony} onChange={(event) => {
            setHarmony(Number(event.target.value));
            invalidatePreview();
          }}>
            {intervals.filter(Boolean).map((interval) => <option key={interval} value={interval}>{intervalLabel(interval)}</option>)}
          </select>
        </label>}
        {mode === "double" && <>
          {([
            { field: "delayMs", name: "Double delay", min: 8, max: 60, unit: " ms" },
            { field: "detuneCents", name: "Double detune", min: -25, max: 25, unit: " cents" },
            { field: "level", name: "Double level", min: 10, max: 100, unit: "%" },
          ] as const).map(({ field, name, min, max, unit }) => {
            const isLevel = field === "level";
            const value = isLevel ? Math.round(double.level * 100) : double[field];
            return <label key={field} className="text-xs">{name} · {value}{unit}
              <input type="range" aria-label={name} className="mt-1 block w-full" min={min} max={max} value={value}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setDouble((current) => ({ ...current, [field]: isLevel ? next / 100 : next }));
                  invalidatePreview();
                }} />
            </label>;
          })}
        </>}
      </fieldset>
      {!validRegion && <p className="text-xs text-destructive">Select a source range of at least 0.05 seconds.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => void run(false)} disabled={blocked || Boolean(phase)}>Analyze pitch</Button>
        <Button size="sm" onClick={() => void run(true)} disabled={blocked || Boolean(phase) || !validRegion}>Render preview</Button>
        {phase && <Button size="sm" variant="outline" onClick={() => pending.current?.abort()}>Cancel</Button>}
      </div>
      {summary && <p className="text-xs text-muted-foreground" data-testid="vocal-pitch-analysis">
        {summary.medianMidi === null ? "No pitch detected" : `Median pitch ${detectedNote(summary.medianMidi)} · ${Math.round(summary.voicedFraction * 100)}% voiced`}
        {` · ${summary.sampleRate.toLocaleString()} Hz · ${summary.channels} ch`}
      </p>}
      {(phase || notice) && <p role="status" className="text-xs text-muted-foreground">{phase || notice}</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {originalUrl && <div className="space-y-2">
        {correctedUrl && <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={audition === "original" ? "secondary" : "outline"} aria-pressed={audition === "original"} onClick={() => setAudition("original")}>Original</Button>
          <Button size="sm" variant={audition === "corrected" ? "secondary" : "outline"} aria-pressed={audition === "corrected"} onClick={() => setAudition("corrected")}>{previewLabel}</Button>
          <Button size="sm" variant="outline" disabled={blocked || Boolean(phase)} onClick={addTake}>Add muted take track</Button>
        </div>}
        <audio key={audition === "corrected" && correctedUrl ? correctedUrl : originalUrl} controls preload="metadata"
          aria-label={audition === "corrected" && correctedUrl ? `${previewLabel} take preview` : "Original take preview"}
          src={audition === "corrected" && correctedUrl ? correctedUrl : originalUrl} className="w-full" />
      </div>}
    </div>
  );
}
