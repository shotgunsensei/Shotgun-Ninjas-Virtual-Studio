import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { MoreHorizontal, Plus, Redo2, Undo2 } from "lucide-react";
import { getStore, resetStore, useStore } from "../store";
import { DRUM_KIT_LIST } from "../lib/audio/sounds/kits";
import { MELODIC_PRESETS } from "../lib/audio/sounds/presets";
import {
  listProjects,
  loadProject,
  preserveProjectForReplacement,
  relocateSampleBlob,
  setLastProjectId,
} from "../lib/storage/db";
import { reloadIntoProject } from "../lib/storage/projectOpen";
import { assertSampleImportAllowed, isLargeSample, formatBytes } from "../lib/storage/performanceGuards";
import { audio } from "../lib/audio/engine";
import { downloadBlob, safeFilename } from "../lib/export/download";
import { preflightMappedSampleRecovery } from "../lib/audio/missingSampleRecovery";
import type { InstrumentKind, SampleLibraryItem, Track } from "../types";
import { InstrumentUploadButton } from "./SampleInstrumentPanel";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

const SoundLibraryPanel = lazy(() =>
  import("./SoundLibraryPanel").then((m) => ({ default: m.SoundLibraryPanel })),
);

const PluginBrowser = lazy(() =>
  import("./PluginBrowser").then((m) => ({ default: m.PluginBrowser })),
);

type TabId = "library" | "tracks" | "kits" | "presets" | "samples" | "projects" | "plugins";

const TABS: { id: TabId; label: string }[] = [
  { id: "library", label: "Library" },
  { id: "tracks", label: "Tracks" },
  { id: "kits", label: "Kits" },
  { id: "presets", label: "Presets" },
  { id: "samples", label: "Samples" },
  { id: "projects", label: "Projects" },
  { id: "plugins", label: "Plugins" },
];

const STORAGE_KEY = "studio.browser.tab";
const EMPTY_SAMPLES: SampleLibraryItem[] = [];

export function LeftBrowser({ selection }: { selection?: { tab: TabId } } = {}) {
  const [tab, setTab] = useState<TabId>(() => {
    if (selection) return selection.tab;
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      return TABS.find((t) => t.id === v)?.id ?? "tracks";
    } catch {
      return "tracks";
    }
  });
  useEffect(() => {
    if (selection) setTab(selection.tab);
  }, [selection]);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, tab);
    } catch {
      /* quota */
    }
  }, [tab]);

  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});

  const focusTab = (nextTab: TabId) => {
    setTab(nextTab);
    const button = tabRefs.current[nextTab];
    button?.focus();
    button?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const onTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentTab: TabId,
  ) => {
    const currentIndex = TABS.findIndex((item) => item.id === currentTab);
    let nextIndex: number | null = null;

    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = TABS.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    focusTab(TABS[nextIndex].id);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div
        className="flex border-b border-border bg-graphite/60 overflow-x-auto"
        role="tablist"
        aria-label="Studio browser"
        aria-orientation="horizontal"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(node) => {
              tabRefs.current[t.id] = node;
            }}
            id={`studio-browser-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`studio-browser-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(event) => onTabKeyDown(event, t.id)}
            className={`px-2 py-1.5 font-mono text-[10px] uppercase tracking-widest transition-colors ${
              tab === t.id
                ? "text-foreground border-b border-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
            title={t.label}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        <div
          id="studio-browser-panel-library"
          role="tabpanel"
          aria-labelledby="studio-browser-tab-library"
          tabIndex={tab === "library" ? 0 : -1}
          hidden={tab !== "library"}
        >
          {tab === "library" && (
            <Suspense
              fallback={
                <div className="p-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Loading sound library...
                </div>
              }
            >
              <SoundLibraryPanel />
            </Suspense>
          )}
        </div>
        <div
          id="studio-browser-panel-tracks"
          role="tabpanel"
          aria-labelledby="studio-browser-tab-tracks"
          tabIndex={tab === "tracks" ? 0 : -1}
          hidden={tab !== "tracks"}
        >
          {tab === "tracks" && <TracksTab />}
        </div>
        <div
          id="studio-browser-panel-kits"
          role="tabpanel"
          aria-labelledby="studio-browser-tab-kits"
          tabIndex={tab === "kits" ? 0 : -1}
          hidden={tab !== "kits"}
        >
          {tab === "kits" && <KitsTab />}
        </div>
        <div
          id="studio-browser-panel-presets"
          role="tabpanel"
          aria-labelledby="studio-browser-tab-presets"
          tabIndex={tab === "presets" ? 0 : -1}
          hidden={tab !== "presets"}
        >
          {tab === "presets" && <PresetsTab />}
        </div>
        <div
          id="studio-browser-panel-samples"
          role="tabpanel"
          aria-labelledby="studio-browser-tab-samples"
          tabIndex={tab === "samples" ? 0 : -1}
          hidden={tab !== "samples"}
        >
          {tab === "samples" && <SamplesTab />}
        </div>
        <div
          id="studio-browser-panel-projects"
          role="tabpanel"
          aria-labelledby="studio-browser-tab-projects"
          tabIndex={tab === "projects" ? 0 : -1}
          hidden={tab !== "projects"}
        >
          {tab === "projects" && <ProjectsTab />}
        </div>
        <div
          id="studio-browser-panel-plugins"
          role="tabpanel"
          aria-labelledby="studio-browser-tab-plugins"
          tabIndex={tab === "plugins" ? 0 : -1}
          hidden={tab !== "plugins"}
        >
          {tab === "plugins" && (
            <Suspense
              fallback={
                <div className="p-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Loading plugins...
                </div>
              }
            >
              <PluginBrowser />
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
}

const TRACK_TYPES: { kind: InstrumentKind; label: string; reference?: boolean }[] = [
  { kind: "vocals", label: "Audio" },
  { kind: "vocals", label: "Reference audio", reference: true },
  { kind: "piano", label: "MIDI Keys" },
  { kind: "guitar", label: "MIDI Guitar" },
  { kind: "bass", label: "MIDI Bass" },
  { kind: "drums", label: "Drums and patterns" },
];

const TRACK_COLORS = [
  ["Red", "#ef4444"], ["Orange", "#f59e0b"], ["Green", "#22c55e"],
  ["Cyan", "#06b6d4"], ["Blue", "#3b82f6"], ["Purple", "#a855f7"], ["Pink", "#ec4899"],
] as const;

async function exportTrackWav(track: Track) {
  const store = getStore();
  const { project, projectLoadRevision } = store.state;
  const sameProject = () => getStore() === store && store.state.projectLoadRevision === projectLoadRevision &&
    store.state.project.id === project.id;
  store.setStatus(`Rendering ${track.name}…`, "info");
  try {
    const { renderStemForTrack } = await import("../lib/audio/export");
    const wav = await renderStemForTrack(project, track.id);
    if (!sameProject()) return;
    downloadBlob(wav, `${safeFilename(track.name)}.wav`);
    store.setStatus(`Exported ${track.name}`, "info");
  } catch (error) {
    if (!sameProject()) return;
    store.setStatus(error instanceof Error ? error.message : "The track could not be exported.", "error");
  }
}

function TracksTab() {
  const tracks = useStore((s) => s.project.tracks);
  const selectedTrackId = useStore((s) => s.selectedTrackId);
  const captureActive = useStore((s) => s.isRecording || s.countingIn);
  const undoLabel = useStore((s) => s.undoTrackLabel);
  const redoLabel = useStore((s) => s.redoTrackLabel);
  const playing = useStore(s => s.isPlaying);
  const [freezing, setFreezing] = useState<AbortController | null>(null);
  const [renameTrack, setRenameTrack] = useState<Track | null>(null);
  const [name, setName] = useState("");
  return (
    <div className="p-2 space-y-1">
      <div className="mb-2 flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" className="mr-auto h-8 px-2" disabled={captureActive}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Add track
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {TRACK_TYPES.map(({ kind, label, reference }) => (
              <DropdownMenuItem key={label} onSelect={() => getStore().addArrangementTrack(kind, reference)}>
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8"
          aria-label="Undo edit" title={undoLabel ?? "Undo edit"} disabled={!undoLabel || captureActive}
          onClick={() => getStore().replayTrackHistory("undo")}>
          <Undo2 className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8"
          aria-label="Redo edit" title={redoLabel ?? "Redo edit"} disabled={!redoLabel || captureActive}
          onClick={() => getStore().replayTrackHistory("redo")}>
          <Redo2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      {freezing && <Button variant="outline" size="sm" onClick={() => freezing.abort()}>Cancel freeze</Button>}
      {tracks.map((t, i) => {
        const active = t.id === selectedTrackId;
        return (
          <div key={t.id} className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              aria-pressed={active}
              onClick={() => getStore().set({ selectedTrackId: t.id, selectedClipId: active ? getStore().state.selectedClipId : null })}
              className={`min-w-0 flex-1 flex items-center gap-2 px-2 py-1.5 rounded font-mono text-[11px] text-left transition-colors ${
                active
                  ? "bg-primary/15 text-foreground ring-1 ring-primary/40"
                  : "text-muted-foreground hover:bg-accent/30 hover:text-foreground"
              }`}
              title={t.name}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: t.meta?.color || "var(--primary)" }}
              />
              <span className="truncate flex-1">{t.name}</span>
              {i < 8 && <span aria-hidden="true" className="text-[9px] tracking-widest opacity-60">{i + 1}</span>}
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Options for ${t.name}`}>
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => { setName(t.name); setRenameTrack(t); }}>
                  Rename track
                </DropdownMenuItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Track color</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {TRACK_COLORS.map(([label, color]) => (
                      <DropdownMenuItem key={color} onSelect={() => getStore().colorArrangementTrack(t.id, color)}>
                        <span className="mr-2 h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                        {label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={captureActive} onSelect={() => getStore().duplicateArrangementTrack(t.id)}>
                  Duplicate track
                </DropdownMenuItem>
                <DropdownMenuItem disabled={captureActive || i === 0} onSelect={() => getStore().moveArrangementTrack(t.id, -1)}>
                  Move track up
                </DropdownMenuItem>
                <DropdownMenuItem disabled={captureActive || i === tracks.length - 1} onSelect={() => getStore().moveArrangementTrack(t.id, 1)}>
                  Move track down
                </DropdownMenuItem>
                {t.frozenMidi ? (
                  <DropdownMenuItem disabled={playing || captureActive || !!freezing} onSelect={() => getStore().thawInstrument(t.id)}>
                    Thaw instrument · {t.frozenMidi.bpm} BPM
                  </DropdownMenuItem>
                ) : !t.reference && t.kind !== "drums" && t.kind !== "vocals" && !t.audioClips.length && t.noteClips.some(c => c.notes.length) && (
                  <DropdownMenuItem disabled={playing || t.armed || captureActive || !!freezing} onSelect={() => {
                    const controller = new AbortController();
                    setFreezing(controller);
                    void getStore().freezeInstrument(t.id, controller.signal).finally(() => setFreezing(null));
                  }}>
                    Freeze instrument · 24-bit
                  </DropdownMenuItem>
                )}
                {!t.reference && (t.noteClips.length > 0 || t.audioClips.length > 0) && (
                  <DropdownMenuItem disabled={captureActive} onSelect={() => void exportTrackWav(t)}>
                    Export track WAV
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      })}
      <Dialog open={renameTrack !== null} onOpenChange={(open) => { if (!open) setRenameTrack(null); }}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Rename track</DialogTitle></DialogHeader>
          <form className="space-y-3" onSubmit={(event) => {
            event.preventDefault();
            if (renameTrack && name.trim()) getStore().renameArrangementTrack(renameTrack.id, name);
            setRenameTrack(null);
          }}>
            <Input aria-label="Track name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
            <DialogFooter>
              <Button type="submit" disabled={!name.trim()}>Rename</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KitsTab() {
  const drumTrack = useStore((s) =>
    s.project.tracks.find((t) => t.kind === "drums"),
  );
  return (
    <div className="p-2 space-y-1">
      <div className="px-2 py-1 font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
        {drumTrack ? `Drum track · ${drumTrack.name}` : "No drum track"}
      </div>
      {DRUM_KIT_LIST.map((k) => {
        const active = drumTrack?.kitId === k.id;
        return (
          <button
            key={k.id}
            type="button"
            disabled={!drumTrack}
            onClick={() => {
              if (!drumTrack) return;
              const store = getStore();
              if (!store.applyDrumKit(drumTrack.id, k.id)) {
                store.setStatus(`Could not load kit: ${k.name}`, "error");
                return;
              }
              store.set({ selectedTrackId: drumTrack.id });
              store.setStatus(`Kit: ${k.name}`, "info");
            }}
            className={`w-full px-2 py-1.5 rounded font-mono text-[11px] text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              active
                ? "bg-primary/15 text-foreground ring-1 ring-primary/40"
                : "text-muted-foreground hover:bg-accent/30 hover:text-foreground"
            }`}
            title={k.name}
          >
            {k.name}
          </button>
        );
      })}
    </div>
  );
}

function PresetsTab() {
  const tracks = useStore((s) => s.project.tracks);
  const selectedId = useStore((s) => s.selectedTrackId);
  const target = useMemo(
    () =>
      tracks.find(
        (t) =>
          t.id === selectedId &&
          (t.kind === "piano" || t.kind === "bass" || t.kind === "guitar"),
      ) ??
      tracks.find(
        (t) => t.kind === "piano" || t.kind === "bass" || t.kind === "guitar",
      ),
    [tracks, selectedId],
  );
  return (
    <div className="p-2 space-y-1">
      <div className="px-2 py-1 font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
        {target ? `Melodic track · ${target.name}` : "No melodic track"}
      </div>
      {MELODIC_PRESETS.map((p) => {
        const active = !target?.sampleInstrument && target?.presetId === p.id;
        return (
          <button
            key={p.id}
            type="button"
            disabled={!target}
            onClick={() => {
              if (!target) return;
              const store = getStore();
              if (!store.applyMelodicPreset(target.id, p.id)) {
                store.setStatus(
                  `${p.name} is not compatible with ${target.name}.`,
                  "warn",
                );
                return;
              }
              store.set({ selectedTrackId: target.id });
              store.setStatus(`Preset: ${p.name}`, "info");
            }}
            className={`w-full px-2 py-1.5 rounded font-mono text-[11px] text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              active
                ? "bg-primary/15 text-foreground ring-1 ring-primary/40"
                : "text-muted-foreground hover:bg-accent/30 hover:text-foreground"
            }`}
            title={`${p.name} · ${p.category}`}
          >
            <div className="flex items-center justify-between gap-1">
              <div className="truncate">{p.name}</div>
              {p.layers?.length ? (
                <span className="shrink-0 text-[7px] uppercase tracking-wider text-primary-readable">
                  HQ
                </span>
              ) : null}
            </div>
            <div className="text-[9px] uppercase tracking-widest opacity-60">
              {p.category}{p.layers?.length ? ` · ${p.layers.length} zones` : ""}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function SamplesTab() {
  const samples = useStore((s) => s.project.samples ?? EMPTY_SAMPLES);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingSampleIdRef = useRef<string | null>(null);

  const startLocate = (sampleId: string) => {
    pendingSampleIdRef.current = sampleId;
    fileInputRef.current?.click();
  };

  const onLocateFile = async (file: File) => {
    const sampleId = pendingSampleIdRef.current;
    pendingSampleIdRef.current = null;
    if (!sampleId) return;
    const store = getStore();
    const projectId = store.state.project.id;
    const projectLoadRevision = store.state.projectLoadRevision;
    const projectRevision = store.state.projectRevision;
    const isCurrentProject = () =>
      store.state.project.id === projectId &&
      store.state.projectLoadRevision === projectLoadRevision;
    const target = (store.state.project.samples ?? []).find((s) => s.id === sampleId);
    if (!target) return;
    try {
      assertSampleImportAllowed(file);
      if (isLargeSample(file)) {
        getStore().setStatus(
          `Large sample (${formatBytes(file.size)}). Relinking may take a moment.`,
          "warn",
        );
      }
      await preflightMappedSampleRecovery(store.state.project, {
        kind: "library", sampleId, blobKey: target.blobKey, name: target.name,
      }, file);
      const ac = new (window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      let durationSec: number;
      try {
        const buf = await ac.decodeAudioData(await file.arrayBuffer());
        durationSec = buf.duration;
      } finally {
        await ac.close().catch(() => {
          // Closing a decode-only context is best effort on older browsers.
        });
      }
      if (!isCurrentProject()) return;
      if (store.state.projectRevision !== projectRevision) {
        throw new Error("The project changed while the audio file was being checked. Try again.");
      }
      const currentTarget = (store.state.project.samples ?? []).find(
        (sample) => sample.id === sampleId,
      );
      if (!currentTarget || currentTarget.blobKey !== target.blobKey) return;
      // Validate/decode before replacing the durable blob. A corrupt relink
      // must not destroy the last working sample behind this blobKey.
      await relocateSampleBlob(currentTarget.blobKey, file, store.state.project.id);
      if (!isCurrentProject()) return;
      const latestTarget = (store.state.project.samples ?? []).find(
        (sample) => sample.id === sampleId,
      );
      if (!latestTarget || latestTarget.blobKey !== currentTarget.blobKey) return;
      const nextSamples = (store.state.project.samples ?? []).map((s) =>
        s.id === sampleId ? { ...s, blob: file, durationSec } : s,
      );
      store.patchProject({ samples: nextSamples });
      store.setStatus(`Sample "${latestTarget.name}" located`, "info");
    } catch (err) {
      if (!isCurrentProject()) return;
      store.setStatus(
        `Locate failed: ${(err as Error).message}`,
        "error",
      );
    }
  };

  return (
    <div className="p-2 space-y-1">
      <InstrumentUploadButton />
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onLocateFile(f);
          e.target.value = "";
        }}
      />
      {samples.length === 0 && (
        <div className="px-2 py-3 font-mono text-[10px] text-muted-foreground">
          No samples yet. Drop an audio file onto the timeline to import one.
        </div>
      )}
      {samples.map((s) => {
        const missing = !!s.blobKey && !s.blob;
        return (
          <div
            key={s.id}
            className={`px-2 py-1.5 rounded font-mono text-[11px] border ${
              missing
                ? "bg-yellow-600/10 border-yellow-600/40 text-yellow-200"
                : "bg-background/40 border-border text-muted-foreground"
            }`}
            title={s.name}
          >
            <div className="flex items-center gap-1">
              <div className="truncate text-foreground/90 flex-1">{s.name}</div>
              {missing && (
                <span className="text-[8px] uppercase tracking-widest text-yellow-400 border border-yellow-600/50 rounded px-1">
                  Missing
                </span>
              )}
            </div>
            <div className="flex items-center justify-between mt-0.5">
              <div className="text-[9px] uppercase tracking-widest opacity-60">
                {s.durationSec.toFixed(2)}s
              </div>
              {missing && (
                <button
                  type="button"
                  onClick={() => startLocate(s.id)}
                  className="text-[9px] uppercase tracking-widest text-yellow-300 hover:text-yellow-100 underline underline-offset-2"
                  data-testid={`locate-sample-${s.id}`}
                >
                  Locate sample
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ProjectsTab() {
  const [items, setItems] = useState<
    Array<{ id: string; name: string; updatedAt: number }>
  >([]);
  const currentId = useStore((s) => s.project.id);
  useEffect(() => {
    let cancelled = false;
    listProjects()
      .then((rows) => {
        if (!cancelled) setItems(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentId]);
  return (
    <div className="p-2 space-y-1">
      {items.length === 0 && (
        <div className="px-2 py-3 font-mono text-[10px] text-muted-foreground">
          No saved projects yet.
        </div>
      )}
      {items.map((p) => {
        const active = p.id === currentId;
        return (
          <button
            key={p.id}
            type="button"
            onClick={async () => {
              const store = getStore();
              try {
                const { project: current, isTransientProject } = store.state;
                await preserveProjectForReplacement(current, isTransientProject);
              } catch (err) {
                store.setStatus(
                  `Current project could not be preserved; replacement cancelled: ${(err as Error).message}`,
                  "error",
                );
                return;
              }
              try {
                const proj = await loadProject(p.id);
                if (!proj) {
                  store.setStatus(`Project is no longer available: ${p.name}`, "warn");
                  return;
                }
                audio.stop();
                await setLastProjectId(proj.id);
                resetStore(proj);
                reloadIntoProject(proj.id);
              } catch (err) {
                store.setStatus(`Load failed: ${(err as Error).message}`, "error");
              }
            }}
            className={`w-full px-2 py-1.5 rounded font-mono text-[11px] text-left transition-colors ${
              active
                ? "bg-primary/15 text-foreground ring-1 ring-primary/40"
                : "text-muted-foreground hover:bg-accent/30 hover:text-foreground"
            }`}
            title={p.name}
          >
            <div className="truncate">{p.name}</div>
            <div className="text-[9px] uppercase tracking-widest opacity-60">
              {new Date(p.updatedAt).toLocaleString()}
            </div>
          </button>
        );
      })}
    </div>
  );
}
