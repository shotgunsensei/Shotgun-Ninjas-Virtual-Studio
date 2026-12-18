import { memo, useId } from "react";
import { drumLayout } from "../../lib/creative/forgeStudy";
import { handLayout } from "../../lib/creative/handStudy";
import "./ForgeRoom.css";

// Shared vector geometry for the open and muted version of each drum. Keep
// the rim and shell static while a hit lights the pad underneath the head.
const HandDrum = memo(function HandDrum({ note }: { note: number }) {
  const id = useId();
  const bongo = note === 60 || note === 61 || note >= 66;
  const mute = note === 66 || note === 67;
  const high = note === 60 || note === 66;
  const scale = high ? .82 : note === 63 ? .84 : note === 65 ? .92 : 1;
  const color = bongo ? (high ? "#efb059" : "#c9793a") : note === 63 ? "#cf5037" : note === 65 ? "#df8039" : "#ae3c31";
  const body = bongo
    ? "M12 37 L18 68 Q48 87 78 68 L84 37Z"
    : "M12 37 C11 58 16 66 23 79 Q48 94 73 79 C80 66 85 58 84 37Z";
  return (
    <svg className="palm-drum" viewBox="0 0 96 90" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + "wood"}>
          <stop stopColor="#2d100a"/>
          <stop offset=".24" stopColor={color}/>
          <stop offset=".42" stopColor="#ffddb1"/>
          <stop offset=".5" stopColor={color}/>
          <stop offset=".93" stopColor="#462219"/>
          <stop offset="1" stopColor={color}/>
        </linearGradient>
        <linearGradient id={id + "rim"} x2="1" y2=".18">
          <stop stopColor="#58636c"/>
          <stop offset=".18" stopColor="#edfbff"/>
          <stop offset=".38" stopColor="#6f757b"/>
          <stop offset=".6" stopColor="#fcf8ed"/>
          <stop offset=".77" stopColor="#454448"/>
          <stop offset="1" stopColor="#b1c2c9"/>
        </linearGradient>
        <radialGradient id={id + "hide"} cx=".42" cy=".4" r=".59">
          <stop stopColor="#ffeed1"/>
          <stop offset=".58" stopColor="#f6d39f"/>
          <stop offset=".85" stopColor="#e8b87d"/>
          <stop offset="1" stopColor="#a36132"/>
        </radialGradient>
      </defs>
      <g transform={`translate(48 45) scale(${scale}) translate(-48 -45)`}>
        <path d={body} fill={`url(#${id}wood)`} stroke="#120e0d" strokeWidth="2"/>
        <path d={bongo ? "M17 65Q48 85 79 65" : "M21 75Q48 90 75 75"}
          fill="none" stroke={`url(#${id}rim)`} strokeWidth="4"/>
        <ellipse cx="48" cy="40" rx="39" ry="26" fill="#220f09"/>
        <ellipse cx="48" cy="36" rx="40" ry="27" fill={`url(#${id}rim)`}/>
        <path d="M12 45L14 58M29 56L30 71M67 56L66 71M84 45L82 58"
          stroke="#230e08" strokeWidth="7" strokeLinecap="round"/>
        <path d="M12 45L14 58M29 56L30 71M67 56L66 71M84 45L82 58"
          stroke={`url(#${id}rim)`} strokeWidth="4" strokeLinecap="round"/>
        <ellipse cx="48" cy="31" rx="37" ry="25" fill={`url(#${id}hide)`} stroke="#f8dbaa" strokeWidth="1.5"/>
        <ellipse cx="48" cy="31" rx="33" ry="22" fill="none" stroke="#7b471d" opacity=".35"/>
        {mute && <path d="M40 24v15M48 24v15M56 24v15" stroke="#5b3020" strokeWidth="4" strokeLinecap="round"/>}
      </g>
    </svg>
  );
});

export function ForgeRoom({
  trigger,
  velocity,
  setVelocity,
  held,
  hand = false,
}: {
  trigger: (n: number) => void;
  velocity: number;
  setVelocity: (n: number) => void;
  held: Set<number>;
  hand?: boolean;
}) {
  const pads = hand ? handLayout : drumLayout;
  const layer = velocity <= 55 ? "Soft" : velocity <= 96 ? "Medium" : "Hard";
  return (
    <section className={hand ? "forge-room palm-room" : "forge-room"}
      aria-label={hand ? "Palm Room hand percussion" : "Forge Room acoustic drums"}>
      <header>
        <strong>{hand ? "PALM ROOM" : "FORGE ROOM"}</strong>
        <span>{hand ? "VCSL · 8 PADS" : "ACOUSTIC · 10"}</span>
      </header>
      <div className={hand ? "palm-pads" : "forge-pads"}>
        {pads.map(([n, label, key]) => (
          <button
            type="button"
            key={n}
            data-held={held.has(n)}
            className={hand ? "palm-pad" : n === 42 || n === 46 || n >= 49 ? "bronze" : "skin"}
            aria-label={label + " · MIDI " + n}
            aria-keyshortcuts={key.toUpperCase()}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              if (hand && e.isTrusted) {
                e.currentTarget.setPointerCapture(e.pointerId);
                e.currentTarget.dataset.contact = "true";
              }
              trigger(n);
            }}
            onLostPointerCapture={hand ? e => { delete e.currentTarget.dataset.contact; } : undefined}
            onKeyDown={e => {
              if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
            }}
            onClick={(e) => {
              // Native Enter, Space and assistive clicks have no pointer-down.
              if (e.detail === 0) trigger(n);
            }}
          >
            {hand && <HandDrum note={n} />}
            <span>{label}</span>
            <kbd>{key.toUpperCase()}</kbd>
          </button>
        ))}
      </div>
      <label>
        Hit velocity{" "}
        {hand && <span className="palm-layer" aria-hidden="true">{layer}</span>}
        <input
          aria-label="Hit velocity"
          aria-valuetext={hand ? velocity + " of 127, " + layer + " layer" : undefined}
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
