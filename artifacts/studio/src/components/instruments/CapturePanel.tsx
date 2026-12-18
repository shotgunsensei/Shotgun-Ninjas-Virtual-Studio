import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PCM_TAKE_MIB } from "../../lib/audio/recordingInput";
import type { TakeRange } from "../../lib/audio/takeComp";
import { getStore, useStore } from "../../store";
import type { AudioClip, Track } from "../../types";

const field =
  "block mt-1 w-full min-w-0 max-w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground max-sm:min-h-11 max-sm:text-base";

function RangeFields({
  label,
  value,
  set,
  max,
}: {
  label: string;
  value: TakeRange;
  set: (value: TakeRange) => void;
  max: number;
}) {
  const input = (key: keyof TakeRange, text: string) => (
    <label className="min-w-0 flex-1">
      {text}
      <input
        type="number"
        aria-label={label + " " + text}
        min={1}
        max={max + 1}
        step={0.25}
        className={field + " font-mono tabular-nums"}
        value={
          Number.isFinite(value[key]) ? Number((value[key] + 1).toFixed(7)) : ""
        }
        onChange={(event) =>
          set({ ...value, [key]: event.target.valueAsNumber - 1 })
        }
      />
    </label>
  );
  return (
    <div className="flex gap-2">
      {input("startBeat", "In beat")}
      {input("endBeat", "Out beat")}
    </div>
  );
}

function CompPanel({
  track,
  source,
  bpm,
}: {
  track: Track;
  source: AudioClip;
  bpm: number;
}) {
  const end = source.start + (source.durationSec * bpm) / 60;
  const [range, set] = useState<TakeRange>({
    startBeat: source.start,
    endBeat: end,
  });
  const valid =
    range.startBeat >= source.start - 1e-7 &&
    range.endBeat <= end + 1e-7 &&
    range.endBeat - range.startBeat > 1e-6;
  return (
    <div className="space-y-2">
      <RangeFields label="Comp" value={range} set={set} max={end} />
      <p className="text-muted-foreground">
        Choose a section within beats {(source.start + 1).toFixed(2)}–
        {(end + 1).toFixed(2)}. The source stays muted. Replaced clips move to a
        new muted take lane.
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={!valid}
        onClick={() => {
          const store = getStore();
          if (!store.compAudioTake(track.id, source.id, range)) {
            store.setStatus(
              "Choose a loaded, muted take and a range inside it.",
              "warn",
            );
          } else {
            store.setStatus(
              "Take placed. Use Undo to restore the previous edit.",
              "info",
            );
          }
        }}
      >
        Use selected range
      </Button>
    </div>
  );
}

export function CapturePanel({ track }: { track: Track }) {
  const project = useStore((s) => s.project);
  const locked = useStore((s) => s.countingIn || s.isPlaying || s.isRecording);
  const plan = useStore((s) =>
    s.pcmPlan?.trackId === track.id ? s.pcmPlan : null,
  );
  const punch = plan?.punch;
  const end = project.loopEnabled ? project.loopEndBeat : project.bars * 4;
  const mode = punch ? "punch" : plan ? "pcm" : "browser";
  const secureInput =
    window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
  const available = typeof AudioWorkletNode !== "undefined" && secureInput;
  const encoder = typeof MediaRecorder !== "undefined" && secureInput;
  const sources = project.tracks.flatMap((t) =>
    t.kind !== "vocals" || t.id === track.id || !t.muted || t.reference
      ? []
      : t.audioClips.flatMap((clip, i) =>
          clip.blob?.size
            ? [
                {
                  clip,
                  label: t.name + " · " + (clip.name || "Clip " + (i + 1)),
                },
              ]
            : [],
        ),
  );
  const [id, setId] = useState("");
  const source = sources.find((s) => s.clip.id === id) ?? sources[0];
  const active =
    project.tracks.find((t) => t.armed && !t.reference)?.id === track.id;
  const choose = (value: string) => {
    getStore().set({
      pcmPlan:
        value === "browser"
          ? null
          : {
              trackId: track.id,
              punch:
                value === "punch"
                  ? {
                      startBeat: project.loopEnabled
                        ? project.loopStartBeat
                        : 0,
                      endBeat: end,
                    }
                  : undefined,
            },
    });
  };
  return (
    <fieldset
      disabled={locked}
      className="mt-3 min-w-0 space-y-2 border-t border-border pt-3 text-xs"
    >
      <label className="block">
        Recording mode
        <select
          className={field}
          aria-label="Recording mode"
          value={mode}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="browser" disabled={!encoder}>
            Browser encoder
          </option>
          <option value="pcm" disabled={!available}>
            PCM · 24-bit WAV
          </option>
          <option value="punch" disabled={!available}>
            Punch · 24-bit WAV
          </option>
        </select>
      </label>
      {!encoder && (
        <p className="text-muted-foreground">
          Browser encoder unavailable on this device.
        </p>
      )}
      {!available && (
        <p className="text-muted-foreground">
          PCM needs a secure browser with AudioWorklet support.
        </p>
      )}
      {plan && (
        <>
          {!active && (
            <p className="text-amber-400">
              Arm this track and disarm earlier tracks to record here.
            </p>
          )}
          {punch && (
            <>
              <RangeFields
                label="Punch"
                value={punch}
                max={end}
                set={(range) =>
                  getStore().set({
                    pcmPlan: { trackId: track.id, punch: range },
                  })
                }
              />
              {punch.startBeat >= 0 &&
              punch.endBeat <= end &&
              punch.endBeat - punch.startBeat >= 0.25 ? (
                <>
                  <div
                    className="relative h-2 overflow-hidden rounded-sm bg-secondary"
                    aria-hidden
                  >
                    <div
                      className="absolute inset-y-0 bg-[hsl(var(--neon))]"
                      style={{
                        left: (100 * punch.startBeat) / end + "%",
                        width:
                          (100 * (punch.endBeat - punch.startBeat)) / end + "%",
                      }}
                    />
                  </div>
                  <p className="text-muted-foreground">
                    {(
                      ((punch.endBeat - punch.startBeat) * 60) /
                      project.bpm
                    ).toFixed(2)}{" "}
                    s · Record from a stopped playhead before In. Out stops the
                    take. Replaced clips move to a muted lane.
                  </p>
                </>
              ) : (
                <p className="text-amber-400">
                  Allow ¼ beat or more between beats 1 and {end + 1}.
                </p>
              )}
            </>
          )}
          <p className="text-muted-foreground">
            {punch
              ? "Out is exclusive. "
              : encoder
                ? "Uses the browser encoder if the worklet cannot load. "
                : ""}
            PCM stops at {PCM_TAKE_MIB} MiB per take. Keep tempo and cursor
            fixed while recording.
          </p>
        </>
      )}
      {source && (
        <details>
          <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest">
            Comp from muted take
          </summary>
          <label className="my-2 block">
            Source lane
            <select
              aria-label="Source lane"
              className={field}
              value={source.clip.id}
              onChange={(e) => setId(e.target.value)}
            >
              {sources.map(({ label, clip }) => (
                <option key={clip.id} value={clip.id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <CompPanel
            key={
              source.clip.id +
              ":" +
              source.clip.start +
              ":" +
              source.clip.durationSec +
              ":" +
              project.bpm
            }
            track={track}
            source={source.clip}
            bpm={project.bpm}
          />
        </details>
      )}
    </fieldset>
  );
}
