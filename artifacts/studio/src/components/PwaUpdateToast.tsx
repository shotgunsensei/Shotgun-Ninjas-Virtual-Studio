import { RefreshCw } from "lucide-react";
import { applyUpdate, usePwa } from "../lib/pwa";

/** Each Studio tab updates only when its user accepts the prompt. */
export function PwaUpdateToast({ prepareReload }: { prepareReload: () => Promise<void> }) {
  const { updateAvailable, updateBusy, updateError } = usePwa();
  if (!updateAvailable) return null;
  return (
    <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[60] pointer-events-none">
      <div className="pointer-events-auto w-max max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-md border border-primary/60 bg-graphite/95 shadow-lg shadow-black/40">
        <div className="flex items-center gap-3">
          <RefreshCw className="w-4 h-4 shrink-0 text-primary" aria-hidden />
          <span className="font-mono text-[11px] uppercase tracking-wider text-foreground">
            App update available
          </span>
          <button
            type="button"
            disabled={updateBusy}
            onClick={() => void applyUpdate(prepareReload)}
            className="font-mono text-[11px] uppercase tracking-wider px-2.5 py-1 rounded border border-primary/70 text-primary hover:bg-primary hover:text-primary-foreground transition-colors disabled:opacity-50"
          >
            {updateBusy ? "Updating…" : "Save and reload"}
          </button>
        </div>
        {updateError && <p role="alert" className="mt-2 text-xs text-foreground">{updateError}</p>}
      </div>
    </div>
  );
}
