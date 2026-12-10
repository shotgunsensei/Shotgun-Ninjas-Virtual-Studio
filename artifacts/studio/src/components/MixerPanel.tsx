import { lazy, Suspense } from "react";

const ChannelStripsBar = lazy(() => import("./ChannelStrip").then((module) => ({ default: module.ChannelStripsBar })));

export function MixerPanel() {
  return (
    <Suspense fallback={<p role="status" className="p-2 font-mono text-[10px] text-muted-foreground">Loading mixer…</p>}>
      <ChannelStripsBar />
    </Suspense>
  );
}
