import { Play, Square, Star } from "lucide-react";
import type { MixSource } from "../lib/creative/recordedMix";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as Tone from "tone";
import { GenreScores } from "./GenreScores";
import type { Project } from "../types";
import { ReferenceSessions } from "./ReferenceSessions";
import { fetchSession, sessions } from "../lib/creative/referenceSessions";
import { describeSaveError, saveLibraryProject } from "../lib/storage/db";
import { searchBanks, bankForPreview, bankId, type Bank } from "../lib/creative/bankIndex";
import { ShogunGrand } from "./ShogunGrand";
import { VaultPacks } from "./VaultPacks";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { audio } from "../lib/audio/engine";
import { MAX_INSTRUMENT_PCM_BYTES } from "../lib/audio/multisampleDefinition";
import { isPitchedVaultAsset, VAULT_ASSETS, renderVaultAudio, searchVault, vaultFile, vaultWaveform, vaultWav, type VaultAsset } from "../lib/creative/vault";
import { VAULT_DRAG_TYPE } from "../lib/creative/vaultDrag";
import { insertVaultAsset } from "../lib/creative/vaultArrangement";
import { downloadBlob } from "../lib/export/download";
import { getStore, useStore } from "../store";
import { loadRecordingCatalog, searchRecordings, type VaultRecording } from "../lib/creative/recordingCatalog";
import { mixPreview, loadMixPreview } from "../lib/creative/mixAudition";
import { startGridPreview } from "../lib/creative/vaultSync";
import { fetchRecording, insertRecording, fitLoop, gridFor } from "../lib/creative/recordings";

type Sound = VaultAsset | VaultRecording;
const pageSize = 32;
const isRecording = (asset: Sound): asset is VaultRecording => "sha256" in asset;

// Browser decoding cannot be aborted once started. Serialize it across
// dialog reopens without holding previous buffers while new requests wait.
let decoding: Promise<void> | undefined;
async function decodeRecording(asset: VaultRecording, blob: Blob, current: () => boolean) {
  while (decoding) await decoding;
  if (!current()) return;
  const context = Tone.getContext();
  if (Math.ceil(asset.durationSec * context.sampleRate) * asset.channels * 4 > MAX_INSTRUMENT_PCM_BYTES) {
    throw new Error("Preview is too large at this device’s sample rate. Download the original WAV to listen.");
  }
  const task = blob.arrayBuffer().then(bytes => current() ? context.decodeAudioData(bytes) : undefined);
  decoding = task.then(() => {}, () => {});
  try { return await task; }
  finally { decoding = undefined; }
}

interface Preferences {
  favorites: string[];
  recent: string[];
  tags: Record<string, string[]>;
  collections: { name: string; items: string[] }[];
}
const key = "studio.sound-vault.v1";
const empty: Preferences = { favorites: [], recent: [], tags: {}, collections: [] };
const categories = [...new Set(VAULT_ASSETS.map(asset => asset.recipe.type))];
const genres = [...new Set(VAULT_ASSETS.map(asset => asset.genre))].sort();
const categoryNames = { "one-shot": "One-shots", "audio-loop": "Audio loops", "drum-pattern": "Drum MIDI", melody: "Melody MIDI", chords: "Chord MIDI", instrument: "Instrument presets", effect: "Effect presets" };

function preferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null") as Preferences | null;
    if (value && Array.isArray(value.favorites) && Array.isArray(value.recent) && Array.isArray(value.collections) && value.tags) return value;
  } catch { /* Storage can be disabled or cleared. */ }
  return empty;
}

export function SoundVault({ onClose, returnFocus }: { onClose: () => void; returnFocus?: HTMLElement | null }) {
  const bpm = useStore(state => state.project.bpm);
  const panic = useStore(state => state.panicRevision);
  const revision = useStore(state => state.projectLoadRevision);
  const [recordings, setRecordings] = useState<VaultRecording[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [retry, setRetry] = useState(0);
  const [source, setSource] = useState("");
  const [page, setPage] = useState(0);
  const [prefs, setPrefs] = useState(preferences);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [genre, setGenre] = useState("");
  const [view, setView] = useState("all");
  const [selectedId, setSelected] = useState<string>(VAULT_ASSETS[0]!.id);
  const [fitId,setFitId]=useState("");
  const [tempoSync, setTempoSync] = useState(true);
  const [pitch, setPitch] = useState(0);
  const [collection, setCollection] = useState("");
  const [customTag, setCustomTag] = useState("");
  const [listening, setListening] = useState<string>();
  const [sessionStatus, showSession] = useState("");
  const [operation, setOperation] = useState<"session" | "copy" | "score" | "loading-preview" | "preview" | "add" | "download" | null>(null);
  const preview = operation === "loading-preview" || operation === "preview";
  const transferring = operation !== null && operation !== "preview";
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const player = useRef<Tone.Player | undefined>(undefined);
  const job = useRef<AbortController | undefined>(undefined);
  const results = useRef<HTMLUListElement>(null);
  const latestPrefs = useRef(prefs);

  useEffect(() => {
    let active = true;
    setCatalogError("");
    loadRecordingCatalog().then(items => {
      if (active) setRecordings(items);
    }, cause => {
      if (active) setCatalogError(cause instanceof Error && /^(Open Studio|Recording index changed)/.test(cause.message)
        ? cause.message : "Recordings unavailable. Check your connection or use Studio Originals.");
    });
    return () => { active = false; };
  }, [retry]);

  const sources = useMemo(() => [...new Set(recordings.map(item => item.collection))], [recordings]);
  const [reveal,setReveal] = useState<{key:Bank}>();
  const banks = useMemo(()=>searchBanks(query,kind,source,genre,view,prefs),[query,kind,source,genre,view,prefs]);
  const visible = useMemo(() => {
    if(kind==="bank") return [];
    const rows: Sound[] = !source || source === "originals" ? searchVault(query, kind, genre, prefs.tags) : [];
    if (!genre && source !== "originals") rows.push(...searchRecordings(recordings, query, kind, source, prefs.tags));
    if (view === "favorites") return rows.filter(asset => prefs.favorites.includes(asset.id));
    if (view === "recent") return rows.filter(asset => prefs.recent.includes(asset.id)).sort((a, b) => prefs.recent.indexOf(a.id) - prefs.recent.indexOf(b.id));
    if (view === "recommended") return rows.filter(asset => asset.bpm).sort((a, b) => Math.abs(a.bpm! - bpm) - Math.abs(b.bpm! - bpm));
    if (view.startsWith("collection:")) return rows.filter(asset => prefs.collections.find(item => item.name === view.slice(11))?.items.includes(asset.id));
    return rows;
  }, [bpm, genre, kind, prefs, query, recordings, source, view]);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / pageSize) - 1));
  const offset = currentPage * pageSize;
  const rows = visible.slice(offset, offset + pageSize);
  const selected = rows.find(asset => asset.id === selectedId) ?? rows[0];
  const recorded = selected && isRecording(selected);
  const sourceBpm = selected?.bpm ?? 120;
  const grid=recorded && selected.kind==="loop"?gridFor(selected):undefined;
  const canFit=recorded && !!grid && !!selected.bpm && selected.bpm!==bpm && typeof Worker!=="undefined" && typeof OfflineAudioContext!=="undefined";
  const inRange=sourceBpm/bpm>=.5 && sourceBpm/bpm<=2;
  const fit=canFit && inRange && selected.id===fitId;
  const previewBpm = fit || (!recorded && tempoSync && selected?.bpm) ? bpm : sourceBpm;
  const pitched = selected && !recorded && isPitchedVaultAsset(selected);
  const transpose = pitched ? pitch : 0;
  const previewable = selected && (recorded || selected.recipe.type !== "effect");
  const waveform = useMemo(() => !previewable ? [] : recorded ? selected.peaks :
    vaultWaveform(renderVaultAudio(selected, sourceBpm, 0)), [selected, recorded, sourceBpm, previewable]);

  function stop() {
    setListening(undefined);
    job.current?.abort();
    job.current = undefined;
    player.current?.dispose();
    player.current = undefined;
  }

  useLayoutEffect(() => {
    setOperation(null); setError(""); setStatus(""); showSession("");
    return stop;
  }, [selected?.id, previewBpm, transpose, panic, revision, bpm]);
  useLayoutEffect(() => { if (results.current) results.current.scrollTop = 0; }, [query, kind, genre, source, view, currentPage]);

  function persist(next: Preferences) {
    latestPrefs.current = next;
    setPrefs(next);
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { setError("Vault preferences could only be saved for this tab."); }
  }

  function toggleFavorite(id:string) {
    const latest=latestPrefs.current;
    persist({...latest,favorites:latest.favorites.includes(id)?latest.favorites.filter(item=>item!==id):[...latest.favorites,id]});
  }
  function saveToCollection(id:string,name:string){
    const latest=latestPrefs.current;
    const prior=latest.collections.find(item=>item.name===name);
    const items=[...new Set([...(prior?.items??[]),id])];
    if(!prior && latest.collections.length>=32){
      setError("This browser already has 32 Vault collections.");
      return false;
    }
    persist({...latest,collections:prior?latest.collections.map(item=>item===prior?{name,items}:item):[...latest.collections,{name,items}]});
    setError("");
    return true;
  }
  function remember(id: string) {
    const latest = latestPrefs.current;
    persist({ ...latest, recent: [id, ...latest.recent.filter(item => item !== id)].slice(0, 50) });
  }
  function stopScore() {
    if (operation === "score") { stop(); setOperation(null); }
  }

  async function auditionPack(source: MixSource, mixed: boolean) {
    const item = mixPreview(source, mixed);
    if (!item || operation) return;
    stop();
    setError("");
    if (listening === item.file) return;
    if (getStore().state.isRecording || getStore().state.countingIn) {
      setError("Finish recording before previewing.");
      return;
    }
    setListening(item.file);
    const controller = job.current = new AbortController();
    const { signal } = controller;
    const generation = audio.getSilenceGeneration();
    try {
      await audio.unlock();
      signal.throwIfAborted();
      const bytes = await loadMixPreview(item,signal);
      const buffer = await Tone.getContext().decodeAudioData(bytes);
      if (signal.aborted) return;
      if (generation !== audio.getSilenceGeneration()) return stop();
      if (Math.abs(buffer.duration-item.frames/item.sampleRate) > .001)
        throw Error("Unexpected preview duration.");
      const voice = player.current = new Tone.Player({url:buffer});
      audio.connectToMaster(voice);
      voice.volume.value = -5;
      voice.onstop = () => {
        if (!signal.aborted && player.current === voice) stop();
      };
      voice.start(Tone.now()+.02);
      remember(bankId(bankForPreview(source)));
    } catch (cause) {
      if (signal.aborted) return;
      stop();
      setError(cause instanceof Error ? cause.message : "Could not play recording.");
    }
  }

  function stopSession() {
    if (operation === "session") { stop(); setOperation(null); }
    showSession("");
  }

  async function runSession(index: number, action: "preview" | "save" | "download") {
    if (operation) return;
    if (action === "preview") {
      showSession("");
      await previewScore(index);
      return;
    }
    stop();
    setError(""); setStatus("");
    const item = sessions[index];
    const controller = job.current = new AbortController();
    const {signal} = controller;
    setOperation("copy");
    showSession("Checking session…");
    try {
      const { project, bytes } = await fetchSession(item, signal);
      if (signal.aborted) return;
      if (action === "save") {
        await saveLibraryProject(project);
        if (!signal.aborted) showSession("Saved " + project.name + " separately. Open it from Load → Your projects.");
      } else {
        downloadBlob(new Blob([bytes], {type:"application/json"}),item.file);
        showSession("Downloaded " + project.name + ".");
      }
    } catch (error) {
      if (!signal.aborted) showSession(error instanceof Error ? error.message : describeSaveError(error));
    } finally {
      if (job.current === controller) setOperation(null);
    }
  }

  async function previewScore(source: Project | number) {
    if (operation || getStore().state.isRecording || getStore().state.countingIn) {
      setError("Finish recording or the current transfer before previewing.");
      return;
    }
    stop();
    setError("");
    setStatus("");
    const controller = job.current = new AbortController();
    const generation = audio.getSilenceGeneration();
    const {signal} = controller;
    setOperation(typeof source === "number" ? "session" : "score");
    try {
      await audio.unlock();
      signal.throwIfAborted();
      const project = typeof source === "number" ? (await fetchSession(sessions[source], signal)).project : source;
      const {renderProjectPcm} = await import("../lib/audio/export");
      if (signal.aborted) return;
      const {buffer,startFrame} = await renderProjectPcm(project, {customStartBeat:24,customEndBeat:32,tailSeconds:.35,signal});
      if (signal.aborted || generation !== audio.getSilenceGeneration()) return;
      const voice = new Tone.Player({url:buffer});
      player.current = voice;
      voice.volume.value = -5;
      audio.connectToMaster(voice);
      voice.onstop = () => {
        if (signal.aborted) return;
        player.current = undefined;
        voice.dispose();
        setOperation(null);
      };
      voice.start(Tone.now()+.02,startFrame/buffer.sampleRate);
    } catch (error) {
      if (!signal.aborted) {
        stop();
        setOperation(null);
        if (typeof source === "number") showSession((error as Error).message);
        else setError((error as Error).message);
      }
    } finally {
      if (job.current === controller && !player.current) setOperation(null);
    }
  }

  async function run(asset: Sound, action: "preview" | "add" | "download", loopMidi = false) {
    stop();
    setError(""); setStatus(""); setOperation(null);
    if (preview && action === "preview") return;
    const { isRecording: capturing, countingIn } = getStore().state;
    if (action === "add" && (capturing || countingIn)) {
      setError("Finish recording before adding an asset.");
      return;
    }
    const controller = job.current = new AbortController();
    const { signal } = controller;
    const generation = audio.getSilenceGeneration();
    const current = () => !signal.aborted && getStore().state.projectLoadRevision === revision
      && (action !== "preview" || generation === audio.getSilenceGeneration());
    setOperation(action === "preview" && isRecording(asset) ? "loading-preview" : action);
    try {
      const beat = action === "add" ? audio.positionBeats() : 0;
      if (action === "preview") await audio.unlock();
      if (!current()) return;
      const wav = isRecording(asset) ? await fetchRecording(asset, signal) : undefined;
      if (!current()) return;
      const fitted = action!=="download" && fit && isRecording(asset) ? await fitLoop(asset,wav!,bpm,signal) : undefined;
      if (!current()) return;
      if (action === "add") {
        if (isRecording(asset)) insertRecording(asset, wav!, { beat, fitted });
        else insertVaultAsset(asset, undefined, transpose, loopMidi);
        remember(asset.id);
        onClose();
        return;
      }
      if (action === "download") {
        if (isRecording(asset)) {
          downloadBlob(wav!, `${asset.name.replace(/[^a-z0-9_-]+/gi, "-")}-${asset.id}.wav`);
        } else {
          const file = vaultFile(asset);
          downloadBlob(new Blob([file.bytes], { type: file.type }), `${asset.id}.${file.extension}`);
        }
        remember(asset.id);
        setStatus(`Downloaded ${asset.name}.`);
        return;
      }
      const buffer = isRecording(asset) ? await decodeRecording(fitted ? {...asset,durationSec:fitted.durationSec}:asset, fitted?.blob??wav!, current) :
        await Tone.getContext().decodeAudioData(vaultWav(renderVaultAudio(asset, previewBpm, transpose)));
      if (!buffer || !current()) return;
      const loop = isRecording(asset) ? asset.kind === "loop" : asset.recipe.type === "audio-loop";
      const voice = new Tone.Player({ url: buffer, loop });
      player.current = voice;
      voice.volume.value = -5;
      audio.connectToMaster(voice);
      voice.onstop = () => {
        if (signal.aborted) return;
        player.current = undefined;
        voice.dispose();
        setOperation(null);
      };
      const beats = isRecording(asset)
        ? grid && grid.downbeatFrame === 0 ? grid.bars * grid.timeSignature[0] : 0
        : asset.recipe.type === "audio-loop" ? asset.recipe.beats : 0;
      const aligned = loop && previewBpm === bpm && startGridPreview(voice, beats, bpm, signal, () => {
        if (player.current !== voice) return;
        stop();
        setOperation(null);
        setStatus("");
      });
      if (aligned) setStatus("Playing on the project grid.");
      else voice.start(Tone.now() + .02);
      setOperation("preview");
    } catch (cause) {
      if (!current()) return;
      stop(); setOperation(null);
      setError(cause instanceof Error ? cause.message : "Sound Vault operation failed.");
    } finally {
      if (job.current === controller && !player.current) setOperation(null);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto p-4" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
      onCloseAutoFocus={event => { if (returnFocus?.isConnected) { event.preventDefault(); returnFocus.focus({ preventScroll: true }); } }}>
      <DialogHeader><DialogTitle>Sound Vault catalog</DialogTitle><DialogDescription>{VAULT_ASSETS.length} Studio Originals{recordings.length > 0 && ` · ${recordings.length} recordings`}. Audio loads only for preview, download or use in a project.</DialogDescription></DialogHeader>
      <div className="grid gap-2" onChange={() => { setPage(0); setSelected(""); }}>
        <label className="grid gap-1 text-sm">Search catalog<Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Name, key, BPM or tag" /></label>
        <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-sm">Content type<select className="min-h-9 min-w-0 rounded border bg-background px-2" value={kind} onChange={event => setKind(event.target.value)}>
          <option value="">All content</option><option value="bank">Playable instruments</option>{categories.map(type => <option key={type} value={type}>{categoryNames[type]}</option>)}</select></label>
        <label className="grid gap-1 text-sm">Genre<select className="min-h-9 min-w-0 rounded border bg-background px-2" disabled={!!source && source !== "originals"} value={genre} onChange={event => setGenre(event.target.value)}>
          <option value="">All genres</option>{genres.map(group => <option key={group}>{group}</option>)}</select></label>
        <label className="grid gap-1 text-sm">Sound source<select className="min-h-9 min-w-0 rounded border bg-background px-2" value={source}
          onChange={event => { setSource(event.target.value); if (event.target.value !== "originals") setGenre(""); }}>
          <option value="">All sources</option><option value="originals">Studio Originals</option>
          <option value="recordings">All recordings</option>
          {sources.map(group => <option key={group} value={group}>{group}</option>)}</select></label>
        <label className="grid gap-1 text-sm">View<select aria-label="View" className="min-h-9 min-w-0 rounded border bg-background px-2" value={view} onChange={event => setView(event.target.value)}>
          <option value="all">All sounds</option><option value="favorites">Favorites</option><option value="recent">Recently used</option><option value="recommended">Closest to project tempo</option>
          {prefs.collections.map(item => <option key={item.name} value={`collection:${item.name}`}>{item.name}</option>)}</select></label>
        </div>
      </div>
      {banks.length>0 && <section aria-label="Matching playable instruments" className="min-w-0 space-y-2">
        <h3 className="text-sm font-medium text-sky-300">Playable instruments · {banks.length}</h3>
        <ul className="grid max-h-56 gap-1 overflow-y-auto p-1 sm:grid-cols-2">
          {banks.map(bank=>{
            const snippet=mixPreview(bank.source,false);
            const playing=!!snippet&&listening===snippet.file;
            const height=Math.max(1,...(snippet?.peaks??[]));
            return <li key={bank.id} className="flex min-w-0 items-center rounded-md bg-foreground/5 only:col-span-full">
            {snippet&&<button type="button" className="grid size-10 shrink-0 place-items-center rounded text-sky-300 hover:bg-sky-400/10"
               aria-label={(playing?"Stop sample ":"Preview sample ")+bank.name} disabled={!!operation} onClick={()=>void auditionPack(bank.source,false)}>
               {playing?<Square className="size-4" fill="currentColor"/>:<Play className="size-4" fill="currentColor"/>}
            </button>}
            <button type="button" aria-label={"Open "+bank.name} className="grid min-w-0 flex-1 gap-1 rounded px-2 py-2 text-left hover:bg-sky-400/10"
              onClick={()=>setReveal({key:bank.key})}>
              <strong className="text-sm">{bank.name}</strong>
              <span className="text-xs text-muted-foreground">{bank.family} · {bank.title}</span>
            </button>
            {snippet&&<svg aria-hidden="true" viewBox="0 0 240 60" className={"hidden h-8 w-16 shrink-0 sm:block "+(playing?"text-amber-300":"text-sky-300/75")}>
              {snippet.peaks.map((v,i)=> <rect key={i} x={i*3} width="2" y={30-v*30/height} height={Math.max(1,v*60/height)} fill="currentColor"/>)}
            </svg>}
            <button type="button" aria-label={"Star "+bank.name} aria-pressed={prefs.favorites.includes(bank.id)}
              onClick={()=>toggleFavorite(bank.id)} className="grid min-h-10 min-w-10 place-items-center rounded text-amber-200"><Star className="size-4" fill={prefs.favorites.includes(bank.id)?"currentColor":"none"}/></button>
            {view.startsWith("collection:")&&<Button type="button" size="sm" variant="ghost" aria-label={"Remove "+bank.name+" from collection"}
              onClick={()=>persist({...prefs,collections:prefs.collections.map(c=>c.name===view.slice(11)?{...c,items:c.items.filter(i=>i!==bank.id)}:c)})}>×</Button>}
          </li>})}
        </ul>
      </section>}
      {error && <p role="alert" className="sticky top-0 z-10 rounded border border-destructive bg-background p-2 text-sm text-destructive">{error}</p>}
      <div className={(query.trim()||kind||genre||source||view!=="all")?"order-last grid min-w-0 gap-2":"grid min-w-0 gap-2"}>
      <ShogunGrand reveal={reveal} favorites={prefs.favorites} toggleFavorite={toggleFavorite}
        collections={prefs.collections} saveToCollection={saveToCollection} remember={remember} close={onClose} playing={listening} audition={auditionPack} blocked={!!operation} />
      <VaultPacks close={onClose} />
      <ReferenceSessions run={runSession} stop={stopSession} busy={operation !== null}
        active={operation === "session"} status={sessionStatus} />
      <GenreScores close={onClose} audition={previewScore} stop={stopScore} previewing={operation === "score"} busy={operation !== null} />
      </div>
      {!recordings.length && (catalogError ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">{catalogError}
        <Button size="sm" variant="outline" onClick={() => setRetry(n => n + 1)}>Retry recordings</Button>
      </div> : <p role="status" className="text-xs">Loading recording index…</p>)}
      {(!!rows.length || !banks.length) && <div className="grid gap-2 sm:grid-cols-2">
        <div className="min-w-0 space-y-1">
        {visible.length > pageSize && <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
          <Button type="button" size="sm" variant="outline" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</Button>
          <span aria-live="polite">{offset + 1}–{offset + rows.length} of {visible.length}</span>
          <Button type="button" size="sm" variant="outline" disabled={offset + rows.length >= visible.length} onClick={() => setPage(currentPage + 1)}>Next</Button>
        </div>}
        <ul ref={results} aria-label="Catalog results" className="max-h-64 space-y-1 overflow-y-auto">
          {rows.map(asset => <li key={asset.id}>
            <button type="button" aria-pressed={selected?.id === asset.id} onClick={() => setSelected(asset.id)}
              className={`flex min-h-10 w-full min-w-0 flex-col justify-center rounded border px-2 text-left text-sm ${selected?.id === asset.id ? "border-primary bg-primary/10" : ""}`}>
              <span>{asset.name}</span><span className="text-xs text-muted-foreground">{isRecording(asset) ? `${asset.collection} · ${asset.kind === "loop" ? "Audio loop" : "Recording"}` : `${asset.genre} · ${categoryNames[asset.recipe.type]}`}</span>
            </button>
          </li>)}
        </ul>
        </div>
        {selected ? <fieldset className="grid min-w-0 gap-2 rounded border px-3 pb-3">
          <legend className="px-1 text-sm font-medium">{selected.name}</legend>
          <p className="text-xs text-muted-foreground">{selected.instrument} · {recorded ? `${selected.durationSec.toFixed(2)} s · ${Math.ceil(selected.bytes / 1024).toLocaleString()} KiB WAV` : selected.mood}{selected.bpm ? ` · ${selected.bpm} BPM` : ""}{selected.key ? ` · ${selected.key}` : ""} · {selected.license}</p>
          <p className="text-xs text-muted-foreground">{selected.creator} · {recorded ? selected.collection : selected.pack}</p>
          {grid && <p className="text-xs font-mono">{grid.bars} bars · 4/4 · {grid.durationFrames.toLocaleString()} frames · {grid.sampleRate/1000} kHz PCM</p>}
          {canFit && (inRange?<label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={fit} onChange={e=>setFitId(e.target.checked?selected.id:"")}/>Fit preview and insert to {bpm} BPM · Keep original muted. Downloads use source tempo.</label>:<p className="text-xs">Tempo fit needs 50–200% of the original duration.</p>)}
          {recorded && <p className="text-xs">{fit?"Pitch-preserving stretch":"Original pitch and tempo"} · <a className="underline" href={`${import.meta.env.BASE_URL}vault/credits/index.txt`} target="_blank" rel="noopener noreferrer">Recording credits</a></p>}
          {waveform.length > 0 && <div role="img" aria-label={`${selected.name} preview waveform`} className="flex h-10 items-center gap-0.5 rounded bg-muted px-1">
            {waveform.map((peak, i) => <span key={i} className="min-w-0 flex-1 bg-primary/80" style={{ height: `${Math.max(4, peak * 100)}%` }} />)}
          </div>}
          {!recorded && selected.bpm && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={tempoSync} onChange={event => setTempoSync(event.target.checked)} />Preview at project tempo ({bpm} BPM)</label>}
          {pitched && <label className="flex flex-wrap items-center gap-2 text-xs">Transpose preview and insert (semitones)<Input type="number" className="w-20" min={-12} max={12} value={pitch} onChange={event => setPitch(Math.max(-12, Math.min(12, Math.round(Number(event.target.value)) || 0)))} /></label>}
          {!recorded && selected.recipe.type === "audio-loop" && <p className="text-xs text-muted-foreground">
            Add the audio or edit the notes on a new instrument track. Both follow project tempo. MIDI uses a Studio instrument and can sound different.
          </p>}
          <div className="flex flex-wrap gap-2">
            {previewable && <Button type="button" size="sm" variant="outline" disabled={transferring && !preview} onClick={() => void run(selected, "preview")}>{preview ? "Stop preview" : "Preview"}</Button>}
            <Button type="button" size="sm" disabled={transferring} onClick={() => void run(selected, "add")}>{!recorded && selected.recipe.type === "effect" ? "Apply to selected track" : "Add to project"}</Button>
            {!recorded && selected.recipe.type === "audio-loop" && <Button type="button" size="sm" variant="outline" disabled={transferring} onClick={() => void run(selected, "add", true)}>Add as MIDI</Button>}
            <Button type="button" size="sm" variant="outline" disabled={transferring} onClick={() => void run(selected, "download")}>Download</Button>
            <Button type="button" size="sm" variant="outline" aria-pressed={prefs.favorites.includes(selected.id)} onClick={() => persist({ ...prefs,
              favorites: prefs.favorites.includes(selected.id) ? prefs.favorites.filter(id => id !== selected.id) : [...prefs.favorites, selected.id],
            })}>{prefs.favorites.includes(selected.id) ? "Remove favorite" : "Favorite"}</Button>
          </div>
          {transferring && operation !== "session" && operation !== "copy" && <div role="status" className="flex items-center gap-2 text-xs">Loading WAV…
            {!preview && <Button size="sm" variant="outline" onClick={() => { stop(); setOperation(null); }}>Cancel</Button>}
          </div>}
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); const tag = customTag.trim(); if (!tag) return;
            persist({ ...prefs, tags: { ...prefs.tags, [selected.id]: [...new Set([...(prefs.tags[selected.id] ?? []), tag])].slice(-20) } }); setCustomTag(""); }}>
            <label className="grid min-w-24 flex-1 gap-1 text-xs">Custom tag<Input value={customTag} maxLength={32} onChange={event => setCustomTag(event.target.value)} /></label>
            <Button size="sm" variant="outline" disabled={!customTag.trim()}>Add tag</Button>
          </form>
          {prefs.tags[selected.id]?.length ? <div className="flex flex-wrap gap-1">{prefs.tags[selected.id]!.map(tag => <button key={tag} type="button" className="rounded border px-2 text-xs" aria-label={`Remove tag ${tag}`} onClick={() => persist({ ...prefs, tags: { ...prefs.tags, [selected.id]: prefs.tags[selected.id]!.filter(item => item !== tag) } })}>{tag} ×</button>)}</div> : null}
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); const name = collection.trim(); if (!name) return;
            if(!saveToCollection(selected.id,name)) return;
            setCollection(""); setStatus(`Saved ${selected.name} to ${name}.`); }}>
            <label className="grid min-w-24 flex-1 gap-1 text-xs">Collection name<Input value={collection} maxLength={48} onChange={event => setCollection(event.target.value)} /></label>
            <Button size="sm" variant="outline" disabled={!collection.trim()}>Add to collection</Button>
          </form>
          {view.startsWith("collection:") && <Button type="button" size="sm" variant="outline" className="justify-self-start" onClick={() => persist({ ...prefs,
            collections: prefs.collections.map(item => item.name === view.slice(11) ? { ...item, items: item.items.filter(id => id !== selected.id) } : item),
          })}>Remove from collection</Button>}
        </fieldset> : <p className="rounded border p-3 text-sm text-muted-foreground">No sounds match these filters.</p>}
      </div>}
      {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
    </DialogContent>
  </Dialog>;
}

/** The compact browser stays draggable while the catalog dialog is closed. */
export function VaultQuickDrag() {
  return <details className="min-w-0 text-xs text-muted-foreground">
    <summary className="cursor-pointer">Drag sounds to tracks</summary>
    <ul className="grid gap-1 pt-1">{VAULT_ASSETS.filter(asset => asset.recipe.type !== "instrument" && asset.recipe.type !== "effect").map(asset => <li key={asset.id}
      draggable onDragStart={event => { event.dataTransfer.setData(VAULT_DRAG_TYPE, asset.id); event.dataTransfer.effectAllowed = "copy"; }}
      className="cursor-grab rounded border px-2 py-1 active:cursor-grabbing">{asset.name}</li>)}</ul>
  </details>;
}
