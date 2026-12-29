import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  Save,
  FolderOpen,
  FilePlus2,
  HelpCircle,
  Download,
  Copy,
  FileText,
  Upload,
  AlertTriangle,
  Maximize2,
  Minimize2,
  Keyboard as KeyboardIcon,
  Settings as SettingsIcon,
  Info,
  Share2,
  Tag,
  BookOpen,
  GraduationCap,
  MoreHorizontal,
  Sparkles,
} from "lucide-react";
import type { ShareCardData } from "./ShareCardModal";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  canUseFileSystemAccess,
  canWebShare,
  canWebShareFiles,
  openProjectWithPicker,
  saveBlobWithPicker,
  shareAppLink,
  shareFile,
} from "../lib/share";
import type { ProjectImportSummary } from "../lib/storage/db";
import { Logo } from "./Logo";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { Tip } from "./Tip";
import {
  useSettings,
  getSettings,
  setSettings,
  subscribeSettings,
  setAutosaveInterval,
  AUTOSAVE_OPTIONS,
  type AutosaveIntervalSec,
} from "../lib/settings";
import { usePwaInstallAction } from "./PwaInstallControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStore, getStore, resetStore, defaultProject, flushMixToEngine } from "../store";
import { audio } from "../lib/audio/engine";
import { DEMOS, loadDemo, remixDemo } from "../lib/demos";
import type {
  ExportFormat,
  RenderOptions,
  RenderProgress,
  StemProgress,
  StemRenderOptions,
} from "../lib/audio/export";
import {
  downloadBlob,
  studioExportFilename,
  studioProjectFilename,
} from "../lib/export/download";
import { formatExportWarnings } from "../lib/export/warnings";
import {
  DEFAULT_EXPORT_SAMPLE_RATE,
  DEFAULT_EXPORT_TAIL_SECONDS,
  WAV_BIT_DEPTHS,
  WAV_METADATA_MAX_LENGTH,
  WAV_SAMPLE_RATES,
  wavFileSize,
  type WavBitDepth,
  type WavMetadata,
  type WavSampleRate,
} from "../lib/export/wav";
import { encodeMidiFile, encodeSingleTrackMidi } from "../lib/export/midi";
import { encodeMusicXml, hasMelodicTracks } from "../lib/export/musicxml";
import {
  saveProject,
  listProjects,
  loadProject,
  deleteProject,
  setLastProjectId,
  duplicateProject,
  projectToJson,
  parseProjectJson,
  projectHasUnembeddableSamples,
  summarizeProjectJson,
  getLastProjectId,
  preserveProjectForReplacement,
  hydrateDraft,
  clearDraft,
  listDrafts,
  createSnapshot,
  restoreSnapshot,
  describeSaveError,
  storageWarning,
  type ProjectExportMode,
} from "../lib/storage/db";
import { reloadIntoProject } from "../lib/storage/projectOpen";
import {
  assertJsonImportAllowed,
  beginStorageCriticalOperation,
} from "../lib/storage/performanceGuards";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

// The first restore may be offline and cannot fetch an unseen lazy dialog.
import { ImportSummaryDialog } from "./ImportSummaryDialog";

const loadAudioExporter = () => import("../lib/audio/export");
const ShortcutOverlay = lazy(() =>
  import("./ShortcutOverlay").then((module) => ({ default: module.ShortcutOverlay })),
);
const SettingsModal = lazy(() =>
  import("./SettingsModal").then((module) => ({ default: module.SettingsModal })),
);
const AboutDialog = lazy(() =>
  import("./AboutDialog").then((module) => ({ default: module.AboutDialog })),
);
const GlossaryPanel = lazy(() =>
  import("./GlossaryPanel").then((module) => ({ default: module.GlossaryPanel })),
);
const LessonsPanel = lazy(() =>
  import("./LessonsPanel").then((module) => ({ default: module.LessonsPanel })),
);
const CreativeCompassPanel = lazy(() =>
  import("./CreativeCompassPanel").then((module) => ({
    default: module.CreativeCompassPanel,
  })),
);
const ShortcutsPanel = lazy(() =>
  import("./ShortcutsPanel").then((module) => ({ default: module.ShortcutsPanel })),
);
const ProjectInfoDialog = lazy(() =>
  import("./ProjectInfoDialog").then((module) => ({ default: module.ProjectInfoDialog })),
);

const ShareCardModal = lazy(() =>
  import("./ShareCardModal").then((module) => ({ default: module.ShareCardModal })),
);

/** Shared with the phone workspace; these preferences never replace a project. */
export function StudioModeControls() {
  const uiMode = useSettings((s) => s.uiMode);
  const tutorEnabled = useSettings((s) => s.tutorEnabled);

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2" data-testid="studio-mode-controls">
      <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="Studio version">
        {(["beginner", "expert"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => setSettings({ uiMode: mode })}
            aria-pressed={uiMode === mode}
            data-testid={`studio-mode-${mode}`}
            title={mode === "beginner" ? "Basic: fewer controls for making your first beat or song" : "Advanced: the full studio and all sound controls"}
            className={`min-h-9 rounded px-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              uiMode === mode ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-accent"
            }`}
          >
            {mode === "beginner" ? "Basic" : "Advanced"}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-pressed={tutorEnabled}
        aria-label="Learning tutor"
        data-testid="studio-tutor-toggle"
        onClick={() => setSettings({ tutorEnabled: !tutorEnabled })}
        title="Turn the step-by-step learning tutor on or off in either version"
        className={`flex min-h-10 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          tutorEnabled ? "border-primary/50 bg-primary/10 text-primary-readable" : "border-border text-muted-foreground hover:text-foreground"
        }`}
      >
        <GraduationCap className="h-4 w-4" aria-hidden="true" />
        Tutor {tutorEnabled ? "on" : "off"}
      </button>
    </div>
  );
}

function ArchiveExportProgress({ label, progress, cancelling, onCancel }: {
  label: string;
  progress: StemProgress | null;
  cancelling: boolean;
  onCancel: () => void;
}) {
  const completed = progress?.phase === "rendering" && progress.trackCount > 1
    ? progress.trackIndex
    : undefined;
  return (
    <div className="fixed bottom-4 right-4 z-50 min-w-56 rounded-lg border border-border bg-graphite p-3 shadow-xl">
      <div role="status" className="font-mono text-xs">
        <div className="mb-1 uppercase tracking-wider text-muted-foreground">{cancelling ? "Cancelling export…" : label}</div>
        {progress && !cancelling && <div className="truncate text-foreground/80">
          {progress.trackName}
          {completed !== undefined && ` (${completed + 1}/${progress.trackCount})`}
        </div>}
      </div>
      {!cancelling && <progress aria-label="Archive export progress" className="mt-2 block h-2 w-full accent-primary" value={completed} max={progress?.trackCount || 1} />}
      <Button size="sm" variant="outline" className="mt-2" disabled={cancelling} onClick={onCancel}>Cancel</Button>
    </div>
  );
}

export function Header({ workspaceCommand }: { workspaceCommand?: React.ReactNode } = {}) {
  const project = useStore((s) => s.project);
  const basicMode = useSettings((s) => s.uiMode === "beginner");
  const [, setLocation] = useLocation();
  const [openLoad, setOpenLoad] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [creativeCompassOpen, setCreativeCompassOpen] = useState(false);
  const [shareCardData, setShareCardData] = useState<ShareCardData | null>(null);
  const pwaInstall = usePwaInstallAction();
  const showShortcutsButton = useSettings((s) => s.showShortcutsButton);
  const [isFullscreen, setIsFullscreen] = useState(
    typeof document !== "undefined" && !!document.fullscreenElement,
  );

  // mirror the browser's fullscreen state so the icon flips correctly
  // whether the user toggled via the button, the F shortcut, or Esc.
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // open the shortcut overlay when the user fires the global event from
  // App.tsx's keyboard handler (so the listener can live next to the
  // other shortcut wiring without prop-drilling state)
  useEffect(() => {
    const onOpen = () => setShortcutsOpen(true);
    const onExport = () => {
      if (!exportAbortRef.current) setExportModalOpen(true);
    };
    const onSettings = () => setSettingsOpen(true);
    const onAbout = () => setAboutOpen(true);
    const onNewProj = () => { void onNew(); };
    const onSaveAsProj = () => { void onSaveAs(); };
    const onOpenLoad = () => { void openLoadDialog(); };
    const onOpenGlossary = (e: Event) => {
      const term = (e as CustomEvent<{ term?: string }>).detail?.term;
      setGlossaryTerm(term);
      setGlossaryOpen(true);
    };
    const onOpenLessons = () => setLessonsOpen(true);
    const onOpenCreativeCompass = () => setCreativeCompassOpen(true);
    const onOpenShortcutsPanel = () => setShortcutsPanelOpen(true);
    window.addEventListener("studio:open-shortcuts", onOpen);
    window.addEventListener("studio:open-export", onExport);
    window.addEventListener("studio:open-settings", onSettings);
    window.addEventListener("studio:open-about", onAbout);
    window.addEventListener("studio:new-project", onNewProj);
    window.addEventListener("studio:save-as", onSaveAsProj);
    window.addEventListener("studio:open-load", onOpenLoad);
    window.addEventListener("studio:open-glossary", onOpenGlossary);
    window.addEventListener("studio:open-lessons", onOpenLessons);
    window.addEventListener("studio:open-creative", onOpenCreativeCompass);
    window.addEventListener("studio:open-shortcuts-panel", onOpenShortcutsPanel);
    return () => {
      window.removeEventListener("studio:open-shortcuts", onOpen);
      window.removeEventListener("studio:open-export", onExport);
      window.removeEventListener("studio:open-settings", onSettings);
      window.removeEventListener("studio:open-about", onAbout);
      window.removeEventListener("studio:new-project", onNewProj);
      window.removeEventListener("studio:save-as", onSaveAsProj);
      window.removeEventListener("studio:open-load", onOpenLoad);
      window.removeEventListener("studio:open-glossary", onOpenGlossary);
      window.removeEventListener("studio:open-lessons", onOpenLessons);
      window.removeEventListener("studio:open-creative", onOpenCreativeCompass);
      window.removeEventListener("studio:open-shortcuts-panel", onOpenShortcutsPanel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      } else {
        getStore().setStatus(
          "Fullscreen isn't supported in this browser.",
          "warn",
        );
      }
    } catch (err) {
      getStore().setStatus(
        `Fullscreen failed: ${(err as Error).message}`,
        "warn",
      );
    }
  };

  type SavedList = Awaited<ReturnType<typeof listProjects>>;
  const [projects, setProjects] = useState<SavedList>([]);
  const [snapshots, setSnapshots] = useState<SavedList>([]);
  const [versionMessage, setVersionMessage] = useState("");
  const [writingVersion, setWritingVersion] = useState(false);
  // External components (HelpDialog) request the demo picker via a
  // store flag rather than duplicating the dialog markup.
  const requestOpenLoadDialog = useStore((s) => s.requestOpenLoadDialog);
  useEffect(() => {
    if (!requestOpenLoadDialog) return;
    (async () => {
      setProjects(await listProjects());
      setOpenLoad(true);
      getStore().set({ requestOpenLoadDialog: false });
    })();
  }, [requestOpenLoadDialog]);
  const [exporting, setExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("wav");
  const [wavSampleRate, setWavSampleRate] = useState<WavSampleRate>(DEFAULT_EXPORT_SAMPLE_RATE);
  const [wavBitDepth, setWavBitDepth] = useState<WavBitDepth>(16);
  const [normalizeWav, setNormalizeWav] = useState(false);
  const [exportCeiling, setExportCeiling] = useState<{ projectId: string; dbtp: number }>();
  const truePeak = exportCeiling?.projectId === project.id ? exportCeiling.dbtp : undefined;
  const [ditherWav, setDitherWav] = useState(false);
  const [wavMetadataDraft, setWavMetadataDraft] = useState<(WavMetadata & { projectId: string })>();
  const includeWavMetadata = wavMetadataDraft?.projectId === project.id;
  const wavTitle = includeWavMetadata ? wavMetadataDraft.title ?? project.name : undefined;
  const wavCreator = includeWavMetadata ? wavMetadataDraft.creator : undefined;
  const [exportTail, setExportTail] = useState(DEFAULT_EXPORT_TAIL_SECONDS);
  const [exportProgress, setExportProgress] = useState<RenderProgress>({
    phase: "decoding",
    progress: null,
  });
  const [exportCancelling, setExportCancelling] = useState(false);
  const exportPercent = exportProgress.progress === null
    ? undefined
    : Math.round(exportProgress.progress * 100);
  const exportStatus = exportCancelling ? "Cancelling export…" : {
    decoding: "Loading audio clips and samples…",
    rendering: "Mixing down…",
    encoding: `Encoding ${exportFormat.toUpperCase()}…`,
  }[exportProgress.phase];
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  // Export range state lives in the store so the timeline drag-region and
  // the Export dialog stay in sync automatically.
  const exportRangeMode = useStore((s) => s.exportRangeMode);
  const customStartBar = useStore((s) => s.exportStartBar);
  const customEndBar = useStore((s) => s.exportEndBar);
  const selectedExportRange: RenderOptions = exportRangeMode === "loop"
    ? { loopOnly: true }
    : exportRangeMode === "custom"
      ? { customStartBeat: (customStartBar - 1) * 4, customEndBeat: customEndBar * 4 }
      : {};
  const audioExportOptions: RenderOptions = {
    ...selectedExportRange,
    tailSeconds: exportTail,
    wav: {
      sampleRate: wavSampleRate,
      bitDepth: wavBitDepth,
      normalize: normalizeWav,
      dither: wavBitDepth !== 32 && ditherWav,
      metadata: includeWavMetadata ? { title: wavTitle, creator: wavCreator } : undefined,
    },
  };

  const exportEstimate = useMemo(() => {
    const MP3_BYTES_PER_SEC = 192000 / 8;

    let beats: number;
    if (exportRangeMode === "loop" && project.loopEnabled && project.loopEndBeat > project.loopStartBeat) {
      beats = project.loopEndBeat - project.loopStartBeat;
    } else if (exportRangeMode === "custom") {
      beats = customEndBar * 4 - (customStartBar - 1) * 4;
    } else {
      beats = project.bars * 4;
    }

    const durationSec = beats > 0 ? beats * 60 / project.bpm + exportTail : 0;
    const wavBytes = wavFileSize(Math.ceil(durationSec * wavSampleRate), 2, wavBitDepth, { title: wavTitle, creator: wavCreator });
    const mp3Bytes = durationSec * MP3_BYTES_PER_SEC;

    const fmtSize = (bytes: number) => {
      if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
      return `${(bytes / 1024).toFixed(0)} KB`;
    };
    const fmtDur = (sec: number) => {
      if (sec < 60) return `${sec.toFixed(1)} s`;
      const rounded = Math.round(sec);
      const m = Math.floor(rounded / 60);
      const s = rounded % 60;
      return `${m}:${String(s).padStart(2, "0")}`;
    };

    return {
      durationSec,
      label: `~${fmtDur(durationSec)} · WAV ~${fmtSize(wavBytes)} · MP3 ~${fmtSize(mp3Bytes)}`,
    };
  }, [exportRangeMode, customStartBar, customEndBar, project.bars, project.bpm, project.loopEnabled, project.loopStartBeat,
    project.loopEndBeat, exportTail, wavSampleRate, wavBitDepth, wavTitle, wavCreator]);

  const peakUnavailable = typeof Worker === "undefined" ? "Requires browser worker support."
    : wavBitDepth === 32 ? "Choose 16-bit or 24-bit PCM."
    : normalizeWav ? "Turn off sample-peak normalization first."
    : exportEstimate.durationSec > 180 ? "Shorten this range to 180 seconds including tail." : undefined;
  const [projectInfoOpen, setProjectInfoOpen] = useState(false);
  const [importSummary, setImportSummary] =
    useState<ProjectImportSummary | null>(null);
  const [lastWav, setLastWav] = useState<{ blob: Blob; filename: string } | null>(
    null,
  );
  const exportAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => exportAbortRef.current?.abort(), []);
  const jsonImportRef = useRef<HTMLInputElement>(null);
  const midiImportRef = useRef<HTMLInputElement>(null);
  const [stemsExporting, setStemsExporting] = useState(false);
  const [stemProgress, setStemProgress] = useState<StemProgress | null>(null);
  const [dawPackExporting, setDawPackExporting] = useState(false);
  const [dawPackProgress, setDawPackProgress] = useState<StemProgress | null>(null);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [glossaryTerm, setGlossaryTerm] = useState<string | undefined>(undefined);
  const [lessonsOpen, setLessonsOpen] = useState(false);
  const [shortcutsPanelOpen, setShortcutsPanelOpen] = useState(false);

  const fsSaveSupported = canUseFileSystemAccess("save");
  const fsOpenSupported = canUseFileSystemAccess("open");
  const webShareSupported = canWebShare();
  const webShareFilesSupported = canWebShareFiles();

  const onExportDiagnostics = async () => {
    try {
      const { gather, checkBrowserCompat } = await import("./DiagnosticsDialog");
      const snap = await gather();
      const compat = checkBrowserCompat();
      const report = { ...snap, browserCompatibility: compat };
      const blob = new Blob([JSON.stringify(report, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      a.href = url;
      a.download = `sn-studio-diagnostics-${ts}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      getStore().setStatus("Diagnostics report exported", "info");
    } catch (err) {
      getStore().setStatus(
        `Diagnostics export failed: ${(err as Error).message}`,
        "error",
      );
    }
  };

  const startExport = async (format: ExportFormat) => {
    if (exportAbortRef.current) return;
    audio.stop();
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExportFormat(format);
    setExportError(null);
    setExportProgress({ phase: "decoding", progress: null });
    setExporting(true);
    const endCriticalOperation = beginStorageCriticalOperation();
    try {
      const proj = getStore().state.project;
      const { renderProject } = await loadAudioExporter();
      const result = await renderProject(
        proj,
        format,
        setExportProgress,
        { ...audioExportOptions, signal: controller.signal,
          truePeakCeilingDbtp: format !== "mp3" && !peakUnavailable ? truePeak : undefined },
      );
      controller.signal.throwIfAborted();
      if (result.clipping?.clipped && (format === "mp3" || !normalizeWav)) {
        getStore().setStatus(
          `Master clipped (${result.clipping.peakDb.toFixed(1)} dBFS) — consider lowering master.`,
          "warn",
        );
      }
      const filename = studioExportFilename(proj.name, proj.bpm, result.extension);
      let saved = false;
      if (fsSaveSupported && format === "wav") {
        try {
          const chosen = await saveBlobWithPicker(result.blob, filename, "wav");
          if (chosen) {
            saved = true;
            getStore().setStatus(`Saved ${chosen}`, "info");
          } else {
            // user cancelled the picker — fall back to a normal download
            // so the export isn't lost.
          }
        } catch (err) {
          getStore().setStatus(
            `Save dialog failed, downloading instead: ${(err as Error).message}`,
            "warn",
          );
        }
      }
      if (!saved) {
        downloadBlob(result.blob, filename);
        getStore().setStatus(`Exported ${format.toUpperCase()}`, "info");
      }
      let peakSummary: string | undefined;
      if (result.truePeak) {
        const { inputDbtp, outputDbtp, maxReductionDb } = result.truePeak;
        const peak = (value: number | null) => value == null ? "silence" : value.toFixed(2) + " dBTP";
        peakSummary = "Estimated peak " + peak(inputDbtp) + " → " + peak(outputDbtp) +
          " · max reduction " + maxReductionDb.toFixed(2) + " dB";
        getStore().setStatus(peakSummary, "info");
      }
      const exportWarnings = formatExportWarnings(result.warnings);
      if (exportWarnings) getStore().setStatus(exportWarnings, "warn");
      if (format === "wav") setLastWav({ blob: result.blob, filename });
      // Offer the share card after any successful export
      setShareCardData({
        peakSummary,
        projectName: proj.name,
        bpm: proj.bpm,
        genre: (proj as any).genre as string | undefined,
        exportDate: new Date(),
      });
      setExportModalOpen(false);
      setExportError(null);
      setShareCardOpen(true);
    } catch (err) {
      const msg = (err as Error).message || "Export failed";
      if (controller.signal.aborted) {
        getStore().setStatus("Export cancelled", "warn");
        setExportModalOpen(false);
        setExportError(null);
      } else {
        setExportError(msg);
        getStore().setStatus(`Export failed: ${msg}`, "error");
      }
    } finally {
      endCriticalOperation();
      exportAbortRef.current = null;
      setExportCancelling(false);
      setExporting(false);
    }
  };

  const cancelExport = () => {
    exportAbortRef.current?.abort();
    setExportCancelling(true);
  };

  const onJsonExport = async (mode: ProjectExportMode) => {
    const endCriticalOperation = beginStorageCriticalOperation();
    try {
      const proj = getStore().state.project;
      const text = await projectToJson(proj, mode);
      const blob = new Blob([text], { type: "application/json" });
      const filename = mode === "project-compact"
        ? studioProjectFilename(proj.name).replace(/\.snproj\.json$/, ".compact.snproj.json")
        : studioProjectFilename(proj.name);
      let saved = false;
      if (fsSaveSupported) {
        try {
          const chosen = await saveBlobWithPicker(blob, filename, "project");
          if (chosen) {
            saved = true;
            getStore().setStatus(`Saved ${chosen}`, "info");
          }
        } catch (err) {
          getStore().setStatus(
            `Save dialog failed, downloading instead: ${(err as Error).message}`,
            "warn",
          );
        }
      }
      if (!saved) {
        downloadBlob(blob, filename);
        getStore().setStatus(
          mode === "project-compact"
            ? "Compact backup exported"
            : mode === "project-with-samples"
              ? "Project + samples exported"
              : "Project exported",
          "info",
        );
      }
    } catch (err) {
      getStore().setStatus(
        `JSON export failed: ${(err as Error).message}`,
        "error",
      );
    } finally {
      endCriticalOperation();
    }
  };

  const onJsonImport = async (file: File) => {
    const endCriticalOperation = beginStorageCriticalOperation();
    try {
      assertJsonImportAllowed(file);
      const text = await file.text();
      const summary = summarizeProjectJson(text);
      setImportSummary(summary);
    } catch (err) {
      getStore().setStatus(
        `JSON import failed: ${(err as Error).message}`,
        "error",
      );
    } finally {
      endCriticalOperation();
    }
  };

  const confirmImport = async () => {
    if (!importSummary) return;
    const endCriticalOperation = beginStorageCriticalOperation();
    try {
      const proj = parseProjectJson(importSummary.jsonText);
      if (!(await preserveCurrentBeforeReplacement())) return;
      audio.stop();
      await saveProject(proj);
      await setLastProjectId(proj.id);
      resetStore(proj);
      setImportSummary(null);
      reloadIntoProject(proj.id);
    } catch (err) {
      getStore().setStatus(
        `Import failed: ${(err as Error).message}`,
        "error",
      );
    } finally {
      endCriticalOperation();
    }
  };

  const onOpenFromDisk = async () => {
    try {
      const file = await openProjectWithPicker();
      if (!file) return;
      await onJsonImport(file);
    } catch (err) {
      getStore().setStatus(
        `Open failed: ${(err as Error).message}`,
        "error",
      );
    }
  };

  const onShareLink = async () => {
    const result = await shareAppLink();
    if (result === "shared") {
      getStore().setStatus("Thanks for sharing the studio.", "info");
    } else if (result === "copied") {
      getStore().setStatus("Studio link copied to clipboard.", "info");
    } else if (result === "unsupported") {
      getStore().setStatus("Sharing isn't available in this browser.", "warn");
    }
  };

  const onShareLastWav = async () => {
    if (!lastWav) return;
    const result = await shareFile(lastWav.blob, lastWav.filename, {
      text: "Made this in Shotgun Ninjas Virtual Studio, a free browser DAW.",
    });
    if (result === "shared") {
      getStore().setStatus("Shared WAV", "info");
    } else if (result === "unsupported") {
      downloadBlob(lastWav.blob, lastWav.filename);
      getStore().setStatus(
        "File sharing isn't available — downloaded instead.",
        "warn",
      );
    }
  };

  const onShareProjectJson = async (mode: ProjectExportMode) => {
    try {
      const proj = getStore().state.project;
      const text = await projectToJson(proj, mode);
      const blob = new Blob([text], { type: "application/json" });
      const filename = studioProjectFilename(proj.name);
      const result = await shareFile(blob, filename, {
        text: "Project file made in Shotgun Ninjas Virtual Studio.",
      });
      if (result === "shared") {
        getStore().setStatus("Shared project", "info");
      } else if (result === "unsupported") {
        downloadBlob(blob, filename);
        getStore().setStatus(
          "File sharing isn't available — downloaded instead.",
          "warn",
        );
      }
    } catch (err) {
      getStore().setStatus(
        `Share failed: ${(err as Error).message}`,
        "error",
      );
    }
  };

  const onNew = async () => {
    const settings = getSettings();
    if (
      settings.confirmBeforeOverwrite &&
      !window.confirm(
        "Start a fresh project? The Studio will preserve your current work before replacing it.",
      )
    ) {
      return;
    }
    if (!(await preserveCurrentBeforeReplacement())) return;
    audio.stop();
    const proj = defaultProject();
    // Honor user defaults for new projects.
    proj.bpm = settings.defaultBpm;
    proj.masterVolume = settings.defaultMasterVolume;
    const drumTrack = proj.tracks.find((t) => t.kind === "drums");
    if (drumTrack) drumTrack.kitId = settings.defaultKit;
    try {
      await saveProject(proj);
      await setLastProjectId(proj.id);
      resetStore(proj);
      reloadIntoProject(proj.id);
    } catch (err) {
      getStore().setStatus(`New project failed: ${(err as Error).message}`, "error");
    }
  };

  const onSaveAs = async () => {
    const cur = getStore().state.project;
    const name = window.prompt("Save project as", `${cur.name} copy`);
    if (!name) return;
    try {
      const dup = await duplicateProject(cur, name);
      await setLastProjectId(dup.id);
      resetStore(dup);
      reloadIntoProject(dup.id);
    } catch (err) {
      getStore().setStatus(
        `Save As failed: ${(err as Error).message}`,
        "error",
      );
    }
  };

  const onDuplicate = async (id: string) => {
    const proj = await loadProject(id);
    if (!proj) return;
    const dup = await duplicateProject(proj, `${proj.name} copy`);
    setProjects(await listProjects());
    getStore().setStatus(`Duplicated to “${dup.name}”`, "info");
  };

  const onMidiExport = (options: RenderOptions = {}) => {
    try {
      const proj = getStore().state.project;
      const exportTracks = proj.tracks.filter((t) => t.kind !== "vocals");
      if (exportTracks.length === 0) {
        getStore().setStatus("No exportable tracks for MIDI.", "warn");
        return;
      }

      let startBeat: number;
      let endBeat: number;
      if (
        options.customStartBeat !== undefined &&
        options.customEndBeat !== undefined &&
        options.customEndBeat > options.customStartBeat
      ) {
        startBeat = Math.max(0, options.customStartBeat);
        endBeat = Math.min(proj.bars * 4, options.customEndBeat);
      } else if (
        options.loopOnly &&
        proj.loopEnabled &&
        proj.loopEndBeat > proj.loopStartBeat
      ) {
        startBeat = proj.loopStartBeat;
        endBeat = proj.loopEndBeat;
      } else {
        startBeat = 0;
        endBeat = proj.bars * 4;
      }

      const bytes = encodeMidiFile(proj, exportTracks, { startBeat, endBeat });
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "audio/midi" });
      const safe = proj.name.replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "") || "song";
      downloadBlob(blob, `${safe}.mid`);
      getStore().setStatus("MIDI exported", "info");
      setExportModalOpen(false);
    } catch (err) {
      getStore().setStatus(`MIDI export failed: ${(err as Error).message}`, "error");
    }
  };

  const onMusicXmlExport = (options: RenderOptions = {}) => {
    try {
      const proj = getStore().state.project;

      let startBeat: number;
      let endBeat: number;
      if (
        options.customStartBeat !== undefined &&
        options.customEndBeat !== undefined &&
        options.customEndBeat > options.customStartBeat
      ) {
        startBeat = Math.max(0, options.customStartBeat);
        endBeat = Math.min(proj.bars * 4, options.customEndBeat);
      } else if (
        options.loopOnly &&
        proj.loopEnabled &&
        proj.loopEndBeat > proj.loopStartBeat
      ) {
        startBeat = proj.loopStartBeat;
        endBeat = proj.loopEndBeat;
      } else {
        startBeat = 0;
        endBeat = proj.bars * 4;
      }

      const xml = encodeMusicXml(proj, { startBeat, endBeat });
      const blob = new Blob([xml], { type: "application/vnd.recordare.musicxml+xml" });
      const safe = proj.name.replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "") || "song";
      downloadBlob(blob, `${safe}.musicxml`);
      getStore().setStatus("MusicXML exported", "info");
      setExportModalOpen(false);
    } catch (err) {
      getStore().setStatus(`MusicXML export failed: ${(err as Error).message}`, "error");
    }
  };

  const onStemsExport = async (options: StemRenderOptions = {}) => {
    if (exportAbortRef.current) return;
    const dry = options.stemMode === "dry-source";
    const label = dry ? "Dry source stems" : "Processed stems";
    const controller = new AbortController();
    exportAbortRef.current = controller;
    audio.stop();
    setStemsExporting(true);
    setStemProgress(null);
    setExportModalOpen(false);
    const endCriticalOperation = beginStorageCriticalOperation();
    try {
      const proj = getStore().state.project;
      const { exportStemsZip } = await loadAudioExporter();
      const blob = await exportStemsZip(proj, { ...options, signal: controller.signal }, setStemProgress);
      controller.signal.throwIfAborted();
      const safe = proj.name.replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "") || "song";
      downloadBlob(blob, `${safe}${dry ? "_dry_source" : ""}_stems.zip`);
      getStore().setStatus(`${label} exported`, "info");
    } catch (err) {
      if (controller.signal.aborted) getStore().setStatus(`${label} export cancelled`, "warn");
      else getStore().setStatus(`${label} export failed. ${(err as Error).message}`, "error");
    } finally {
      endCriticalOperation();
      exportAbortRef.current = null;
      setExportCancelling(false);
      setStemsExporting(false);
      setStemProgress(null);
    }
  };

  const onDawPackExport = async (options: RenderOptions = {}) => {
    if (exportAbortRef.current) return;
    const controller = new AbortController();
    exportAbortRef.current = controller;
    audio.stop();
    setDawPackExporting(true);
    setDawPackProgress(null);
    setExportModalOpen(false);
    const endCriticalOperation = beginStorageCriticalOperation();
    try {
      const proj = getStore().state.project;

      let startBeat: number;
      let endBeat: number;
      if (
        options.customStartBeat !== undefined &&
        options.customEndBeat !== undefined &&
        options.customEndBeat > options.customStartBeat
      ) {
        startBeat = Math.max(0, options.customStartBeat);
        endBeat = Math.min(proj.bars * 4, options.customEndBeat);
      } else if (
        options.loopOnly &&
        proj.loopEnabled &&
        proj.loopEndBeat > proj.loopStartBeat
      ) {
        startBeat = proj.loopStartBeat;
        endBeat = proj.loopEndBeat;
      } else {
        startBeat = 0;
        endBeat = proj.bars * 4;
      }


      const projectJson = await projectToJson(proj, "project-only");
      controller.signal.throwIfAborted();
      const melodicTracks = proj.tracks.filter(
        (t) => t.kind !== "vocals" && t.noteClips.some((c) => c.notes.length > 0),
      );
      const midiFiles = melodicTracks.map((t) => ({
        name: t.name,
        bytes: encodeSingleTrackMidi(proj, t, { startBeat, endBeat }),
      }));
      const { exportDawPack } = await loadAudioExporter();
      const blob = await exportDawPack(proj, projectJson, midiFiles, { ...options, signal: controller.signal }, setDawPackProgress);
      controller.signal.throwIfAborted();
      const safe = proj.name.replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "") || "song";
      downloadBlob(blob, `${safe}_dawpack.zip`);
      getStore().setStatus("DAW Pack exported", "info");
    } catch (err) {
      if (controller.signal.aborted) getStore().setStatus("DAW Pack export cancelled", "warn");
      else getStore().setStatus(`DAW Pack export failed: ${(err as Error).message}`, "error");
    } finally {
      endCriticalOperation();
      exportAbortRef.current = null;
      setExportCancelling(false);
      setDawPackExporting(false);
      setDawPackProgress(null);
    }
  };

  const onMidiImport = async (file: File) => {
    const store = getStore();
    const { projectLoadRevision } = store.state;
    const stillOpen = () => store === getStore() && store.state.projectLoadRevision === projectLoadRevision;
    try {
      const [buffer, { parseMidiFile, midiToTrackPartials }] = await Promise.all([
        file.arrayBuffer(), import("../lib/import/midi"),
      ]);
      if (!stillOpen()) return;
      const parsed = parseMidiFile(buffer);
      const trackPartials = midiToTrackPartials(parsed);
      if (trackPartials.length === 0) {
        getStore().setStatus("No note tracks found in MIDI file.", "warn");
        return;
      }
      const newId = () =>
        `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      for (const tp of trackPartials) {
        const trackId = newId();
        const newTrack = {
          id: trackId,
          name: tp.name || "MIDI Import",
          kind: tp.kind,
          preset: tp.kind === "drums" ? "acoustic" : "electric",
          volume: 0.78,
          pan: 0,
          muted: false,
          solo: false,
          armed: false,
          noteClips: [tp.clip],
          audioClips: [],
          fx: { reverb: 0.1, delay: 0, filter: 1 },
          eq: { low: 0, mid: 0, high: 0, hpfOn: false, hpfHz: 80 },
          sends: { roomReverb: 0, neonHall: 0, tapeDelay: 0, darkSlapback: 0 },
          fxRack: {},
          meta: {},
        } as import("../types").Track;
        getStore().patchProject({
          tracks: [...getStore().state.project.tracks, newTrack],
        });
      }
      getStore().setStatus(
        `Imported ${trackPartials.length} track${trackPartials.length > 1 ? "s" : ""} from MIDI`,
        "info",
      );
    } catch (err) {
      if (stillOpen()) store.setStatus(`MIDI import failed: ${(err as Error).message}`, "error");
    }
  };

  const openLoadDialog = async () => {
    setProjects(await listProjects());
    setOpenLoad(true);
  };

  /**
   * Project replacement must not outrun the latest edit. Normal projects are
   * durably saved; intentionally temporary demos receive a recovery draft so
   * simply browsing demos does not silently promote each one into Load.
   * Replacement aborts on any storage failure.
   */
  const preserveCurrentBeforeReplacement = async (): Promise<boolean> => {
    const { project: current, isTransientProject } = getStore().state;
    try {
      await preserveProjectForReplacement(current, isTransientProject);
      return true;
    } catch (err) {
      getStore().setStatus(
        `Current project could not be preserved; replacement cancelled: ${(err as Error).message}`,
        "error",
      );
      return false;
    }
  };

  const onLoad = async (id: string) => {
    if (!(await preserveCurrentBeforeReplacement())) return;
    try {
      const proj = await loadProject(id);
      if (!proj) {
        getStore().setStatus("The selected project is no longer available.", "warn");
        setProjects(await listProjects());
        return;
      }
      audio.stop();
      await setLastProjectId(id);
      resetStore(proj);
      setOpenLoad(false);
      reloadIntoProject(proj.id);
    } catch (err) {
      getStore().setStatus(`Load failed: ${(err as Error).message}`, "error");
    }
  };

  /**
   * Re-open whatever project the user had loaded before the last reload —
   * useful after accidental refreshes or when bouncing back from a demo.
   * Falls back to a toast when no last-session pointer exists yet.
   */
  const onRestoreLastSession = async () => {
    try {
      const lastId = await getLastProjectId();
      if (!lastId) {
        getStore().setStatus("No previous session to restore", "warn");
        return;
      }
      if (!(await preserveCurrentBeforeReplacement())) return;
      const proj = await loadProject(lastId);
      if (!proj) {
        getStore().setStatus("Last session is no longer available", "warn");
        return;
      }
      audio.stop();
      resetStore(proj);
      flushMixToEngine(proj);
      setOpenLoad(false);
      getStore().setStatus(`Restored "${proj.name}"`, "info");
    } catch (err) {
      getStore().setStatus(
        `Restore failed: ${(err as Error).message}`,
        "error",
      );
    }
  };

  /**
   * Pull the draft snapshot (autosaved on every dirty edit) and load
   * it into the studio. The Recovery banner does the same thing on
   * boot; this menu entry lets the user pull it later if they
   * dismissed the banner.
   */
  const onRecoverUnsaved = async () => {
    try {
      const snap = drafts[draftIndex];
      if (!snap) {
        getStore().setStatus("No unsaved draft to recover", "warn");
        return;
      }
      const proj = await hydrateDraft(snap);
      const current = getStore().state;
      if (
        current.isTransientProject &&
        !window.confirm(
          "Recover the older draft? This replaces the current temporary demo, which has not been saved as a project.",
        )
      ) {
        return;
      }
      if (!current.isTransientProject && current.project.id === snap.projectId) {
        // Preserve current edits without overwriting the very draft being restored.
        await createSnapshot(current.project);
      } else if (!current.isTransientProject && !(await preserveCurrentBeforeReplacement())) {
        return;
      }
      audio.stop();
      resetStore(proj);
      flushMixToEngine(proj);
      setOpenLoad(false);
      getStore().setStatus("Unsaved work restored", "info");
    } catch (err) {
      getStore().setStatus(
        `Recovery failed: ${(err as Error).message}`,
        "error",
      );
    }
  };

  const onDiscardDraft = async () => {
    try {
      await clearDraft(drafts[draftIndex]);
      getStore().setStatus("Unsaved draft discarded", "info");
      setDraftIndex(0);
      setDrafts(await listDrafts());
    } catch (err) {
      getStore().setStatus(
        `Discard failed: ${(err as Error).message}`,
        "error",
      );
    }
  };

  // Settings: autosave interval and live presence of a recoverable draft
  // (so the menu can disable the Recover action when there's nothing to
  // recover). Subscribed to settings so the Off/15/30/60 control stays
  // in sync across header instances.
  const [autosaveSec, setAutosaveSec] = useState<AutosaveIntervalSec>(
    () => getSettings().autosaveIntervalSec,
  );
  useEffect(
    () => subscribeSettings((s) => setAutosaveSec(s.autosaveIntervalSec)),
    [],
  );
  const [drafts, setDrafts] = useState<Awaited<ReturnType<typeof listDrafts>>>([]);
  const [draftIndex, setDraftIndex] = useState(0);
  const draftPresent = !!drafts[draftIndex];
  useEffect(() => {
    if (!openLoad) return;
    let cancelled = false;
    setVersionMessage("");
    Promise.all([listDrafts(), listProjects(true), storageWarning().catch(() => "")])
      .then(([available, versions, warning]) => {
        if (cancelled) return;
        setDraftIndex(0);
        setDrafts(available);
        setSnapshots(versions);
        setVersionMessage(warning);
      })
      .catch(error => { if (!cancelled) setVersionMessage(describeSaveError(error)); });
    return () => {
      cancelled = true;
      setDrafts([]);
      setSnapshots([]);
    };
  }, [openLoad]);

  const changeVersion = async (action: "create" | "restore" | "delete", item?: SavedList[number]) => {
    if (writingVersion) return;
    if (action === "delete" && !window.confirm("Delete this snapshot and its own media?")) return;
    setWritingVersion(true);
    try {
      if (action === "create") {
        await createSnapshot(getStore().state.project);
        setVersionMessage("Snapshot saved. You can keep editing this song.");
      } else if (item && action === "restore") {
        const copy = await restoreSnapshot(item.id);
        setProjects(await listProjects());
        setVersionMessage("Created " + copy.name + " in Your projects. Your current song is still open.");
      } else if (item) {
        await deleteProject(item.id, item.revision);
        setVersionMessage("Snapshot deleted.");
      }
      setSnapshots(await listProjects(true));
    } catch (error) {
      setVersionMessage(describeSaveError(error));
    } finally {
      setWritingVersion(false);
    }
  };
  const onDelete = async (item: SavedList[number]) => {
    try {
      await deleteProject(item.id, item.revision);
      setProjects(await listProjects());
    } catch (error) {
      getStore().setStatus(describeSaveError(error), "error");
    }
  };

  return (
    <header className="min-h-14 shrink-0 min-w-0 border-b border-border flex flex-wrap items-center px-2 lg:px-3 py-2 gap-2 bg-graphite">
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setLocation("/")}
          className="flex items-center gap-2 hover:opacity-75 transition-opacity duration-150"
          title="Back to home"
          aria-label="Back to home"
        >
          <Logo className="w-8 h-8" />
          <div className="hidden min-[1560px]:block leading-tight">
            <div className="font-display text-sm tracking-[0.2em] text-foreground/90">
              SHOTGUN NINJAS
            </div>
            <div className="font-mono text-[10px] tracking-[0.3em] text-primary uppercase">
              Virtual Studio
            </div>
          </div>
        </button>
      </div>

      <div className="h-8 w-px shrink-0 bg-border" />

      <div className="flex min-w-24 max-w-sm flex-1 items-center gap-2">
        <span className="hidden min-[900px]:inline text-xs text-muted-foreground font-mono uppercase tracking-wider">
          Project
        </span>
        <Input
          value={project.name}
          onChange={(e) => getStore().patchProject({ name: e.target.value })}
          className="h-8 min-w-0 bg-background border-border px-2 font-mono text-sm"
          aria-label="Project name"
          autoCorrect="off"
          spellCheck={false}
          data-testid="project-name-input"
        />
      </div>

      <StudioModeControls />
      {workspaceCommand}

      <div className="flex shrink-0 items-center gap-1">
        <Tip label="Save project (S)">
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.dispatchEvent(new CustomEvent("studio:save"))}
            className="h-8 gap-1.5 px-2 font-mono text-xs"
            aria-label="Save project"
          >
            <Save className="w-3.5 h-3.5" />
            <span className={basicMode ? "inline" : "hidden xl:inline"}>Save</span>
          </Button>
        </Tip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 px-2 font-mono text-xs"
              aria-label="Project menu"
              data-testid="project-menu"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Project</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="font-mono text-xs">
            <DropdownMenuItem onClick={onNew} className="font-mono text-xs">
              <FilePlus2 className="w-3.5 h-3.5 mr-1.5" /> New project
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onSaveAs} className="font-mono text-xs">
              <Copy className="w-3.5 h-3.5 mr-1.5" /> Save as
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={openLoadDialog}
              className="font-mono text-xs"
            >
              <FolderOpen className="w-3.5 h-3.5 mr-1.5" /> Load / demos
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => setProjectInfoOpen(true)}
              className="font-mono text-xs"
              data-testid="open-project-info"
            >
              <Tag className="w-3.5 h-3.5 mr-1.5" /> Project info
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Tip label="Load projects and demos">
          <Button
            variant="outline"
            size="sm"
            onClick={openLoadDialog}
            className="h-8 gap-1.5 px-2 font-mono text-xs"
            aria-label="Load projects and demos"
            data-testid="open-load-dialog"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span className={basicMode ? "inline" : "hidden xl:inline"}>Load</span>
          </Button>
        </Tip>

        <Button
          variant="outline"
          size="sm"
          onClick={() => setExportModalOpen(true)}
          disabled={exporting || stemsExporting || dawPackExporting}
          className="h-8 gap-1.5 px-2 font-mono text-xs"
          aria-label="Export project"
          data-testid="open-export"
        >
          <Download className="w-3.5 h-3.5" />
          <span className={basicMode ? "inline" : "hidden xl:inline"}>Export</span>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 px-2 font-mono text-xs"
              aria-label="Learn menu"
              data-testid="learn-menu"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span className={basicMode ? "inline" : "hidden xl:inline"}>Learn</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="font-mono text-xs">
            <DropdownMenuItem onClick={() => { window.dispatchEvent(new CustomEvent("studio:producer")); }} className="font-mono text-xs" data-testid="open-producer">
              <Sparkles className="w-3.5 h-3.5 mr-1.5" /> Ninja Producer
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => setCreativeCompassOpen(true)}
              className="font-mono text-xs"
              data-testid="open-creative-compass"
            >
              <Sparkles className="w-3.5 h-3.5 mr-1.5" /> The Dojo
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => setLessonsOpen(true)}
              className="font-mono text-xs"
            >
              <GraduationCap className="w-3.5 h-3.5 mr-1.5" /> Lessons
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => getStore().set({ showHelp: true })}
              className="font-mono text-xs"
            >
              <HelpCircle className="w-3.5 h-3.5 mr-1.5" />
              Quick start
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                setGlossaryTerm(undefined);
                setGlossaryOpen(true);
              }}
              className="font-mono text-xs"
            >
              <BookOpen className="w-3.5 h-3.5 mr-1.5" /> Music glossary
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => setShortcutsPanelOpen(true)}
              className="font-mono text-xs"
            >
              <KeyboardIcon className="w-3.5 h-3.5 mr-1.5" /> Shortcuts
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2 font-mono text-xs"
              aria-label="More studio commands"
              data-testid="more-menu"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="font-mono text-xs">
            <DropdownMenuItem
              onClick={() => setSettingsOpen(true)}
              className="font-mono text-xs"
            >
              <SettingsIcon className="w-3.5 h-3.5 mr-1.5" /> Settings
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => setAboutOpen(true)}
              className="font-mono text-xs"
            >
              <Info className="w-3.5 h-3.5 mr-1.5" /> About &amp; changelog
            </DropdownMenuItem>
            <DropdownMenuItem onClick={toggleFullscreen} className="font-mono text-xs">
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5 mr-1.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 mr-1.5" />
              )}
              {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            </DropdownMenuItem>
            {pwaInstall.available && (
              <DropdownMenuItem
                onSelect={() => pwaInstall.activate()}
                className="font-mono text-xs"
                data-testid="desktop-pwa-install-action"
              >
                {pwaInstall.kind === "install" ? (
                  <Download className="w-3.5 h-3.5 mr-1.5" />
                ) : (
                  <Share2 className="w-3.5 h-3.5 mr-1.5" />
                )}
                {pwaInstall.label}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => { void onExportDiagnostics(); }}
              className="font-mono text-xs"
            >
              <Download className="w-3.5 h-3.5 mr-1.5" />
              Export Diagnostics
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {!basicMode && showShortcutsButton && (
          <Tip label="Keyboard shortcuts (?)" >
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShortcutsOpen(true)}
              className="hidden 2xl:inline-flex h-8 px-2 font-mono text-xs"
              aria-label="Keyboard shortcuts"
            >
              <KeyboardIcon className="w-3.5 h-3.5" />
            </Button>
          </Tip>
        )}
        {!basicMode && pwaInstall.available && (
          <div className="hidden 2xl:block">
            <Button
              size="sm"
              variant="outline"
              onClick={pwaInstall.activate}
              className="h-8 gap-1.5 font-mono text-[11px] uppercase tracking-wider"
              title={
                pwaInstall.kind === "install"
                  ? "Install Shotgun Ninjas Virtual Studio"
                  : "Add Shotgun Ninjas Virtual Studio to your Home Screen"
              }
            >
              {pwaInstall.kind === "install" ? (
                <Download className="w-3.5 h-3.5" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              {pwaInstall.label}
            </Button>
          </div>
        )}
        {!basicMode && <ThemeSwitcher />}
        {pwaInstall.dialog}
        <input
          ref={jsonImportRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onJsonImport(f);
            e.target.value = "";
          }}
        />
        <input
          ref={midiImportRef}
          type="file"
          accept=".mid,.midi,audio/midi,audio/x-midi"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onMidiImport(f);
            e.target.value = "";
          }}
        />
      </div>

      {stemsExporting || dawPackExporting ? (
        <ArchiveExportProgress
          label={stemsExporting ? "Rendering stems…" : "Building DAW Pack…"}
          progress={stemsExporting ? stemProgress : dawPackProgress}
          cancelling={exportCancelling}
          onCancel={cancelExport}
        />
      ) : null}

      {/* Export modal — opens chooser, kicks off render, shows progress, cancel, errors */}
      <Dialog
        open={exportModalOpen || exporting || exportError !== null}
        onOpenChange={(open) => {
          if (!open) {
            if (exporting) return; // can't dismiss mid-render
            setExportModalOpen(false);
            setExportError(null);
          }
        }}
      >
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Export song</DialogTitle>
            <DialogDescription>
              {basicMode && <span className="block mb-2">Download music to listen to, or a project backup to keep editing on another day or device.</span>}
              <span className="font-mono text-xs">
                {project.name} · {project.bpm} BPM ·{" "}
                {project.loopEnabled
                  ? `loop ${project.loopStartBeat}–${project.loopEndBeat} beats`
                  : `${project.bars} bars`}
              </span>
            </DialogDescription>
          </DialogHeader>

          {!exporting && !exportError && (
            <div className="space-y-3">
              <ClippingWarning />

              <div className="space-y-1">
                <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground mb-1">
                  {basicMode ? "How much of your song?" : "Export range"}
                </div>
                <label className="flex items-center gap-2 text-xs font-mono cursor-pointer">
                  <input
                    type="radio"
                    name="export-range"
                    value="whole"
                    checked={exportRangeMode === "whole"}
                    onChange={() => getStore().setExportRangeMode("whole")}
                  />
                  Whole song ({project.bars} bars){basicMode && " · recommended"}
                </label>
                {project.loopEnabled && (
                  <label className="flex items-center gap-2 text-xs font-mono cursor-pointer">
                    <input
                      type="radio"
                      name="export-range"
                      value="loop"
                      checked={exportRangeMode === "loop"}
                      onChange={() => getStore().setExportRangeMode("loop")}
                    />
                    Loop region (bars {Math.floor(project.loopStartBeat / 4) + 1}–{Math.ceil(project.loopEndBeat / 4)})
                  </label>
                )}
                <label className="flex items-center gap-2 text-xs font-mono cursor-pointer">
                  <input
                    type="radio"
                    name="export-range"
                    value="custom"
                    checked={exportRangeMode === "custom"}
                    onChange={() => getStore().setExportRangeMode("custom")}
                  />
                  Custom range
                  {!basicMode && exportRangeMode !== "custom" && (
                    <span className="text-[10px] text-muted-foreground/70">
                      — or drag the Export strip on the timeline
                    </span>
                  )}
                </label>
                {exportRangeMode === "custom" && (
                  <div className="flex items-center gap-2 ml-5 mt-1">
                    <span className="text-xs font-mono text-muted-foreground">Bar</span>
                    <input
                      type="number"
                      min={1}
                      max={project.bars}
                      value={customStartBar}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(project.bars, Number(e.target.value)));
                        const end = Math.max(v, customEndBar);
                        getStore().setExportRangeBars(v, end);
                      }}
                      className="w-16 h-7 rounded border border-border bg-background px-2 text-xs font-mono text-center"
                      aria-label="First bar to export"
                      data-testid="export-custom-start-bar"
                    />
                    <span className="text-xs font-mono text-muted-foreground">to</span>
                    <input
                      type="number"
                      min={1}
                      max={project.bars}
                      value={customEndBar}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(project.bars, Number(e.target.value)));
                        const start = Math.min(v, customStartBar);
                        getStore().setExportRangeBars(start, v);
                      }}
                      className="w-16 h-7 rounded border border-border bg-background px-2 text-xs font-mono text-center"
                      aria-label="Last bar to export"
                      data-testid="export-custom-end-bar"
                    />
                    <span className="text-xs font-mono text-muted-foreground">
                      ({customEndBar - customStartBar + 1} bar{customEndBar - customStartBar + 1 !== 1 ? "s" : ""})
                    </span>
                  </div>
                )}
              </div>

              {exportEstimate.durationSec > 0 && (
                <div className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-muted/50 border border-border font-mono text-xs text-muted-foreground">
                  <span className="text-foreground font-semibold">{exportEstimate.label}</span>
                </div>
              )}
              {exportEstimate.durationSec === 0 && (
                <div className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-destructive/10 border border-destructive/30 font-mono text-xs text-destructive">
                  Range is empty — nothing to export.
                </div>
              )}

              <ExportSamplesWarning />

              <details key={basicMode ? "basic-audio-export" : "studio-audio-export"} open={!basicMode} className="rounded-md border border-border">
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Audio export settings</summary>
                <p className="px-3 pb-2 text-xs text-muted-foreground">FLAC shares these WAV settings and tags at 16 or 24 bits.</p>
                <div className="grid grid-cols-2 gap-3 px-3 pb-3">
                  <label className="grid gap-1 text-xs">
                    WAV bit depth
                    <select value={wavBitDepth} onChange={(event) => setWavBitDepth(Number(event.target.value) as WavBitDepth)} className="h-8 w-full min-w-0 rounded border border-border bg-background px-2 text-foreground">
                      {WAV_BIT_DEPTHS.map((depth) => <option key={depth} value={depth}>{depth}-bit {depth === 32 ? "float" : "PCM"}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs">
                    WAV sample rate
                    <select value={wavSampleRate} onChange={(event) => setWavSampleRate(Number(event.target.value) as WavSampleRate)} className="h-8 w-full min-w-0 rounded border border-border bg-background px-2 text-foreground">
                      {WAV_SAMPLE_RATES.map((rate) => <option key={rate} value={rate}>{rate / 1000} kHz</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs">
                    Effect tail
                    <select value={exportTail} onChange={(event) => setExportTail(Number(event.target.value))} className="h-8 w-full min-w-0 rounded border border-border bg-background px-2 text-foreground">
                      <option value={0}>None</option>
                      {[1, 3, 5, 10].map((seconds) => <option key={seconds} value={seconds}>{seconds} s</option>)}
                    </select>
                  </label>
                  <div className="space-y-2 text-xs" style={{ alignSelf: "flex-end" }}>
                    <label className="flex gap-2">
                      <input type="checkbox" checked={normalizeWav} onChange={(event) => setNormalizeWav(event.target.checked)} className="accent-primary" />
                      Normalize WAV and FLAC to −1 dBFS peak
                    </label>
                    <label className="flex gap-2">
                      <input type="checkbox" checked={wavBitDepth !== 32 && ditherWav} disabled={wavBitDepth === 32} onChange={(event) => setDitherWav(event.target.checked)} className="accent-primary" />
                      {wavBitDepth === 32 ? "Dither requires integer PCM" : "Dither integer PCM"}
                    </label>
                  </div>
                </div>
                <div className="space-y-2 px-3 pb-3 text-xs">
                  <div className="grid gap-1 rounded border border-border bg-muted/25 p-2">
                    <label className="flex flex-wrap items-center justify-between gap-1">
                      True-peak ceiling
                      <select aria-label="True-peak ceiling" aria-describedby="export-peak-scope"
                        disabled={Boolean(peakUnavailable)} value={peakUnavailable ? "" : truePeak ?? ""}
                        onChange={event => setExportCeiling(event.target.value
                          ? { projectId: project.id, dbtp: Number(event.target.value) } : undefined)}
                        className="h-8 rounded border border-border bg-background px-2 text-foreground disabled:opacity-60">
                        <option value="">Off</option>
                        {[-0.5, -1, -2, -3, -6, -12].map(level =>
                          <option key={level} value={level}>{level} dBTP</option>)}
                      </select>
                    </label>
                    <p id="export-peak-scope" className="text-muted-foreground">
                      {peakUnavailable ?? "Stereo WAV and FLAC mixes only · 180 s with tail · 8× detection · linked lookahead."}
                    </p>
                  </div>
                  <label className="flex gap-2">
                    <input type="checkbox" checked={includeWavMetadata} className="accent-primary"
                      onChange={(event) => setWavMetadataDraft(event.target.checked ? { projectId: project.id } : undefined)} />
                    Include WAV mix title and creator
                  </label>
                  {includeWavMetadata && (
                    <div className="grid grid-cols-1 min-[374px]:grid-cols-2 gap-3">
                      <label className="grid min-w-0 gap-1">
                        WAV title
                        <input value={wavTitle ?? ""} maxLength={WAV_METADATA_MAX_LENGTH}
                          className="h-8 w-full min-w-0 rounded border border-border bg-background px-2 text-foreground"
                          onChange={(event) => setWavMetadataDraft({ ...wavMetadataDraft, title: event.target.value })} />
                      </label>
                      <label className="grid min-w-0 gap-1">
                        WAV creator (optional)
                        <input value={wavCreator ?? ""} maxLength={WAV_METADATA_MAX_LENGTH}
                          className="h-8 w-full min-w-0 rounded border border-border bg-background px-2 text-foreground"
                          onChange={(event) => setWavMetadataDraft({ ...wavMetadataDraft, creator: event.target.value })} />
                      </label>
                    </div>
                  )}
                </div>
              </details>

              <div className="grid grid-cols-1 gap-2 [&_button:focus-visible]:outline-none [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-ring">
                <button
                  type="button"
                  data-testid="export-wav"
                  onClick={() => startExport("wav")}
                  className="w-full text-left border border-primary/50 rounded-md p-3 bg-primary/5 hover:bg-primary/10 transition-colors"
                >
                  <div className="font-mono text-sm">{basicMode ? "Download song (WAV) · recommended" : "Export audio (WAV)"}</div>
                  <div className="text-xs text-muted-foreground">
                    {basicMode ? "An uncompressed audio file you can play and share." : `${wavSampleRate / 1000} kHz · ${wavBitDepth}-bit ${wavBitDepth === 32 ? "float" : "PCM"} · stereo`}
                    {fsSaveSupported && " Pick a save location."}
                  </div>
                </button>
                <button
                  type="button"
                  data-testid="export-flac"
                  disabled={wavBitDepth === 32 || typeof Worker === "undefined"}
                  onClick={() => startExport("flac")}
                  className="w-full text-left border border-border rounded-md p-3 bg-background enabled:hover:bg-accent/40 disabled:opacity-70 transition-colors"
                >
                  <div className="font-mono text-sm">{basicMode ? "Download lossless song (FLAC)" : "Export FLAC"}</div>
                  <div className="text-xs text-muted-foreground">
                    {typeof Worker === "undefined" ? "This browser lacks Web Worker support."
                      : wavBitDepth === 32 ? "Choose 16-bit or 24-bit PCM in Audio export settings."
                      : `${wavSampleRate / 1000} kHz · ${wavBitDepth}-bit stereo · lossless compression`}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => startExport("mp3")}
                  className="w-full text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                >
                  <div className="font-mono text-sm">{basicMode ? "Download smaller song (MP3)" : "Export MP3"}</div>
                  <div className="text-xs text-muted-foreground">
                    {basicMode ? "An audio file that takes up less space and is easy to send." : "192 kbps stereo. Smaller, easy to share."}
                  </div>
                </button>
                <button
                  type="button"
                  data-testid="export-project-with-samples"
                  onClick={() => {
                    onJsonExport("project-with-samples");
                    setExportModalOpen(false);
                  }}
                  className="text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                >
                  <div className="font-mono text-sm flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" /> {basicMode ? "Download project backup (JSON)" : "Export project + samples"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {basicMode ? "Keep your notes, settings, and imported sounds together. Open this file with Load to keep making music." : "Self-contained .snproj.json with embedded audio. Choose this v2 format for older Studio versions."}
                  </div>
                </button>
              </div>

              <details key={basicMode ? "basic-export" : "advanced-export"} open={!basicMode} className="space-y-3">
                <summary className="cursor-pointer rounded-md border border-border px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Advanced export options</summary>
                <button
                  type="button"
                  data-testid="export-project-compact"
                  onClick={() => {
                    onJsonExport("project-compact");
                    setExportModalOpen(false);
                  }}
                  className="w-full text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                >
                  <div className="font-mono text-sm flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" /> Compact backup
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Save a split recording once with all its edits. Open this v3 file in a Studio version with compact backup support.
                  </div>
                </button>
                <button
                  type="button"
                  data-testid="export-project-only"
                  onClick={() => {
                    onJsonExport("project-only");
                    setExportModalOpen(false);
                  }}
                  className="w-full text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                >
                  <div className="font-mono text-sm flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" /> Export project only
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Lightweight .snproj.json with no embedded audio. Keep a separate copy of imported sounds.
                  </div>
                </button>
              <div className="pt-1 border-t border-border space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground pt-1">
                  DAW &amp; Format Exports
                </div>
                <button
                  type="button"
                  onClick={() => onDawPackExport(audioExportOptions)}
                  className="w-full text-left border border-primary/50 rounded-md p-3 bg-primary/5 hover:bg-primary/10 transition-colors"
                >
                  <div className="font-mono text-sm flex items-center gap-1 text-primary">
                    <Download className="w-3.5 h-3.5" /> Export to DAW Pack
                  </div>
                  <div className="text-xs text-muted-foreground">
                    ZIP with mix, stems, MIDI and project file. Open in Ableton, Logic, FL Studio…
                  </div>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onMidiExport(selectedExportRange)}
                    className="text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                  >
                    <div className="font-mono text-sm">Export MIDI</div>
                    <div className="text-xs text-muted-foreground">
                      Standard .mid — import into any DAW or notation app.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStemsExport(audioExportOptions)}
                    className="text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                  >
                    <div className="font-mono text-sm">Export Processed Stems (ZIP)</div>
                    <div className="text-xs text-muted-foreground">
                      WAVs for tracks and routed buses at the selected bit depth and sample rate.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStemsExport({ ...audioExportOptions, stemMode: "dry-source" })}
                    className="text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                  >
                    <div className="font-mono text-sm">Export Dry Source Stems (ZIP)</div>
                    <div className="text-xs text-muted-foreground">
                      Track WAVs before mixer processing. Includes muted tracks with source clips.
                    </div>
                  </button>
                  {hasMelodicTracks(project) && (
                    <button
                      type="button"
                      onClick={() => onMusicXmlExport(selectedExportRange)}
                      className="text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                    >
                      <div className="font-mono text-sm">Export MusicXML</div>
                      <div className="text-xs text-muted-foreground">
                        Open in MuseScore, Sibelius, Finale, Dorico…
                      </div>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setExportModalOpen(false);
                      midiImportRef.current?.click();
                    }}
                    className="text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                  >
                    <div className="font-mono text-sm flex items-center gap-1">
                      <Upload className="w-3.5 h-3.5" /> Import MIDI
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Add tracks from a .mid file.
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border">
                <button
                  type="button"
                  data-testid="import-from-disk"
                  onClick={() => {
                    setExportModalOpen(false);
                    if (fsOpenSupported) {
                      onOpenFromDisk();
                    } else {
                      jsonImportRef.current?.click();
                    }
                  }}
                  className="text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                >
                  <div className="font-mono text-sm flex items-center gap-1">
                    <Upload className="w-3.5 h-3.5" /> Open project file
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Restore a .snproj.json from disk.
                  </div>
                </button>
                <button
                  type="button"
                  data-testid="share-project"
                  onClick={() => {
                    if (webShareFilesSupported) {
                      onShareProjectJson("project-with-samples");
                    } else {
                      onShareLink();
                    }
                    setExportModalOpen(false);
                  }}
                  className="text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                >
                  <div className="font-mono text-sm flex items-center gap-1">
                    <Share2 className="w-3.5 h-3.5" />
                    {webShareFilesSupported ? "Share project" : "Share studio link"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {webShareFilesSupported
                      ? "Send the .snproj.json via your system share sheet."
                      : "Send a link to the studio via your share sheet or clipboard."}
                  </div>
                </button>
              </div>

              {lastWav && webShareFilesSupported && (
                <button
                  type="button"
                  data-testid="share-last-wav"
                  onClick={() => {
                    onShareLastWav();
                    setExportModalOpen(false);
                  }}
                  className="w-full text-left border border-border rounded-md p-3 bg-background hover:bg-accent/40 transition-colors"
                >
                  <div className="font-mono text-sm flex items-center gap-1">
                    <Share2 className="w-3.5 h-3.5" /> Share last WAV
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {lastWav.filename}
                  </div>
                </button>
              )}

              <CopyableShareBlurb />
              </details>
            </div>
          )}

          {exporting && !exportError && (
            <div className="space-y-3">
              <div role="status" className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                {exportStatus}
              </div>
              {!exportCancelling && (
                <progress aria-label="Export progress" className="block h-2 w-full accent-primary" max={100} value={exportPercent} />
              )}
              <div className="flex justify-end items-center gap-3 text-xs font-mono">
                {!exportCancelling && exportPercent !== undefined && (
                  <span className="text-muted-foreground">{exportPercent}%</span>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exportCancelling}
                  onClick={cancelExport}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {exportError && (
            <div className="space-y-3">
              <p className="text-sm text-destructive font-mono break-words">
                {exportError}
              </p>
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={() => {
                    setExportError(null);
                    setExportModalOpen(false);
                  }}
                >
                  Close
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={openLoad} onOpenChange={setOpenLoad}>
        <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Load project</DialogTitle>
            <DialogDescription>
              Open a project backup from your device, a project saved in this
              browser, or a built-in demo.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 max-h-[28rem] overflow-y-auto pr-1">
            <div className="space-y-2">
              <Button
                variant="outline"
                className="min-h-11 w-full justify-start gap-2"
                data-testid="load-project-backup"
                onClick={() => {
                  setOpenLoad(false);
                  jsonImportRef.current?.click();
                }}
              >
                <Upload className="h-4 w-4" aria-hidden />
                Open project backup (JSON)
              </Button>
              <p className="text-xs text-muted-foreground">
                Choose a project JSON file you downloaded from Export. You can
                review its contents before replacing your current song.
              </p>
            </div>
            <section
              data-testid="recovery-section"
              className="border border-border rounded-md p-2 bg-background"
            >
              <div className="font-mono text-[10px] uppercase tracking-widest text-primary mb-2">
                Recovery & autosave
              </div>
              {drafts.length > 1 && (
                <select className="mb-2 w-full rounded bg-background p-2 text-xs" aria-label="Recovery draft"
                  value={draftIndex} onChange={event => setDraftIndex(Number(event.target.value))}>
                  {drafts.map((d, index) => <option key={d.projectId} value={index}>
                    {d.project.name} · {new Date(d.ts).toLocaleString()}
                  </option>)}
                </select>
              )}
              <div className="flex flex-wrap gap-2 mb-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onRestoreLastSession}
                  data-testid="restore-last-session"
                >
                  Restore Last Session
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onRecoverUnsaved}
                  disabled={!draftPresent}
                  data-testid="recover-unsaved"
                >
                  Recover Unsaved Project
                </Button>
                {draftPresent && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={onDiscardDraft}
                    className="text-muted-foreground"
                  >
                    Discard draft
                  </Button>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs font-mono">
                <span className="text-muted-foreground">Autosave</span>
                <select
                  value={autosaveSec}
                  onChange={(e) =>
                    setAutosaveInterval(
                      Number(e.target.value) as AutosaveIntervalSec,
                    )
                  }
                  className="bg-background border border-border rounded px-1 py-0.5 font-mono text-xs"
                  data-testid="autosave-interval"
                >
                  {AUTOSAVE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <span className="text-muted-foreground/70 text-[10px]">
                  Drafts are written after ~8s of idle editing.
                </span>
              </label>
            </section>
            <section aria-label="Local snapshots" className="space-y-2 rounded-md bg-background p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono uppercase tracking-widest text-primary">Local snapshots</span>
                <Button size="sm" disabled={writingVersion} onClick={() => void changeVersion("create")}>Save snapshot</Button>
              </div>
              <p className="text-muted-foreground">Each version includes its own audio. Restore creates a separate project.</p>
              {versionMessage && <p role="status" className="break-words text-amber-200">{versionMessage}</p>}
              {snapshots.map(item => (
                <div key={item.id} className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
                  <div className="min-w-0 flex-1 basis-40 break-words">
                    {item.name}
                    <div className="text-muted-foreground">{new Date(item.updatedAt).toLocaleString()}</div>
                  </div>
                  <Button size="sm" variant="outline" disabled={writingVersion} onClick={() => void changeVersion("restore", item)}>Restore copy</Button>
                  <Button size="sm" variant="ghost" disabled={writingVersion} onClick={() => void changeVersion("delete", item)}>Delete snapshot</Button>
                </div>
              ))}
            </section>
            <section data-testid="demo-list">
              <div className="font-mono text-[10px] uppercase tracking-widest text-primary mb-2">
                Demos
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {DEMOS.map((d) => (
                  <div
                    key={d.id}
                    data-testid={`demo-card-${d.id}`}
                    className="border border-border rounded-md p-2 bg-background hover:border-primary/60 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-mono text-sm">{d.name}</div>
                      <span className="font-mono text-[10px] uppercase tracking-widest text-primary border border-primary/40 rounded px-1.5 py-0.5">
                        {d.bpm} BPM
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 leading-snug">
                      {d.description}
                    </div>
                    <div className="font-mono text-[10px] uppercase tracking-widest text-foreground/60 mt-1">
                      {d.styleTag}
                    </div>
                    <div className="flex gap-2 mt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        data-testid={`demo-load-${d.id}`}
                        onClick={async () => {
                          if (!(await preserveCurrentBeforeReplacement())) return;
                          loadDemo(d.id);
                          setOpenLoad(false);
                        }}
                        className="flex-1 font-mono text-[11px]"
                      >
                        Load
                      </Button>
                      <Button
                        size="sm"
                        data-testid={`demo-remix-${d.id}`}
                        onClick={async () => {
                          if (!(await preserveCurrentBeforeReplacement())) return;
                          remixDemo(d.id);
                          try {
                            const proj = getStore().state.project;
                            await saveProject(proj);
                            await setLastProjectId(proj.id);
                          } catch {
                            /* autosave will retry */
                          }
                          setOpenLoad(false);
                        }}
                        className="flex-1 font-mono text-[11px]"
                        title="Fork this demo into a new editable project"
                      >
                        Remix
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground mt-2">
                <span className="font-mono">Load</span> plays the demo without
                saving — hit <span className="font-mono">Save As</span> to keep
                your edits. <span className="font-mono">Remix</span> forks it
                into a fresh editable project.
              </p>
            </section>
            <section>
              <div className="font-mono text-[10px] uppercase tracking-widest text-primary mb-2">
                Your projects
              </div>
            {projects.length === 0 && (
              <p className="text-sm text-muted-foreground">No saved projects.</p>
            )}
            {projects.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap gap-2 items-center justify-between border border-border rounded-md p-2 bg-background"
              >
                <div className="min-w-0 break-words">
                  <div className="font-mono text-sm">{p.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(p.updatedAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => onLoad(p.id)}>
                    Open
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onDuplicate(p.id)}
                  >
                    Duplicate
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => onDelete(p)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))}
            </section>
          </div>
        </DialogContent>
      </Dialog>

      <Suspense fallback={null}>
        {shortcutsOpen && (
          <ShortcutOverlay open onOpenChange={setShortcutsOpen} />
        )}
        {settingsOpen && <SettingsModal open onOpenChange={setSettingsOpen} />}
        {aboutOpen && <AboutDialog open onOpenChange={setAboutOpen} />}
        {glossaryOpen && (
          <GlossaryPanel
            open
            onOpenChange={setGlossaryOpen}
            initialTerm={glossaryTerm}
          />
        )}
        {lessonsOpen && <LessonsPanel open onOpenChange={setLessonsOpen} />}
        {creativeCompassOpen && (
          <CreativeCompassPanel
            open
            onOpenChange={setCreativeCompassOpen}
          />
        )}
        {shortcutsPanelOpen && (
          <ShortcutsPanel open onOpenChange={setShortcutsPanelOpen} />
        )}
        {projectInfoOpen && (
          <ProjectInfoDialog open onOpenChange={setProjectInfoOpen} />
        )}
        {importSummary && (
          <ImportSummaryDialog
            summary={importSummary}
            onCancel={() => setImportSummary(null)}
            onConfirm={confirmImport}
          />
        )}
        {shareCardOpen && shareCardData && (
          <ShareCardModal
            open
            onOpenChange={setShareCardOpen}
            data={shareCardData}
          />
        )}
      </Suspense>
    </header>
  );
}

/**
 * Surfaces a warning in the Export dialog when the project references
 * samples that have lost their underlying blob — these won't make it
 * into the exported file and will need to be relinked on import.
 */
function ExportSamplesWarning() {
  const project = useStore((s) => s.project);
  const { hasMissing, missingNames } = projectHasUnembeddableSamples(project);
  if (!hasMissing) return null;
  return (
    <div className="flex items-start gap-2 border border-amber-500/40 bg-amber-500/10 rounded-md p-2 text-xs font-mono">
      <AlertTriangle className="w-4 h-4 text-amber-500 flex-none mt-0.5" />
      <div>
        <div className="uppercase tracking-wider text-amber-200">
          {missingNames.length} sample{missingNames.length === 1 ? "" : "s"} can't be embedded
        </div>
        <div className="text-muted-foreground mt-1 break-words">
          {missingNames.slice(0, 4).join(", ")}
          {missingNames.length > 4 && "…"}
        </div>
      </div>
    </div>
  );
}

/**
 * Small copy-to-clipboard share blurb shown at the bottom of the
 * Export dialog. Intentionally no login / paywall copy.
 */
function CopyableShareBlurb() {
  const text = "Made this in Shotgun Ninjas Virtual Studio, a free browser DAW.";
  const onCopy = async () => {
    try {
      const url =
        typeof window !== "undefined"
          ? window.location.origin + window.location.pathname
          : "";
      await navigator.clipboard.writeText(`${text} ${url}`.trim());
      getStore().setStatus("Share text copied to clipboard.", "info");
    } catch {
      getStore().setStatus("Clipboard unavailable.", "warn");
    }
  };
  return (
    <button
      type="button"
      onClick={onCopy}
      data-testid="copy-share-blurb"
      className="w-full text-left border border-dashed border-border rounded-md p-2 bg-background hover:border-primary/60 transition-colors"
    >
      <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground flex items-center gap-1">
        <Copy className="w-3 h-3" /> Copy share text
      </div>
      <div className="text-xs text-foreground/80 mt-1 italic">"{text}"</div>
    </button>
  );
}

/**
 * Project-wide clipping warning shown in the export modal. Reads the
 * post-master peak meter and lights up if any sample has clipped recently.
 */
function ClippingWarning() {
  const peak = audio.getMasterLevels().peakDb;
  const maxPeak = Math.max(peak[0], peak[1]);
  if (!Number.isFinite(maxPeak) || maxPeak < -1) return null;
  return (
    <div className="flex items-start gap-2 border border-yellow-600/50 bg-yellow-600/10 rounded-md p-2 text-xs font-mono">
      <AlertTriangle className="w-4 h-4 text-yellow-500 flex-none mt-0.5" />
      <span>
        Master is near or above 0 dBFS ({maxPeak.toFixed(1)} dBFS). Consider
        lowering the master volume before bouncing to avoid audible clipping.
      </span>
    </div>
  );
}
