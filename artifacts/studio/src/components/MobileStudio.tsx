import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { SampleInstrumentPanel } from "./SampleInstrumentPanel";
import {
  Play,
  Pause,
  Square,
  Circle,
  Menu,
  Sliders,
  Layers,
  HelpCircle,
  Download,
  Save,
  FolderOpen,
  FilePlus2,
  Settings as SettingsIcon,
  Info,
  Maximize2,
  Keyboard as KeyboardIcon,
  Volume2,
  AlertOctagon,
  BookOpen,
  GraduationCap,
  Sparkles,
  Share,
} from "lucide-react";
import { useStore, getStore } from "../store";
import { audio } from "../lib/audio/engine";
import { enableStudioAudio, useTransport } from "../hooks/useTransport";
import { Logo } from "./Logo";
import { MixerPanel } from "./MixerPanel";
import { LeftBrowser } from "./LeftBrowser";
import { Keyboard } from "./instruments/Keyboard";
import { GuitarPanel } from "./instruments/GuitarPanel";
import { DrumPads } from "./instruments/DrumPads";
import { VocalsPanel } from "./instruments/VocalsPanel";
import { Slider } from "@/components/ui/slider";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { cancelAllRecorders, clearCountInTimers } from "../lib/audio/recorder";
import { usePwaInstallAction } from "./PwaInstallControls";
import type { Track } from "../types";
import "./MobileStudio.css";

const PianoRoll = lazy(() =>
  import("./instruments/PianoRoll").then((module) => ({ default: module.PianoRoll })),
);
const EffectsRack = lazy(() =>
  import("./EffectsRack").then((module) => ({ default: module.EffectsRack })),
);

const PHONE_TASKS = [
  ["instrument", "Instrument"],
  ["beat", "Beat Forge"],
  ["record", "Recording"],
  ["effects", "Effects"],
] as const;
type PhoneTask = (typeof PHONE_TASKS)[number][0];

const safeSides = {
  paddingLeft: "env(safe-area-inset-left)",
  paddingRight: "env(safe-area-inset-right)",
};
const drawerInsets = {
  ...safeSides,
  paddingBottom: "env(safe-area-inset-bottom)",
};

export function MobileStudio({ onOpenSessions, onOpenVault }: {
  onOpenSessions: (opener: HTMLElement | null) => void;
  onOpenVault: (opener: HTMLElement | null) => void;
}) {
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const project = useStore((s) => s.project);
  const selectedTrackId = useStore((s) => s.selectedTrackId);
  const loadRevision = useStore((s) => s.projectLoadRevision);
  const undoLabel = useStore((s) => s.undoTrackLabel);
  const redoLabel = useStore((s) => s.redoTrackLabel);
  const selectedTrack = project.tracks.find((track) => track.id === selectedTrackId) ?? project.tracks[0];
  const drumTrack = selectedTrack?.kind === "drums" ? selectedTrack : project.tracks.find((track) => track.kind === "drums");
  const armedTrack = project.tracks.find((track) => track.armed && !track.reference);

  const isPlaying = useStore((s) => s.isPlaying);
  const isRecording = useStore((s) => s.isRecording);
  const countingIn = useStore((s) => s.countingIn);
  const audioUnlocked = useStore((s) => s.audioUnlocked);
  const { play, pause, stop, record } = useTransport();
  const pwaInstall = usePwaInstallAction();

  const [menuOpen, setMenuOpen] = useState(false);
  const [mixerOpen, setMixerOpen] = useState(false);
  const [tracksOpen, setTracksOpen] = useState(false);
  const [task, setTask] = useState<PhoneTask>("instrument");
  const content = useRef<HTMLElement>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const [pianoEditor, setPianoEditor] = useState<{ trackId: string; loadRevision: number } | null>(null);
  const keyboardTrack = selectedTrack?.kind === "piano" || selectedTrack?.kind === "bass" || selectedTrack?.kind === "guitar";
  const pianoTrack = pianoEditor?.loadRevision === loadRevision
    ? project.tracks.find((track) => track.id === pianoEditor.trackId)
    : undefined;

  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
    selectedButton.current?.scrollIntoView({block: "nearest", inline: "nearest"});
  }, [task, selectedTrack?.id, loadRevision]);

  function openTask(next: PhoneTask) {
    setTask(next);
    const track = next === "beat" ? drumTrack : next === "record"
      ? armedTrack ?? project.tracks.find((candidate) => candidate.kind === "vocals" && !candidate.reference)
      : undefined;
    if (track) getStore().set({ selectedTrackId: track.id });
  }

  return (
    <div className="min-h-0 flex-1 flex flex-col text-foreground overflow-hidden bg-background" style={safeSides}>
      {/* Compact header */}
      <header className="h-12 flex items-center px-3 gap-2 border-b border-border bg-graphite shrink-0">
        <Logo className="w-7 h-7" />
        <input
          value={project.name}
          onChange={(e) => getStore().patchProject({ name: e.target.value })}
          className="flex-1 min-w-0 h-8 bg-background border border-border rounded-md px-2 font-mono text-sm"
          aria-label="Project name"
        />
        <button
          ref={menuTrigger}
          type="button"
          onClick={() => setMenuOpen(true)}
          className="touch-pad h-11 w-11 shrink-0 rounded-md border border-border flex items-center justify-center hover-elevate active-elevate"
          aria-label="Menu"
          aria-haspopup="dialog"
        >
          <Menu className="w-5 h-5" />
        </button>
      </header>

      {/* Compact transport */}
      <div role="group" aria-label="Phone transport" className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-border bg-graphite/60 shrink-0">
        <button
          type="button"
          onClick={isPlaying ? pause : play}
          className="touch-pad h-11 w-11 shrink-0 rounded-md border border-border bg-background flex items-center justify-center hover-elevate active-elevate"
          aria-label={isPlaying ? "Pause" : "Play"}
        >
          {isPlaying ? (
            <Pause className="w-5 h-5" />
          ) : (
            <Play className="w-5 h-5 fill-current" />
          )}
        </button>
        <button
          type="button"
          onClick={stop}
          className="touch-pad h-11 w-11 shrink-0 rounded-md border border-border bg-background flex items-center justify-center hover-elevate active-elevate"
          aria-label="Stop"
        >
          <Square className="w-4 h-4 fill-current" />
        </button>
        <button
          type="button"
          onClick={record}
          disabled={isRecording || countingIn}
          className={`touch-pad h-11 w-11 shrink-0 rounded-md border flex items-center justify-center hover-elevate active-elevate ${
            isRecording || countingIn
              ? "bg-primary/80 border-primary text-primary-foreground glow-red"
              : "bg-background border-border"
          }`}
          aria-label="Record"
          aria-pressed={isRecording || countingIn}
          title={countingIn ? "Counting in" : isRecording ? "Recording" : "Record"}
        >
          <Circle className="w-4 h-4 fill-current" />
        </button>
        <button
          type="button"
          onClick={() => {
            clearCountInTimers(getStore().state.countInTimers);
            cancelAllRecorders();
            audio.panicStopAll();
            getStore().set((s) => ({
              transportScheduleRevision: s.transportScheduleRevision + 1,
              panicRevision: s.panicRevision + 1,
            }));
            getStore().set({
              isPlaying: false,
              isRecording: false,
              countingIn: false,
              countInBeat: 0,
              countInTimers: { interval: null, timeout: null },
            });
            try {
              audio.setMetronome(getStore().state.project.metronome);
            } catch {
              /* ignore */
            }
            getStore().setStatus("Panic — all notes released", "warn");
          }}
          className="touch-pad h-11 w-11 shrink-0 rounded-md border border-red-500/50 text-red-400 flex items-center justify-center hover-elevate active-elevate"
          aria-label="Panic — stop all sound"
          title="Panic"
        >
          <AlertOctagon className="w-4 h-4" />
        </button>
        <div className="flex flex-col items-center px-2 shrink-0">
          <span className="text-[9px] uppercase tracking-widest text-muted-foreground">
            BPM
          </span>
          <input
            type="number"
            min={40}
            max={240}
            value={project.bpm}
            aria-label="Project tempo in beats per minute"
            onChange={(e) =>
              getStore().patchProject({
                bpm: Math.max(40, Math.min(240, Number(e.target.value) || 0)),
              })
            }
            className="bg-background border border-border rounded-md w-14 h-7 text-center font-mono text-xs"
          />
        </div>
        <div className="phone-master-volume flex flex-1 items-center gap-1.5">
          <Volume2 className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Slider
            value={[project.masterVolume * 100]}
            max={100}
            step={1}
            aria-label="Master volume"
            onValueChange={([v]) =>
              getStore().patchProject({ masterVolume: (v ?? 0) / 100 })
            }
          />
        </div>
      </div>

      {!audioUnlocked && (
        <div className="px-3 py-2 border-b border-border bg-graphite/40 shrink-0">
          <button
            type="button"
            className="w-full h-11 rounded-md bg-primary text-primary-foreground font-mono text-xs uppercase tracking-widest glow-red"
            onClick={enableStudioAudio}
          >
            Tap to Enable Audio
          </button>
        </div>
      )}

      <nav className="grid grid-cols-4 border-b border-border bg-graphite shrink-0" aria-label="Phone workspaces">
        {PHONE_TASKS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => openTask(id)}
            aria-pressed={task === id}
            className={`touch-pad h-11 border-b-2 font-mono text-[11px] ${task === id
              ? "border-primary text-foreground bg-primary/10"
              : "border-transparent text-muted-foreground"}`}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="border-b border-border bg-graphite/40 shrink-0" role="group" aria-label="Project tracks">
        <div className="flex overflow-x-auto touch-scroll-x">
          {project.tracks.map((t) => {
            const active = t.id === selectedTrack?.id;
            return (
              <button
                key={t.id}
                type="button"
                ref={active ? selectedButton : undefined}
                onClick={() => {
                  getStore().set({ selectedTrackId: t.id });
                  if (task === "beat" && t.kind !== "drums") setTask("instrument");
                }}
                aria-pressed={active}
                className={`touch-pad h-11 px-3 font-mono text-[11px] uppercase tracking-widest whitespace-nowrap border-b-2 transition-colors ${
                  active
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground"
                }`}
              >
                {t.name}
              </button>
            );
          })}
        </div>
      </div>

      <main ref={content} className="min-h-0 flex-1 overflow-y-auto touch-scroll p-3" aria-label={PHONE_TASKS.find(([id]) => id === task)?.[1]}>
        {task === "record" && <MobileRecordingControls selectedTrack={selectedTrack} armedTrack={armedTrack} />}
        {task === "beat" && !drumTrack && (
          <button type="button" className="touch-pad h-11 rounded-md border border-border px-3 font-mono text-xs" onClick={() => getStore().addArrangementTrack("drums")}>
            Add drum track
          </button>
        )}
        {selectedTrack && keyboardTrack && (task === "instrument" || task === "record") && (
          <button
            type="button"
            className="touch-pad mb-2 h-11 rounded-md border border-border px-3 font-mono text-[10px] uppercase tracking-wider hover:border-primary/60"
            onClick={() => setPianoEditor({ trackId: selectedTrack.id, loadRevision })}
            aria-haspopup="dialog"
          >
            Edit MIDI notes
          </button>
        )}
        {task === "beat" && drumTrack && <DrumPads key={drumTrack.id} track={drumTrack} />}
        {(task === "instrument" || task === "record") && selectedTrack &&
          <MobileInstrumentPanel key={selectedTrack.id} track={selectedTrack} />}
        {task === "effects" && (selectedTrack
          ? <Suspense fallback={<p className="font-mono text-xs" role="status">Loading effects…</p>}>
              <div className="phone-effects"><EffectsRack track={selectedTrack} /></div>
            </Suspense>
          : <p className="font-mono text-xs text-muted-foreground">Add a track in Tracks to edit its effects.</p>)}
        {task === "instrument" && !selectedTrack &&
          <p className="font-mono text-xs text-muted-foreground">Add a track in Tracks to start playing.</p>}
      </main>

      {/* Bottom action bar */}
      <nav className="h-14 px-2 grid grid-cols-4 gap-1 border-t border-border bg-graphite shrink-0" aria-label="Project actions"
        style={{ height: "calc(3.5rem + env(safe-area-inset-bottom))", paddingBottom: "env(safe-area-inset-bottom)" }}>
        <ActionButton
          icon={<Layers className="w-4 h-4" />}
          label="Tracks"
          onClick={() => setTracksOpen(true)}
        />
        <ActionButton
          icon={<Sliders className="w-4 h-4" />}
          label="Mixer"
          onClick={() => setMixerOpen(true)}
        />
        <ActionButton
          icon={<Sparkles className="w-4 h-4" />}
          label="Create"
          onClick={() => window.dispatchEvent(new CustomEvent("studio:open-creative"))}
          testId="mobile-open-creative"
        />
        <ActionButton
          icon={<Download className="w-4 h-4" />}
          label="Export"
          onClick={() => window.dispatchEvent(new CustomEvent("studio:open-export"))}
        />
      </nav>

      {/* Menu drawer */}
      <Drawer open={menuOpen} onOpenChange={setMenuOpen}>
        <DrawerContent className="max-h-[85vh] bg-graphite" style={drawerInsets}>
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-mono uppercase tracking-widest text-sm">
              Menu
            </DrawerTitle>
          </DrawerHeader>
          <div className="px-4 pb-6 grid grid-cols-2 gap-2 overflow-y-auto touch-scroll">
            <MenuItem
              icon={<FilePlus2 className="w-4 h-4" />}
              label="New"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:new-project"));
              }}
            />
            <MenuItem
              icon={<Save className="w-4 h-4" />}
              label="Save"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:save"));
              }}
            />
            <MenuItem
              icon={<Save className="w-4 h-4" />}
              label="Save As"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:save-as"));
              }}
            />
            <MenuItem
              icon={<FolderOpen className="w-4 h-4" />}
              label="Load / Demos"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:open-load"));
              }}
            />
            <MenuItem
              icon={<Download className="w-4 h-4" />}
              label="Export"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:open-export"));
              }}
            />
            {pwaInstall.available && (
              <MenuItem
                icon={
                  pwaInstall.kind === "install" ? (
                    <Download className="w-4 h-4" />
                  ) : (
                    <Share className="w-4 h-4" />
                  )
                }
                label={pwaInstall.label}
                onClick={() => {
                  setMenuOpen(false);
                  pwaInstall.activate();
                }}
                testId="mobile-pwa-install-action"
              />
            )}
            <MenuItem
              icon={<HelpCircle className="w-4 h-4" />}
              label="Quick Start"
              onClick={() => {
                setMenuOpen(false);
                getStore().set({ showHelp: true });
              }}
            />
            <MenuItem icon={<Sparkles className="w-4 h-4" />} label="Ninja Producer" onClick={() => {
              setMenuOpen(false);
              window.dispatchEvent(new CustomEvent("studio:producer"));
            }} />
            <MenuItem
              icon={<Sparkles className="w-4 h-4" />}
              label="The Dojo"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:open-creative"));
              }}
            />
            <MenuItem icon={<FolderOpen className="w-4 h-4" />} label="Dojo Sessions" onClick={() => {
              setMenuOpen(false);
              onOpenSessions(menuTrigger.current);
            }} />
            <MenuItem icon={<Layers className="w-4 h-4" />} label="Sound Vault" onClick={() => {
              setMenuOpen(false);
              onOpenVault(menuTrigger.current);
            }} />
            <MenuItem
              icon={<GraduationCap className="w-4 h-4" />}
              label="Lessons"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:open-lessons"));
              }}
            />
            <MenuItem
              icon={<BookOpen className="w-4 h-4" />}
              label="Glossary"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:open-glossary"));
              }}
            />
            <MenuItem
              icon={<KeyboardIcon className="w-4 h-4" />}
              label="Shortcuts"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:open-shortcuts"));
              }}
            />
            <MenuItem
              icon={<SettingsIcon className="w-4 h-4" />}
              label="Settings"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:open-settings"));
              }}
            />
            <MenuItem
              icon={<Info className="w-4 h-4" />}
              label="About"
              onClick={() => {
                setMenuOpen(false);
                window.dispatchEvent(new CustomEvent("studio:open-about"));
              }}
            />
            <MenuItem
              icon={<Maximize2 className="w-4 h-4" />}
              label="Fullscreen"
              onClick={() => {
                setMenuOpen(false);
                if (document.fullscreenElement) {
                  document.exitFullscreen().catch(() => undefined);
                } else {
                  document.documentElement
                    .requestFullscreen?.()
                    .catch(() =>
                      getStore().setStatus("Fullscreen blocked.", "warn"),
                    );
                }
              }}
            />
          </div>
        </DrawerContent>
      </Drawer>

      {/* Mixer drawer */}
      <Drawer open={mixerOpen} onOpenChange={setMixerOpen} shouldScaleBackground={false}>
        <DrawerContent className="phone-mixer-motion max-h-[85vh] bg-graphite" overlayClassName="phone-mixer-motion" style={drawerInsets}>
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-mono uppercase tracking-widest text-sm">
              Mixer
            </DrawerTitle>
          </DrawerHeader>
          <div className="overflow-x-auto overflow-y-auto touch-scroll pb-4">
            <MixerPanel />
          </div>
        </DrawerContent>
      </Drawer>

      {/* Tracks / browser drawer */}
      <Drawer open={tracksOpen} onOpenChange={setTracksOpen}>
        <DrawerContent className="max-h-[85vh] bg-graphite" style={drawerInsets}>
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-mono uppercase tracking-widest text-sm">
              Tracks &amp; Browser
            </DrawerTitle>
          </DrawerHeader>
          <div className="h-[60vh] overflow-hidden flex flex-col">
            <LeftBrowser />
          </div>
        </DrawerContent>
      </Drawer>
      <Drawer open={Boolean(pianoTrack)} onOpenChange={(open) => { if (!open) setPianoEditor(null); }}>
        <DrawerContent className="max-h-[85vh] bg-graphite" style={drawerInsets}>
          <DrawerHeader className="text-left">
            <DrawerTitle className="font-mono uppercase tracking-widest text-sm">
              {pianoTrack?.name ?? "MIDI notes"}
            </DrawerTitle>
          </DrawerHeader>
          <div className="px-3 pb-4 overflow-y-auto" data-vaul-no-drag>
            <div className="mb-2 flex gap-2 font-mono text-[10px]">
              <button type="button" className="min-h-10 rounded-md border border-border px-3 disabled:opacity-50"
                disabled={!undoLabel} title={undoLabel ?? undefined}
                onClick={() => getStore().replayTrackHistory("undo")}>
                Undo
              </button>
              <button type="button" className="min-h-10 rounded-md border border-border px-3 disabled:opacity-50"
                disabled={!redoLabel} title={redoLabel ?? undefined}
                onClick={() => getStore().replayTrackHistory("redo")}>
                Redo
              </button>
            </div>
            {pianoTrack && (
              <Suspense fallback={<div className="p-3 font-mono text-xs" role="status">Loading MIDI editor…</div>}>
                <PianoRoll track={pianoTrack} />
              </Suspense>
            )}
          </div>
        </DrawerContent>
      </Drawer>
      {pwaInstall.dialog}
    </div>
  );
}

function MobileRecordingControls({ selectedTrack, armedTrack }: { selectedTrack?: Track; armedTrack?: Track }) {
  const countingIn = useStore((state) => state.countingIn);
  const countInBeat = useStore((state) => state.countInBeat);
  const isRecording = useStore((state) => state.isRecording);
  const armed = Boolean(selectedTrack && selectedTrack.id === armedTrack?.id);
  const name = armedTrack?.name;

  function toggleArm() {
    const store = getStore();
    if (!selectedTrack || selectedTrack.reference || store.state.countingIn || store.state.isRecording) return;
    store.patchProject({ tracks: store.state.project.tracks.map((track) => {
      const nextArmed = track.id === selectedTrack.id ? !armed : armed && track.armed;
      return track.armed === nextArmed ? track : { ...track, armed: nextArmed };
    }) });
  }

  return (
    <section aria-label="Recording controls" className="panel mb-2 space-y-2 p-2">
      <p className="font-mono text-xs" role="status">
        {countingIn ? `Count-in · beat ${countInBeat + 1}` : isRecording ? `Recording ${name ?? "take"}` : name ? `Armed · ${name}` : "No track armed"}
      </p>
      {selectedTrack && !selectedTrack.reference ? (
        <button type="button" className={`touch-pad h-11 rounded-md border px-3 font-mono text-xs disabled:opacity-50 ${armed ? "border-primary bg-primary/10" : "border-border"}`}
          disabled={countingIn || isRecording} aria-pressed={armed} onClick={toggleArm}>
          Arm {selectedTrack.name}
        </button>
      ) : (
        <button type="button" className="touch-pad h-11 rounded-md border border-border px-3 font-mono text-xs" onClick={() => getStore().addArrangementTrack("vocals")}>
          Add audio track
        </button>
      )}
    </section>
  );
}

function MobileInstrumentPanel({ track }: { track: Track }) {
  const { id, kind } = track;
  useEffect(() => {
    if (kind !== "vocals" || track.reference) return undefined;
    return () => audio.stopVocalMonitor(id);
  }, [id, kind, track.reference]);

  if (track.reference) return <p className="font-mono text-xs text-muted-foreground">Reference audio plays through the project transport.</p>;
  switch (kind) {
    case "drums":
      return <DrumPads track={track} />;
    case "piano":
    case "bass":
      return <><Keyboard track={track} /><SampleInstrumentPanel track={track} /></>;
    case "guitar":
      return <><GuitarPanel track={track} /><SampleInstrumentPanel track={track} /></>;
    case "vocals":
      return <VocalsPanel track={track} />;
    default:
      return null;
  }
}

function ActionButton({
  icon,
  label,
  onClick,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      aria-haspopup="dialog"
      className="touch-pad rounded-md border border-border bg-background hover-elevate active-elevate flex flex-col items-center justify-center gap-0.5"
    >
      {icon}
      <span className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
        {label}
      </span>
    </button>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="touch-pad rounded-md border border-border bg-background hover-elevate active-elevate flex items-center gap-2 px-3 py-3 text-left"
    >
      {icon}
      <span className="font-mono text-xs uppercase tracking-widest">
        {label}
      </span>
    </button>
  );
}

