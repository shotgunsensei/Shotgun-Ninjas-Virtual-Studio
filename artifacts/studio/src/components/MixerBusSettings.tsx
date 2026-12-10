import { useRef, useState } from "react";
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { BUS_AUTOMATION_RANGES, mixerBusAutomationKey } from "../lib/audio/mixerBusAutomation";
import { isValidAuxSend } from "../lib/audio/mixerRouting";
import { getStore, makeId } from "../store";
import type { MixerBus, MixerBusAutomationLane, MixerBusAutomationTarget, MixerBusInsert } from "../types";
import {
  ACTIVE_BUTTON_CLASS, BUTTON_CLASS, CONTROL_CLASS, LABEL_CLASS, MixerRange, NO_AUX_SENDS, SUMMARY_CLASS, formatLevel,
} from "./MixerBusControls";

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

type AutomationOption = { target: MixerBusAutomationTarget; label: string; base: number };

function BusAutomation({ bus, returns, onChange }: {
  bus: MixerBus; returns: readonly MixerBus[]; onChange: (lanes: MixerBusAutomationLane[]) => void;
}) {
  const [targetKey, setTargetKey] = useState("volume");
  const [occupiedBeat, setOccupiedBeat] = useState(false);
  const options: AutomationOption[] = [
    { target: { param: "volume" }, label: "Volume", base: bus.volume },
    { target: { param: "pan" }, label: "Pan", base: bus.pan },
  ];
  for (const [index, insert] of (bus.inserts ?? []).entries()) {
    const label = `Insert ${index + 1} ${INSERT_NAMES[insert.kind]}`;
    if (insert.kind === "compressor") {
      options.push(
        { target: { param: "threshold", targetId: insert.id }, label: `${label} threshold`, base: insert.threshold },
        { target: { param: "ratio", targetId: insert.id }, label: `${label} ratio`, base: insert.ratio },
      );
    } else options.push({ target: { param: "frequency", targetId: insert.id }, label: `${label} cutoff`, base: insert.frequency });
  }
  for (const destination of returns) {
    options.push({ target: { param: "send", targetId: destination.id }, label: `Send to ${destination.name}`,
      base: Object.hasOwn(bus.auxSends ?? {}, destination.id) ? bus.auxSends![destination.id] : 0 });
  }
  const active = options.find(({ target }) => mixerBusAutomationKey(target) === targetKey) ?? options[0];
  const key = mixerBusAutomationKey(active.target);
  const lanes = bus.automationLanes ?? [];
  const lane = lanes.find((candidate) => mixerBusAutomationKey(candidate) === key);
  const points = lane?.breakpoints ?? [];
  const interpolation = lane?.interpolation ?? "linear";
  const { param } = active.target;
  const unit = param === "frequency" ? "Hz" : param === "threshold" ? "dB" : param === "ratio" ? ":1" : "%";
  const displayScale = unit === "%" ? 100 : 1;
  const [min, max] = BUS_AUTOMATION_RANGES[param];
  const paramLabel = active.label;
  const setLane = (curve: MixerBusAutomationLane["interpolation"], breakpoints: MixerBusAutomationLane["breakpoints"]) => {
    setOccupiedBeat(false);
    const remaining = lanes.filter((candidate) => mixerBusAutomationKey(candidate) !== key);
    onChange(breakpoints.length ? [...remaining, { ...active.target, interpolation: curve, breakpoints }] : remaining);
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
        <select aria-label={`Automation parameter for ${bus.name}`} value={key} className={`${CONTROL_CLASS} w-full`}
          onChange={(event) => {
            setTargetKey(event.currentTarget.value);
            setOccupiedBeat(false);
          }}>
          {options.map(({ target, label }) => {
            const value = mixerBusAutomationKey(target);
            return <option key={value} value={value}>{label}</option>;
          })}
        </select>
        <select aria-label={`${paramLabel} automation curve for ${bus.name}`} value={interpolation} disabled={!points.length}
          className={`${CONTROL_CLASS} w-full disabled:opacity-50`}
          onChange={(event) => setLane(event.currentTarget.value as MixerBusAutomationLane["interpolation"], points)}>
          <option value="linear">Linear</option>
          <option value="step">Step</option>
        </select>
      </div>
      <p className={LABEL_CLASS}>Quarter-note beats. 1 starts the project.</p>
      {points.length > 0 && <p className={LABEL_CLASS}>Points override the base value.</p>}
      {occupiedBeat && <p role="status" className={`${LABEL_CLASS} text-red-300`}>This beat already has an automation point.</p>}
      <ol className="space-y-1">
        {points.map((point, index) => {
          const label = `${paramLabel} automation point ${index + 1}`;
          return (
            <li key={`${key}:${point.beat}`} className="flex items-end gap-1">
              <BusNumberField label="Beat" accessibleName={`${label} beat`} value={point.beat + 1} min={1}
                onCommit={(beat) => editPoint(index, { ...point, beat: beat - 1 })} />
              <BusNumberField label={`Value (${unit})`} accessibleName={`${label} value`} value={Math.round(point.value * displayScale * 1_000) / 1_000}
                min={min * displayScale} max={max * displayScale}
                onCommit={(value) => editPoint(index, { ...point, value: value / displayScale })} />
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
        value: points.length ? points[points.length - 1].value : active.base,
      }])}>Add point</button>
    </div>
  );
}

export default function MixerBusSettings({ bus, buses }: { bus: MixerBus; buses: readonly MixerBus[] }) {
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
        <BusAutomation bus={bus} returns={returns} onChange={(automationLanes) => getStore().updateMixerBus(bus.id, { automationLanes })} />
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
