import { useState } from "react";
import type { Project } from "../types";
import type { Command } from "../lib/producer/commands";
import type { Measurement } from "../lib/producer/render";
import { fixFor, segment, transcribe, uniqueFixes } from "../lib/producer/suggestions";

const number = (n: number | null, unit = "") => (n == null ? "—" : Number(n.toFixed(1)) + unit);
export function ProducerAnalysis({
  report,
  project,
  start,
  trackId,
  review,
  invalidate,
}: {
  report: Measurement;
  project: Project;
  start: number;
  trackId: string;
  invalidate: () => void;
  review: (title: string, description: string, changes: Command[]) => void;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const fixes = report.findings.map((m) => fixFor(m, project));
  const m = report.master;
  const track = project.tracks.find((t) => t.id === trackId);
  const focus = report.tracks.find((t) => t.id === trackId);
  const signal = focus?.signal ?? m;
  const split = focus && track ? segment(track, signal, project.bpm, start) : undefined;
  const listenTo = focus?.name ?? "Master";
  const selectedFixes = uniqueFixes(selected.map((i) => fixes[i]!).filter(Boolean));
  return (
    <>
      <div className="np-metrics" data-testid="producer-measurement">
        {[
          ["True peak", number(m.truePeakDb, " dBTP")],
          ["Loudness", number(m.lufs, " LUFS")],
          ["RMS", number(m.rmsDb, " dBFS")],
          ["Bass share", number(m.lowShare * 100, "%")],
          ["Right − left", number(m.balanceDb, " dB")],
          ["Correlation", m.correlation?.toFixed(2) ?? "—"],
        ].map(([key, value]) => (
          <div key={key}>
            <small>{key}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <p>
        Master and {report.tracks.length} isolated channels through the offline mix path ·{" "}
        {number(m.duration, " s")} from bar {start / 4 + 1}. Short passages can give ambiguous results.
      </p>
      {report.warnings.length > 0 && (
        <details>
          <summary>Render limitations</summary>
          {report.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </details>
      )}
      <details>
        <summary>Channel readings and checks</summary>
        <p>
          Checks include peaks, bass buildup, masking, dynamics, stereo balance, phase, sibilance, levels, reverb
          tails and mastering headroom.
        </p>
        {report.tracks.map((t) => (
          <p key={t.id}>
            <strong>{t.name}</strong> · peak {number(t.signal.peakDb, " dBFS")} · RMS{" "}
            {number(t.signal.rmsDb, " dBFS")}
          </p>
        ))}
      </details>
      <h3>Mix recommendations</h3>
      {!report.findings.length && (
        <p>
          {m.peakDb == null
            ? "This excerpt is silent. Try another bar."
            : "No screening threshold was crossed in this excerpt."}
        </p>
      )}
      {report.findings.map((f, i) => (
        <article key={i} className="np-block">
          <label>
            {fixes[i] && (
              <input
                type="checkbox"
                checked={selected.includes(i)}
                onChange={(e) => {
                  invalidate();
                  setSelected(e.target.checked ? [...selected, i] : selected.filter((n) => n !== i));
                }}
              />
            )}{" "}
            {f.title}
          </label>
          <p>
            {f.evidence} {f.advice}
          </p>
          {fixes[i] ? (
            <button type="button" onClick={() => review(f.title, f.evidence, [fixes[i]!])}>
              Review this change
            </button>
          ) : (
            <small>Listening check only</small>
          )}
        </article>
      ))}
      {fixes.some(Boolean) && (
        <button
          type="button"
          className="np-primary"
          disabled={!selectedFixes.length}
          onClick={() =>
            review(
              "Selected mix changes",
              "Each control is adjusted once, even when several checks flag it.",
              selectedFixes,
            )
          }
        >
          Review selected ({selectedFixes.length})
        </button>
      )}
      <h3>Audio to MIDI · {listenTo}</h3>
      <p>
        {focus ? "Isolated channel." : "The chosen track is inactive. Showing the master."} Use a single voice or
        isolated drums for the clearest results. Dashes mean insufficient evidence.
      </p>
      <div className="np-metrics">
        {[
          ["Likely tempo", number(signal.tempo, " BPM")],
          ["Pitch", number(signal.pitchHz, " Hz")],
          ["Key", signal.key ?? "—"],
          ["Chord", signal.chord ?? "—"],
          ["Attacks", signal.transients.length],
          ["Active regions", signal.regions.length],
        ].map(([key, value]) => (
          <div key={key}>
            <small>{key}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <details>
        <summary>Timing, groove and silence</summary>
        <p>Transient positions in seconds · {signal.transients.map((n) => n.toFixed(2)).join(", ") || "None"}</p>
        <p>
          Sixteenth-note timing offsets in milliseconds ·{" "}
          {signal.groove.map((n) => Math.round((n * 60000) / project.bpm)).join(" · ")}
        </p>
        {(
          [
            ["Active", signal.regions],
            ["Silence", signal.silences],
          ] as const
        ).map(([label, spans]) => (
          <p key={label}>
            {label} in seconds ·{" "}
            {spans.map((s) => s.start.toFixed(2) + "–" + s.end.toFixed(2)).join(", ") || "None"}
          </p>
        ))}
      </details>
      <div className="np-row">
        {[false, true].map((drums) => (
          <button
            type="button"
            key={String(drums)}
            disabled={!(drums ? signal.drums : signal.notes).length}
            onClick={() =>
              review(
                drums ? "Drum transcription" : "Single-voice transcription",
                "Estimated from " + listenTo + ". Check pitches, timing and velocities in the editor.",
                transcribe(signal, project.bpm, start, drums),
              )
            }
          >
            {drums ? "Drum hits" : "Melody notes"} ({(drums ? signal.drums : signal.notes).length})
          </button>
        ))}
        {split && (
          <button
            type="button"
            onClick={() =>
              review(
                "Segment recording",
                "Use detected boundaries without deleting silence or processing the original source.",
                [split],
              )
            }
          >
            Review clip splits
          </button>
        )}
        {signal.tempo && signal.tempo >= 40 && signal.tempo <= 240 && Math.round(signal.tempo) !== project.bpm && (
          <button
            type="button"
            onClick={() =>
              review(
                "Use estimated tempo",
                "Double-time and half-time are possible. This changes MIDI timing across the song.",
                [{ op: "tempo", bpm: Math.round(signal.tempo!) }],
              )
            }
          >
            Review tempo
          </button>
        )}
      </div>
      <p>Clip splits require one active audio clip with detected boundaries and no MIDI on that track.</p>
    </>
  );
}
