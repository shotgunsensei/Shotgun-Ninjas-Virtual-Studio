import { useEffect, useRef, useState } from "react";
import { Download, Drum, Piano, Trash2 } from "lucide-react";
import {
  installed,
  profileInfo,
  removeShogun,
  addRecordedBank,
  type Profile,
} from "../lib/creative/shogun";
import { getStore, useStore } from "../store";
import { Button } from "./ui/button";

export function ShogunGrand({ close }: { close(): void }) {
  return (
    <>
      <RecordedPack close={close} />
      <RecordedPack close={close} drums />
    </>
  );
}

function RecordedPack({
  close,
  drums = false,
}: {
  close(): void;
  drums?: boolean;
}) {
  const name = drums ? "Forge Room" : "Shogun Grand";
  const Icon = drums ? Drum : Piano;
  const [profile, setProfile] = useState<Profile>(drums ? "Forge" : "Lite");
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
        await addRecordedBank(profile, action, abort.signal, setProgress);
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
