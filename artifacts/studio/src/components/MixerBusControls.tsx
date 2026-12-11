import { useRef, useState } from "react";

export const NO_AUX_SENDS: Readonly<Record<string, number>> = {};
export const CONTROL_CLASS = "min-h-7 rounded border border-border bg-background px-1.5 font-mono text-[10px] text-foreground";
export const BUTTON_CLASS = "flex min-h-7 items-center justify-center gap-1 rounded border border-border px-2 font-mono text-[10px] transition-colors hover:border-primary/60";
export const ACTIVE_BUTTON_CLASS = "border-primary/60 bg-primary/15 text-primary";
export const LABEL_CLASS = "font-mono text-[9px] text-muted-foreground";
export const SUMMARY_CLASS = `cursor-pointer py-1 ${LABEL_CLASS} hover:text-foreground`;

/** Keep a slider drag local and write one undo entry when it finishes. */
export function MixerRange({
  label, accessibleName, value, min = 0, max = 1, step = 0.01, format, onCommit,
}: {
  label: string;
  accessibleName: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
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
        step={step}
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

export const formatLevel = (value: number) => `${Math.round(value * 100)}%`;
