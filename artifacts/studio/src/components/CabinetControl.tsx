import { useEffect, useRef, useState } from "react";
import { cabinetSummary, readCabinetResponse } from "../lib/audio/cabinetResponse";
import { getStore, makeId } from "../store";
import type { MixerBusInsert } from "../types";
import { ACTIVE_BUTTON_CLASS, BUTTON_CLASS, MixerRange } from "./MixerBusControls";

type Cabinet = Extract<MixerBusInsert, { kind: "cabinet" }>;

export function CabinetControl({ busId, insert, afterAmp, label }: {
  busId: string;
  insert?: Cabinet;
  afterAmp?: string;
  label: string;
}) {
  const file = useRef<HTMLInputElement>(null);
  const token = useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setLoading(false);
    setError("");
    return () => { token.current++; };
  }, [busId, insert?.id, afterAmp]);

  function edit(transform: (inserts: MixerBusInsert[]) => MixerBusInsert[]) {
    const store = getStore();
    const bus = store.state.project.mixerBuses?.find(b => b.id === busId);
    if (!bus) return false;
    return store.updateMixerBus(busId, { inserts: transform(bus.inserts ?? []) });
  }

  async function load(selected: File) {
    const current = ++token.current;
    const project = getStore().state.project;
    const previous = project.mixerBuses?.find(b => b.id === busId);
    setLoading(true);
    setError("");
    try {
      const response = await readCabinetResponse(selected);
      if (current !== token.current) return;
      const next = getStore().state.project;
      const bus = next.mixerBuses?.find(b => b.id === busId);
      if (!previous || !bus || project.id !== next.id || previous.inserts !== bus.inserts) {
        throw Error("The signal chain changed. Choose the response again.");
      }
      const changed = edit(inserts => {
        if (insert) return inserts.map(item => item.id === insert.id && item.kind === "cabinet" ? { ...item, response } : item);
        const index = afterAmp ? inserts.findIndex(item => item.id === afterAmp && item.kind === "amp") + 1 : inserts.length;
        const cabinet: Cabinet = { kind: "cabinet", id: makeId(), response, enabled: true, parameterVersion: 1, mix: 1 };
        return [...inserts.slice(0, index), cabinet, ...inserts.slice(index)];
      });
      if (!changed) throw Error("Could not apply the cabinet. Check the mixer and try again.");
    } catch (reason) {
      if (current === token.current) setError(reason instanceof Error ? reason.message : "Could not load this cabinet.");
    } finally {
      if (current === token.current) setLoading(false);
    }
  }

  const info = insert?.response && cabinetSummary(insert.response);
  const choose = insert?.response ? "Replace IR" : insert ? "Relink cabinet WAV" : "Load cabinet IR";
  return (
    <div className="grid min-w-0 gap-2 rounded border border-border/60 bg-[#0a1018] p-2"
      style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 14rem), 1fr))" }}>
      {insert?.response && info && (
        <div className="min-w-0 text-[11px] text-slate-300">
          <div className="truncate font-mono text-neon" title={insert.response.name}>{insert.response.name}</div>
          <svg viewBox="0 0 120 30" preserveAspectRatio="none" className="h-8 w-full" role="img"
            aria-label={label + " impulse amplitude"}>
            <path d="M0 15H120" stroke="#334155" strokeWidth="0.5" />
            <path d={info.path} stroke="currentColor" strokeWidth=".8" className="text-neon" />
          </svg>
          <div className="tabular-nums">{info.ms.toFixed(2)} ms · {insert.response.sampleRate / 1000} kHz · {insert.response.channels === 1 ? "Mono" : "Stereo"}</div>
        </div>
      )}
      <div className="min-w-0 space-y-1">
        {insert && !insert.response && <p role="status" className="text-xs text-amber-300">Missing cabinet · bypassed</p>}
        {insert?.response && afterAmp && (
          <MixerRange label="Cabinet wet" accessibleName="Cabinet wet mix" value={insert.mix ?? 1}
            min={0} max={1} step={0.01} format={v => Math.round(v * 100) + "%"}
            onCommit={mix => edit(items => items.map(item => item.id === insert.id ? { ...item, mix } : item))} />
        )}
        <input type="file" hidden ref={file} accept=".wav,audio/wav" aria-label={label + " impulse WAV"}
          onChange={event => {
            const selected = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (selected) void load(selected);
          }} />
        <div className="flex flex-wrap gap-1">
          <button type="button" className={BUTTON_CLASS} disabled={loading} onClick={() => file.current?.click()}>
            {loading ? "Reading WAV…" : choose}
          </button>
          {insert && afterAmp && <>
            {insert.response && <button type="button" aria-pressed={!insert.enabled}
              className={BUTTON_CLASS + (insert.enabled ? "" : " " + ACTIVE_BUTTON_CLASS)}
              onClick={() => edit(items => items.map(item => item.id === insert.id ? { ...item, enabled: !item.enabled } : item))}>
              Bypass cabinet
            </button>}
            <button type="button" className={BUTTON_CLASS} aria-label="Remove cabinet"
              onClick={() => edit(items => items.filter(item => item.id !== insert.id))}>Remove</button>
          </>}
        </div>
        <p className="text-[10px] text-slate-400">WAV · ≤100 ms · ≤8,192 frames · ≤96 KiB. Saved with project audio.</p>
        {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}
      </div>
    </div>
  );
}
