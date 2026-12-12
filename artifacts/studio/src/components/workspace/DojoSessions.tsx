import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { audio } from "../../lib/audio/engine";
import { downloadBlob, safeFilename } from "../../lib/export/download";
import { beginStorageCriticalOperation } from "../../lib/storage/performanceGuards";
import {
  addReviewComment, createReview, exportReview, importReview, listReviews, saveReviewProject, type DojoReview,
} from "../../lib/storage/dojoReviews";
import { getStore, useStore } from "../../store";
import { cloudAvailable } from "../../lib/storage/cloudClient";

const CloudSessions = lazy(() => import("./CloudSessions").then(module => ({ default: module.CloudSessions })));

export function DojoSessions({ onClose, returnFocus }: { onClose: () => void; returnFocus: HTMLElement | null }) {
  const projectId = useStore((state) => state.project.id);
  const recording = useStore((state) => state.isRecording || state.countingIn);
  const [cloud, setCloud] = useState(false);
  const [reviews, setReviews] = useState<DojoReview[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [job, setJob] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [author, setAuthor] = useState("");
  const [note, setNote] = useState("");
  const [beat, setBeat] = useState("1");
  const channel = useRef<BroadcastChannel | null>(null);
  const refreshReviews = useRef<(() => Promise<void>) | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const change = useRef(0);
  const review = reviews.find(({ id }) => id === selectedId) ?? reviews[0];

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const request = ++change.current;
      try {
        const records = await listReviews();
        if (alive && request === change.current) setReviews(records);
      } catch (cause) {
        if (alive) setError(cause instanceof Error ? cause.message : "Unable to read local reviews.");
      } finally {
        if (alive) setLoading(false);
      }
    };
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel("studio.dojo-reviews");
      channel.current.onmessage = () => { void refresh(); };
    }
    refreshReviews.current = refresh;
    window.addEventListener("focus", refresh);
    void refresh();
    return () => {
      alive = false;
      channel.current?.close();
      channel.current = null;
      refreshReviews.current = null;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  async function run(label: string, operation: () => Promise<void>) {
    setJob(label);
    setError("");
    setResult("");
    const release = beginStorageCriticalOperation();
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The review operation failed.");
    } finally {
      release();
      setJob("");
    }
  }

  function accept(next: DojoReview) {
    change.current++;
    setLoading(false);
    setReviews((previous) => [next, ...previous.filter(({ id }) => id !== next.id)]
      .sort((a, b) => b.createdAt - a.createdAt));
    setSelectedId(next.id);
    channel.current?.postMessage(next.id);
    void refreshReviews.current?.();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!review || job) return;
    void run("Saving comment…", async () => {
      accept(await addReviewComment(review.id, { author, text: note, beat: Number(beat) }));
      setNote("");
      setResult("Comment saved.");
    });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto p-4"
        style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
        onCloseAutoFocus={(event) => {
          if (returnFocus?.isConnected) {
            event.preventDefault();
            returnFocus.focus({ preventScroll: true });
          }
        }}>
        <DialogHeader>
          <DialogTitle>Dojo Sessions</DialogTitle>
          <DialogDescription>{cloud ? "Share revisions and recordings from a local project. Review remote changes as a separate local copy." : "Share a fixed copy of a project for review. Reviewers can return beat-linked feedback files to merge here."}</DialogDescription>
        </DialogHeader>
        {cloudAvailable && <div className="flex flex-wrap gap-2" aria-label="Dojo session options">
          <Button type="button" size="sm" variant={cloud ? "outline" : "default"} aria-pressed={!cloud} onClick={() => setCloud(false)}>Local reviews</Button>
          <Button type="button" size="sm" variant={cloud ? "default" : "outline"} aria-pressed={cloud} onClick={() => setCloud(true)}>Cloud workspace</Button>
        </div>}
        {cloud ? <Suspense fallback={<p role="status" className="text-sm">Opening cloud workspace…</p>}><CloudSessions /></Suspense> : <>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={Boolean(job) || recording || loading} onClick={() => {
            const project = getStore().state.project;
            void run("Saving review snapshot…", async () => {
              accept(await createReview(project));
              setBeat("1");
              setNote("");
              setResult("Review saved. Download the project review to share it.");
            });
          }}>Create review</Button>
          <Button type="button" size="sm" variant="outline" disabled={Boolean(job)} onClick={() => fileInput.current?.click()}>
            Import review or feedback
          </Button>
          <input type="file" hidden ref={fileInput} accept=".sndojo,.sndojo-feedback" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file || job) return;
            void run("Importing review…", async () => {
              accept(await importReview(file));
              setBeat("1");
              setNote("");
              setResult("Review and comments imported.");
            });
          }} />
        </div>
        {recording && <p className="text-sm text-muted-foreground">Finish the active recording before creating a review.</p>}
        {reviews.length > 0 && review && <>
          <label className="grid gap-1 text-sm">
            Local review
            <select className="min-h-9 min-w-0 w-full rounded border bg-background px-2" value={review.id} disabled={Boolean(job)}
              onChange={(event) => { setSelectedId(event.target.value); setNote(""); setBeat("1"); }}>
              {reviews.map((item) => <option key={item.id} value={item.id}>
                {item.projectName} · {new Date(item.createdAt).toLocaleString()}
              </option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={Boolean(job)} onClick={() =>
              void run("Preparing project review…", async () => {
                downloadBlob(exportReview(review, true), `${safeFilename(review.projectName)}.sndojo`);
              })
            }>Download project review</Button>
            <Button type="button" size="sm" variant="outline" disabled={Boolean(job) || !review.comments.length} onClick={() =>
              void run("Preparing feedback…", async () => {
                downloadBlob(exportReview(review, false), `${safeFilename(review.projectName)}.sndojo-feedback`);
              })
            }>Download feedback only</Button>
            <Button type="button" size="sm" variant="outline" disabled={Boolean(job)} onClick={() =>
              void run("Saving a local project copy…", async () => {
                const name = await saveReviewProject(review);
                setResult(`Saved “${name}”. Open it from Load when ready.`);
              })
            }>Save project copy</Button>
          </div>
          <p className="text-xs text-muted-foreground">Project review files include any attached recordings and samples. Feedback files carry comments only. Author names are entered by reviewers.</p>
          <form onSubmit={submit} className="grid gap-2 border-t pt-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid min-w-0 flex-1 gap-1 text-sm">Author name
                <Input value={author} maxLength={64} required onChange={(event) => setAuthor(event.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">Beat
                <Input type="number" className="w-24" min={1} max={review.beatCount + 1} step="any" value={beat} required
                  onChange={(event) => setBeat(event.target.value)} />
              </label>
              {review.sourceProjectId === projectId && <Button type="button" variant="outline" size="sm"
                onClick={() => setBeat(String(Math.min(review.beatCount + 1, Math.max(1, Math.round(audio.positionBeats() * 4) / 4 + 1))))}>
                Use playhead
              </Button>}
            </div>
            <label className="grid gap-1 text-sm">Comment
              <Textarea value={note} maxLength={1000} required onChange={(event) => setNote(event.target.value)} />
            </label>
            <Button type="submit" size="sm" className="justify-self-start" disabled={Boolean(job) || !author.trim() || !note.trim()}>Add comment</Button>
          </form>
          {review.comments.length > 0 && <ol aria-label="Review comments" className="space-y-2">
            {review.comments.map((entry) => <li key={entry.id} className="rounded border p-2">
              <p className="break-words text-xs text-muted-foreground">{entry.author} · Beat {entry.beat}</p>
              <p className="whitespace-pre-wrap break-words text-sm">{entry.text}</p>
            </li>)}
          </ol>}
        </>}
        <p role="status" className="text-sm text-muted-foreground">{job || result || (loading ? "Reading local reviews…" : "")}</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </>}
      </DialogContent>
    </Dialog>
  );
}
