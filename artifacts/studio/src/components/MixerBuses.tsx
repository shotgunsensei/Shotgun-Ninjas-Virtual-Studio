import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { GitBranch, Plus, Radio, Trash2 } from "lucide-react";
import { isValidGroupOutput } from "../lib/audio/mixerRouting";
import { audio } from "../lib/audio/engine";
import type { StereoSignalLevels } from "../lib/audio/meterTypes";
import { getStore, useStore } from "../store";
import type { MixerBus, Track } from "../types";
import { StereoMeter } from "./Meter";
import {
  ACTIVE_BUTTON_CLASS, BUTTON_CLASS, CONTROL_CLASS, LABEL_CLASS, MixerRange, NO_AUX_SENDS, SUMMARY_CLASS, formatLevel, formatPan,
} from "./MixerBusControls";

const MixerBusSettings = lazy(() => import("./MixerBusSettings"));

const MASTER_VALUE = "master";
const BUS_VALUE_PREFIX = "bus:";
const SILENT_BUS: StereoSignalLevels = { peakDb: [-Infinity, -Infinity], rmsDb: [-Infinity, -Infinity] };

function MixerBusMeter({ id, name }: Pick<MixerBus, "id" | "name">) {
  const element = useRef<HTMLDivElement>(null);
  const reader = useRef<ReturnType<typeof audio.observeMixerBusLevels> | null>(null);
  const resetKey = useStore((state) => state.panicRevision);
  const read = useCallback(() => {
    const active = reader.current;
    return active ? active.read() ?? SILENT_BUS : undefined;
  }, []);
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const release = () => {
      reader.current?.dispose();
      reader.current = null;
    };
    const observe = () => { reader.current ??= audio.observeMixerBusLevels(id); };
    if (typeof IntersectionObserver === "undefined") {
      observe();
      return release;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) observe();
      else release();
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
      release();
    };
  }, [id]);
  return <div ref={element}>
    <StereoMeter getLevels={read} label="RMS" accessibleLabel={`${name} bus output level`} showRms showClip resetKey={resetKey} />
  </div>;
}

function RoutingOutput({
  accessibleName, groups, outputBusId, onChange,
}: {
  accessibleName: string;
  groups: readonly MixerBus[];
  outputBusId?: string;
  onChange: (output?: string) => void;
}) {
  const selectedGroup = groups.find((group) => group.id === outputBusId);
  return (
    <label className="flex items-center gap-2 font-mono text-[9px] text-muted-foreground">
      Output
      <select
        aria-label={accessibleName}
        className={`${CONTROL_CLASS} min-w-0 flex-1`}
        value={selectedGroup ? BUS_VALUE_PREFIX + selectedGroup.id : MASTER_VALUE}
        onChange={(event) => {
          const next = event.currentTarget.value;
          onChange(next === MASTER_VALUE ? undefined : next.slice(BUS_VALUE_PREFIX.length));
        }}
      >
        <option value={MASTER_VALUE}>Master</option>
        {groups.map((group) => (
          <option key={group.id} value={BUS_VALUE_PREFIX + group.id}>{group.name}</option>
        ))}
      </select>
    </label>
  );
}

export function TrackBusRouting({ track, buses }: { track: Track; buses: readonly MixerBus[] }) {
  if (!buses.length) return null;
  const groups = buses.filter((bus) => bus.kind === "group");
  const returns = buses.filter((bus) => bus.kind === "aux");
  const sends = track.auxSends ?? NO_AUX_SENDS;

  return (
    <div className="space-y-1 border-t border-border/50 pt-1" onClick={(event) => event.stopPropagation()}>
      {groups.length > 0 && (
        <RoutingOutput
          accessibleName={`Output for ${track.name}`}
          groups={groups}
          outputBusId={track.outputBusId}
          onChange={(output) => getStore().setTrackOutputBus(track.id, output)}
        />
      )}
      {returns.length > 0 && (
        <details className="rounded border border-border/60 px-1.5">
          <summary className={SUMMARY_CLASS}>Aux sends</summary>
          <div className="max-h-32 overflow-y-auto" data-vaul-no-drag>
            {returns.map((bus) => {
              const amount = Object.hasOwn(sends, bus.id) ? sends[bus.id] : 0;
              return (
                <div key={bus.id}>
                  <MixerRange label={bus.name} accessibleName={`${track.name} send to ${bus.name}`}
                    value={amount} format={formatLevel}
                    onCommit={(value) => getStore().setTrackAuxSend(track.id, bus.id, value)} />
                  {amount > 0 && (
                    <label className="flex items-center gap-1 py-1 font-mono text-[9px] text-muted-foreground">
                      <input type="checkbox" aria-label={`${track.name} pre-fader send to ${bus.name}`}
                        checked={track.preFaderAuxSends?.includes(bus.id) ?? false}
                        onChange={(event) => getStore().setTrackAuxPreFader(track.id, bus.id, event.currentTarget.checked)} />
                      Pre-fader
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}

export function MixerBusActions({ onAdd, horizontal }: { onAdd: (kind: MixerBus["kind"]) => void; horizontal?: boolean }) {
  return (
    <div role="group" aria-label="Mixer buses"
      className={`flex shrink-0 gap-1 border-border/60 p-1.5 ${horizontal ? "border-b" : "flex-col border-r"}`}>
      <button type="button" aria-label="Add group bus" className={BUTTON_CLASS} onClick={() => onAdd("group")}>
        <Plus aria-hidden className="h-3 w-3" /> Group
      </button>
      <button type="button" aria-label="Add auxiliary bus" className={BUTTON_CLASS} onClick={() => onAdd("aux")}>
        <Plus aria-hidden className="h-3 w-3" /> Aux
      </button>
    </div>
  );
}

export function MixerBusStrip({ bus, buses, expanded = false }: { bus: MixerBus; buses: readonly MixerBus[]; expanded?: boolean }) {
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const cancelRename = useRef(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean | null>(null);
  const removalId = useId();
  const settingsId = useId();
  const group = bus.kind === "group";
  const kindLabel = group ? "Group" : "Aux";
  const Icon = group ? GitBranch : Radio;
  const accentColor = group ? "#7dd3fc" : "hsl(var(--neon))";
  const allowedOutputs = buses.filter((destination) => destination.kind === "group" &&
    isValidGroupOutput(buses, bus.id, destination.id));
  const volumeAutomated = bus.automationLanes?.some((lane) => lane.param === "volume" && lane.breakpoints.length > 0);
  const panAutomated = bus.automationLanes?.some((lane) => lane.param === "pan" && lane.breakpoints.length > 0);
  const update = (patch: Parameters<ReturnType<typeof getStore>["updateMixerBus"]>[1]) =>
    getStore().updateMixerBus(bus.id, patch);

  return (
    <section
      data-mixer-bus-id={bus.id}
      data-console-channel
      data-testid={`mixer-bus-${bus.id}`}
      aria-label={`${kindLabel} ${bus.name}`}
      className="flex w-48 flex-none flex-col gap-1.5 border-r border-border bg-graphite/60 p-2"
      style={{ borderTop: group ? `2px solid ${accentColor}b3` : "2px solid hsl(var(--neon) / 0.6)" }}
    >
      <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
        <Icon aria-hidden className="h-3 w-3" style={{ color: accentColor }} />
        {kindLabel}
      </div>
      <input
        type="text"
        data-mixer-bus-name
        aria-label="Bus name"
        className={`${CONTROL_CLASS} w-full`}
        value={nameDraft ?? bus.name}
        onChange={(event) => setNameDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            cancelRename.current = true;
            event.currentTarget.blur();
          } else if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
        onBlur={() => {
          const name = nameDraft?.trim();
          if (!cancelRename.current && name && name !== bus.name) update({ name });
          cancelRename.current = false;
          setNameDraft(null);
        }}
      />
      <MixerBusMeter id={bus.id} name={bus.name} />
      {allowedOutputs.length > 0 ? (
        <RoutingOutput
          accessibleName={`Output for ${bus.name}`}
          groups={allowedOutputs}
          outputBusId={bus.outputBusId}
          onChange={(outputBusId) => update({ outputBusId })}
        />
      ) : (
        <span className="py-1 font-mono text-[9px] text-muted-foreground">Output · Master</span>
      )}
      <div className={expanded ? "grid grid-cols-2 items-start gap-2" : "space-y-1.5"}>
        <MixerRange appearance={expanded ? "fader" : undefined} label={volumeAutomated ? "VOL base" : "VOL"}
          accessibleName={`${bus.name} ${volumeAutomated ? "base volume" : "volume"}`} value={bus.volume}
          format={formatLevel} onCommit={(volume) => update({ volume })} />
        <MixerRange appearance={expanded ? "dial" : undefined} label={panAutomated ? "PAN base" : "PAN"}
          accessibleName={`${bus.name} ${panAutomated ? "base pan" : "pan"}`} value={bus.pan} min={-1}
          format={formatPan} onCommit={(pan) => update({ pan })} />
      </div>
      <div className="grid grid-cols-2 gap-1">
        <button type="button" aria-label={`Mute ${bus.name}`} aria-pressed={bus.muted}
          className={`${BUTTON_CLASS} ${bus.muted ? ACTIVE_BUTTON_CLASS : "text-muted-foreground"}`}
          onClick={() => update({ muted: !bus.muted })}>Mute</button>
        <button type="button" aria-label={`Solo ${bus.name}`} aria-pressed={bus.solo === true}
          className={`${BUTTON_CLASS} ${bus.solo ? ACTIVE_BUTTON_CLASS : "text-muted-foreground"}`}
          onClick={() => update({ solo: !bus.solo })}>Solo</button>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <button type="button" aria-label={`Settings for ${bus.name}`} aria-expanded={Boolean(settingsOpen)}
          aria-controls={settingsOpen !== null ? settingsId : undefined} className={`${BUTTON_CLASS} text-muted-foreground`}
          onClick={() => setSettingsOpen((open) => !open)}>Settings</button>
        <button type="button" aria-label={`Remove ${bus.name}`} aria-expanded={confirmRemoval}
          aria-controls={confirmRemoval ? removalId : undefined} className={`${BUTTON_CLASS} text-muted-foreground`}
          onClick={() => setConfirmRemoval((open) => !open)}>
          <Trash2 aria-hidden className="h-3 w-3" /> Remove
        </button>
      </div>
      {settingsOpen !== null && (
        <div id={settingsId} hidden={!settingsOpen}>
          <Suspense fallback={<p role="status" className={LABEL_CLASS}>Loading bus settings…</p>}>
            <MixerBusSettings bus={bus} buses={buses} expanded={expanded} />
          </Suspense>
        </div>
      )}
      {confirmRemoval && (
        <div id={removalId} role="group" aria-label={`Remove ${bus.name}`} className="space-y-1 rounded border border-destructive/50 p-1.5">
          <p className="font-mono text-[9px] text-muted-foreground">
            {group ? "Its connected outputs will go to Master." : "This return and its incoming sends will be removed."}
          </p>
          <div className="grid grid-cols-2 gap-1">
            <button type="button" className={BUTTON_CLASS} onClick={() => setConfirmRemoval(false)}>Cancel</button>
            <button type="button" className={`${BUTTON_CLASS} text-red-300`}
              onClick={() => getStore().removeMixerBus(bus.id)}>Remove</button>
          </div>
        </div>
      )}
    </section>
  );
}
