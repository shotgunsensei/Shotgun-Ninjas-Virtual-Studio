import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { downloadBlob } from "../../lib/export/download";
import { audio } from "../../lib/audio/engine";
import { saveProject } from "../../lib/storage/db";
import {
  cloudFetch, cloudJson, CloudRequestError, hasCloudSession, requestCode, signInCloud, signOutCloud,
  type Account, type Activity, type Role, type Workspace,
} from "../../lib/storage/cloudClient";
import { captureCloudProject, clearCloudBindings, diffCloudProject, readBinding, saveCloudCopy, storeBinding, type Binding, type CloudDocument } from "../../lib/storage/cloudProjects";
import { beginStorageCriticalOperation } from "../../lib/storage/performanceGuards";
import { getStore, useStore } from "../../store";

const roleOptions = ["editor", "contributor", "listener"] as const;
interface Member { userId: string; role: Exclude<Role, "owner">; canCopy: boolean }
type ProjectHead = Workspace & { document: CloudDocument };

export function CloudSessions() {
  const localId = useStore(state => state.project.id);
  const recording = useStore(state => state.isRecording || state.countingIn);
  const [account, setAccount] = useState<Account>();
  const [selected, select] = useState("");
  const [activity, setActivity] = useState<Activity>();
  const [members, setMembers] = useState<Member[]>([]);
  const [binding, setBinding] = useState<Binding>();
  const [error, setError] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [recipient, setRecipient] = useState("");
  const [role, setRole] = useState<Member["role"]>("editor");
  const [allowCopies, setAllowCopies] = useState(true);
  const [issuedCode, setIssuedCode] = useState("");
  const [message, setMessage] = useState("");
  const [anchor, setAnchor] = useState(false);
  const [revision, setRevision] = useState("");
  const [deletion, setDeletion] = useState("");
  const [writeConflict, setWriteConflict] = useState(false);
  const bindingKey = account ? `${account.actor.id}/${localId}` : undefined;
  const workspace = activity?.id === selected ? activity : account?.projects.find(project => project.id === selected);

  async function refreshAccount(nextId?: string) {
    const next = await cloudJson<Account>("/account");
    setAccount(next);
    select(current => next.projects.some(project => project.id === (nextId ?? current)) ? nextId ?? current : next.projects[0]?.id ?? "");
  }

  function run(label: string, operation: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setStatus(label);
    setError("");
    void operation().catch(cause => {
      if (!hasCloudSession()) setAccount(undefined);
      setStatus("");
      setError(cause instanceof Error ? cause.message : "Cloud operation failed. Your local project remains available.");
    }).finally(() => { working.current = false; setBusy(false); });
  }

  useEffect(() => {
    if (hasCloudSession()) run("Connecting to Studio cloud…", async () => { await refreshAccount(); setStatus(""); });
  }, []);

  useEffect(() => {
    let current = true;
    setBinding(undefined);
    if (bindingKey) void readBinding(bindingKey).then(link => { if (current) setBinding(link); }, () => {
      if (current) setError("Cloud link information could not be loaded from this browser.");
    });
    return () => { current = false; };
  }, [bindingKey]);

  useEffect(() => {
    setActivity(undefined);
    setRevision("");
    setMembers([]);
    setIssuedCode("");
    setConnectionError("");
    if (!account || !selected) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let nextPresence = 0;
    async function poll() {
      try {
        if (document.visibilityState !== "hidden") {
          if (Date.now() >= nextPresence) {
            const state = getStore().state;
            nextPresence = Date.now() + 9000;
            await cloudJson(`/projects/${selected}/presence`, "POST", {
              trackId: state.selectedTrackId, beat: audio.positionBeats(),
            }, controller.signal);
          }
          const next = await cloudJson<Activity>(`/projects/${selected}/activity`, "GET", undefined, controller.signal);
          if (!controller.signal.aborted) {
            setActivity(next);
            setConnectionError("");
          }
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setConnectionError(cause instanceof Error ? cause.message : "Cloud connection lost. Local editing is available.");
          if (!hasCloudSession()) { setAccount(undefined); return; }
          if (cause instanceof CloudRequestError && (cause.status === 404 || cause.status === 403)) { setActivity(undefined); return; }
        }
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 3000);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [account?.actor.id, selected]);

  function authenticate(event: FormEvent) {
    event.preventDefault();
    if (!codeSent) {
      run("Requesting email code…", async () => { await requestCode(email); setCodeSent(true); setStatus("Enter the code sent to your email."); });
      return;
    }
    run("Signing in…", async () => { await signInCloud(email, code); await refreshAccount(); setCode(""); setStatus("Signed in to Studio cloud."); });
  }

  function sync(fork: boolean) {
    if (!account || !bindingKey || recording) return;
    const owner = account;
    const key = bindingKey;
    run("Checking project and recording hashes…", async () => {
      const operation = async () => {
        const release = beginStorageCriticalOperation();
        try {
          const current = getStore().state.project;
          if (current.id !== localId) throw new Error("The local project changed. Open Cloud Workspace again to sync it.");
          await saveProject(current);
          let link = fork ? undefined : await readBinding(key);
          if (link?.reviewRequired) throw new Error("Save a cloud copy to review merged edits before sending more changes.");
          const workspaceId = link?.workspaceId ?? crypto.randomUUID();
          if (!link || link.creating) {
            link ??= { workspaceId, revision: 0, baseline: {}, creating: true };
            await storeBinding(key, link);
            setBinding(link);
            await cloudJson("/projects", "POST", { id: workspaceId, title: current.name });
            link = { ...link, creating: false };
            await storeBinding(key, link);
          }
          const url = `/projects/${workspaceId}`;
          const captured = await captureCloudProject(current, owner.maxAssetBytes);
          const wasPending = Boolean(link.pending);
          const changes = link.pending?.changes ?? diffCloudProject(link.baseline, captured.document);
          if (!Object.keys(changes).length) { setStatus("Local project matches its last synced revision."); return; }
          if (!link.pending) {
            const hashes = new Set(Object.values(changes).flatMap(section => Object.values(section?.assets ?? {})));
            let completed = 0;
            for (const hash of hashes) {
              try { await cloudFetch(`${url}/assets/${hash}`, { method: "HEAD" }); }
              catch (cause) {
                if (!(cause instanceof CloudRequestError) || cause.status !== 404) throw cause;
                await cloudFetch(`${url}/assets/${hash}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: captured.blobs.get(hash) }, 60_000);
              }
              setStatus(`Verified ${++completed} of ${hashes.size} recordings.`);
            }
          }
          const pending = link.pending ?? { revision: link.revision, operationId: crypto.randomUUID(), changes, document: captured.document };
          await storeBinding(key, { ...link, pending });
          const answer = await cloudJson<{ revision: number; head: number }>(`${url}/revisions`, "POST", {
            operationId: pending.operationId, baseRevision: pending.revision, changes: pending.changes,
          });
          const reviewRequired = answer.head !== pending.revision + 1 || answer.revision !== answer.head;
          const saved = { workspaceId, revision: answer.revision, baseline: pending.document, reviewRequired };
          await storeBinding(key, saved);
          setBinding(saved);
          setWriteConflict(false);
          await refreshAccount(workspaceId);
          setStatus(reviewRequired ? `Synced revision ${answer.revision}. Save a cloud copy to review your collaborator’s changes.` :
            wasPending ? `Recovered sync of revision ${answer.revision}. Sync again for any newer local edits.` : `Synced revision ${answer.revision}.`);
        } catch (cause) {
          if (cause instanceof CloudRequestError && cause.status === 409 && cause.detail) setWriteConflict(true);
          throw cause;
        } finally { release(); }
      };
      if (navigator.locks) await navigator.locks.request(`studio-cloud:${key}`, operation);
      else await operation();
    });
  }

  function retrieve(targetRevision?: number) {
    if (!workspace || !account) return;
    run("Verifying and saving a local copy…", async () => {
      const url = `/projects/${workspace.id}`;
      const head = await cloudJson<ProjectHead>(`${url}/document${targetRevision === undefined ? "" : `?revision=${targetRevision}`}`);
      const project = await saveCloudCopy(head.document, async digest => (await cloudFetch(`${url}/assets/${digest}`, {}, 60_000)).blob());
      const baseline = await captureCloudProject(project, account.maxAssetBytes);
      await storeBinding(`${account.actor.id}/${project.id}`, { workspaceId: workspace.id, revision: head.revision, baseline: baseline.document });
      setStatus(`Saved revision ${head.revision} as a separate local project. Open it from Load when ready.`);
    });
  }

  function post(event: FormEvent) {
    event.preventDefault();
    run("Sending message…", async () => {
      const current = getStore().state;
      await cloudJson(`/projects/${selected}/messages`, "POST", {
        id: crypto.randomUUID(), message, ...(anchor ? { trackId: current.selectedTrackId, clipId: current.selectedTrackId ? current.selectedClipId : undefined, beat: audio.positionBeats() } : {}),
      });
      setMessage(""); setStatus("Message sent.");
    });
  }

  const label = (id: string | null) => id === account?.actor.id ? "You" : id ? `Member ${id.slice(0, 8)}` : "Former member";
  const canEdit = workspace?.role === "owner" || workspace?.role === "editor";
  const target = activity?.revisions.find(item => String(item.revision) === revision);

  return <div className="grid min-w-0 gap-3">
    {!account ? <form onSubmit={authenticate} className="grid gap-2">
      <label className="grid gap-1 text-sm">Cloud email<Input type="email" value={email} required maxLength={254} readOnly={codeSent} onChange={event => setEmail(event.target.value)} /></label>
      {codeSent && <label className="grid gap-1 text-sm">Email code<Input value={code} autoComplete="one-time-code" inputMode="numeric" required onChange={event => setCode(event.target.value)} /></label>}
      <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy}>{codeSent ? "Sign in" : "Send sign-in code"}</Button>
        {codeSent && <Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => { setCodeSent(false); setCode(""); }}>Use another email or request a new code</Button>}</div>
    </form> : <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="break-all text-xs text-muted-foreground">{account.actor.email}</span>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run("Signing out…", async () => {
          try { await signOutCloud(); } finally { setAccount(undefined); setCodeSent(false); setStatus("Signed out. Local projects remain available."); }
        })}>Sign out</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || recording || binding?.reviewRequired || writeConflict} onClick={() => sync(false)}>{binding ? "Sync local changes" : "Share current project"}</Button>
        {(writeConflict || binding?.reviewRequired) && <Button size="sm" variant="outline" disabled={busy || recording} onClick={() => sync(true)}>Share local version separately</Button>}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run("Refreshing workspaces…", async () => { await refreshAccount(); setStatus(""); })}>Refresh workspaces</Button>
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); run("Joining workspace…", async () => {
        const joined = await cloudJson<Workspace>("/invitations/accept", "POST", { code: inviteCode.trim() });
        await refreshAccount(joined.id); setInviteCode(""); setStatus("Joined workspace.");
      }); }}>
        <label className="grid min-w-24 flex-1 gap-1 text-sm">Invitation code<Input value={inviteCode} maxLength={43} required onChange={event => setInviteCode(event.target.value)} /></label>
        <Button size="sm" variant="outline" disabled={busy}>Join workspace</Button>
      </form>
      {account.projects.length > 0 && <label className="grid gap-1 text-sm">Shared workspace
        <select className="min-h-9 min-w-0 rounded border bg-background px-2" value={selected} disabled={busy} onChange={event => select(event.target.value)}>
          {account.projects.map(project => <option key={project.id} value={project.id}>{project.title} · {project.role}</option>)}
        </select></label>}
      {workspace && <>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Cloud revision {workspace.revision}</span>
          {workspace.id === binding?.workspaceId && workspace.revision > binding.revision && <span className="text-muted-foreground">Newer revision available</span>}
          {workspace.canCopy && workspace.revision > 0 && <Button size="sm" variant="outline" disabled={busy} onClick={() => retrieve()}>Save latest as local copy</Button>}
        </div>
        {activity?.online.length ? <ul aria-label="Online collaborators and cursors" className="space-y-1 text-xs text-muted-foreground">
          {activity.online.map(person => <li key={person.userId}>{label(person.userId)} · {person.beat === null ? "Online" : `Beat ${(person.beat + 1).toFixed(1)}`}{person.trackId ? ` · ${person.trackId}` : ""}</li>)}
        </ul> : null}
        {workspace.role !== "listener" && <form onSubmit={post} className="grid gap-2">
          <label className="grid gap-1 text-sm">Project chat or comment<Textarea value={message} required maxLength={1000} onChange={event => setMessage(event.target.value)} /></label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={anchor} onChange={event => setAnchor(event.target.checked)} />Attach selected track, clip and playhead</label>
          <Button size="sm" className="justify-self-start" disabled={busy}>Send message</Button>
        </form>}
        {activity?.messages.length ? <ol aria-label="Shared project chat" className="max-h-48 space-y-2 overflow-y-auto">
          {[...activity.messages].reverse().map(item => <li key={item.id} className="rounded border p-2 text-sm"><div className="break-words text-xs text-muted-foreground">
            {label(item.authorId)}{item.trackId ? ` · Track ${item.trackId}` : ""}{item.clipId ? ` · Clip ${item.clipId}` : ""}{item.beat === null ? "" : ` · Beat ${item.beat + 1}`}</div>
            <div className="whitespace-pre-wrap break-words">{item.body}</div></li>)}
        </ol> : null}
        {workspace.canCopy && activity?.revisions.length ? <div className="grid gap-2">
          <label className="grid gap-1 text-sm">Revision history<select className="min-h-9 min-w-0 rounded border bg-background" value={revision} onChange={event => setRevision(event.target.value)}>
            <option value="">Choose a revision</option>{activity.revisions.map(item => <option key={item.revision} value={item.revision}>Revision {item.revision} · {label(item.authorId)}{item.revertedRevision ? ` · Undo ${item.revertedRevision}` : ""}</option>)}
          </select></label>
          {target && <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => retrieve(target.revision)}>Save selected revision</Button>
            {canEdit && target.authorId === account.actor.id && !target.revertedRevision && !activity.revisions.some(item => item.revertedRevision === target.revision) &&
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run("Undoing your revision…", async () => {
                await cloudJson(`/projects/${selected}/revisions`, "POST", { operationId: crypto.randomUUID(), baseRevision: workspace.revision, undoRevision: target.revision });
                setStatus("Revision undone in the cloud. Save a local copy to review it.");
              })}>Undo my selected revision</Button>}
            {workspace.role === "owner" && target.revision < workspace.revision && <Button size="sm" variant="outline" disabled={busy} onClick={() => run("Restoring revision…", async () => {
              await cloudJson(`/projects/${selected}/revisions`, "POST", { operationId: crypto.randomUUID(), baseRevision: workspace.revision, restoreRevision: target.revision });
              setStatus("Restored this version as a new cloud revision.");
            })}>Restore as new revision</Button>}
          </div>}
        </div> : null}
        {workspace.role === "owner" && <details className="border-t pt-2"><summary className="cursor-pointer text-sm">Invitations and access</summary>
          <form className="grid gap-2 py-2" onSubmit={event => { event.preventDefault(); run("Creating an invitation…", async () => {
            const result = await cloudJson<{ code: string }>(`/projects/${selected}/invitations`, "POST", { email: recipient, role, canCopy: allowCopies });
            setIssuedCode(result.code); setStatus("Invitation created for this email. It expires in 24 hours.");
          }); }}>
            <label className="grid gap-1 text-sm">Invitee email<Input type="email" value={recipient} required maxLength={254} onChange={event => setRecipient(event.target.value)} /></label>
            <label className="grid gap-1 text-sm">Role<select className="min-h-9 rounded border bg-background" value={role} onChange={event => { const next = event.target.value as Member["role"]; setRole(next); setAllowCopies(next === "editor"); }}>
              {roleOptions.map(option => <option key={option}>{option}</option>)}</select></label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={allowCopies} onChange={event => setAllowCopies(event.target.checked)} />Allow project and recording copies</label>
            <Button size="sm" className="justify-self-start" disabled={busy}>Create invitation code</Button>
            {issuedCode && <label className="grid gap-1 text-sm">Share this code privately<Input value={issuedCode} readOnly onFocus={event => event.target.select()} /></label>}
          </form>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run("Reading workspace access…", async () => {
            const list = await cloudJson<Member[]>(`/projects/${selected}/members`); setMembers(list); setStatus(list.length ? "" : "No members have joined this workspace.");
          })}>List members</Button>
          <ul className="mt-2 space-y-2">{members.map(member => <li key={member.userId} className="flex flex-wrap items-center gap-2 text-xs">
            <span>{label(member.userId)} · {member.role} · {member.canCopy ? "Copies allowed" : "Review only"}</span>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run("Removing workspace access…", async () => {
              await cloudJson(`/projects/${selected}/members/${member.userId}`, "DELETE"); setMembers(list => list.filter(item => item !== member)); setStatus("Access removed.");
            })}>Remove access</Button></li>)}</ul>
        </details>}
      </>}
      <details className="border-t pt-2"><summary className="cursor-pointer text-sm">Cloud data</summary>
        <div className="grid gap-2 py-2"><Button size="sm" variant="outline" className="justify-self-start" disabled={busy} onClick={() => run("Preparing account data…", async () => {
          const data = await cloudJson("/account/export"); downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), "studio-cloud-account.json"); setStatus("Account data downloaded.");
        })}>Download account data</Button>
          <p className="text-xs text-muted-foreground">Deleting cloud data removes your shared workspaces, recordings and messages. Local copies are kept.</p>
          <label className="grid gap-1 text-sm">Type DELETE CLOUD DATA<Input value={deletion} onChange={event => setDeletion(event.target.value)} /></label>
          <Button size="sm" variant="destructive" className="justify-self-start" disabled={busy || deletion !== "DELETE CLOUD DATA"} onClick={() => run("Deleting cloud data…", async () => {
            await cloudJson("/account/data", "DELETE", { confirmation: deletion });
            await clearCloudBindings(account.actor.id);
            setDeletion(""); setBinding(undefined); await refreshAccount(); setStatus("Cloud data deleted. Local projects remain available.");
          })}>Delete cloud data</Button>
        </div>
      </details>
    </>}
    {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {connectionError && connectionError !== error && <p role="alert" className="text-sm text-destructive">{connectionError}</p>}
  </div>;
}
