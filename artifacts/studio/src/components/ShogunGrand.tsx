import { bows, bowIds, isBow, type Bow } from "../lib/creative/bowNames";
import { useEffect, useRef, useState } from "react";
import { frets, isFret, fretIds, type Fret } from "../lib/creative/fretNames";
import { Download, Drum, Music2, Guitar, Piano, Trash2 } from "lucide-react";
import {
  installed,
  profileInfo,
  removeShogun,
  addRecordedBank,
  type Profile,
} from "../lib/creative/shogun";
import { mixPreview } from "../lib/creative/mixAudition";
import { recordedMix } from "../lib/creative/recordedMix";
import { getStore, useStore } from "../store";
import { Button } from "./ui/button";

type PackProps = {
  close(): void;
  playing?: string;
  audition(drums: boolean | Bow | Fret, mixed: boolean): void;
  blocked: boolean;
};

export function ShogunGrand(props: PackProps) {
  return (
    <>
      <RecordedPack {...props} />
      <RecordedPack {...props} drums />
      <RecordedPack {...props} strings />
      <RecordedPack {...props} strings bowed />
    </>
  );
}

function RecordedPack({
  close,
  playing,
  audition,
  blocked,
  drums = false,
  strings = false,
  bowed = false,
}: PackProps & { drums?: boolean; strings?: boolean; bowed?: boolean }) {
  const [profile, setProfile] = useState<Profile>(
    bowed ? "violin" : strings ? "finger" : drums ? "Forge" : "Lite",
  );
  const instruments = bowed
    ? bowIds.map((id) => [id, bows[id]] as const)
    : fretIds.map((id) => [id, frets[id]] as const);
  const instrument = isBow(profile)
    ? bows[profile]
    : isFret(profile)
      ? frets[profile]
      : undefined;
  const label = bowed ? "Orchestral instrument" : "Recorded instrument";
  const source = isBow(profile) || isFret(profile) ? profile : drums;
  const name = instrument?.name ?? (drums ? "Forge Room" : "Shogun Grand");
  const Icon = bowed ? Music2 : strings ? Guitar : drums ? Drum : Piano;
  const mix = recordedMix(source);
  const [withMix, setWithMix] = useState(false);
  const preview = mixPreview(source, withMix);
  const peak = Math.max(1, ...(preview?.peaks ?? []));
  const ownsPreview = !!playing && playing === preview?.file;
  const [cached, setCached] = useState<number>();
  const [progress, setProgress] = useState<number>();
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | undefined>(undefined);
  const panic = useStore((s) => s.panicRevision);
  const revision = useStore((s) => s.projectLoadRevision);
  const busy = progress !== undefined;
  const { count, pcm, bytes } = profileInfo(profile);
  useEffect(() => () => controller.current?.abort(), [panic, revision]);
  useEffect(() => {
    let stale = false;
    if (!busy)
      installed(profile).then(
        (n) => {
          if (!stale) setCached(n);
        },
        () => {
          if (!stale) setCached(undefined);
        },
      );
    return () => {
      stale = true;
    };
  }, [profile, busy]);
  async function run(action: "install" | "playable" | "study" | "remove") {
    if (controller.current) return;
    const abort = (controller.current = new AbortController());
    const timeout = setTimeout(() => abort.abort(), 180000);
    setProgress(0);
    setMessage("");
    try {
      if (action === "remove") {
        await removeShogun(profile);
        setMessage(
          strings
            ? "Offline instrument removed. Saved projects keep their own audio."
            : drums
              ? "Offline kit removed. Saved projects keep their own audio."
              : "Both offline profiles removed. Saved projects keep their own audio.",
        );
      } else {
        await addRecordedBank(
          profile,
          action,
          abort.signal,
          setProgress,
          withMix,
        );
        if (action !== "install") {
          getStore().setStatus(
            "Added " + name + ". Undo removes the track.",
            "info",
          );
          close();
        }
      }
    } catch (error) {
      setMessage(
        abort.signal.aborted
          ? "Stopped. Resume to reuse verified files."
          : (error as Error).message,
      );
    } finally {
      clearTimeout(timeout);
      controller.current = undefined;
      setProgress(undefined);
    }
  }
  return (
    <details className="rounded-md border border-amber-300/25 bg-gradient-to-r from-amber-950/30 to-black/30 px-3 py-2">
      <summary className="cursor-pointer text-sm font-semibold text-amber-100">
        <Icon className="inline mx-2 size-4" />{" "}
        {bowed ? "Bowed strings" : strings ? "Bass & guitar" : name}{" "}
        <span className="ml-2 inline-block text-xs font-normal text-muted-foreground">
          {strings
            ? "4 recorded instruments"
            : drums
              ? "Recorded acoustic kit"
              : "Recorded concert piano"}
        </span>
      </summary>
      <div className="grid gap-2 py-2 text-xs">
        {instrument ? (
          <>
            <label className="grid gap-1">
              {label}
              <select
                aria-label={label}
                className="min-w-0 w-full rounded border bg-background p-2"
                value={profile}
                disabled={busy}
                onChange={(e) => {
                  if (ownsPreview) audition(source, withMix);
                  setCached(undefined);
                  setMessage("");
                  setWithMix(false);
                  setProfile(e.target.value as Fret | Bow);
                }}
              >
                {instruments.map(([id, bank]) => (
                  <option key={id} value={id}>
                    {bank.name} · {bank.family}
                  </option>
                ))}
              </select>
            </label>
            <p>{instrument.info}</p>
            {bowed && (
              <p>
                Switch with C0 for sustained bow, C♯0 for spiccato and D0 for
                pizzicato.
              </p>
            )}
            <p>
              {count} recordings · {bytes.toLocaleString()} bytes ·{" "}
              {(pcm / 1048576).toFixed(1)} MiB decoded
            </p>
            <p className="text-muted-foreground">
              {instrument.credit} ·{" "}
              <a
                href={bowed ? "/bow/manifest.json" : "/fret/manifest.json"}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                CC0 1.0 · sources and edits
              </a>
            </p>
          </>
        ) : drums ? (
          <>
            <p>
              MuldjordKit · Lars Muldjord / FreePats ·{" "}
              <a
                className="underline"
                href="/forge/manifest.json"
                target="_blank"
                rel="noreferrer"
              >
                CC BY 4.0 · sources and edits
              </a>
            </p>
            <p>
              10 pieces · 3 velocity layers · 2 alternating hits ·{" "}
              {bytes.toLocaleString()} bytes · {(pcm / 1048576).toFixed(1)} MiB
              decoded
            </p>
            <p>
              Plays on a mapped MIDI track with dedicated pads. Edit the notes
              in the piano roll.
            </p>
          </>
        ) : (
          <>
            <p>
              Salamander Grand Piano v3 by Alexander Holm ·{" "}
              <a
                className="underline"
                href="/shogun/manifest.json"
                target="_blank"
                rel="noreferrer"
              >
                CC BY 3.0 · sources and edits
              </a>
            </p>
            <label>
              Resource profile{" "}
              <select
                disabled={busy}
                value={profile}
                className="bg-background rounded border p-2"
                onChange={(e) => {
                  setCached(undefined);
                  setMessage("");
                  setProfile(e.target.value as Profile);
                }}
              >
                <option value="Lite">Lite · 9 roots · 2 velocities</option>
                <option value="Studio">Studio · 16 roots · 3 velocities</option>
              </select>
            </label>
            <p>
              88 keys · hammer releases · finite attacks up to 2.4 s ·{" "}
              {bytes.toLocaleString()} bytes · {(pcm / 1048576).toFixed(1)} MiB
              decoded
            </p>
          </>
        )}
        <label className="grid gap-1">
          Track sound
          <select
            aria-label={name + " track sound"}
            className="min-w-0 w-full rounded border bg-background p-2"
            value={withMix ? "mix" : "dry"}
            disabled={busy}
            onChange={(e) => {
              if (ownsPreview) audition(source, withMix);
              setWithMix(e.target.value === "mix");
            }}
          >
            <option value="dry">
              {profile === "clean"
                ? "Clean recording · no Studio inserts"
                : "Dry recording"}
            </option>
            <option value="mix">
              {mix.name} v{mix.version} · editable group
            </option>
          </select>
        </label>
        {withMix && (
          <p className="text-muted-foreground">
            {mix.summary} Edit or bypass in Mix Chamber.
          </p>
        )}
        {preview && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => audition(source, withMix)}
              disabled={busy || blocked}
            >
              {ownsPreview ? "Stop" : "Hear"}{" "}
              {withMix
                ? mix.name
                : instrument
                  ? instrument.title
                  : drums
                    ? "dry drums"
                    : "dry piano"}
              {drums || instrument ? "" : " · Studio"} · 6 s
            </Button>
            <svg
              aria-hidden="true"
              viewBox="0 0 240 38"
              preserveAspectRatio="none"
              className={
                "min-w-24 h-9 flex-1 " +
                (ownsPreview ? "text-amber-300" : "text-sky-400")
              }
            >
              {preview.peaks.map((level, i) => {
                const h = Math.max(1, (36 * level) / peak);
                return (
                  <rect
                    key={i}
                    x={i * 3}
                    y={19 - h / 2}
                    width={2}
                    height={h}
                    fill="currentColor"
                  />
                );
              })}
            </svg>
          </div>
        )}
        <p role="status">
          {busy
            ? `Preparing ${progress} / ${count}`
            : cached === count
              ? "Available offline"
              : cached
                ? `${cached} / ${count} files stored`
                : "On demand"}{" "}
          {message}
        </p>
        {busy ? (
          <>
            <progress max={count} value={progress} className="w-full" />
            <Button onClick={() => controller.current?.abort()}>
              {instrument
                ? "Cancel instrument transfer"
                : drums
                  ? "Cancel kit transfer"
                  : "Cancel piano transfer"}
            </Button>
          </>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void run("playable")}>
              {instrument ? "Add " + name : drums ? "Add kit" : "Add piano"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void run("study")}
            >
              {instrument
                ? "Add with " + instrument.title + " MIDI"
                : drums
                  ? "Add with Iron Gate MIDI"
                  : "Add with Glass Steps MIDI"}
            </Button>
            {typeof caches !== "undefined" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void run("install")}
              >
                <Download className="size-3" />
                {instrument
                  ? cached === count
                    ? "Verify instrument"
                    : cached
                      ? "Resume instrument"
                      : "Keep instrument offline"
                  : cached === count
                    ? drums
                      ? "Verify kit"
                      : "Verify download"
                    : cached
                      ? drums
                        ? "Resume kit"
                        : "Resume download"
                      : drums
                        ? "Keep kit offline"
                        : "Keep offline"}
              </Button>
            )}
            {!!cached && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void run("remove")}
              >
                <Trash2 className="size-3" />
                {instrument
                  ? "Remove offline instrument"
                  : drums
                    ? "Remove offline kit"
                    : "Remove offline piano"}
              </Button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
