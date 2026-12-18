import { useState } from "react";
import {
  buildScore,
  keyName,
  roles,
  scores,
} from "../lib/creative/genreScores";
import { describeSaveError, saveLibraryProject } from "../lib/storage/db";
import { getStore, useStore } from "../store";
import { Button } from "./ui/button";
import type { Project } from "../types";

interface Props {
  close(): void;
  audition(project: Project): void;
  stop(): void;
  previewing: boolean;
  busy: boolean;
}

export function GenreScores({
  close,
  audition,
  stop,
  previewing,
  busy,
}: Props) {
  const [index, select] = useState(0);
  const [sync, setSync] = useState(false);
  const [role, setRole] = useState(-1);
  const [notice, report] = useState("");
  const [saving, setSaving] = useState(false);
  const tempo = useStore((s) => s.project.bpm);
  const score = scores[index];
  const [genre, title, bpm, key, kit, bass, mid, top] = score;
  function change(fn: () => void) {
    stop();
    report("");
    fn();
  }
  function parts() {
    const song = buildScore(score);
    if (role >= 0) song.tracks = [song.tracks[role]];
    return song;
  }
  function add() {
    const store = getStore();
    const { project, isPlaying, isRecording, countingIn } = store.state;
    if (isPlaying || isRecording || countingIn) {
      report("Stop the transport before inserting tracks.");
      return;
    }
    stop();
    const { tracks } = parts();
    if (
      !store.commitTrackEdit(
        [...project.tracks, ...tracks],
        "Add " + title,
        tracks[0].id,
        undefined,
        { bars: Math.max(project.bars, 16) },
      )
    ) {
      report("Could not add tracks.");
      return;
    }
    store.setStatus(
      "Added " + title + " at bar one. Undo removes the new tracks.",
      "info",
    );
    close();
  }
  async function save() {
    setSaving(true);
    try {
      const song = buildScore(score);
      await saveLibraryProject(song);
      report(
        "Saved " +
          song.name +
          " separately. Open it from Load → Your projects.",
      );
    } catch (e) {
      report(describeSaveError(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <details
      className="rounded-md border border-neon/20 bg-neon/5 px-3 py-2"
      onToggle={(event) => {
        if (!event.currentTarget.open && previewing) stop();
      }}
    >
      <summary className="cursor-pointer text-sm font-medium text-neon">
        Genre projects · {scores.length} original scores
      </summary>
      <div className="grid gap-2 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Genre project"
            disabled={saving}
            value={index}
            onChange={(event) =>
              change(() => select(Number(event.target.value)))
            }
            className="w-full min-w-0 rounded bg-background p-2 text-sm sm:w-auto sm:flex-1"
          >
            {scores.map(([style, name], i) => (
              <option key={name} value={i}>
                {style} · {name}
              </option>
            ))}
          </select>
          <span className="font-mono">
            {bpm} BPM · {keyName(key)} · 16 bars
          </span>
        </div>
        <p>
          {genre} · {kit} kit · bass.{bass} · {mid} · {top}
        </p>
        <p className="text-muted-foreground">
          Studio Originals v1 · Original editable MIDI with local instruments.
          Use in your own music.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            Save full project
          </Button>
          <span className="text-muted-foreground">
            Keeps your current song open.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
          <select
            aria-label="Score part"
            value={role}
            className="rounded bg-background p-2"
            onChange={(e) => change(() => setRole(Number(e.target.value)))}
          >
            <option value={-1}>All four tracks</option>
            {roles.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={sync}
              onChange={() => change(() => setSync(!sync))}
            />
            Use {tempo} BPM for preview
          </label>
          <Button
            size="sm"
            variant="outline"
            disabled={busy && !previewing}
            onClick={() => {
              if (previewing) stop();
              else audition({ ...parts(), bpm: sync ? tempo : bpm });
            }}
          >
            {previewing ? "Stop chorus" : "Preview chorus"}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={add}>
            Insert at bar 1 · {tempo} BPM
          </Button>
        </div>
        {notice && (
          <p role="status" className="text-amber-100">
            {notice}
          </p>
        )}
      </div>
    </details>
  );
}
