import { drumLayout } from "../../lib/creative/forgeStudy";
import "./ForgeRoom.css";

export function ForgeRoom({
  trigger,
  velocity,
  setVelocity,
  held,
}: {
  trigger: (n: number) => void;
  velocity: number;
  setVelocity: (n: number) => void;
  held: Set<number>;
}) {
  return (
    <section className="forge-room" aria-label="Forge Room acoustic drums">
      <header>
        <strong>FORGE ROOM</strong>
        <span>ACOUSTIC · 10</span>
      </header>
      <div className="forge-pads">
        {drumLayout.map(([n, label, key]) => (
          <button
            type="button"
            key={n}
            data-held={held.has(n)}
            className={n === 42 || n === 46 || n >= 49 ? "bronze" : "skin"}
            aria-label={label + " · MIDI " + n}
            onPointerDown={(e) => {
              if (e.button === 0) trigger(n);
            }}
            onClick={(e) => {
              if (e.detail === 0) trigger(n);
            }}
          >
            <span>{label}</span>
            <kbd>{key.toUpperCase()}</kbd>
          </button>
        ))}
      </div>
      <label>
        Hit velocity{" "}
        <input
          aria-label="Hit velocity"
          type="range"
          min={1}
          max={127}
          value={velocity}
          onChange={(e) => setVelocity(Number(e.target.value))}
        />
        <output>{velocity}</output>
      </label>
    </section>
  );
}
