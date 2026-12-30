import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { ComponentType } from "react";
import {
  AudioWaveform,
  Copy,
  Drum,
  Guitar,
  Mic,
  Music,
  Piano,
  Sliders,
  Trash2,
  Volume2,
} from "lucide-react";
import { StereoMeter } from "./Meter";
import { MasterStrip } from "./MasterStrip";
import { FloatingMixerWindow, MixerWindowLayer } from "./FloatingMixerWindow";
import { MixerBusActions, MixerBusStrip, TrackBusRouting } from "./MixerBuses";
import { MixerRange, formatLevel, formatPan } from "./MixerBusControls";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useStore, getStore } from "../store";
import { useSettings } from "../lib/settings";
import { audio } from "../lib/audio/engine";
import { findPreset } from "../lib/audio/sounds/presets";
import { normalizeTrackTrim, TRACK_TRIM_LIMIT_DB } from "../lib/audio/trackMixControls";
import { useMidiEvents } from "../lib/midi/midi";
import type { AnyPreset, AutomationParamId, InstrumentKind, MidiTarget, MixerBus, SendBusId, Track, TrackEq } from "../types";
import { SEND_BUS_IDS, SEND_BUS_LABELS } from "../types";
import { MidiLearnButton } from "./MidiLearnButton";

const EffectsRack = lazy(() => import("./EffectsRack").then(({ EffectsRack }) => ({ default: EffectsRack })));

/** Returns true when any automation lane or modulation routing currently controls
 *  the given param on the given track. Used to render the automation indicator dot. */
function useIsParamControlled(trackId: string, param: AutomationParamId): boolean {
  return useStore((s) => {
    const t = s.project.tracks.find((x) => x.id === trackId);
    if (t?.automationLanes?.some((l) => l.param === param && l.breakpoints.length > 0)) return true;
    return !!(s.project.modulationRoutings ?? []).some(
      (r) => r.trackId === trackId && r.param === param,
    );
  });
}

/** Small indicator dot shown next to a knob/slider when automation or modulation is active.
 *  Shift-click the adjacent slider to temporarily override automation on that param. */
function AutoDot({
  trackId,
  param,
}: {
  trackId: string;
  param: AutomationParamId;
}) {
  const controlled = useIsParamControlled(trackId, param);
  if (!controlled) return null;
  return (
    <span
      className="inline-block w-1.5 h-1.5 rounded-full bg-neon glow-neon flex-none"
      title={`Automation active · Shift-click slider to override`}
      style={{ boxShadow: "0 0 4px #39ff14" }}
    />
  );
}

const PRESETS: Record<InstrumentKind, { value: AnyPreset; label: string }[]> = {
  piano: [
    { value: "grand", label: "Grand" },
    { value: "electric", label: "Electric" },
    { value: "synth", label: "Synth" },
  ],
  guitar: [
    { value: "clean", label: "Clean" },
    { value: "crunch", label: "Crunch" },
    { value: "acoustic", label: "Acoustic" },
  ],
  drums: [
    { value: "acoustic", label: "Acoustic" },
    { value: "electronic", label: "Electronic" },
    { value: "trap", label: "Trap" },
  ],
  bass: [
    { value: "finger", label: "Finger" },
    { value: "synth", label: "Synth" },
    { value: "sub", label: "Sub" },
  ],
  vocals: [
    { value: "clean", label: "Clean" },
    { value: "warm", label: "Warm" },
    { value: "lofi", label: "Lo-Fi" },
  ],
};

const DEFAULT_EQ: TrackEq = { low: 0, mid: 0, high: 0, hpfOn: false, hpfHz: 80 };
const EMPTY_MIXER_BUSES: readonly MixerBus[] = [];

const TRACK_ICONS: Readonly<Record<string, ComponentType<{ className?: string }>>> = {
  Piano,
  Guitar,
  Drum,
  AudioWaveform,
  Mic,
  Music,
};

function kindLabel(k: InstrumentKind) {
  return k.charAt(0).toUpperCase() + k.slice(1);
}

function fxRackEnabledCount(track: Track): number {
  const r = track.fxRack;
  if (!r) return 0;
  let n = 0;
  for (const k of Object.keys(r)) {
    if (r[k as keyof typeof r]?.enabled) n++;
  }
  return n;
}

export function ChannelStripsBar({ expanded = false }: { expanded?: boolean }) {
  const tracks = useStore((s) => s.project.tracks);
  const isBeginnerMode = useSettings((s) => s.uiMode === "beginner");
  const buses = useStore((s) => s.project.mixerBuses ?? EMPTY_MIXER_BUSES);
  const selectedTrackId = useStore((s) => s.selectedTrackId);
  const [midiFlashId, setMidiFlashId] = useState<string | null>(null);
  const [newBusId, setNewBusId] = useState<string | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stripsRef = useRef<HTMLDivElement>(null);

  useMidiEvents((e) => {
    if (e.type !== "noteon" || !selectedTrackId) return;
    setMidiFlashId(selectedTrackId);
    if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setMidiFlashId(null), 200);
  });

  useEffect(() => () => {
    if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current);
  }, []);

  useEffect(() => {
    const strips = stripsRef.current;
    if (!newBusId || !strips) return;
    const added = Array.from(strips.children).find((child) =>
      child instanceof HTMLElement && child.dataset.mixerBusId === newBusId,
    );
    if (added) {
      const viewport = strips.getBoundingClientRect();
      const bounds = added.getBoundingClientRect();
      if (bounds.right > viewport.right) strips.scrollLeft += bounds.right - viewport.right;
      else if (bounds.left < viewport.left) strips.scrollLeft -= viewport.left - bounds.left;
    }
    setNewBusId(null);
  }, [buses, newBusId]);

  return (
    <MixerWindowLayer>
    <div className={`flex min-w-0 border-t border-border bg-graphite ${expanded ? "min-h-0 flex-1 flex-col" : ""}`}>
      <MixerBusActions horizontal={expanded} onAdd={(kind) => setNewBusId(getStore().addMixerBus(kind) ?? null)} />
      <div ref={stripsRef} data-console-strips
        role={expanded ? "region" : undefined} aria-label={expanded ? "Channel strips" : undefined}
        tabIndex={expanded ? 0 : undefined}
        className={`flex min-w-0 flex-1 ${expanded ? "min-h-0 items-start overflow-auto" : "overflow-x-auto"}`}>
        {tracks.map((t, index) => (
          <ChannelStrip
            key={t.id}
            track={t}
            buses={buses}
            observe={tracks.length > 16}
            initial={index < 4}
            isBeginnerMode={isBeginnerMode}
            selected={selectedTrackId === t.id}
            midiFlash={midiFlashId === t.id}
            expanded={expanded}
          />
        ))}
        {buses.map((bus) => <MixerBusStrip key={bus.id} bus={bus} buses={buses} expanded={expanded} />)}
        <MasterStrip expanded={expanded} />
      </div>
    </div>
    </MixerWindowLayer>
  );
}

// One observer per scroll container. The docked and floating consoles
// have independent viewports and can both observe the same track.
type StripWatch = { observer: IntersectionObserver; readers: Map<Element, (visible: boolean) => void> };
const stripWatches = new WeakMap<Element, StripWatch>();

function watchStrip(root: Element, strip: Element, onVisibility: (visible: boolean) => void) {
  let watch = stripWatches.get(root);
  if (!watch) {
    const readers: StripWatch["readers"] = new Map();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) readers.get(entry.target)?.(entry.isIntersecting);
    }, { root, rootMargin: "0px 192px" });
    watch = { observer, readers };
    stripWatches.set(root, watch);
  }
  const { observer, readers } = watch;
  readers.set(strip, onVisibility);
  observer.observe(strip);
  return () => {
    readers.delete(strip);
    observer.unobserve(strip);
    if (!readers.size) {
      observer.disconnect();
      stripWatches.delete(root);
    }
  };
}

// Memoized — when the user nudges one slider, the patched Track object
// gets a new identity but the other tracks in `project.tracks` keep
// theirs. memo() then skips re-render for every strip that didn't
// change, saving a lot of DOM work in projects with many tracks.
const ChannelStrip = memo(function ChannelStrip({
  track,
  buses,
  observe,
  initial,
  isBeginnerMode,
  selected,
  midiFlash,
  expanded,
}: {
  track: Track;
  buses: readonly MixerBus[];
  observe: boolean;
  initial: boolean;
  isBeginnerMode: boolean;
  selected: boolean;
  midiFlash?: boolean;
  expanded: boolean;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // Keep every strip's fixed-width anchor for clip-history jumps, tab order
  // and scroll geometry. Pin empty anchors vertically so sideways scrolling
  // below the headers still triggers observation. Once mounted, controls and
  // portals retain their state offscreen. Only their meter stops sampling.
  const anchor = useRef<HTMLDivElement>(null);
  const deferred = observe && typeof IntersectionObserver !== "undefined";
  const [loaded, setLoaded] = useState(!deferred || initial);
  const [nearby, setNearby] = useState(initial);
  const showControls = !deferred || loaded;
  const meterActive = !deferred || nearby;
  useEffect(() => {
    const element = anchor.current;
    if (!deferred || !element?.parentElement) {
      setLoaded(true);
      setNearby(true);
      return;
    }
    return watchStrip(element.parentElement, element, show => {
      setNearby(show);
      if (show) setLoaded(true);
    });
  }, [deferred]);

  const armOther = (armed: boolean) => {
    if (armed) {
      const tracks = getStore().state.project.tracks.map((x) => ({
        ...x,
        armed: x.id === track.id,
      }));
      getStore().patchProject({ tracks });
      getStore().set({ selectedTrackId: track.id });
    } else {
      getStore().patchTrack(track.id, { armed: false });
    }
  };

  const color = track.meta?.color ?? "#7dd3fc";
  const iconName = track.meta?.icon ?? "Music";
  const Icon = TRACK_ICONS[iconName] ?? Music;
  const sourceLabel = track.sampleInstrument ? "Custom sample" : track.meta?.sourceLabel ?? "MIDI";
  const melodicPreset = !showControls || track.sampleInstrument ? undefined : findPreset(track.presetId);
  const eq = track.eq ?? DEFAULT_EQ;
  const fxCount = showControls ? fxRackEnabledCount(track) : 0;

  return (
    <div
      ref={anchor}
      role={deferred ? "group" : undefined}
      aria-label={deferred ? `${track.name} channel controls` : undefined}
      tabIndex={deferred ? (loaded ? -1 : 0) : undefined}
      onFocus={!showControls ? () => setLoaded(true) : undefined}
      onClick={() => getStore().set({ selectedTrackId: track.id })}
      data-testid={`channel-strip-${track.id}`}
      data-console-channel
      className={`flex-none w-48 border-r border-border p-2 flex flex-col gap-1.5 cursor-pointer transition-colors duration-75 ${!showControls ? "sticky top-0" : ""} ${
        midiFlash
          ? "bg-primary/15 ring-1 ring-inset ring-primary/40"
          : selected
          ? "bg-primary/5"
          : ""
      }`}
      style={{ borderTop: `2px solid ${color}` }}
    >
      {showControls && <>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            data-record-armed={track.armed ? "" : undefined}
            className={`led inline-block w-2 h-2 rounded-full flex-none ${
              track.armed ? "text-primary bg-primary" : "bg-muted-foreground/20"
            }`}
          />
          <span className="flex-none" style={{ color }}>
            <Icon className="w-3 h-3" />
          </span>
          <span className="font-mono text-xs uppercase tracking-wider truncate" title={track.name}>
            {track.name}
          </span>
        </div>
        <span className="text-[8px] uppercase tracking-widest text-muted-foreground flex-none">
          {sourceLabel}
        </span>
      </div>

      <div className="flex items-center justify-between text-[8px] text-muted-foreground uppercase">
        <span>{kindLabel(track.kind)}</span>
      </div>

      <Select
        value={track.sampleInstrument ? "custom-sample" : melodicPreset ? `factory:${melodicPreset.id}` : track.preset}
        onValueChange={(v) => getStore().applyLegacyPreset(track.id, v as AnyPreset)}
      >
        <SelectTrigger
          className="h-6 text-[10px] bg-background"
          data-testid={`legacy-preset-${track.id}`}
          aria-label={`Instrument preset for ${track.name}`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {track.sampleInstrument && <SelectItem value="custom-sample" disabled>Custom sample</SelectItem>}
          {melodicPreset && <SelectItem value={`factory:${melodicPreset.id}`} disabled>{melodicPreset.name}</SelectItem>}
          {PRESETS[track.kind].map((p) => (
            <SelectItem key={p.value} value={p.value} className="text-xs">
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {expanded ? (
        <>
          <TrackMeter track={track} active={meterActive} />
          <div className="grid grid-cols-2 gap-2">
            <MixerRange appearance="fader" label="LEVEL" accessibleName={`${track.name} volume`}
              value={track.volume} format={formatLevel} live
              onCommit={(volume) => getStore().setTrackVolume(track.id, volume)}
              onShiftOverride={(hold) => audio.setParamOverride(track.id, "volume", hold)} />
            <div className="space-y-1">
              <MixerRange appearance="dial" label="PAN" accessibleName={`${track.name} pan`}
                min={-1} value={track.pan} format={formatPan} live
                onCommit={(pan) => getStore().setTrackPan(track.id, pan)}
                onShiftOverride={(hold) => audio.setParamOverride(track.id, "pan", hold)} />
              <div className="flex items-center justify-between">
                <span className="text-[9px] text-muted-foreground">Level</span>
                <AutoDot trackId={track.id} param="volume" />
                <MidiLearnButton target={{ kind: "track-volume", trackId: track.id }} small />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[9px] text-muted-foreground">Pan</span>
                <AutoDot trackId={track.id} param="pan" />
                <MidiLearnButton target={{ kind: "track-pan", trackId: track.id }} small />
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-1">
            <Volume2 className="w-3 h-3 text-muted-foreground" />
            <AutoDot trackId={track.id} param="volume" />
            <Slider
              value={[track.volume * 100]}
              max={100}
              step={1}
              aria-label={`${track.name} volume`}
              onValueChange={([v]) => getStore().setTrackVolume(track.id, (v ?? 0) / 100)}
              onMouseDown={(e) => {
                if (e.shiftKey) audio.setParamOverride(track.id, "volume", true);
              }}
              onMouseUp={() => audio.setParamOverride(track.id, "volume", false)}
            />
            <MidiLearnButton target={{ kind: "track-volume", trackId: track.id }} small />
          </div>

          <TrackMeter track={track} active={meterActive} />

          <div className="flex items-center gap-1">
            <span className="text-[9px] text-muted-foreground w-6">PAN</span>
            <AutoDot trackId={track.id} param="pan" />
            <Slider
              value={[(track.pan + 1) * 50]}
              max={100}
              step={1}
              aria-label={`${track.name} pan`}
              onValueChange={([v]) => getStore().setTrackPan(track.id, ((v ?? 50) / 50) - 1)}
              onMouseDown={(e) => {
                if (e.shiftKey) audio.setParamOverride(track.id, "pan", true);
              }}
              onMouseUp={() => audio.setParamOverride(track.id, "pan", false)}
            />
            <MidiLearnButton target={{ kind: "track-pan", trackId: track.id }} small />
          </div>
        </>
      )}

      <div className="grid grid-cols-3 gap-1">
        <button
          type="button"
          aria-label={`Mute ${track.name}`}
          aria-pressed={track.muted}
          onClick={(e) => {
            e.stopPropagation();
            getStore().patchTrack(track.id, { muted: !track.muted, solo: track.muted ? track.solo : false });
          }}
          className={`text-[10px] font-mono py-0.5 rounded border ${
            track.muted
              ? "bg-muted-foreground/30 border-muted-foreground/40 text-foreground"
              : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          M
        </button>
        <button
          type="button"
          aria-label={`Solo ${track.name}`}
          aria-pressed={track.solo}
          onClick={(e) => {
            e.stopPropagation();
            getStore().patchTrack(track.id, { solo: !track.solo });
          }}
          className={`text-[10px] font-mono py-0.5 rounded border ${
            track.solo
              ? "bg-yellow-500/30 border-yellow-500/60 text-yellow-300"
              : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          S
        </button>
        <button
          type="button"
          data-record-arm
          aria-label={`Arm ${track.name} for recording`}
          aria-pressed={track.armed}
          disabled={track.reference}
          title={track.reference ? "Reference tracks are for playback" : undefined}
          onClick={(e) => {
            e.stopPropagation();
            armOther(!track.armed);
          }}
          className={`text-[10px] font-mono py-0.5 rounded border flex items-center justify-center gap-0.5 ${
            track.armed
              ? "bg-primary/30 border-primary/60 text-primary glow-red"
              : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          {track.kind === "vocals" ? <Mic className="w-3 h-3" /> : "R"}
        </button>
      </div>

      <TrackBusRouting track={track} buses={buses} />

      {/* Advanced controls — collapsible in Beginner mode */}
      {isBeginnerMode ? (
        <div className="border border-border/50 rounded-md overflow-hidden">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setAdvancedOpen((v) => !v); }}
            className="w-full flex items-center justify-between px-2 py-1 text-[9px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground hover:bg-accent/20"
            aria-expanded={advancedOpen}
            aria-controls={`advanced-${track.id}`}
          >
            <span>Advanced</span>
            <span aria-hidden>{advancedOpen ? "▲" : "▼"}</span>
          </button>
          {advancedOpen && (
            <div id={`advanced-${track.id}`} className="px-2 pb-2 space-y-1 border-t border-border/40">
              <AdvancedChannelControls track={track} eq={eq} />
            </div>
          )}
        </div>
      ) : (
        <AdvancedChannelControls track={track} eq={eq} />
      )}

      <FloatingMixerWindow title={`${track.name} effects`} description="Track processing"
        trigger={
          <button type="button"
            aria-label={`Edit effects for ${track.name}`}
            onClick={(event) => {
              event.stopPropagation();
              getStore().set({ selectedTrackId: track.id });
            }}
            data-testid={`fx-open-${track.id}`}
            className={`flex items-center justify-center gap-1 text-[10px] font-mono py-1 rounded border ${
              fxCount > 0
                ? "bg-primary/15 border-primary/40 text-primary"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sliders aria-hidden className="w-3 h-3" />
            FX {fxCount > 0 ? `(${fxCount})` : ""}
          </button>
        }>
        <Suspense fallback={<p role="status" className="text-xs text-muted-foreground">Loading effects…</p>}>
          <EffectsRack track={track} />
        </Suspense>
      </FloatingMixerWindow>

      <div className="flex gap-1">
        <Button
          size="sm"
          variant="outline"
          className="h-6 text-[10px] flex-1"
          onClick={(e) => {
            e.stopPropagation();
            getStore().duplicateClip(track.id);
          }}
        >
          <Copy className="w-3 h-3 mr-1" />
          Dup
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-6 text-[10px] flex-1"
          onClick={(e) => {
            e.stopPropagation();
            getStore().clearTrackClips(track.id);
          }}
        >
          <Trash2 className="w-3 h-3 mr-1" />
          Clr
        </Button>
      </div>
      </>}
    </div>
  );
});

function TrackMeter({ track: { id, name }, active }: { track: Track; active: boolean }) {
  useEffect(() => active ? audio.observeTrackLevels(id) : undefined, [id, active]);
  const getLevels = useCallback(() => active ? audio.getTrackLevels(id) : undefined, [id, active]);
  const resetKey = useStore((s) => s.trackClipResetKey);
  return <StereoMeter getLevels={getLevels} label="RMS" accessibleLabel={`${name} level`} showRms showClip resetKey={resetKey} />;
}

function EqKnob({
  label,
  accessibleName,
  value,
  onChange,
  learnTarget,
}: {
  label: string;
  accessibleName: string;
  value: number;
  onChange: (v: number) => void;
  learnTarget?: MidiTarget;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      <div className="flex items-center gap-0.5 w-full">
        <input
          type="range"
          aria-label={accessibleName}
          min={-12}
          max={12}
          step={0.5}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="w-full accent-primary h-1"
          onClick={(e) => e.stopPropagation()}
        />
        {learnTarget && <MidiLearnButton target={learnTarget} small />}
      </div>
      <span className="text-[8px] text-muted-foreground font-mono">
        {label}{value !== 0 ? ` ${value > 0 ? "+" : ""}${value.toFixed(0)}` : ""}
      </span>
    </div>
  );
}

/**
 * The EQ bands, HPF filter, and send buses that are grouped as "advanced"
 * controls. Extracted so they can be rendered inline (Expert mode) or
 * inside a collapsible expander (Beginner mode).
 */
function AdvancedChannelControls({ track, eq }: { track: Track; eq: TrackEq }) {
  return (
    <>
      <div className="border-b border-border/50 pb-1" onClick={(event) => event.stopPropagation()}>
        <MixerRange label="Trim" accessibleName={`${track.name} mixer trim`} value={track.trimDb ?? 0}
          min={-TRACK_TRIM_LIMIT_DB} max={TRACK_TRIM_LIMIT_DB} step={0.5}
          format={(value) => `${value > 0 ? "+" : ""}${value} dB`}
          onCommit={(value) => getStore().editTrack(track.id, { trimDb: normalizeTrackTrim(value) }, "Adjust channel trim")} />
        <label className="flex items-center gap-1 text-[9px] font-mono text-muted-foreground">
          <input type="checkbox" checked={track.polarityInverted ?? false} aria-label={`${track.name} invert polarity`}
            onChange={(event) => getStore().editTrack(track.id,
              { polarityInverted: event.currentTarget.checked || undefined }, "Invert channel polarity")} />
          Invert polarity
        </label>
      </div>
      {/* 3-band EQ */}
      <div className="grid grid-cols-3 gap-1 mt-1">
        <EqKnob
          label="LO"
          accessibleName={`${track.name} low EQ`}
          value={eq.low}
          onChange={(v) => getStore().setTrackEq(track.id, { low: v })}
          learnTarget={{ kind: "track-eq", trackId: track.id, band: "low" }}
        />
        <EqKnob
          label="MID"
          accessibleName={`${track.name} mid EQ`}
          value={eq.mid}
          onChange={(v) => getStore().setTrackEq(track.id, { mid: v })}
          learnTarget={{ kind: "track-eq", trackId: track.id, band: "mid" }}
        />
        <EqKnob
          label="HI"
          accessibleName={`${track.name} high EQ`}
          value={eq.high}
          onChange={(v) => getStore().setTrackEq(track.id, { high: v })}
          learnTarget={{ kind: "track-eq", trackId: track.id, band: "high" }}
        />
      </div>

      {/* HPF */}
      <div className="flex items-center gap-1">
        <button
          onClick={(e) => {
            e.stopPropagation();
            getStore().setTrackEq(track.id, { hpfOn: !eq.hpfOn });
          }}
          className={`text-[9px] font-mono px-1 py-0.5 rounded border ${
            eq.hpfOn
              ? "bg-primary/20 border-primary/60 text-primary"
              : "border-border text-muted-foreground hover:text-foreground"
          }`}
          data-testid={`hpf-toggle-${track.id}`}
          aria-pressed={eq.hpfOn}
          aria-label="High-pass filter toggle"
        >
          HPF
        </button>
        <Slider
          value={[eq.hpfHz]}
          min={20}
          max={400}
          step={1}
          onValueChange={([v]) => getStore().setTrackEq(track.id, { hpfHz: v ?? 80 })}
          aria-label="HPF cutoff frequency"
        />
        <span className="text-[8px] font-mono text-muted-foreground w-7 text-right">{Math.round(eq.hpfHz)}</span>
        <MidiLearnButton target={{ kind: "track-eq", trackId: track.id, band: "hpf" }} small />
      </div>

      {/* 4 sends */}
      <div className="space-y-0.5">
        {SEND_BUS_IDS.map((id) => (
          <SendRow key={id} track={track} busId={id} amount={track.sends?.[id] ?? 0} />
        ))}
      </div>
    </>
  );
}

function SendRow({
  track: { id: trackId, name },
  busId,
  amount,
}: {
  track: Track;
  busId: SendBusId;
  amount: number;
}) {
  const short = SEND_BUS_LABELS[busId].split(" ")[0].slice(0, 3).toUpperCase();
  return (
    <div className="flex items-center gap-1" title={`Send: ${SEND_BUS_LABELS[busId]}`}>
      <span className="text-[8px] font-mono text-muted-foreground w-7">{short}</span>
      <input
        type="range"
        aria-label={`${name} send to ${SEND_BUS_LABELS[busId]}`}
        min={0}
        max={1}
        step={0.01}
        value={amount}
        onChange={(e) => getStore().setTrackSend(trackId, busId, parseFloat(e.target.value))}
        onClick={(e) => e.stopPropagation()}
        className="w-full accent-primary h-1"
        data-testid={`send-${busId}-${trackId}`}
      />
      <MidiLearnButton target={{ kind: "track-send", trackId, busId }} small />
    </div>
  );
}
