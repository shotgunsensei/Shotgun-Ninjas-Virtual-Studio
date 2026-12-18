import { useState } from "react";
import { sessions } from "../lib/creative/referenceSessions";

export function ReferenceSessions({
  run,
  stop,
  active,
  busy,
  status,
}: {
  run(index: number, action: "preview" | "save" | "download"): void;
  stop(): void;
  active: boolean;
  busy: boolean;
  status: string;
}) {
  const [index, select] = useState(0);
  const session = sessions[index];
  return (
    <details
      className="rounded-md border border-sky-300/25 bg-sky-950/25 px-3 py-2"
      onToggle={(event) => {
        if (!event.currentTarget.open && active) stop();
      }}
    >
      <summary className="cursor-pointer text-sm font-semibold text-sky-200">
        Reference sessions · {sessions.length} production workflows
      </summary>
      <div className="grid gap-2 py-2 text-xs">
        <label className="flex flex-col gap-1">
          Reference session
          <select
            aria-label="Reference session"
            value={index}
            className="min-w-0 w-full rounded border bg-background p-2 text-sm"
            disabled={busy && !active}
            onChange={(e) => {
              stop();
              select(Number(e.target.value));
            }}
          >
            {sessions.map((s, i) => (
              <option key={s.file} value={i}>
                {s.style} · {s.title.slice(3)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-sky-200">
          <span>{session.bpm} BPM</span>
          <span>16 bars</span>
          <span>{session.tracks} tracks</span>
          <span>
            {session.buses} {session.buses === 1 ? "group" : "groups"}
          </span>
          <span>{session.bytes.toLocaleString()} bytes</span>
        </div>
        <p>{session.guide}</p>
        <p className="text-muted-foreground">
          Based on {session.score} · Studio Originals v1. Editable MIDI and
          mixer settings
          {session.guideClips
            ? " with synthetic cues. No recorded speech or singing"
            : ""}
          . Use in your own music.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded border border-sky-300/50 px-3 py-2 text-sky-200 hover:bg-sky-400/10 disabled:opacity-60"
            disabled={busy && !active}
            onClick={() => (active ? stop() : run(index, "preview"))}
          >
            {active ? "Stop session preview" : "Preview mix"}
          </button>
          <button
            type="button"
            className="rounded bg-sky-300 px-3 py-2 font-semibold text-slate-950 hover:bg-sky-200 disabled:opacity-60"
            disabled={busy}
            onClick={() => run(index, "save")}
          >
            Save session copy
          </button>
          <button
            type="button"
            className="rounded border px-3 py-2 hover:bg-white/10 disabled:opacity-60"
            disabled={busy}
            onClick={() => run(index, "download")}
          >
            Download session
          </button>
        </div>
        <p role="status" className="text-muted-foreground">
          {status ||
            "Keeps your current song open. Open saved copies from Load."}
        </p>
      </div>
    </details>
  );
}
