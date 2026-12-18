import { useEffect, useRef, useState } from "react";
import { Download, Drum, Piano, Trash2 } from "lucide-react";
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
  audition(drums: boolean, mixed: boolean): void;
  blocked: boolean;
};

export function ShogunGrand(props: PackProps) {
  return (
    <>
      <RecordedPack {...props} />
      <RecordedPack {...props} drums />
    </>
  );
}

function RecordedPack({
  close,
  playing,
  audition,
  blocked,
  drums = false,
}: PackProps & { drums?: boolean }) {
  const name = drums ? "Forge Room" : "Shogun Grand";
  const Icon = drums ? Drum : Piano;
  const [profile, setProfile] = useState<Profile>(drums ? "Forge" : "Lite");
  const mix = recordedMix(drums);
  const [withMix, setWithMix] = useState(false);
  const preview = mixPreview(drums, withMix);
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
          drums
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
        <Icon className="inline mx-2 size-4" /> {name}{" "}
        <span className="ml-2 text-xs font-normal text-muted-foreground">
          {drums ? "Recorded acoustic kit" : "Recorded concert piano"}
        </span>
      </summary>
      <div className="grid gap-2 py-2 text-xs">
        {drums ? (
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
              if (ownsPreview) audition(drums, withMix);
              setWithMix(e.target.value === "mix");
            }}
          >
            <option value="dry">Dry recording</option>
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
              onClick={() => audition(drums, withMix)}
              disabled={busy || blocked}
            >
              {ownsPreview ? "Stop" : "Hear"}{" "}
              {withMix ? mix.name : drums ? "dry drums" : "dry piano"}
              {drums ? "" : " · Studio"} · 6 s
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
              {drums ? "Cancel kit transfer" : "Cancel piano transfer"}
            </Button>
          </>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void run("playable")}>
              {drums ? "Add kit" : "Add piano"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void run("study")}
            >
              {drums ? "Add with Iron Gate MIDI" : "Add with Glass Steps MIDI"}
            </Button>
            {typeof caches !== "undefined" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void run("install")}
              >
                <Download className="size-3" />
                {cached === count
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
                {drums ? "Remove offline kit" : "Remove offline piano"}
              </Button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
