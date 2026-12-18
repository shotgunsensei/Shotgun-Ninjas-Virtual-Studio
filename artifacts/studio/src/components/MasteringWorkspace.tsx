import { useEffect, useRef, useState } from "react";
import { Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { analyzeMasterBuffer } from "../lib/audio/analyzeMasterBuffer";
import { audio } from "../lib/audio/engine";
import { inspectInstrumentWave, instrumentPcmBytes } from "../lib/audio/instrumentWave";
import type { MasteringAnalysis } from "../lib/audio/masteringAnalysis";
import { masteringComparisonGains, masteringExcerpt, startMasteringAudition, type AuditionSource } from "../lib/audio/masteringAudition";
import { MASTERING_PROFILES, masteringGainAdvice } from "../lib/audio/masteringProfiles";
import { resolveNativeAudioContext } from "../lib/audio/toneConnection";
import { downloadBlob, studioExportFilename } from "../lib/export/download";
import { getStore, useStore } from "../store";
import type { Project } from "../types";

type JobStatus = { label: string; fraction?: number; cancelling?: boolean };
type MixReport = { analysis: MasteringAnalysis; excerpt: AudioBuffer; revision: number; loopOnly: boolean; warnings: string[] };
type ReferenceReport = { analysis: MasteringAnalysis; excerpt: AudioBuffer; name: string };
type TargetWav = { blob: Blob; filename: string; gainDb: number; peakLimited: boolean; warnings: string[] };

async function renderMasterMeasurement(project: Project, loopOnly: boolean, signal: AbortSignal, report: (status: JobStatus) => void) {
  const { renderProjectPcm } = await import("../lib/audio/export");
  const result = await renderProjectPcm(project, { loopOnly, signal }, (progress) => {
    report({ label: progress.phase === "decoding" ? "Decoding mix assets…" : "Rendering the master…" });
  });
  const analysis = await analyzeMasterBuffer(result.buffer, result.startFrame, signal, (fraction) =>
    report({ label: "Measuring the master…", fraction }),
  );
  return { ...result, analysis };
}

export function MasteringWorkspace({ open, onOpenChange, returnFocus }: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  returnFocus?: HTMLElement | null;
} = {}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open === undefined && <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="w-full justify-start" data-testid="open-mastering">
          <Activity className="size-3.5" aria-hidden="true" /> Mastering
        </Button>
      </DialogTrigger>}
      <DialogContent
        className="max-h-[90dvh] max-w-3xl overflow-y-auto p-4 sm:p-5"
        style={{ width: "calc(100% - 1rem)" }}
        onCloseAutoFocus={(event) => {
          if (returnFocus?.isConnected) {
            event.preventDefault();
            returnFocus.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Mastering</DialogTitle>
          <DialogDescription>Measure the offline master including mix processing and effect tails. Profile targets are adjustable starting points.</DialogDescription>
        </DialogHeader>
        <MasteringControls />
      </DialogContent>
    </Dialog>
  );
}

function MasteringControls() {
  const revision = useStore((state) => state.projectRevision);
  const panic = useStore((state) => state.panicRevision);
  const occupied = useStore((state) => state.isPlaying || state.isRecording || state.countingIn);
  const pending = useRef<AbortController | null>(null);
  const audition = useRef<ReturnType<typeof startMasteringAudition> | null>(null);
  const auditionGeneration = useRef(0);
  const [mix, setMix] = useState<MixReport>();
  const [reference, setReference] = useState<ReferenceReport>();
  const [targetWav, setTargetWav] = useState<TargetWav>();
  const [job, setJob] = useState<JobStatus>();
  const [error, setError] = useState("");
  const [loopOnly, setLoopOnly] = useState(false);
  const [profile, setProfile] = useState<string>(MASTERING_PROFILES[0].id);
  const [target, setTarget] = useState<string>(String(MASTERING_PROFILES[0].lufs));
  const [ceiling, setCeiling] = useState<string>(String(MASTERING_PROFILES[0].peak));
  const [audible, setAudible] = useState<AuditionSource>();
  const [startingAudition, setStartingAudition] = useState(false);
  useEffect(() => () => {
    const active = pending.current;
    pending.current = null;
    active?.abort();
    auditionGeneration.current++;
    audition.current?.stop();
  }, []);

  const supported = typeof Worker !== "undefined" && typeof OfflineAudioContext !== "undefined" && typeof AudioBuffer !== "undefined";
  const stale = mix !== undefined && (mix.revision !== revision || mix.loopOnly !== loopOnly);
  const targetValue = Number(target);
  const ceilingValue = Number(ceiling);
  const validTargets = target.trim() && ceiling.trim() && targetValue >= -70 && targetValue <= 0 && ceilingValue >= -24 && ceilingValue <= 0;
  const analysis = mix?.analysis;
  const advice = analysis && !stale && validTargets ? masteringGainAdvice(analysis, targetValue, ceilingValue) : null;
  const comparison = mix && reference && !stale ? masteringComparisonGains(mix.analysis, reference.analysis) : null;

  function stopAudition() {
    auditionGeneration.current++;
    audition.current?.stop();
    audition.current = null;
    setAudible(undefined);
    setStartingAudition(false);
  }

  useEffect(() => {
    stopAudition();
  }, [occupied, stale, panic]);

  useEffect(() => {
    setTargetWav(undefined);
  }, [revision, loopOnly, targetValue, ceilingValue]);

  async function selectAudition(source: AuditionSource) {
    if (!mix || !reference || !comparison || occupied) return;
    if (audition.current) {
      audition.current.select(source);
      setAudible(source);
      return;
    }
    const generation = ++auditionGeneration.current;
    const silence = audio.getSilenceGeneration();
    setStartingAudition(true);
    setError("");
    try {
      await audio.unlock();
      if (generation !== auditionGeneration.current || silence !== audio.getSilenceGeneration()) return;
      audition.current = startMasteringAudition(
        resolveNativeAudioContext(), { mix: mix.excerpt, reference: reference.excerpt }, comparison, source, () => {
          if (generation !== auditionGeneration.current) return;
          audition.current = null;
          setAudible(undefined);
        },
      );
      setAudible(source);
    } catch (cause) {
      if (generation === auditionGeneration.current) setError(cause instanceof Error ? cause.message : "Unable to start A/B playback.");
    } finally {
      if (generation === auditionGeneration.current) setStartingAudition(false);
    }
  }

  async function run(initial: string, task: (signal: AbortSignal, report: (status: JobStatus) => void) => Promise<void>) {
    if (pending.current) return;
    stopAudition();
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    setJob({ label: initial });
    try {
      await task(controller.signal, (status) => {
        if (!controller.signal.aborted) setJob(status);
      });
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Mastering analysis failed.");
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setJob(undefined);
      }
    }
  }

  function analyzeMix() {
    const state = getStore().state;
    void run("Preparing the offline render…", async (signal, report) => {
      const result = await renderMasterMeasurement(state.project, loopOnly, signal, report);
      signal.throwIfAborted();
      setMix({ analysis: result.analysis, excerpt: masteringExcerpt(result.buffer, result.startFrame),
        revision: state.projectRevision, loopOnly, warnings: result.warnings });
    });
  }

  function prepareMasterWav() {
    const state = getStore().state;
    if (!advice) return;
    setTargetWav(undefined);
    void run("Preparing the target WAV…", async (signal, report) => {
      const result = await renderMasterMeasurement(state.project, loopOnly, signal, report);
      const { encodeMasteringTargetWav } = await import("../lib/audio/masteringTargetWav");
      const wav = await encodeMasteringTargetWav(result.buffer, result.startFrame, result.analysis,
        targetValue, ceilingValue, signal, (phase, fraction) =>
          report({ label: phase === "gain" ? "Applying measured gain…" : "Encoding 24-bit WAV…", fraction }),
      );
      signal.throwIfAborted();
      if (state.projectRevision !== getStore().state.projectRevision) throw new Error("The mix changed during preparation. Analyze the current mix again.");
      setTargetWav({ ...wav, warnings: result.warnings, filename: studioExportFilename(`${state.project.name} master`, state.project.bpm, "wav") });
    });
  }

  function analyzeReference(file: File) {
    void run("Reading the reference WAV…", async (signal, report) => {
      const limit = 128 * 1024 * 1024;
      if (file.size > limit) throw new Error("Choose a reference WAV under 128 MiB.");
      const info = await inspectInstrumentWave(file, file.name);
      if (instrumentPcmBytes(info, info.sampleRate) > limit) {
        throw new Error("The decoded reference is too large. Choose a shorter WAV.");
      }
      signal.throwIfAborted();
      const context = new OfflineAudioContext(1, 1, info.sampleRate);
      const buffer = await context.decodeAudioData(await file.arrayBuffer());
      const measurement = await analyzeMasterBuffer(buffer, 0, signal, (fraction) =>
        report({ label: "Measuring the reference…", fraction }),
      );
      signal.throwIfAborted();
      setReference({ analysis: measurement, excerpt: masteringExcerpt(buffer, 0), name: file.name });
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Button type="button" disabled={!supported || occupied || Boolean(job)} onClick={analyzeMix} data-testid="analyze-master">
          Analyze mix
        </Button>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={loopOnly} disabled={Boolean(job)} onChange={(event) => setLoopOnly(event.currentTarget.checked)} />
          Current loop only
        </label>
        <label className="min-w-0 flex-1 text-xs text-muted-foreground">
          Reference WAV
          <Input type="file" className="mt-1 text-xs" accept=".wav,audio/wav,audio/x-wav" disabled={!supported || occupied || Boolean(job)} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) analyzeReference(file);
          }} />
        </label>
      </div>
      {!supported && <p role="status" className="text-sm">Mastering analysis requires offline audio rendering and Web Workers.</p>}
      {occupied && <p role="status" className="text-sm">Stop playback and recording before analyzing.</p>}
      {job && (
        <div className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1" role="status">
            <span className="text-sm">{job.label}</span>
            {job.fraction !== undefined && <progress className="w-full accent-primary" max={1} value={job.fraction} aria-label="PCM analyzed" />}
          </div>
          <Button type="button" variant="outline" size="sm" disabled={job.cancelling} onClick={() => {
            pending.current?.abort();
            setJob({ label: "Cancelling analysis…", cancelling: true });
          }}>Cancel</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {stale && <p role="status" className="text-sm text-amber-300">Mix or range changed. Analyze again for current measurements.</p>}
      {(mix || reference) && <MeasurementReport mix={mix} reference={reference} />}
      {mix && reference && comparison && (
        <section aria-label="Gain-matched A/B" className="space-y-2 rounded-md border border-border p-3">
          <p className="text-xs text-muted-foreground">Gain-matched A/B plays the first {Math.min(mix.excerpt.duration, reference.excerpt.duration).toFixed(1)} seconds of both renders and keeps their positions aligned.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant={audible === "mix" ? "default" : "outline"} size="sm" aria-pressed={audible === "mix"} disabled={startingAudition || occupied || Boolean(job)} onClick={() => void selectAudition("mix")}>A · Mix</Button>
            <Button type="button" variant={audible === "reference" ? "default" : "outline"} size="sm" aria-pressed={audible === "reference"} disabled={startingAudition || occupied || Boolean(job)} onClick={() => void selectAudition("reference")}>B · Reference</Button>
            <Button type="button" variant="outline" size="sm" disabled={!audible && !startingAudition} onClick={stopAudition}>Stop preview</Button>
          </div>
        </section>
      )}
      {mix?.warnings.length ? <ul className="list-disc space-y-1 pl-5 text-xs text-amber-300">{mix.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul> : null}
      <section aria-label="Mastering targets" className="space-y-3 border-t border-border pt-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="min-w-0 flex-1 text-xs text-muted-foreground">
            Profile
            <select value={profile} disabled={Boolean(job)} onChange={(event) => {
              const preset = MASTERING_PROFILES.find((item) => item.id === event.currentTarget.value);
              if (!preset) return;
              setProfile(preset.id);
              setTarget(String(preset.lufs));
              setCeiling(String(preset.peak));
            }} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
              {MASTERING_PROFILES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <div className="grid min-w-0 grid-cols-2 gap-2" style={{ flex: 2 }}>
            <label className="text-xs text-muted-foreground">
              Loudness target (LUFS)
              <Input className="mt-1" type="number" step="0.1" min="-70" max="0" value={target} disabled={Boolean(job)} onChange={(event) => {
                setProfile("custom");
                setTarget(event.currentTarget.value);
              }} />
            </label>
            <label className="text-xs text-muted-foreground">
              Peak ceiling (dBTP)
              <Input className="mt-1" type="number" step="0.1" min="-24" max="0" value={ceiling} disabled={Boolean(job)} onChange={(event) => {
                setProfile("custom");
                setCeiling(event.currentTarget.value);
              }} />
            </label>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Targeted WAV uses linear gain. For dynamic limiting choose True-peak ceiling in Export song for a stereo 16-bit or 24-bit WAV or FLAC mix up to 180 s.
        </p>
        {!validTargets && <p className="text-xs text-amber-300">Enter a target from −70 to 0 LUFS and a ceiling from −24 to 0 dBTP.</p>}
        {analysis && analysis.integratedLufs === null && <p className="text-xs text-muted-foreground">The render has no complete 400 ms window above the loudness gate.</p>}
        {advice && <div className="space-y-1 rounded-md border border-border p-3 text-sm" data-testid="mastering-suggestion">
          <p>Target calls for {signed(advice.targetGainDb)} dB. Peak headroom is {signed(advice.headroomDb)} dB.</p>
          {advice.peakLimited
            ? <p>The measured peak limits linear gain to {signed(advice.linearGainDb)} dB at this ceiling. Review the loudest peaks before aiming higher.</p>
            : <p>A linear gain change of {signed(advice.linearGainDb)} dB fits the measured peak ceiling. Reanalyze after making changes.</p>}
          {analysis?.stereoCorrelation != null && analysis.stereoCorrelation < -0.1 && <p>Negative stereo correlation. Check the mix in mono for cancellation.</p>}
        </div>}
        {advice && <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={occupied || Boolean(job)} onClick={prepareMasterWav}>Prepare targeted WAV</Button>
          {targetWav && <Button type="button" size="sm" disabled={Boolean(job)} onClick={() => downloadBlob(targetWav.blob, targetWav.filename)}>Download targeted WAV</Button>}
        </div>}
        {advice && <p className="text-xs text-muted-foreground">The 24-bit WAV is measured again before applying linear gain within the estimated true peak ceiling.</p>}
        {advice && targetWav && <div className="space-y-1 text-xs" data-testid="targeted-wav-result">
          <p>Applied {signed(targetWav.gainDb)} dB to the rendered WAV.{targetWav.peakLimited && " Peak headroom limited this adjustment."}</p>
          {targetWav.warnings.length > 0 && <ul className="list-disc pl-5 text-amber-300">{targetWav.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        </div>}
      </section>
    </>
  );
}

const meters = [
  ["Integrated", "integratedLufs", "LUFS"],
  ["Max short-term (3 s)", "maxShortTermLufs", "LUFS"],
  ["Estimated true peak (8×)", "truePeakDbtp", "dBTP"],
  ["Sample peak", "samplePeakDbfs", "dBFS"],
  ["Loudness range", "loudnessRangeLu", "LU"],
  ["Crest factor", "crestFactorDb", "dB"],
  ["Stereo correlation", "stereoCorrelation", ""],
] as const;

function signed(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}`;
}

function formatMetric(value: number | null | undefined, unit: string): string {
  return value == null ? "—" : `${value.toFixed(unit ? 1 : 2)}${unit ? ` ${unit}` : ""}`;
}

function MeasurementReport({ mix, reference }: { mix?: MixReport; reference?: ReferenceReport }) {
  const spectrum = mix?.analysis.spectrum ?? reference?.analysis.spectrum;
  const mixLufs = mix?.analysis.integratedLufs;
  const referenceLufs = reference?.analysis.integratedLufs;
  const difference = mixLufs != null && referenceLufs != null ? mixLufs - referenceLufs : null;
  return (
    <div className="space-y-3" data-testid="mastering-measurements">
      <table className="w-full text-left text-sm" style={{ tableLayout: "fixed" }}>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="pb-2" style={{ width: "43%" }}>Measurement</th>
            {mix && <th className="pb-2">{mix.loopOnly ? "Loop" : "Mix"} · {mix.analysis.durationSeconds.toFixed(1)} s</th>}
            {reference && <th className="truncate pb-2" title={reference.name}>Reference · {reference.name}</th>}
          </tr>
        </thead>
        <tbody className="font-mono">
          {meters.map(([label, key, unit]) => <tr key={key} className="border-t border-border/70">
            <th scope="row" className="py-1 font-normal">{label}</th>
            {mix && <td data-testid={`mastering-mix-${key}`}>{formatMetric(mix.analysis[key], unit)}</td>}
            {reference && <td>{formatMetric(reference.analysis[key], unit)}</td>}
          </tr>)}
        </tbody>
      </table>
      {difference !== null && Math.abs(difference) >= 0.05 && <p className="text-xs text-muted-foreground">
        The {difference > 0 ? "mix" : "reference"} is {Math.abs(difference).toFixed(1)} LU louder. Attenuate it by about {Math.abs(difference).toFixed(1)} dB for a gain-matched comparison.
      </p>}
      {spectrum && <figure aria-label="Relative frequency spectrum" className="space-y-1">
        <figcaption className="text-xs text-muted-foreground">Frequency spectrum · relative to each signal’s strongest band</figcaption>
        <div className="flex h-20 items-end gap-px border-b border-border" style={{ backgroundColor: "hsl(var(--muted) / 0.3)" }} aria-hidden="true">
          {spectrum.map((band, index) => {
            const mixDb = mix?.analysis.spectrum[index].relativeDb;
            const referenceDb = reference?.analysis.spectrum[index].relativeDb;
            const height = (db: number | null | undefined) => db == null ? 0 : Math.max(0, (db + 60) / 60 * 100);
            const unit = (hz: number) => hz < 1000 ? `${Math.round(hz)} Hz` : `${(hz / 1000).toFixed(1)} kHz`;
            return <div key={band.lowHz} className="flex h-full flex-1 items-end gap-px" title={`${unit(band.lowHz)}–${unit(band.highHz)} | Mix ${formatMetric(mixDb, "dB")} | Reference ${formatMetric(referenceDb, "dB")}`}>
              {mix && <div className="flex-1 bg-primary" style={{ height: `${height(mixDb)}%` }} />}
              {reference && <div className="flex-1" style={{ height: `${height(referenceDb)}%`, backgroundColor: "#22d3ee" }} />}
            </div>;
          })}
        </div>
        <div className="flex justify-between text-[10px] text-muted-foreground">
          <span>20 Hz</span>
          <span>{Math.round(spectrum.at(-1)!.highHz / 1000)} kHz</span>
        </div>
      </figure>}
    </div>
  );
}
