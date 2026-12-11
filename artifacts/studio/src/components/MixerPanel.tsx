import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";

const ChannelStripsBar = lazy(() => import("./ChannelStrip").then((module) => ({ default: module.ChannelStripsBar })));

export function MixerPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const strips = (
    <Suspense fallback={<p role="status" className="p-2 font-mono text-[10px] text-muted-foreground">Loading mixer…</p>}>
      <ChannelStripsBar />
    </Suspense>
  );
  if (embedded) return strips;
  return <ResizableMixer>{strips}</ResizableMixer>;
}

function ResizableMixer({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; height: number; y: number } | null>(null);
  const [height, setHeight] = useState<number>();
  const [maxHeight, setMaxHeight] = useState(640);
  useEffect(() => {
    const update = () => setMaxHeight(Math.max(160, Math.min(640, Math.round(window.innerHeight * 0.55))));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const currentHeight = () => viewport.current?.getBoundingClientRect().height ?? 320;
  const resize = (pixels: number) => setHeight(Math.round(Math.max(160, Math.min(maxHeight, pixels))));

  return (
    <>
      <div role="separator" tabIndex={0} aria-label="Mixer height" aria-orientation="horizontal"
        aria-valuemin={160} aria-valuemax={maxHeight} aria-valuenow={height === undefined ? undefined : Math.min(maxHeight, height)}
        className="flex h-3 shrink-0 touch-none cursor-ns-resize justify-center border-t border-border bg-graphite focus-visible:outline focus-visible:outline-primary"
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          drag.current = { id: event.pointerId, height: currentHeight(), y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (start?.id === event.pointerId) resize(start.height + start.y - event.clientY);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          if (event.key === "Home") resize(160);
          else if (event.key === "End") resize(maxHeight);
          else if (event.key === "ArrowUp" || event.key === "ArrowDown") resize(currentHeight() + (event.key === "ArrowUp" ? 24 : -24));
          else return;
          event.preventDefault();
        }}>
        <span aria-hidden className="mt-1 w-10 rounded" style={{ height: 2, backgroundColor: "hsl(var(--muted-foreground) / 0.4)" }} />
      </div>
      <div ref={viewport} className="min-w-0 overflow-y-auto"
        style={{ height, maxHeight: height === undefined ? "min(340px, 42dvh)" : maxHeight }}>
        {children}
      </div>
    </>
  );
}
