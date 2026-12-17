import { useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import { loadPack, packs } from "../lib/creative/factoryBanks";
import { groups } from "../lib/creative/ensembles";
import { getStore } from "../store";

export function VaultPacks({ close }: { close(): void }) {
  const [choice, setChoice] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => pending.current?.abort(), []);
  async function add() {
    const controller = pending.current = new AbortController();
    const timeout = setTimeout(() => controller.abort(),120000);
    setBusy(true);
    setError("");
    try {
      await loadPack(choice,controller.signal);
      getStore().setStatus("Added "+packs[choice]+". Undo to remove.", "info");
      close();
    } catch (cause) {
      setError(controller.signal.aborted ? "Load stopped. No tracks added." : (cause as Error).message);
    } finally {
      clearTimeout(timeout);
      setBusy(false);
    }
  }
  return <details className="text-sm"><summary className="cursor-pointer text-primary">Arrangements, playable instruments and kits</summary>
    <div className="grid gap-2 py-2">
      <select className="min-h-9 min-w-0 rounded border bg-background px-2" aria-label="Studio pack" disabled={busy} value={choice} onChange={e => setChoice(Number(e.target.value))}>
        {packs.map((label,i)=><option key={label} value={i}>{label}</option>)}
      </select>
      <p className="text-xs text-muted-foreground">{choice < groups.length ? "Adds three editable tracks from bar 1 at your project tempo. Turn off looping to hear the full arrangement." :
        choice < groups.length+2 ? "VSCO 2 CE · Versilian Studios · CC0. Downloads two velocity layers with alternating takes for the original playing range." :
        choice === packs.length-2 ? "Ivy Audio · VSCO 2 CE · CC0. Loads 14 upright piano recordings from Afterglow." :
        choice === packs.length-1 ? "Versilian Studios · CC0. Loads 13 short cello notes in two velocity layers from Afterglow." :
        "Stargate · CC0. Loads seven recorded pads on a new drum track. Other pads keep the electronic kit."}</p>
      {busy ? <Button onClick={() => pending.current?.abort()}>Cancel download</Button> :
        <Button size="sm" onClick={() => void add()}>Add pack to project</Button>}
      {error && <p role="alert">{error}</p>}
    </div></details>;
}
