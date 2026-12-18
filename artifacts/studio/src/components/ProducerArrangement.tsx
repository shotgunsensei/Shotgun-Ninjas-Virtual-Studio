import { useState } from "react";
import type { SongSettings } from "../lib/producer/arrangement";
import {
  names,
  sections,
  parts,
  roles,
  scores,
  keyName,
} from "../lib/creative/genreScores";

export function ProducerArrangement({
  bpm,
  clear,
  review,
}: {
  bpm: number;
  clear: () => void;
  review: (settings: SongSettings) => void;
}) {
  const [s, set] = useState<SongSettings>({
    genre: 0,
    key: "D-",
    bpm,
    bars: 16,
    mood: "Steady",
    complexity: "Standard",
    include: [true, true, true, true],
    harmony: "Genre",
  });
  function update(patch: Partial<SongSettings>) {
    clear();
    set({ ...s, ...patch });
  }
  const score = scores[s.genre];
  const ok =
    s.include.some(Boolean) &&
    Number.isInteger(s.bpm) &&
    s.bpm >= 40 &&
    s.bpm <= 240;
  return (
    <details
      className="np-block np-song"
      onToggle={(event) => {
        if (event.currentTarget.open)
          event.currentTarget.scrollIntoView({ block: "start" });
      }}
    >
      <summary>Arrange a song · local</summary>
      <p>
        Write new parts from the Studio Originals scores. Keep existing clips
        and section names. Tempo changes affect the whole song.
      </p>
      <div className="np-arrange-fields">
        <label>
          Song genre
          <select
            value={s.genre}
            onChange={(e) => {
              const genre = Number(e.target.value);
              update({ genre, key: scores[genre][3].replace("Eb", "D#") });
            }}
          >
            {scores.map(([label], index) => (
              <option key={label} value={index}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Song key
          <select
            value={s.key}
            onChange={(e) => update({ key: e.target.value })}
          >
            {names.flatMap((root) =>
              ["+", "-"].map((mode) => (
                <option key={root + mode} value={root + mode}>
                  {keyName(root + mode)}
                </option>
              )),
            )}
          </select>
        </label>
        <label>
          Song tempo (BPM)
          <input
            type="number"
            min={40}
            max={240}
            value={s.bpm || ""}
            onChange={(e) => update({ bpm: Number(e.target.value) })}
          />
        </label>
        <label>
          Song length
          <select
            value={s.bars}
            onChange={(e) => update({ bars: Number(e.target.value) })}
          >
            {[8, 16, 24, 32].map((n) => (
              <option key={n} value={n}>
                {n} bars
                {s.bpm >= 40 && s.bpm <= 240
                  ? " · " + Math.round((n * 240) / s.bpm) + " s"
                  : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Mood
          <select
            value={s.mood}
            onChange={(e) =>
              update({ mood: e.target.value as SongSettings["mood"] })
            }
          >
            <option>Gentle</option>
            <option>Steady</option>
            <option>Driving</option>
          </select>
        </label>
        <label>
          Complexity
          <select
            value={s.complexity}
            onChange={(e) =>
              update({
                complexity: e.target.value as SongSettings["complexity"],
              })
            }
          >
            <option>Sparse</option>
            <option>Standard</option>
            <option>Detailed</option>
          </select>
        </label>
      </div>
      <div className="np-row">
        <button onClick={() => update({ bpm: score[2] })}>
          Use {score[2]} BPM
        </button>
        <button onClick={() => update({ bpm })}>Match project</button>
      </div>
      <div className="np-row">
        {roles.map((role, i) => (
          <label key={role}>
            <input
              type="checkbox"
              checked={s.include[i]}
              onChange={() =>
                update({ include: s.include.map((v, j) => (i === j ? !v : v)) })
              }
            />
            {role}
          </label>
        ))}
      </div>
      {s.include[2] && (
        <label>
          Harmony instrument
          <select
            value={s.harmony}
            onChange={(e) =>
              update({ harmony: e.target.value as SongSettings["harmony"] })
            }
          >
            <option value="Genre">Genre choice · {score[6]}</option>
            <option value="keys.grand-piano">Grand piano</option>
            <option value="guitar.clean">Clean guitar · strum</option>
            <option value="keys.electric">Electric piano</option>
            <option value="pad.neon-air">Neon Air pad</option>
          </select>
        </label>
      )}
      <div className="np-form-grid" role="list" aria-label="Song sections">
        {sections.map((label, i) => {
          const active = roles.filter(
            (_, j) => s.include[j] && parts[i] & (1 << j),
          );
          return (
            <div
              key={label}
              role="listitem"
              aria-label={label + " · " + (active.join(", ") || "rest")}
            >
              <span>{label}</span>
              {roles.map((role, j) => (
                <i
                  key={role}
                  className={active.includes(role) ? "voice-" + j : ""}
                />
              ))}
            </div>
          );
        })}
      </div>
      <p>
        {s.bars / 8} {s.bars === 8 ? "bar" : "bars"} per section · Empty columns
        are rests. Detailed adds melody ornaments. Turn off looping to hear the
        full arrangement.
      </p>
      <button disabled={!ok} className="np-primary" onClick={() => review(s)}>
        Review arrangement
      </button>
    </details>
  );
}
