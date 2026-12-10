import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  buildDiatonicTriads,
  placeDiatonicTriad,
  type CreativeScale,
} from "../lib/creative/creativeCompass";
import { getStore } from "../store";
import type { NoteClip, Track } from "../types";

interface DiatonicChordPaletteProps {
  root: number;
  scale: CreativeScale;
  track?: Track;
  clip?: NoteClip;
}

export function DiatonicChordPalette({ root, scale, track, clip }: DiatonicChordPaletteProps) {
  const [degree, setDegree] = useState(0);
  const [beatText, setBeatText] = useState("1");
  const [message, setMessage] = useState("");
  const chords = buildDiatonicTriads(root, scale, track?.kind ?? "piano");
  const chord = chords[degree];
  const beat = Number(beatText) - 1;
  const canInsert = Boolean(track && clip && chord && Number.isFinite(beat) && beat >= 0 && beat < clip.length);

  const insertChord = () => {
    if (!canInsert || !track || !clip || !chord) return;
    const store = getStore();
    const current = store.state.project.tracks.find(({ id }) => id === track.id);
    const currentClip = current?.noteClips.find(({ id }) => id === clip.id);
    if (!currentClip || store.state.selectedTrackId !== track.id || store.state.selectedClipId !== clip.id) return;
    const updated = placeDiatonicTriad(currentClip, chord, beat);
    if (!updated) {
      setMessage("This beat already contains the chord.");
      return;
    }
    store.updateNoteClip(track.id, updated, "Insert chord");
    setMessage(`${chord.name} added at beat ${beatText}.`);
  };

  return (
    <section className="space-y-2 rounded-md border border-border bg-background/60 p-3" aria-labelledby="dojo-chords-heading">
      <h3 id="dojo-chords-heading" className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        Diatonic chords
      </h3>
      {!chord ? (
        <p className="text-xs text-muted-foreground">Choose Major, Minor, or Dorian to see its triads.</p>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-1 sm:grid-cols-7 lg:grid-cols-4 xl:grid-cols-7" aria-label="Chord degrees" role="group">
            {chords.map((candidate, index) => (
              <button
                key={index}
                type="button"
                aria-label={`${candidate.roman} ${candidate.name}`}
                aria-pressed={degree === index}
                className={cn(
                  "min-h-8 rounded border px-0.5 font-mono text-[11px] focus-visible:outline focus-visible:outline-2",
                  degree === index ? "border-primary bg-primary/10 text-primary-readable" : "border-border hover:border-foreground/40",
                )}
                onClick={() => {
                  setDegree(index);
                  setMessage("");
                }}
              >
                {candidate.roman}
              </button>
            ))}
          </div>
          <p className="text-xs"><span className="font-medium">{chord.name}</span> · {chord.spelledPitches.join(" · ")}</p>
          {clip && track ? (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-0 flex-col gap-1 text-[10px] text-muted-foreground">
                  Beat in clip
                  <input
                    type="number"
                    min={1}
                    step={0.25}
                    value={beatText}
                    onChange={(event) => {
                      setBeatText(event.target.value);
                      setMessage("");
                    }}
                    className="h-8 w-20 rounded border border-input bg-background px-2 text-xs text-foreground"
                  />
                </label>
                <Button type="button" size="sm" variant="outline" onClick={insertChord} disabled={!canInsert}>
                  Insert chord
                </Button>
              </div>
              <p className="text-[10px] text-muted-foreground">{clip.name ?? `${track.name} clip`} · Up to one beat</p>
              {!canInsert && <p className="text-[10px] text-muted-foreground">Enter a beat within the selected clip.</p>}
              {message && <p role="status" className="text-xs">{message}</p>}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Select a melodic note clip to insert a chord.</p>
          )}
        </>
      )}
    </section>
  );
}
