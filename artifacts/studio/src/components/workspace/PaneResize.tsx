import { useRef, type PointerEvent } from "react";
import { limitPane, paneLimits, type WorkspacePane } from "../../lib/workspaceLayout";

export function PaneResize({
  pane, size, side, label, onResize,
}: {
  pane: WorkspacePane;
  side: "left" | "right" | "bottom";
  size: number;
  label?: string;
  onResize: (size: number) => void;
}) {
  const drag = useRef<{ start: number; initial: number; size: number; panel: HTMLElement } | null>(null);
  const horizontal = side === "bottom";
  const sign = side === "left" ? 1 : -1;
  const [min, max] = paneLimits[pane];
  const axis = (event: PointerEvent) => horizontal ? event.clientY : event.clientX;
  const cssProperty = horizontal ? "height" : "width";
  const follow = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const next = drag.current;
    next.size = limitPane(pane, next.initial + (axis(event) - next.start) * sign);
    next.panel.style.setProperty(cssProperty, `${next.size}px`);
  };
  const finish = (commit: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    current.panel.style.setProperty(cssProperty, `${commit ? current.size : size}px`);
    if (commit) onResize(current.size);
  };
  return (
    <div
      className="workbench-split"
      data-side={side}
      role="separator"
      tabIndex={0}
      aria-label={label ?? `Resize ${pane}`}
      aria-controls={`workspace-${pane}`}
      aria-orientation={horizontal ? "horizontal" : "vertical"}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={size}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const panel = event.currentTarget.parentElement;
        if (!panel) return;
        const bounds = panel.getBoundingClientRect();
        const initial = horizontal ? bounds.height : bounds.width;
        drag.current = { start: axis(event), initial, size: initial, panel };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={follow}
      onPointerUp={(event) => {
        follow(event);
        finish(true);
      }}
      onPointerCancel={() => finish(false)}
      onLostPointerCapture={() => finish(false)}
      onKeyDown={(event) => {
        const decrease = horizontal ? "ArrowUp" : "ArrowLeft";
        const increase = horizontal ? "ArrowDown" : "ArrowRight";
        const step = event.shiftKey ? 32 : 8;
        if (![decrease, increase, "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === "Home" ? min : event.key === "End" ? max
          : size + (event.key === increase ? step : -step) * sign;
        onResize(limitPane(pane, next));
      }}
    />
  );
}
