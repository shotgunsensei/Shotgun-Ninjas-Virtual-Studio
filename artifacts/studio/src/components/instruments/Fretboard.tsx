import { useState } from "react";
import { frets, isFive, type Fret } from "../../lib/creative/fretNames";
import { midiNoteToName } from "../../lib/midi/midi";
import "./Fretboard.css";

type Props = {
  bank: Fret;
  held: Set<number>;
  velocity: number;
  setVelocity: (v: number) => void;
  play: (key: number) => void;
  release: (key: number) => void;
  tap: (key: number) => void;
};

export function Fretboard({
  bank,
  held,
  velocity,
  setVelocity,
  play,
  release,
  tap,
}: Props) {
  const [position, setPosition] = useState(0);
  const strings = isFive(bank)
    ? [43, 38, 33, 28, 23]
    : [64, 59, 55, 50, 45, 40];
  const max = isFive(bank) ? 10 : 11;
  const fretsShown = Array.from({ length: 5 }, (_, i) => position + i);
  return (
    <section
      className="fretboard"
      data-bank={bank}
      aria-label={frets[bank].name + " fretboard"}
    >
      <header>
        <strong>{frets[bank].name}</strong>
        <span>{isFive(bank) ? "5 STR" : "6 STR"}</span>
      </header>
      <div className="fretboard-ruler">
        {fretsShown.map((i) => (
          <span key={i} data-dot={[3, 5, 7, 9, 12, 15].includes(i)}>
            {i === 0 ? "OPEN" : i}
          </span>
        ))}
      </div>
      <div className="fretboard-neck">
        {strings.map((open, index) => (
          <div
            key={open}
            style={{ backgroundSize: "100% " + (1 + index * 0.6) + "px" }}
          >
            {fretsShown.map((i) => {
              const n = open + i;
              const note = midiNoteToName(n);
              return (
                <button
                  key={n}
                  type="button"
                  aria-label={
                    "String " + (index + 1) + ", fret " + i + ", " + note
                  }
                  data-open={i === 0}
                  data-held={held.has(n)}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    play(n);
                  }}
                  onLostPointerCapture={() => release(n)}
                  onClick={(e) => {
                    if (e.detail === 0) tap(n);
                  }}
                >
                  <span>{note}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <label>
        First fret
        <input
          type="range"
          aria-label="First fret"
          min={0}
          max={max}
          value={position}
          disabled={held.size > 0}
          onChange={(e) => setPosition(+e.target.value)}
        />
        <output>{position}</output>
      </label>
      <label>
        Velocity
        <input
          type="range"
          aria-label="String velocity"
          min={1}
          max={127}
          value={velocity}
          onChange={(e) => setVelocity(+e.target.value)}
        />
        <output>{velocity}</output>
      </label>
      {bank === "finger" && (
        <div className="fretboard-switches">
          <button type="button" onClick={() => tap(60)}>
            Pluck · C4
          </button>
          <button type="button" onClick={() => tap(61)}>
            Short · C♯4
          </button>
        </div>
      )}
      <small>
        Hold a string to play · A–J from {isFive(bank) ? "C1" : "E2"}
      </small>
    </section>
  );
}
