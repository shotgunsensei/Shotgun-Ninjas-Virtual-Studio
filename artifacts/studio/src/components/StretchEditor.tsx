import { useEffect, useRef, useState } from "react";
import { getStore, useStore, makeTrack, makeId } from "../store";
import { stretchRegion } from "../lib/audio/stretchJob";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import type { AudioClip } from "../types";

type Result = Awaited<ReturnType<typeof stretchRegion>> & {
  source: AudioClip;
  bpm: number;
};
export default function StretchEditor({
  trackId,
  clipId,
  close,
}: {
  trackId: string;
  clipId: string;
  close: () => void;
}) {
  const track = useStore((s) => s.project.tracks.find((t) => t.id === trackId));
  const bpm = useStore((s) => s.project.bpm);
  const locked = useStore((s) => s.isPlaying || s.isRecording || s.countingIn);
  const clip = track?.audioClips.find((c) => c.id === clipId);
  const beats = ((clip?.durationSec ?? 0) * bpm) / 60;
  const [target, setTarget] = useState(() =>
    String(Math.max(0.25, Math.round(beats * 4) / 4)),
  );
  const [result, setResult] = useState<Result>();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const wet =
    result?.source === clip && result?.bpm === bpm ? result : undefined;
  const seconds = (Number(target) * 60) / bpm;
  const ratio = Number(target) / beats;
  const valid =
    ratio >= 0.5 - 1e-8 && ratio <= 2 + 1e-8 && Math.abs(ratio - 1) > 1e-6;
  useEffect(() => {
    if (!wet || locked) return;
    const src = URL.createObjectURL(wet.blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [wet, locked]);
  useEffect(() => {
    if (locked) active.current?.abort();
    return () => active.current?.abort();
  }, [clip, bpm, locked]);
  async function render() {
    if (active.current || !clip || locked || !valid) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setResult(undefined);
    setError("");
    try {
      const rendered = await stretchRegion(clip, seconds, controller.signal);
      if (!controller.signal.aborted)
        setResult({ ...rendered, source: clip, bpm });
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "Unable to render take.");
    } finally {
      active.current = null;
      setBusy(false);
    }
  }
  function add() {
    const store = getStore();
    const { project, isPlaying, isRecording, countingIn } = store.state;
    if (!wet || !clip || !track || isPlaying || isRecording || countingIn)
      return;
    const i = project.tracks.indexOf(track);
    if (i < 0 || project.bpm !== bpm || !track.audioClips.includes(clip)) {
      setError("The source has changed. Render again.");
      return;
    }
    const label = Number(target).toFixed(2) + " beats";
    const take = makeTrack(
      "vocals",
      track.name.slice(0, 54) + " · " + label,
      "clean",
    );
    take.muted = true;
    take.armed = false;
    take.fx = { reverb: 0, delay: 0, filter: 1 };
    const id = makeId();
    take.audioClips = [
      {
        id,
        name: (clip.name || track.name).slice(0, 54) + " · " + label,
        start: clip.start,
        durationSec: wet.durationSec,
        sourceDurationSec: wet.durationSec,
        blob: wet.blob,
        blobKey: [project.id, take.id, id].join(":"),
      },
    ];
    const tracks = project.tracks.slice();
    tracks.splice(i + 1, 0, take);
    const bars = Math.ceil((clip.start + Number(target) - 1e-8) / 4);
    if (
      store.commitTrackEdit(
        tracks,
        "Add stretched take",
        trackId,
        undefined,
        bars > project.bars ? { bars } : undefined,
      )
    ) {
      store.setStatus(
        "Stretched take added muted. Unmute it and mute the source to compare.",
        "info",
      );
      close();
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogTitle>Time stretch</DialogTitle>
        <DialogDescription>
          Fit the dry audio region to the grid while keeping pitch. Gain, fades
          and effects stay on the original track. Listen for changes to attacks
          and tails.
        </DialogDescription>
        {locked ? (
          <p role="alert">Stop playback and recording first.</p>
        ) : !clip?.blob ? (
          <p role="alert">Relink the missing recording first.</p>
        ) : typeof Worker === "undefined" ||
          typeof OfflineAudioContext === "undefined" ? (
          <p role="alert">This browser needs offline audio and workers.</p>
        ) : (
          <>
            <p className="break-words text-sm">
              {clip.name || track?.name} · {beats.toFixed(3)} beats at {bpm} BPM
              {clip.reversed ? " · reversed" : ""}
            </p>
            <label className="flex items-center justify-between gap-2 text-sm">
              Target beats
              <input
                type="number"
                min={beats / 2}
                max={beats * 2}
                step="any"
                value={target}
                disabled={busy}
                className="w-28 rounded border bg-background p-2 font-mono"
                onChange={(e) => {
                  setTarget(e.target.value);
                  setError("");
                  setResult(undefined);
                }}
              />
            </label>
            <p className="text-sm text-neon font-mono">
              {valid
                ? seconds.toFixed(3) + " s · " + (100 * ratio).toFixed(2) + "%"
                : "Choose a different length from 50% to 200%."}
            </p>
            {error && <p role="alert">{error}</p>}
            {busy ? (
              <Button variant="outline" onClick={() => active.current?.abort()}>
                Cancel stretch
              </Button>
            ) : wet ? (
              <>
                <audio
                  key={url}
                  aria-label="Stretched preview"
                  className="w-full"
                  src={url || undefined}
                  controls
                />
                <Button onClick={add}>Add muted take</Button>
              </>
            ) : (
              <Button disabled={!valid} onClick={render}>
                Render preview
              </Button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
