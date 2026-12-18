import { useRef, useState, useEffect } from "react";
import { ChevronDown, ChevronUp, Sliders, Trash2 } from "lucide-react";
import { BUS_AUTOMATION_RANGES, mixerBusAutomationKey } from "../lib/audio/mixerBusAutomation";
import { isValidAuxSend } from "../lib/audio/mixerRouting";
import { MIXER_INSERTS, createMixerInsert, getMixerInsertValue } from "../lib/plugins/mixerInserts";
import { getStore, makeId, useStore } from "../store";
import { audio } from "../lib/audio/engine";
import { visualTicker } from "../lib/visualTicker";
import type { MixerBus, MixerBusAutomationLane, MixerBusAutomationTarget, MixerBusInsert } from "../types";
import { CabinetControl } from "./CabinetControl";
import { InsertDisplay } from "./InsertDisplay";
import { FloatingMixerWindow } from "./FloatingMixerWindow";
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

let insertClipboard: MixerBusInsert | undefined;
let automationClipboard: Pick<MixerBusAutomationLane, "interpolation" | "breakpoints"> & { param: MixerBusAutomationTarget["param"]; unit: string } | undefined;

function SidechainInput({busId, insert,label, replace}:{
  busId:string;
  insert:Extract<MixerBusInsert,{kind:"sidechain"}>;
  label:string;
  replace:(next:MixerBusInsert)=>void;
}) {
  const tracks=useStore(s=>s.project.tracks);
  const value=useRef<HTMLOutputElement>(null);
  const missing=!!insert.keyTrackId && !tracks.some(t=>t.id===insert.keyTrackId && !t.reference);
  useEffect(()=>{
    const output=value.current;
    if(!output || !insert.enabled || !insert.keyTrackId || missing)return;
    let off:(()=>void)|undefined;
    let last=0;
    function show(visible:boolean){
      off?.();
      if(!visible)return;
      off=visualTicker.subscribe(now=>{
        if(now-last<90)return;
        last=now;
        const db=audio.keyReduction(busId,insert.id);
        output!.textContent=db===undefined?"Idle":db.toFixed(1)+" dB";
      });
    }
    const observer=new IntersectionObserver(entries=>show(entries[0].isIntersecting));
    observer.observe(output);
    return ()=>{observer.disconnect();off?.();};
  },[busId,insert.id,insert.keyTrackId,insert.enabled,missing]);
  return <div className="space-y-1">
    <label className={LABEL_CLASS}>Key track · post-fader
      <select className={CONTROL_CLASS+" w-full"} value={missing?"":insert.keyTrackId??""}
        aria-label={label+" key track"} onChange={event=>replace({...insert,keyTrackId:event.target.value||undefined})}>
        <option value="">{missing?"Missing track · choose another":"No key · dry"}</option>
        {tracks.filter(t=>!t.reference).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </label>
    <div className={LABEL_CLASS}>4∶1 · 18 ms · Wet reduction <output aria-live="off" className="text-neon" ref={value}>
      {insert.enabled && !missing && insert.keyTrackId?"Idle":"Bypassed"}
    </output></div>
  </div>;
}

function InsertParameters({ busId,insert, label, replace, applyPreset }: {
  busId:string;
  insert: MixerBusInsert;
  label: string;
  replace: (next: MixerBusInsert) => void;
  applyPreset: (preset?: string) => void;
}) {
  const { parameters, presets } = MIXER_INSERTS[insert.kind];
  return (
    <>
      {insert.kind === "cabinet" && <CabinetControl busId={busId} insert={insert} label={label} />}
      {insert.kind !== "amp" && insert.kind !== "sidechain" && insert.kind !== "cabinet" &&
        <InsertDisplay busId={busId} insert={insert} label={label} />}
      {insert.kind==="sidechain" && <SidechainInput busId={busId} insert={insert} label={label} replace={replace}/>}
      <div className="grid grid-cols-2 gap-1">
        {(insert.kind !== "cabinet" || insert.response) && parameters.map((param) => {
          const scale = param.unit === "%" ? 100 : 1;
          const fieldLabel = param.unit && param.unit !== ":1" ? `${param.label} (${param.unit})` : param.label;
          return <BusNumberField key={param.id} label={fieldLabel} accessibleName={`${label} ${param.label.toLowerCase()}`}
            value={Math.round(getMixerInsertValue(insert, param) * scale * 1000) / 1000}
            min={param.min * scale} max={param.max * scale}
            onCommit={(value) => replace({ ...insert, [param.id]: value / scale })} />;
        })}
      </div>
      {insert.kind !== "cabinet" && <select aria-label={`Preset for ${label}`} className={`${CONTROL_CLASS} w-full`} value=""
        onChange={(event) => applyPreset(event.currentTarget.value)}>
        <option value="" disabled>Choose preset</option>
        {Object.keys(presets).map((preset) => <option key={preset} value={preset}>{preset}</option>)}
      </select>}
    </>
  );
}

function InsertBypass({ insert, label, replace }: {
  insert: MixerBusInsert;
  label: string;
  replace: (next: MixerBusInsert) => void;
}) {
  return (
    <button type="button" disabled={insert.kind === "cabinet" && !insert.response} aria-label={`Bypass ${label}`} aria-pressed={!insert.enabled || (insert.kind === "cabinet" && !insert.response)}
      className={`${BUTTON_CLASS} min-w-0 flex-1 ${insert.enabled ? "" : ACTIVE_BUTTON_CLASS}`}
      onClick={() => replace({ ...insert, enabled: !insert.enabled })}>
      {insert.enabled && (insert.kind !== "cabinet" || insert.response) ? "Enabled" : "Bypassed"}
    </button>
  );
}

function BusInserts({ bus, onChange }: { bus: MixerBus; onChange: (inserts: MixerBusInsert[]) => void }) {
  const inserts = bus.inserts ?? [];
  const [kind, setKind] = useState<MixerBusInsert["kind"]>("highpass");
  const [message, setMessage] = useState("");
  const add = () => onChange([...inserts, createMixerInsert(kind, makeId())]);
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
          {Object.entries(MIXER_INSERTS).map(([value, { name }]) => <option key={value} value={value}>{name}</option>)}
        </select>
        {kind !== "cabinet" && <button type="button" className={BUTTON_CLASS} onClick={add}>Add insert</button>}
      </div>
      {kind === "cabinet" && <CabinetControl busId={bus.id} label={"Cabinet on " + bus.name} />}
      {message && <p role="status" className={LABEL_CLASS}>{message}</p>}
      <ol className="space-y-1">
        {inserts.map((insert, index) => {
          const { name } = MIXER_INSERTS[insert.kind];
          const label = `${name} insert ${index + 1}`;
          const applyPreset = (preset?: string) => insert.kind === "cabinet"
            ? replace({ ...insert, mix: 1 })
            : replace({ ...createMixerInsert(insert.kind, insert.id, preset), enabled: insert.enabled, ...(insert.kind==="sidechain"?{keyTrackId:insert.keyTrackId}:{}) });
          const latencyDescription = insert.kind === "compressor" ? "6 ms compensated" : "";
          return (
            <li key={insert.id} className="space-y-1 rounded border border-border/60 p-1.5">
              <div className="flex items-center justify-between gap-1">
                <div className={LABEL_CLASS}>{index + 1}. {name}{latencyDescription && ` · ${latencyDescription}`}</div>
                <FloatingMixerWindow title={`${label} on ${bus.name}`}
                  description={latencyDescription ? `Bus insert · ${latencyDescription}` : "Bus insert"}
                  trigger={
                    <button type="button" aria-label={`Edit ${label} in a floating window`} className={BUTTON_CLASS}>
                      <Sliders aria-hidden className="h-3 w-3" />
                    </button>
                  }>
                  <div className="space-y-2">
                    <InsertParameters busId={bus.id} insert={insert} label={label} replace={replace} applyPreset={applyPreset} />
                    <div className="flex items-center gap-1">
                      <InsertBypass insert={insert} label={label} replace={replace} />
                      <button type="button" aria-label={`Reset ${label}`} className={BUTTON_CLASS} onClick={() => applyPreset()}>Reset</button>
                    </div>
                  </div>
                </FloatingMixerWindow>
              </div>
              <InsertParameters busId={bus.id} insert={insert} label={label} replace={replace} applyPreset={applyPreset} />
              <div className="flex items-center gap-1">
                <InsertBypass insert={insert} label={label} replace={replace} />
                <button type="button" aria-label={`Move ${label} up`} disabled={index === 0} className={`${BUTTON_CLASS} disabled:opacity-50`}
                  onClick={() => move(index, -1)}><ChevronUp aria-hidden className="h-3 w-3" /></button>
                <button type="button" aria-label={`Move ${label} down`} disabled={index === inserts.length - 1} className={`${BUTTON_CLASS} disabled:opacity-50`}
                  onClick={() => move(index, 1)}><ChevronDown aria-hidden className="h-3 w-3" /></button>
                <button type="button" aria-label={`Remove ${label}`} className={BUTTON_CLASS}
                  onClick={() => onChange(inserts.filter((slot) => slot.id !== insert.id))}>
                  <Trash2 aria-hidden className="h-3 w-3" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <button type="button" aria-label={`Reset ${label}`} className={BUTTON_CLASS} onClick={() => applyPreset()}>Reset</button>
                <button type="button" aria-label={`Copy ${label}`} className={BUTTON_CLASS} onClick={() => {
                  insertClipboard = insert.kind === "cabinet" ? { ...insert, response: null } : { ...insert };
                  setMessage(`${name} settings copied.`);
                }}>Copy</button>
                <button type="button" aria-label={`Paste into ${label}`} className={BUTTON_CLASS} onClick={() => {
                  if (!insertClipboard || insertClipboard.kind !== insert.kind) {
                    setMessage(`Copy ${name} settings before pasting here.`);
                    return;
                  }
                  replace(insert.kind === "cabinet" ? { ...insert, mix: insertClipboard.mix }
                    : { ...insertClipboard, id: insert.id, enabled: insert.enabled });
                  setMessage(`${name} settings pasted.`);
                }}>Paste</button>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

type AutomationOption = { target: MixerBusAutomationTarget; label: string; base: number; unit?: string; min?: number; max?: number };

function BusAutomation({ bus, returns, onChange }: {
  bus: MixerBus; returns: readonly MixerBus[]; onChange: (lanes: MixerBusAutomationLane[]) => void;
}) {
  const [targetKey, setTargetKey] = useState("volume");
  const [occupiedBeat, setOccupiedBeat] = useState(false);
  const [clipboardMessage, setClipboardMessage] = useState("");
  const options: AutomationOption[] = [
    { target: { param: "volume" }, label: "Volume", base: bus.volume },
    { target: { param: "pan" }, label: "Pan", base: bus.pan },
  ];
  for (const [index, insert] of (bus.inserts ?? []).entries()) {
    const { name, parameters } = MIXER_INSERTS[insert.kind];
    for (const param of parameters) options.push({ target: { param: param.id, targetId: insert.id },
      label: `Insert ${index + 1} ${name} ${param.label.toLowerCase()}`, base: getMixerInsertValue(insert, param),
      unit: param.unit, min: param.min, max: param.max });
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
  const unit = active.unit ?? "%";
  const displayScale = unit === "%" ? 100 : 1;
  const min = active.min ?? BUS_AUTOMATION_RANGES[param][0];
  const max = active.max ?? BUS_AUTOMATION_RANGES[param][1];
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
          <option value="smooth">Smooth</option>
        </select>
      </div>
      <p className={LABEL_CLASS}>Quarter-note beats. 1 starts the project.</p>
      {points.length > 0 && <p className={LABEL_CLASS}>Points override the base value.</p>}
      {occupiedBeat && <p role="status" className={`${LABEL_CLASS} text-red-300`}>This beat already has an automation point.</p>}
      {clipboardMessage && <p role="status" className={LABEL_CLASS}>{clipboardMessage}</p>}
      <ol className="space-y-1">
        {points.map((point, index) => {
          const label = `${paramLabel} automation point ${index + 1}`;
          return (
            <li key={`${key}:${point.beat}`} className="flex items-end gap-1">
              <BusNumberField label="Beat" accessibleName={`${label} beat`} value={point.beat + 1} min={1}
                onCommit={(beat) => editPoint(index, { ...point, beat: beat - 1 })} />
              <BusNumberField label={unit ? `Value (${unit})` : "Value"} accessibleName={`${label} value`} value={Math.round(point.value * displayScale * 1_000) / 1_000}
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
      <div className="flex flex-wrap gap-1">
        <button type="button" className={BUTTON_CLASS} disabled={!points.length} onClick={() => {
          automationClipboard = { param, unit, interpolation, breakpoints: points.map((point) => ({ ...point })) };
          setClipboardMessage("Automation copied.");
        }}>Copy lane</button>
        <button type="button" className={BUTTON_CLASS} onClick={() => {
          if (!automationClipboard || automationClipboard.param !== param || automationClipboard.unit !== unit) {
            setClipboardMessage("Copy a lane with the same parameter before pasting.");
            return;
          }
          setLane(automationClipboard.interpolation, automationClipboard.breakpoints.map((point) => ({ ...point })));
          setClipboardMessage("Automation pasted.");
        }}>Paste lane</button>
        <button type="button" className={BUTTON_CLASS} disabled={!points.length} onClick={() => {
          const offset = points.at(-1)!.beat + 1 - points[0].beat;
          setLane(interpolation, [...points, ...points.map((point) => ({ ...point, beat: point.beat + offset }))]);
        }}>Duplicate points</button>
      </div>
    </div>
  );
}

export default function MixerBusSettings({ bus, buses, expanded = false }: {
  bus: MixerBus;
  buses: readonly MixerBus[];
  expanded?: boolean;
}) {
  const returns = buses.filter((destination) => destination.kind === "aux" && isValidAuxSend(buses, bus.id, destination.id));
  const sends = bus.auxSends ?? NO_AUX_SENDS;
  return (
    <div className={`space-y-1 ${expanded ? "" : "max-h-40 overflow-y-auto"}`} data-vaul-no-drag>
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
