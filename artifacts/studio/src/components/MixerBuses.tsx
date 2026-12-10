import { useId, useRef, useState } from "react";
import { GitBranch, Plus, Radio, Trash2 } from "lucide-react";
import { isValidGroupOutput } from "../lib/audio/mixerRouting";
import { getStore } from "../store";
import type { MixerBus, Track } from "../types";

const MASTER_VALUE = "master";
const BUS_VALUE_PREFIX = "bus:";
const NO_AUX_SENDS: Readonly<Record<string, number>> = {};
const CONTROL_CLASS = "min-h-7 rounded border border-border bg-background px-1.5 font-mono text-[10px] text-foreground";
const BUTTON_CLASS = "flex min-h-7 items-center justify-center gap-1 rounded border border-border px-2 font-mono text-[10px] transition-colors hover:border-primary/60";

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
          <summary className="cursor-pointer py-1 font-mono text-[9px] text-muted-foreground hover:text-foreground">Aux sends</summary>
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

export function MixerBusStrip({ bus, buses }: { bus: MixerBus; buses: readonly MixerBus[] }) {
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const cancelRename = useRef(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const removalId = useId();
  const group = bus.kind === "group";
  const kindLabel = group ? "Group" : "Aux";
  const Icon = group ? GitBranch : Radio;
  const accentColor = group ? "#7dd3fc" : "hsl(var(--neon))";
  const allowedOutputs = buses.filter((destination) => destination.kind === "group" &&
    isValidGroupOutput(buses, bus.id, destination.id));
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
      <MixerRange label="VOL" accessibleName={`${bus.name} volume`} value={bus.volume}
        format={formatLevel} onCommit={(volume) => update({ volume })} />
      <MixerRange label="PAN" accessibleName={`${bus.name} pan`} value={bus.pan} min={-1}
        format={defaultPanLabel} onCommit={(pan) => update({ pan })} />
      <button
        type="button"
        aria-label={`Mute ${bus.name}`}
        aria-pressed={bus.muted}
        className={`${BUTTON_CLASS} ${bus.muted ? "border-primary/60 bg-primary/15 text-primary" : "text-muted-foreground"}`}
        onClick={() => update({ muted: !bus.muted })}
      >
        Mute
      </button>
      <button type="button" aria-label={`Remove ${bus.name}`} aria-expanded={confirmRemoval}
        aria-controls={confirmRemoval ? removalId : undefined} className={`${BUTTON_CLASS} text-muted-foreground`}
        onClick={() => setConfirmRemoval((open) => !open)}>
        <Trash2 aria-hidden className="h-3 w-3" /> Remove
      </button>
      {confirmRemoval && (
        <div id={removalId} role="group" aria-label={`Remove ${bus.name}`} className="space-y-1 rounded border border-destructive/50 p-1.5">
          <p className="font-mono text-[9px] text-muted-foreground">
            {group ? "Its connected outputs will go to Master." : "This return and its track sends will be removed."}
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
