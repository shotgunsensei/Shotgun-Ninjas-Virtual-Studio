import { useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, GitBranch, Plus, Radio, Trash2 } from "lucide-react";
import { isValidAuxSend, isValidGroupOutput } from "../lib/audio/mixerRouting";
import { getStore, makeId } from "../store";
import type { MixerBus, MixerBusAutomationLane, MixerBusInsert, Track } from "../types";

const MASTER_VALUE = "master";
const BUS_VALUE_PREFIX = "bus:";
const NO_AUX_SENDS: Readonly<Record<string, number>> = {};
const CONTROL_CLASS = "min-h-7 rounded border border-border bg-background px-1.5 font-mono text-[10px] text-foreground";
const BUTTON_CLASS = "flex min-h-7 items-center justify-center gap-1 rounded border border-border px-2 font-mono text-[10px] transition-colors hover:border-primary/60";
const ACTIVE_BUTTON_CLASS = "border-primary/60 bg-primary/15 text-primary";
const LABEL_CLASS = "font-mono text-[9px] text-muted-foreground";
const SUMMARY_CLASS = `cursor-pointer py-1 ${LABEL_CLASS} hover:text-foreground`;

function defaultPanLabel(pan: number) {
  const amount = Math.round(pan * 100);
  return amount === 0 ? "C" : `${Math.abs(amount)}${amount < 0 ? "L" : "R"}`;
}

/** Keep a slider drag local and write one undo entry when it finishes. */
function MixerRange({
  label, accessibleName, value, min = 0, max = 1, format, onCommit,
}: {
  label: string;
  accessibleName: string;
  value: number;
  min?: number;
  max?: number;
  format: (value: number) => string;
  onCommit: (value: number) => void;
}) {
  const pointer = useRef<number | null>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const displayed = draft ?? value;
  function finish(next?: number) {
    pointer.current = null;
    setDraft(null);
    if (next !== undefined && Number.isFinite(next) && next !== value) onCommit(next);
  }

  return (
    <label className="flex h-6 items-center gap-1.5">
      <span className="min-w-0 max-w-[60px] shrink-0 truncate text-[9px] font-mono text-muted-foreground" title={label}>
        {label}
      </span>
      <input
        type="range"
        aria-label={accessibleName}
        aria-valuetext={format(displayed)}
        min={min}
        max={max}
        step={0.01}
        value={displayed}
        data-vaul-no-drag
        className="min-w-0 flex-1 touch-none accent-primary"
        onPointerDown={(event) => {
          if (event.isPrimary && event.button === 0) pointer.current = event.pointerId;
        }}
        onChange={(event) => {
          const next = event.currentTarget.valueAsNumber;
          if (pointer.current === null) finish(next);
          else setDraft(next);
        }}
        onPointerUp={(event) => {
          if (pointer.current === event.pointerId) finish(event.currentTarget.valueAsNumber);
        }}
        onPointerCancel={(event) => { if (pointer.current === event.pointerId) finish(); }}
        onLostPointerCapture={(event) => { if (pointer.current === event.pointerId) finish(); }}
        onBlur={(event) => { if (pointer.current !== null) finish(event.currentTarget.valueAsNumber); }}
      />
      <span aria-hidden className="w-8 shrink-0 text-right font-mono text-[9px] text-muted-foreground">{format(displayed)}</span>
    </label>
  );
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

const formatLevel = (value: number) => `${Math.round(value * 100)}%`;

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
            {returns.map((bus) => (
              <MixerRange
                key={bus.id}
                label={bus.name}
                accessibleName={`${track.name} send to ${bus.name}`}
                value={Object.hasOwn(sends, bus.id) ? sends[bus.id] : 0}
                format={formatLevel}
                onCommit={(value) => getStore().setTrackAuxSend(track.id, bus.id, value)}
              />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

export function MixerBusActions({ onAdd }: { onAdd: (kind: MixerBus["kind"]) => void }) {
  return (
    <div role="group" aria-label="Mixer buses" className="flex shrink-0 flex-col gap-1 border-r border-border/60 p-1.5">
      <button type="button" aria-label="Add group bus" className={BUTTON_CLASS} onClick={() => onAdd("group")}>
        <Plus aria-hidden className="h-3 w-3" /> Group
      </button>
      <button type="button" aria-label="Add auxiliary bus" className={BUTTON_CLASS} onClick={() => onAdd("aux")}>
        <Plus aria-hidden className="h-3 w-3" /> Aux
      </button>
    </div>
  );
}

function BusNumberField({ label, accessibleName, value, min, max, onCommit }: {
  label: string;
  accessibleName: string;
  value: number;
  min: number;
  max?: number;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const canceled = useRef(false);

  return (
    <label className={`flex min-w-0 flex-col gap-1 ${LABEL_CLASS}`}>
      {label}
      <input
        type="number" inputMode="decimal" aria-label={accessibleName} min={min} max={max} step="any"
        className={`${CONTROL_CLASS} w-full`} value={draft ?? value}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            canceled.current = true;
            event.currentTarget.blur();
          } else if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        onBlur={(event) => {
          const next = event.currentTarget.valueAsNumber;
          if (!canceled.current && event.currentTarget.validity.valid && Number.isFinite(next) && next !== value) {
            onCommit(next);
          }
          canceled.current = false;
          setDraft(null);
        }}
      />
    </label>
  );
}

const INSERT_NAMES: Record<MixerBusInsert["kind"], string> = {
  highpass: "High-pass", lowpass: "Low-pass", compressor: "Compressor",
};

function BusInserts({ bus, onChange }: { bus: MixerBus; onChange: (inserts: MixerBusInsert[]) => void }) {
  const inserts = bus.inserts ?? [];
  const [kind, setKind] = useState<MixerBusInsert["kind"]>("highpass");
  const add = () => {
    const slot = { id: makeId(), enabled: true };
    const insert: MixerBusInsert = kind === "compressor"
      ? { ...slot, kind, threshold: -24, ratio: 4 }
      : { ...slot, kind, frequency: kind === "highpass" ? 80 : 8_000 };
    onChange([...inserts, insert]);
  };
  const replace = (insert: MixerBusInsert) => onChange(inserts.map((slot) => slot.id === insert.id ? insert : slot));
  const move = (index: number, step: number) => {
    const next = [...inserts];
    const target = index + step;
    [next[target], next[index]] = [next[index], next[target]];
    onChange(next);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1">
        <select aria-label={`Insert type for ${bus.name}`} className={`${CONTROL_CLASS} min-w-0 flex-1`}
          value={kind} onChange={(event) => setKind(event.currentTarget.value as MixerBusInsert["kind"])}>
          {Object.entries(INSERT_NAMES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
        <button type="button" className={BUTTON_CLASS} onClick={add}>Add insert</button>
      </div>
      <ol className="space-y-1">
        {inserts.map((insert, index) => {
          const label = `${INSERT_NAMES[insert.kind]} insert ${index + 1}`;
          return (
            <li key={insert.id} className="space-y-1 rounded border border-border/60 p-1.5">
              <div className={LABEL_CLASS}>{index + 1}. {INSERT_NAMES[insert.kind]}</div>
              {insert.kind === "compressor" ? (
                <div className="grid grid-cols-2 gap-1">
                  <BusNumberField label="Threshold (dB)" accessibleName={`${label} threshold`}
                    value={insert.threshold} min={-100} max={0} onCommit={(threshold) => replace({ ...insert, threshold })} />
                  <BusNumberField label="Ratio" accessibleName={`${label} ratio`}
                    value={insert.ratio} min={1} max={20} onCommit={(ratio) => replace({ ...insert, ratio })} />
                </div>
              ) : (
                <BusNumberField label="Cutoff (Hz)" accessibleName={`${label} cutoff`}
                  value={insert.frequency} min={20} max={20_000} onCommit={(frequency) => replace({ ...insert, frequency })} />
              )}
              <div className="flex items-center gap-1">
                <button type="button" aria-label={`Bypass ${label}`} aria-pressed={!insert.enabled}
                  className={`${BUTTON_CLASS} min-w-0 flex-1 ${insert.enabled ? "" : ACTIVE_BUTTON_CLASS}`}
                  onClick={() => replace({ ...insert, enabled: !insert.enabled })}>
                  {insert.enabled ? "Enabled" : "Bypassed"}
                </button>
                <button type="button" aria-label={`Move ${label} up`} disabled={index === 0} className={`${BUTTON_CLASS} disabled:opacity-50`}
                  onClick={() => move(index, -1)}><ChevronUp aria-hidden className="h-3 w-3" /></button>
                <button type="button" aria-label={`Move ${label} down`} disabled={index === inserts.length - 1} className={`${BUTTON_CLASS} disabled:opacity-50`}
                  onClick={() => move(index, 1)}><ChevronDown aria-hidden className="h-3 w-3" /></button>
                <button type="button" aria-label={`Remove ${label}`} className={BUTTON_CLASS}
                  onClick={() => onChange(inserts.filter((slot) => slot.id !== insert.id))}>
                  <Trash2 aria-hidden className="h-3 w-3" />
                </button>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function BusAutomation({ bus, onChange }: { bus: MixerBus; onChange: (lanes: MixerBusAutomationLane[]) => void }) {
  const [param, setParam] = useState<MixerBusAutomationLane["param"]>("volume");
  const [occupiedBeat, setOccupiedBeat] = useState(false);
  const lanes = bus.automationLanes ?? [];
  const lane = lanes.find((candidate) => candidate.param === param);
  const points = lane?.breakpoints ?? [];
  const interpolation = lane?.interpolation ?? "linear";
  const paramLabel = param === "volume" ? "Volume" : "Pan";
  const setLane = (curve: MixerBusAutomationLane["interpolation"], breakpoints: MixerBusAutomationLane["breakpoints"]) => {
    setOccupiedBeat(false);
    const remaining = lanes.filter((candidate) => candidate.param !== param);
    onChange(breakpoints.length ? [...remaining, { param, interpolation: curve, breakpoints }] : remaining);
  };
  const editPoint = (index: number, next: MixerBusAutomationLane["breakpoints"][number]) => {
    // Compare the displayed beats to also catch coordinates that round to the
    // same beat after switching between one-based editing and zero-based storage.
    if (points[index].beat !== next.beat && points.some((point, i) => i !== index && point.beat + 1 === next.beat + 1)) {
      setOccupiedBeat(true);
      return;
    }
    setLane(interpolation, points.map((point, i) => i === index ? next : point).sort((a, b) => a.beat - b.beat));
  };

  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-1">
        <select aria-label={`Automation parameter for ${bus.name}`} value={param} className={`${CONTROL_CLASS} w-full`}
          onChange={(event) => {
            setParam(event.currentTarget.value as MixerBusAutomationLane["param"]);
            setOccupiedBeat(false);
          }}>
          <option value="volume">Volume</option>
          <option value="pan">Pan</option>
        </select>
        <select aria-label={`${paramLabel} automation curve for ${bus.name}`} value={interpolation} disabled={!points.length}
          className={`${CONTROL_CLASS} w-full disabled:opacity-50`}
          onChange={(event) => setLane(event.currentTarget.value as MixerBusAutomationLane["interpolation"], points)}>
          <option value="linear">Linear</option>
          <option value="step">Step</option>
        </select>
      </div>
      <p className={LABEL_CLASS}>Quarter-note beats. 1 starts the project.</p>
      {points.length > 0 && <p className={LABEL_CLASS}>Points override the base fader.</p>}
      {occupiedBeat && <p role="status" className={`${LABEL_CLASS} text-red-300`}>This beat already has an automation point.</p>}
      <ol className="space-y-1">
        {points.map((point, index) => {
          const label = `${paramLabel} automation point ${index + 1}`;
          return (
            <li key={`${param}:${point.beat}`} className="flex items-end gap-1">
              <BusNumberField label="Beat" accessibleName={`${label} beat`} value={point.beat + 1} min={1}
                onCommit={(beat) => editPoint(index, { ...point, beat: beat - 1 })} />
              <BusNumberField label="Value (%)" accessibleName={`${label} value`} value={Math.round(point.value * 100_000) / 1_000}
                min={param === "volume" ? 0 : -100} max={100}
                onCommit={(value) => editPoint(index, { ...point, value: value / 100 })} />
              <button type="button" aria-label={`Remove ${label}`} className={BUTTON_CLASS}
                onClick={() => setLane(interpolation, points.filter((_, i) => index !== i))}>
                <Trash2 aria-hidden className="h-3 w-3" />
              </button>
            </li>
          );
        })}
      </ol>
      <button type="button" className={BUTTON_CLASS} onClick={() => setLane(interpolation, [...points, {
        beat: points.length ? points[points.length - 1].beat + 1 : 0,
        value: points.length ? points[points.length - 1].value : bus[param],
      }])}>Add point</button>
    </div>
  );
}

function BusSettings({ bus, buses }: { bus: MixerBus; buses: readonly MixerBus[] }) {
  const returns = buses.filter((destination) => destination.kind === "aux" && isValidAuxSend(buses, bus.id, destination.id));
  const sends = bus.auxSends ?? NO_AUX_SENDS;
  return (
    <div className="max-h-40 space-y-1 overflow-y-auto" data-vaul-no-drag>
      <details className="rounded border border-border/60 px-1.5">
        <summary className={SUMMARY_CLASS}>Inserts{bus.inserts?.length ? ` (${bus.inserts.length})` : ""}</summary>
        <BusInserts bus={bus} onChange={(inserts) => getStore().updateMixerBus(bus.id, { inserts })} />
      </details>
      <details className="rounded border border-border/60 px-1.5">
        <summary className={SUMMARY_CLASS}>Automation</summary>
        <BusAutomation bus={bus} onChange={(automationLanes) => getStore().updateMixerBus(bus.id, { automationLanes })} />
      </details>
      <details className="rounded border border-border/60 px-1.5">
        <summary className={SUMMARY_CLASS}>Aux sends</summary>
        {returns.length ? returns.map((destination) => (
          <MixerRange key={destination.id} label={destination.name} accessibleName={`${bus.name} send to ${destination.name}`}
            value={Object.hasOwn(sends, destination.id) ? sends[destination.id] : 0}
            format={formatLevel} onCommit={(value) => getStore().setMixerBusAuxSend(bus.id, destination.id, value)} />
        )) : <p className={LABEL_CLASS}>No eligible auxiliary returns.</p>}
      </details>
    </div>
  );
}

export function MixerBusStrip({ bus, buses }: { bus: MixerBus; buses: readonly MixerBus[] }) {
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const cancelRename = useRef(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
      <MixerRange label={volumeAutomated ? "VOL base" : "VOL"}
        accessibleName={`${bus.name} ${volumeAutomated ? "base volume" : "volume"}`} value={bus.volume}
        format={formatLevel} onCommit={(volume) => update({ volume })} />
      <MixerRange label={panAutomated ? "PAN base" : "PAN"}
        accessibleName={`${bus.name} ${panAutomated ? "base pan" : "pan"}`} value={bus.pan} min={-1}
        format={defaultPanLabel} onCommit={(pan) => update({ pan })} />
      <div className="grid grid-cols-2 gap-1">
        <button type="button" aria-label={`Mute ${bus.name}`} aria-pressed={bus.muted}
          className={`${BUTTON_CLASS} ${bus.muted ? ACTIVE_BUTTON_CLASS : "text-muted-foreground"}`}
          onClick={() => update({ muted: !bus.muted })}>Mute</button>
        <button type="button" aria-label={`Solo ${bus.name}`} aria-pressed={bus.solo === true}
          className={`${BUTTON_CLASS} ${bus.solo ? ACTIVE_BUTTON_CLASS : "text-muted-foreground"}`}
          onClick={() => update({ solo: !bus.solo })}>Solo</button>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <button type="button" aria-label={`Settings for ${bus.name}`} aria-expanded={settingsOpen}
          aria-controls={settingsOpen ? settingsId : undefined} className={`${BUTTON_CLASS} text-muted-foreground`}
          onClick={() => setSettingsOpen((open) => !open)}>Settings</button>
        <button type="button" aria-label={`Remove ${bus.name}`} aria-expanded={confirmRemoval}
          aria-controls={confirmRemoval ? removalId : undefined} className={`${BUTTON_CLASS} text-muted-foreground`}
          onClick={() => setConfirmRemoval((open) => !open)}>
          <Trash2 aria-hidden className="h-3 w-3" /> Remove
        </button>
      </div>
      {settingsOpen && <div id={settingsId}><BusSettings bus={bus} buses={buses} /></div>}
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
