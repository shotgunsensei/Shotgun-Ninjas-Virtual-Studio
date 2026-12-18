import { lazy, Suspense, useEffect, useState } from "react";
import type { AudioClip } from "../types";
import { getStore, useStore } from "../store";
import { clipEnvelope, amplitude } from "../lib/audio/clipEnvelope";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Button } from "./ui/button";

const StretchEditor = lazy(() => import("./StretchEditor"));

interface Target {
  stretch?: boolean;
  trackId: string;
  clipId: string;
}

export function EnvelopeEditor() {
  const [target, setTarget] = useState<Target>();
  const revision = useStore((s) => s.projectLoadRevision);
  useEffect(() => {
    setTarget(undefined);
    const open = (event: Event) =>
      setTarget((event as CustomEvent<Target>).detail);
    window.addEventListener("studio:clip-envelope", open);
    return () => window.removeEventListener("studio:clip-envelope", open);
  }, [revision]);
  if (target?.stretch)
    return (
      <Suspense fallback={<p role="status">Opening stretch editor…</p>}>
        <StretchEditor {...target} close={() => setTarget(undefined)} />
      </Suspense>
    );
  return target ? (
    <Editor {...target} close={() => setTarget(undefined)} />
  ) : null;
}

function Editor({ trackId, clipId, close }: Target & { close(): void }) {
  const track = useStore((s) => s.project.tracks.find((t) => t.id === trackId));
  const clip = track?.audioClips.find((c) => c.id === clipId);
  const bpm = useStore((s) => s.project.bpm);
  const locked = useStore((s) => s.isPlaying || s.isRecording || s.countingIn);
  const original = clip && clipEnvelope(clip);
  const [db, setDb] = useState(String(original?.gainDb ?? 0));
  const [fadeIn, setIn] = useState(
    String(Math.round(1000 * (original?.inSec ?? 0))),
  );
  const [fadeOut, setOut] = useState(
    String(Math.round(1000 * (original?.outSec ?? 0))),
  );
  const [pair, setPair] = useState(false);
  if (!clip || !track || !original) return null;
  const next = track.audioClips
    .filter((c) => c.start > clip.start)
    .sort((a, b) => a.start - b.start)[0];
  const overlap = next
    ? clip.durationSec - ((next.start - clip.start) * 60) / bpm
    : 0;
  const neighbor = next && clipEnvelope(next);
  const canPair =
    next &&
    neighbor &&
    overlap > 0.0005 &&
    overlap <= next.durationSec - neighbor.outSec;
  const altered =
    Number(fadeIn) !== Math.round(original.inSec * 1000) ||
    Number(fadeOut) !== Math.round(original.outSec * 1000) ||
    pair;
  const envelope = altered
    ? {
        spanSec: clip.durationSec,
        skipSec: 0,
        gainDb: Number(db),
        inSec: Number(fadeIn) / 1000,
        outSec: pair ? overlap : Number(fadeOut) / 1000,
      }
    : { ...original, gainDb: Number(db) };
  const valid =
    [db, fadeIn, fadeOut].every(
      (v) => v !== "" && Number.isFinite(Number(v)),
    ) &&
    envelope.gainDb >= -60 &&
    envelope.gainDb <= 18 &&
    envelope.inSec >= 0 &&
    envelope.outSec >= 0 &&
    envelope.inSec + envelope.outSec <= envelope.spanSec &&
    (!pair || canPair);
  const display = clipEnvelope({ ...clip, envelope });
  const points = Array.from(
    { length: 101 },
    (_, i) =>
      i * 3 +
      "," +
      (62 -
        (60 * amplitude(display, (clip.durationSec * i) / 100)) /
          Math.max(1, 10 ** (display.gainDb / 20))),
  ).join(" ");
  function apply(reset = false) {
    const store = getStore();
    if (
      store.state.isPlaying ||
      store.state.isRecording ||
      store.state.countingIn ||
      !track ||
      !clip
    )
      return;
    const audioClips = track.audioClips.map((c): AudioClip => {
      if (c.id === clipId)
        return { ...c, envelope: reset ? undefined : envelope };
      if (!reset && pair && canPair && next && neighbor && c.id === next.id)
        return {
          ...c,
          envelope: {
            ...neighbor,
            spanSec: c.durationSec,
            skipSec: 0,
            inSec: overlap,
          },
        };
      return c;
    });
    if (
      store.editTrack(
        trackId,
        { audioClips },
        reset
          ? "Reset clip gain and fades"
          : pair
            ? "Crossfade clips"
            : "Edit clip gain and fades",
      )
    )
      close();
  }
  return (
    <Dialog
      open
      onOpenChange={(show) => {
        if (!show) close();
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogTitle>Clip gain and fades</DialogTitle>
        <DialogDescription>
          {clip.name ?? track.name} · {clip.durationSec.toFixed(3)} s · Source
          recording preserved
        </DialogDescription>
        <svg
          viewBox="0 0 300 66"
          className="w-full rounded bg-background text-neon"
          aria-label="Clip gain envelope"
          role="img"
        >
          <path d="M0 62H300M0 32H300" stroke="currentColor" opacity=".25" />
          <polyline
            points={points}
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
          />
        </svg>
        {(
          [
            ["Gain (dB)", db, setDb],
            ["Fade in (ms)", fadeIn, setIn],
            ["Fade out (ms)", fadeOut, setOut],
          ] as const
        ).map(([label, value, set], i) => (
          <label
            key={label}
            className="flex items-center justify-between gap-2 text-sm"
          >
            {label}
            <input
              type="number"
              className="w-28 rounded border bg-background p-2 font-mono"
              value={i === 2 && pair ? (overlap * 1000).toFixed(2) : value}
              min={i === 0 ? -60 : 0}
              max={i === 0 ? 18 : clip.durationSec * 1000}
              step={i === 0 ? 0.1 : 1}
              disabled={i === 2 && pair}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        ))}
        {canPair && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={pair}
              onChange={(e) => setPair(e.target.checked)}
            />
            Crossfade next clip · {(overlap * 1000).toFixed(1)} ms
          </label>
        )}
        {locked ? (
          <p role="alert">Stop transport before applying changes.</p>
        ) : !valid ? (
          <p role="alert">
            Use −60 to +18 dB and fit both fades inside this clip.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={locked}
            onClick={() => apply(true)}
          >
            Reset this clip
          </Button>
          <Button disabled={locked || !valid} onClick={() => apply()}>
            Apply
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
