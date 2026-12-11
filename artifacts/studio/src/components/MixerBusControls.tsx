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
  appearance, live = false, onShiftOverride,
}: {
  label: string;
  accessibleName: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  format: (value: number) => string;
  onCommit: (value: number) => void;
  appearance?: "fader" | "dial";
  live?: boolean;
  onShiftOverride?: (hold: boolean) => void;
}) {
  const pointer = useRef<number | null>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const displayed = draft ?? value;
  function finish(next?: number) {
    pointer.current = null;
    setDraft(null);
    onShiftOverride?.(false);
    if (next !== undefined && Number.isFinite(next) && next !== value) onCommit(next);
  }

  const fader = appearance === "fader";
  const range = (
    <input
      type="range"
      aria-label={accessibleName}
      aria-orientation={fader ? "vertical" : undefined}
      aria-valuetext={format(displayed)}
      min={min}
      max={max}
      step={step}
      value={displayed}
      data-vaul-no-drag
      className={fader ? "mixer-fader touch-none" : "min-w-0 flex-1 touch-none accent-primary"}
      onPointerDown={(event) => {
        if (event.isPrimary && event.button === 0) {
          pointer.current = event.pointerId;
          if (event.shiftKey) onShiftOverride?.(true);
        }
      }}
      onChange={(event) => {
        const next = event.currentTarget.valueAsNumber;
        if (live) onCommit(next);
        else if (pointer.current === null) finish(next);
        else setDraft(next);
      }}
      onPointerUp={(event) => {
        if (pointer.current === event.pointerId) finish(live ? undefined : event.currentTarget.valueAsNumber);
      }}
      onPointerCancel={(event) => { if (pointer.current === event.pointerId) finish(); }}
      onLostPointerCapture={(event) => { if (pointer.current === event.pointerId) finish(); }}
      onBlur={(event) => { if (pointer.current !== null) finish(live ? undefined : event.currentTarget.valueAsNumber); }}
    />
  );
  if (fader) {
    return (
      <label className="flex flex-col items-center gap-1 rounded border border-border/60 bg-background py-2">
        <span className={LABEL_CLASS}>{label}</span>
        <span className="flex items-stretch gap-1">
          <span aria-hidden className="flex flex-col justify-between text-right font-mono text-[9px] text-muted-foreground">
            <span>100</span><span>50</span><span>0</span>
          </span>
          {range}
        </span>
        <span aria-hidden className="font-mono text-xs tabular-nums">{format(displayed)}</span>
      </label>
    );
  }

  return (
    <label className={`flex items-center gap-1.5 ${appearance === "dial" ? "flex-col" : "h-6"}`}>
      <span className="min-w-0 max-w-[60px] shrink-0 truncate text-[9px] font-mono text-muted-foreground" title={label}>
        {label}
      </span>
      {appearance === "dial" ? (
        <span className="full-mixer-dial">
          <span aria-hidden style={{ transform: `rotate(${(displayed - min) / (max - min) * 270 - 135}deg)` }} />
          {range}
        </span>
      ) : range}
      <span aria-hidden className={`w-8 shrink-0 font-mono text-[9px] text-muted-foreground ${appearance === "dial" ? "text-center" : "text-right"}`}>
        {format(displayed)}
      </span>
    </label>
  );
}

export const formatLevel = (value: number) => `${Math.round(value * 100)}%`;

export function formatPan(pan: number) {
  const amount = Math.round(pan * 100);
  return amount === 0 ? "C" : `${Math.abs(amount)}${amount < 0 ? "L" : "R"}`;
}
