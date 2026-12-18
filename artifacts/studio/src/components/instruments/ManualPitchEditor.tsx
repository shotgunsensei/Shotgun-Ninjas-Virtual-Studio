import { useEffect, useRef, useState } from "react";
import { NOTE_NAMES } from "../../lib/performance/scaleUtils";
import { MIN_PITCH_FRAMES, type PitchTarget, type PitchTrace } from "../../lib/audio/manualPitch";

const field = "mt-1 block min-w-0 w-full max-sm:min-h-11 rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground";
const name = (midi: number) => NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

type Props = {
  trace: PitchTrace;
  sampleRate: number;
  disabled: boolean;
  targets: PitchTarget[];
  onChange: (targets: PitchTarget[]) => void;
};

export default function ManualPitchEditor({ trace, sampleRate, disabled, targets, onChange }: Props) {
  const [selection, select] = useState(0);
  const [notice, setNotice] = useState("");
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Inserting the chart above the Analyze button can otherwise leave it
    // outside the scrollport on a phone.
    editor.current?.scrollIntoView({ block: window.innerHeight < 620 ? "start" : "center" });
  }, []);
  const drag = useRef<{ id: number; y: number; step: number; pitch: number; note: number; original: number | null } | undefined>(undefined);
  const { notes, midi, hop } = trace;
  const index = Math.min(selection, notes.length - 1);
  const selected = notes[index];
  if (!selected) return <p className="col-span-full text-xs text-muted-foreground">
    No sustained notes found. Try a dry voice with notes lasting at least 60 ms.
  </p>;
  const edits = new Map(targets.map(t => [t.note, t]));
  const edit = edits.get(index);
  const span = edit ?? selected;
  const base = Math.round(selected.midi);
  const cents = Math.round((selected.midi - base) * 100);
  const seconds = (frame: number) => (Math.min(trace.length, frame * hop) / sampleRate).toFixed(2);

  // Focus on the chosen note and 1.5 s of its neighbors, even on a long take.
  const lo = Math.max(0, selected.first - 150);
  const hi = Math.min(midi.length, selected.end + 150);
  const visible = midi.slice(lo, hi);
  const pitches = visible.filter((pitch): pitch is number => pitch !== null);
  for (const t of targets) if (t.end > lo && t.first < hi) pitches.push(t.target);
  const bottom = Math.min(base - 4, Math.floor(Math.min(...pitches)) - 1);
  const top = Math.max(base + 4, Math.ceil(Math.max(...pitches)) + 1);
  const x = (frame: number) => Math.round(640 * (frame - lo) / (hi - lo));
  const y = (pitch: number) => Math.round(1400 * (top - pitch) / (top - bottom)) / 10;
  const path = visible.map((pitch, i) => pitch === null ? "" :
    (i === 0 || visible[i - 1] === null ? "M" : "L") + x(lo + i) + " " + y(pitch)).join(" ");

  function choose(note: number) {
    select(clamp(note, 0, notes.length - 1));
    setNotice("");
  }

  function setPitch(note: number, pitch: number | null) {
    const { first, end, midi } = notes[note];
    const rest = targets.filter(t => t.note !== note);
    const center = Math.round(midi);
    const target = pitch === null ? null : clamp(pitch, center - 12, center + 12);
    if (target === (edits.get(note)?.target ?? null)) return;
    if (target !== null) rest.push({ ...(edits.get(note) ?? { note, first, end }), target });
    setNotice("");
    onChange(rest);
  }

  return <div ref={editor} className="col-span-full min-w-0 space-y-2 text-xs" data-testid="manual-pitch-editor">
    <div className="flex justify-between gap-1 font-mono text-[11px]" aria-live="polite">
      <span className="text-sky-300">{name(base)} {cents >= 0 ? "+" : ""}{cents}¢</span>
      <span className="text-rose-300">{edit ? "→ " + name(edit.target) : "Original"}</span>
      <span>{targets.length} of {notes.length} edited</span>
    </div>
    <div role="group" aria-label="Pitch trace" aria-describedby="pitch-controls" aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0} className="relative rounded-md bg-[#0b111b] focus-visible:outline focus-visible:outline-sky-300"
      onKeyDown={e => {
        if (disabled || e.altKey || e.ctrlKey || e.metaKey) return;
        switch (e.key) {
          case "ArrowRight": choose(index + 1); break;
          case "ArrowLeft": choose(index - 1); break;
          case "ArrowUp": setPitch(index, (edit?.target ?? base) + 1); break;
          case "ArrowDown": setPitch(index, (edit?.target ?? base) - 1); break;
          case "Delete": case "Backspace": setPitch(index, null); break;
          default: return;
        }
        e.preventDefault();
        e.stopPropagation();
      }}>
      <svg viewBox="0 0 640 140" preserveAspectRatio="none" aria-hidden="true"
        className="block h-32 [@media(max-height:620px)]:h-16 w-full cursor-ns-resize touch-none select-none"
        onPointerDown={e => {
          if (disabled || e.button !== 0 || !e.isPrimary) return;
          const box = e.currentTarget.getBoundingClientRect();
          const frame = lo + (e.clientX - box.left) / box.width * (hi - lo);
          const note = notes.findIndex(n => frame >= n.first && frame < n.end);
          if (note < 0) return;
          e.currentTarget.parentElement?.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, note, y: e.clientY, step: Math.max(7, box.height / (top - bottom)),
            original: edits.get(note)?.target ?? null,
            pitch: edits.get(note)?.target ?? Math.round(notes[note].midi) };
          choose(note);
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!disabled && d?.id === e.pointerId) {
            const steps = Math.round((d.y - e.clientY) / d.step);
            setPitch(d.note, steps ? d.pitch + steps : d.original);
          }
        }}
        onLostPointerCapture={() => { drag.current = undefined; }}>
        {Array.from({ length: top - bottom - 1 }, (_, i) => bottom + 1 + i).map(pitch =>
          <line key={pitch} x1="0" x2="640" y1={y(pitch)} y2={y(pitch)} stroke={pitch % 12 === 0 ? "#415368" : "#202d3c"} />)}
        {notes.map((note, i) => note.first < hi && note.end > lo &&
          <rect key={i} x={x(note.first)} width={x(note.end) - x(note.first)} y="1" height="138" rx="5"
            fill={i === index ? "#143c56" : "#17283e"} opacity={i === index ? .88 : .52} />)}
        <path d={path} stroke="#59d9ff" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
        {targets.map(t => t.first < hi && t.end > lo &&
          <line key={t.note} x1={x(t.first)} x2={x(t.end)} y1={y(t.target)} y2={y(t.target)}
            stroke="#ff647a" strokeWidth="4" vectorEffect="non-scaling-stroke" />)}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between px-1 font-mono text-[10px] text-slate-300">
        <span>{name(top)}</span><span>{name(bottom)}</span>
      </div>
    </div>
    <div className="flex justify-between gap-1 font-mono text-[10px] text-muted-foreground">
      <span>{seconds(lo)}s</span><span className="text-sky-300">Measured</span>
      <span className="text-rose-300">Target</span><span>{seconds(hi)}s</span>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <label className="min-w-0">Measured note
        <select className={field} aria-label="Measured note" value={index} onChange={e => choose(Number(e.target.value))}>
          {notes.map((n, i) => <option key={i} value={i}>{seconds(n.first)}s · {name(Math.round(n.midi))}{edits.has(i) ? " *" : ""}</option>)}
        </select>
      </label>
      <label className="min-w-0">Target note
        <select className={field} aria-label="Target note" value={edit?.target ?? ""}
          onChange={e => setPitch(index, e.target.value ? Number(e.target.value) : null)}>
          <option value="">Original</option>
          {Array.from({ length: 25 }, (_, i) => base + 12 - i).map(value =>
            <option key={value} value={value}>{name(value)}</option>)}
        </select>
      </label>
      {(["first", "end"] as const).map(side => {
        const label = side === "first" ? "Edit start (s)" : "Edit end (s)";
        const min = side === "first" ? selected.first : span.first + MIN_PITCH_FRAMES;
        const max = side === "end" ? selected.end : span.end - MIN_PITCH_FRAMES;
        return <label key={side} className="min-w-0">{label}
          <input key={index + "-" + span[side]} aria-label={label} disabled={!edit} className={field + " disabled:opacity-60"} type="number" step=".01"
            min={seconds(min)} max={seconds(max)} defaultValue={seconds(span[side])}
            onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
            onBlur={e => {
              if (!edit) return;
              const frame = Math.round(e.currentTarget.valueAsNumber * sampleRate / hop);
              if (!Number.isFinite(frame) || frame < min || frame > max) {
                setNotice("Use " + seconds(min) + " to " + seconds(max) + " seconds.");
                e.currentTarget.value = seconds(edit[side]);
                return;
              }
              setNotice("");
              e.currentTarget.value = seconds(frame);
              if (frame !== edit[side]) onChange(targets.map(t => t === edit ? { ...edit, [side]: frame } : t));
            }} />
        </label>;
      })}
    </div>
    {notice && <p role="alert" className="text-rose-300">{notice}</p>}
    <p id="pitch-controls" className="text-muted-foreground">
      Drag a note up or down. Left and right select notes. Up and down shift by semitones. Delete resets.
      Times follow the full source. Draft edits last until you close this panel or switch takes.
    </p>
  </div>;
}
