import { useMemo, useState } from "react";
import type { Passage, SongReport } from "../lib/producer/song";

const reading = (value: number | null, unit: string) => (value == null ? "—" : value.toFixed(1) + " " + unit);

export function ProducerSongOverview({
  song,
  invalidate,
  inspect,
}: {
  song: SongReport;
  invalidate: () => void;
  inspect: (passage: Passage) => void;
}) {
  const { master, passages } = song;
  const flagged = useMemo(() => passages.flatMap((p, i) => (p.findings ? [i] : [])), [passages]);
  const [index, setIndex] = useState(flagged[0] ?? 0);
  const choose = (i: number) => {
    invalidate();
    setIndex(i);
  };
  const passage = passages[index]!;
  const first = passage.start / 4 + 1;
  const last = Math.ceil(passage.end / 4);
  const bars = first === last ? "Bar " + first : "Bars " + first + "–" + last;
  const nextFlag = flagged.find((i) => i > index) ?? flagged[0];

  return (
    <section className="np-block" data-testid="producer-song">
      <h3>Entire song · {master.durationSeconds.toFixed(1)} s</h3>
      <div className="np-metrics">
        <div>
          <small>Integrated</small>
          <strong>{reading(master.integratedLufs, "LUFS")}</strong>
        </div>
        <div>
          <small>True peak</small>
          <strong>{reading(master.truePeakDbtp, "dBTP")}</strong>
        </div>
        <div>
          <small>Loudness range</small>
          <strong>{reading(master.loudnessRangeLu, "LU")}</strong>
        </div>
      </div>
      <p>
        {song.channels
          ? "Master and " + song.channels + (song.channels === 1 ? " isolated channel" : " isolated channels")
          : "Master only"} ·{" "}
        {flagged.length} of {passages.length} passages flagged. Measurements exclude the final effect tail.
        Long releases and effects can vary at passage boundaries.
      </p>
      {song.warnings.length > 0 && (
        <details>
          <summary>Song render limitations</summary>
          {song.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </details>
      )}
      <div className="np-row">
        <h3>{bars}</h3>
        <small>
          Passage {index + 1} of {passages.length}
        </small>
      </div>
      {passages.length > 1 && (
        <>
          <input
            type="range"
            aria-label="Song passage"
            aria-valuetext={bars}
            min={1}
            max={passages.length}
            value={index + 1}
            onChange={(e) => choose(e.target.valueAsNumber - 1)}
          />
          <div className="np-row">
            <button disabled={index === 0} onClick={() => choose(index - 1)}>
              Previous
            </button>
            <button disabled={index === passages.length - 1} onClick={() => choose(index + 1)}>
              Next
            </button>
            {nextFlag !== undefined && nextFlag !== index && (
              <button onClick={() => choose(nextFlag)}>Next flagged passage</button>
            )}
          </div>
        </>
      )}
      <p>
        {passage.truePeakDb === null
          ? "Silent passage"
          : reading(passage.truePeakDb, "dBTP") + " · " + reading(passage.lufs, "LUFS")}
        {" · "}
        {passage.findings} {passage.findings === 1 ? "finding" : "findings"}
        {passage.kinds.length > 0 && " · " + passage.kinds.join(", ")}
      </p>
      {passage.lead && <p>{passage.lead}</p>}
      <button className="np-primary" onClick={() => inspect(passage)}>
        Inspect passage
      </button>
      <p>Inspect to set the start bar and measure each channel here. A mixer change affects the full song.</p>
    </section>
  );
}
