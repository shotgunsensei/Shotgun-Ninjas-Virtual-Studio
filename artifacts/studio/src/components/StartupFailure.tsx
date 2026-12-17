import { Component, useState, type ReactNode } from "react";
import { refreshStartupFiles } from "../lib/refreshStartupFiles";

// This boundary must work before the Studio store and audio bundle are available.
export function StartupFailure() {
  const [status, setStatus] = useState<"idle" | "checking" | "failed">("idle");
  async function retry() {
    setStatus("checking");
    try {
      await refreshStartupFiles();
      location.reload();
    } catch {
      setStatus("failed");
    }
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div className="max-w-sm space-y-4" role="alert">
        <h1 className="font-display text-xl">Studio couldn't start</h1>
        <p>Reconnect and try again. Keep this browser’s site data so Studio can recover your local projects.</p>
        <button className="rounded bg-primary px-4 py-2 text-primary-foreground" disabled={status === "checking"} onClick={retry}>
          {status === "checking" ? "Checking files…" : "Retry Studio"}
        </button>
        {status === "failed" && <p>Some files are unavailable. Check your connection or{" "}
          <a className="underline" href={import.meta.env.BASE_URL + "studio"} target="_blank" rel="noopener">
            open Studio in a new tab
          </a>.
        </p>}
      </div>
    </main>
  );
}

export class StartupBoundary extends Component<{children: ReactNode}> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <StartupFailure /> : this.props.children; }
}
