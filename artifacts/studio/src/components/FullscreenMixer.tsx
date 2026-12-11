import { Minimize2 } from "lucide-react";
import { ChannelStripsBar } from "./ChannelStrip";
import "./FullscreenMixer.css";

export function FullscreenMixer({ onClose }: { onClose: () => void }) {
  return (
    <section className="full-mixer flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" aria-label="Mix Chamber">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h2 className="font-mono text-sm font-semibold uppercase tracking-wider">Mix Chamber</h2>
        <button type="button" autoFocus onClick={onClose}
          className="flex items-center gap-1.5 rounded border border-border px-2 py-1 font-mono text-xs hover:border-primary"
          aria-label="Exit full-screen mixer">
          <Minimize2 aria-hidden className="h-4 w-4" />
          <span>Return to arrangement</span>
        </button>
      </header>
      <ChannelStripsBar expanded />
    </section>
  );
}
