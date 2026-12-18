import { useEffect, useRef } from "react";
import { audio } from "../lib/audio/engine";
import { visualTicker } from "../lib/visualTicker";
import type { MixerBusInsert } from "../types";

const POINTS = 241;
const clamp = (value: number, limit: number) =>
  Math.max(-limit, Math.min(limit, value));

// A graph only reads the currently connected processor. It never creates an audio context.
export function InsertDisplay({
  busId,
  insert,
  label,
}: {
  busId: string;
  insert: MixerBusInsert;
  label: string;
}) {
  const line = useRef<SVGPathElement>(null);
  const readout = useRef<HTMLOutputElement>(null);
  const compressor = insert.kind === "compressor";
  useEffect(() => {
    const status = readout.current;
    const curve = line.current;
    if (!status || !curve || !insert.enabled) return;
    const hz = Float32Array.from(
      { length: POINTS },
      (_, i) => 20 * 1000 ** (i / (POINTS - 1)),
    );
    const db = new Float32Array(POINTS);
    const phase = new Float32Array(POINTS);
    let unsubscribe: (() => void) | undefined;
    let last = -Infinity;
    const tick = (now: number) => {
      if (now - last < 110) return;
      last = now;
      let path = "";
      let value = "Idle";
      if (compressor) {
        const reduction = audio.compressionDb(busId, insert.id);
        if (Number.isFinite(reduction)) {
          const width = Math.min(240, Math.abs(reduction!) * 10);
          path = width ? "M240 10h-" + width.toFixed(2) : "";
          value = reduction!.toFixed(1) + " dB";
        }
      } else if (audio.filterResponse(busId, insert.id, hz, db, phase)) {
        let max = -Infinity;
        for (let i = 0; i < POINTS; ++i) {
          if (!Number.isFinite(db[i])) break; // above device Nyquist
          max = Math.max(max, db[i]);
          path +=
            (i ? "L" : "M") + i + " " + (44 - clamp(db[i], 22) * 2).toFixed(2);
        }
        if (Number.isFinite(max)) value = "Max " + max.toFixed(1) + " dB";
      }
      if (curve.getAttribute("d") !== path) curve.setAttribute("d", path);
      if (status.textContent !== value) status.textContent = value;
    };
    const observer = new IntersectionObserver((entries) => {
      unsubscribe?.();
      unsubscribe = entries.at(-1)?.isIntersecting
        ? visualTicker.subscribe(tick)
        : undefined;
    });
    observer.observe(status);
    return () => {
      observer.disconnect();
      unsubscribe?.();
    };
  }, [busId, insert.id, insert.enabled, compressor]);

  const title = compressor ? "Wet reduction" : "Response";
  return (
    <figure
      className="rounded bg-[#0a1018] px-2 py-1 text-[10px] text-slate-300 tabular-nums"
      aria-label={label + " " + title.toLowerCase()}
    >
      <figcaption className="flex flex-wrap justify-between gap-x-1">
        {title}
        <output
          aria-live="off"
          className={compressor ? "text-amber-300" : "text-sky-300"}
          ref={readout}
          key={String(insert.enabled)}
        >
          {insert.enabled ? "Idle" : "Bypassed"}
        </output>
      </figcaption>
      {insert.enabled && (
        <>
          <svg
            viewBox={compressor ? "0 0 240 20" : "0 0 240 88"}
            className="w-full"
            aria-hidden="true"
          >
            {compressor ? (
              <path d="M0 10H240" stroke="#273342" strokeWidth={9} />
            ) : (
              <g fill="none" stroke="#243243">
                <path
                  d="M0 20H240M0 68H240M80 0V88M160 0V88"
                  strokeDasharray="3 3"
                />
                <path d="M0 44H240" stroke="#526174" />
                <g stroke="none" fill="#91a5ba" fontSize="10">
                  <text x="1" y="16">
                    +12
                  </text>
                  <text x="1" y="80">
                    −12
                  </text>
                </g>
              </g>
            )}
            <path
              ref={line}
              fill="none"
              strokeWidth={compressor ? 9 : 1.8}
              stroke={compressor ? "#ffae57" : "#43cdff"}
            />
          </svg>
          <div
            className="flex justify-between text-slate-400"
            aria-hidden="true"
          >
            {(compressor
              ? ["−24", "−12", "0 dB"]
              : ["20", "200", "2k", "20k Hz"]
            ).map((x) => (
              <span key={x}>{x}</span>
            ))}
          </div>
        </>
      )}
    </figure>
  );
}
