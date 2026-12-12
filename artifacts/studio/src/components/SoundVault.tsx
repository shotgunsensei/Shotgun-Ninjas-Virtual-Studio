import { useEffect, useMemo, useRef, useState } from "react";
import * as Tone from "tone";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { audio } from "../lib/audio/engine";
import { isPitchedVaultAsset, VAULT_ASSETS, renderVaultAudio, searchVault, vaultFile, vaultWaveform, vaultWav, type VaultAsset } from "../lib/creative/vault";
import { VAULT_DRAG_TYPE } from "../lib/creative/vaultDrag";
import { insertVaultAsset } from "../lib/creative/vaultArrangement";
import { downloadBlob } from "../lib/export/download";
import { useStore } from "../store";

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
  const [prefs, setPrefs] = useState(preferences);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [genre, setGenre] = useState("");
  const [view, setView] = useState("all");
  const [selectedId, setSelected] = useState<string>(VAULT_ASSETS[0]!.id);
  const [tempoSync, setTempoSync] = useState(true);
  const [pitch, setPitch] = useState(0);
  const [collection, setCollection] = useState("");
  const [customTag, setCustomTag] = useState("");
  const [preview, setPreview] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const player = useRef<Tone.Player | undefined>(undefined);
  const job = useRef(0);

  const visible = useMemo(() => {
    const rows = searchVault(query, kind, genre, prefs.tags);
    if (view === "favorites") return rows.filter(asset => prefs.favorites.includes(asset.id));
    if (view === "recent") return rows.filter(asset => prefs.recent.includes(asset.id)).sort((a, b) => prefs.recent.indexOf(a.id) - prefs.recent.indexOf(b.id));
    if (view === "recommended") return rows.filter(asset => asset.bpm).sort((a, b) => Math.abs(a.bpm! - bpm) - Math.abs(b.bpm! - bpm));
    if (view.startsWith("collection:")) return rows.filter(asset => prefs.collections.find(item => item.name === view.slice(11))?.items.includes(asset.id));
    return rows;
  }, [bpm, genre, kind, prefs, query, view]);
  const selected = visible.find(asset => asset.id === selectedId) ?? visible[0];
  const sourceBpm = selected?.bpm ?? 120;
  const previewBpm = tempoSync && selected?.bpm ? bpm : sourceBpm;
  const pitched = selected && isPitchedVaultAsset(selected);
  const transpose = pitched ? pitch : 0;
  const previewable = selected && selected.recipe.type !== "effect";
  const waveform = useMemo(() => previewable ? vaultWaveform(renderVaultAudio(selected, sourceBpm, 0)) : [], [selected, sourceBpm, previewable]);

  function stop() {
    job.current++;
    player.current?.dispose();
    player.current = undefined;
  }

  useEffect(() => { stop(); setPreview(false); return stop; }, [selected?.id, previewBpm, transpose, panic]);

  function persist(next: Preferences) {
    setPrefs(next);
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { setError("Vault preferences could only be saved for this tab."); }
  }

  function remember(id: string) { persist({ ...prefs, recent: [id, ...prefs.recent.filter(item => item !== id)].slice(0, 50) }); }
  function act(operation: () => void) {
    setError("");
    try { operation(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Sound Vault operation failed."); }
  }

  async function audition(asset: VaultAsset) {
    setError("");
    if (preview) { stop(); setPreview(false); return; }
    const id = ++job.current;
    setPreview(true);
    try {
      await audio.unlock();
      const buffer = await Tone.getContext().decodeAudioData(vaultWav(renderVaultAudio(asset, previewBpm, transpose)));
      if (id !== job.current) return;
      const voice = new Tone.Player({ url: buffer, loop: asset.recipe.type === "audio-loop" });
      player.current = voice;
      voice.volume.value = -5;
      audio.connectToMaster(voice);
      voice.onstop = () => {
        if (id !== job.current) return;
        player.current = undefined;
        voice.dispose();
        setPreview(false);
      };
      voice.start(Tone.now() + .02);
    } catch (cause) {
      if (id !== job.current) return;
      stop(); setPreview(false); setError(cause instanceof Error ? cause.message : "Audio preview failed.");
    }
  }

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto p-4" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
      onCloseAutoFocus={event => { if (returnFocus?.isConnected) { event.preventDefault(); returnFocus.focus({ preventScroll: true }); } }}>
      <DialogHeader><DialogTitle>Sound Vault catalog</DialogTitle><DialogDescription>Find original sounds, MIDI phrases, and presets for this project.</DialogDescription></DialogHeader>
      <div className="grid gap-2">
        <label className="grid gap-1 text-sm">Search catalog<Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Name, instrument, key, BPM, license or tag" /></label>
        <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Content type<select className="min-h-9 min-w-0 rounded border bg-background px-2" value={kind} onChange={event => setKind(event.target.value)}>
          <option value="">All content</option>{categories.map(type => <option key={type} value={type}>{categoryNames[type]}</option>)}</select></label>
        <label className="grid gap-1 text-sm">Genre<select className="min-h-9 min-w-0 rounded border bg-background px-2" value={genre} onChange={event => setGenre(event.target.value)}>
          <option value="">All genres</option>{genres.map(group => <option key={group}>{group}</option>)}</select></label>
        </div>
        <label className="grid gap-1 text-sm">View<select aria-label="View" className="min-h-9 min-w-0 rounded border bg-background px-2" value={view} onChange={event => setView(event.target.value)}>
          <option value="all">All sounds</option><option value="favorites">Favorites</option><option value="recent">Recently used</option><option value="recommended">Closest to project tempo</option>
          {prefs.collections.map(item => <option key={item.name} value={`collection:${item.name}`}>{item.name}</option>)}</select></label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <ul aria-label="Catalog results" className="max-h-64 space-y-1 overflow-y-auto">
          {visible.map(asset => <li key={asset.id}>
            <button type="button" aria-pressed={selected?.id === asset.id} onClick={() => setSelected(asset.id)}
              className={`flex min-h-10 w-full min-w-0 flex-col justify-center rounded border px-2 text-left text-sm ${selected?.id === asset.id ? "border-primary bg-primary/10" : ""}`}>
              <span>{asset.name}</span><span className="text-xs text-muted-foreground">{asset.genre} · {categoryNames[asset.recipe.type]}</span>
            </button>
          </li>)}
        </ul>
        {selected ? <fieldset className="grid min-w-0 gap-2 rounded border px-3 pb-3">
          <legend className="px-1 text-sm font-medium">{selected.name}</legend>
          <p className="text-xs text-muted-foreground">{selected.instrument} · {selected.mood}{selected.bpm ? ` · ${selected.bpm} BPM` : ""}{selected.key ? ` · ${selected.key}` : ""} · {selected.license}</p>
          <p className="text-xs text-muted-foreground">{selected.creator} · {selected.pack}</p>
          {waveform.length > 0 && <div role="img" aria-label={`${selected.name} preview waveform`} className="flex h-10 items-center gap-0.5 rounded bg-muted px-1">
            {waveform.map((peak, i) => <span key={i} className="min-w-0 flex-1 bg-primary/80" style={{ height: `${Math.max(4, peak * 100)}%` }} />)}
          </div>}
          {selected.bpm && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={tempoSync} onChange={event => setTempoSync(event.target.checked)} />Preview at project tempo ({bpm} BPM)</label>}
          {pitched && <label className="flex flex-wrap items-center gap-2 text-xs">Transpose preview and insert (semitones)<Input type="number" className="w-20" min={-12} max={12} value={pitch} onChange={event => setPitch(Math.max(-12, Math.min(12, Math.round(Number(event.target.value)) || 0)))} /></label>}
          <div className="flex flex-wrap gap-2">
            {previewable && <Button type="button" size="sm" variant="outline" onClick={() => void audition(selected)}>{preview ? "Stop preview" : "Preview"}</Button>}
            <Button type="button" size="sm" onClick={() => act(() => { insertVaultAsset(selected, undefined, transpose); remember(selected.id); onClose(); })}>{selected.recipe.type === "effect" ? "Apply to selected track" : "Add to project"}</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => act(() => {
              const file = vaultFile(selected);
              downloadBlob(new Blob([file.bytes], { type: file.type }), `${selected.id}.${file.extension}`); remember(selected.id); setStatus(`Downloaded ${selected.name} (${file.bytes.byteLength.toLocaleString()} bytes).`);
            })}>Download</Button>
            <Button type="button" size="sm" variant="outline" aria-pressed={prefs.favorites.includes(selected.id)} onClick={() => persist({ ...prefs,
              favorites: prefs.favorites.includes(selected.id) ? prefs.favorites.filter(id => id !== selected.id) : [...prefs.favorites, selected.id],
            })}>{prefs.favorites.includes(selected.id) ? "Remove favorite" : "Favorite"}</Button>
          </div>
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); const tag = customTag.trim(); if (!tag) return;
            persist({ ...prefs, tags: { ...prefs.tags, [selected.id]: [...new Set([...(prefs.tags[selected.id] ?? []), tag])].slice(-20) } }); setCustomTag(""); }}>
            <label className="grid min-w-24 flex-1 gap-1 text-xs">Custom tag<Input value={customTag} maxLength={32} onChange={event => setCustomTag(event.target.value)} /></label>
            <Button size="sm" variant="outline" disabled={!customTag.trim()}>Add tag</Button>
          </form>
          {prefs.tags[selected.id]?.length ? <div className="flex flex-wrap gap-1">{prefs.tags[selected.id]!.map(tag => <button key={tag} type="button" className="rounded border px-2 text-xs" aria-label={`Remove tag ${tag}`} onClick={() => persist({ ...prefs, tags: { ...prefs.tags, [selected.id]: prefs.tags[selected.id]!.filter(item => item !== tag) } })}>{tag} ×</button>)}</div> : null}
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); const name = collection.trim(); if (!name) return;
            const prior = prefs.collections.find(item => item.name === name);
            const items = [...new Set([...(prior?.items ?? []), selected.id])];
            if (prior) persist({ ...prefs, collections: prefs.collections.map(item => item === prior ? { name, items } : item) });
            else if (prefs.collections.length < 32) persist({ ...prefs, collections: [...prefs.collections, { name, items }] });
            else { setError("This browser already has 32 Vault collections."); return; }
            setCollection(""); setStatus(`Saved ${selected.name} to ${name}.`); }}>
            <label className="grid min-w-24 flex-1 gap-1 text-xs">Collection name<Input value={collection} maxLength={48} onChange={event => setCollection(event.target.value)} /></label>
            <Button size="sm" variant="outline" disabled={!collection.trim()}>Add to collection</Button>
          </form>
          {view.startsWith("collection:") && <Button type="button" size="sm" variant="outline" className="justify-self-start" onClick={() => persist({ ...prefs,
            collections: prefs.collections.map(item => item.name === view.slice(11) ? { ...item, items: item.items.filter(id => id !== selected.id) } : item),
          })}>Remove from collection</Button>}
        </fieldset> : <p className="rounded border p-3 text-sm text-muted-foreground">No sounds match these filters.</p>}
      </div>
      {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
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
