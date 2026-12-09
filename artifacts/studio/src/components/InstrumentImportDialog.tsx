import { useEffect, useRef, useState } from "react";
import { getStore } from "../store";
import { importSfz, importSoundFont, listSoundFontPresets } from "../lib/audio/instrumentImport";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

type Preset = Awaited<ReturnType<typeof listSoundFontPresets>>[number];

export default function InstrumentImportDialog({
  trackId, projectId, close,
}: { trackId: string; projectId: string; close: () => void }) {
  const [file, setFile] = useState<File>();
  const [folder, setFolder] = useState<File[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [choice, setChoice] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const task = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => task.current?.abort(), []);
  const sfz = file?.name.toLowerCase().endsWith(".sfz");
  const directoryPicker = typeof HTMLInputElement !== "undefined" &&
    "webkitdirectory" in HTMLInputElement.prototype;

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    task.current?.abort();
    const controller = new AbortController();
    task.current = controller;
    setError("");
    setPending(true);
    try {
      await work(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Instrument import failed.");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  function choose(input?: File) {
    task.current?.abort();
    setPending(false);
    setFile(input);
    setFolder([]);
    setPresets([]);
    setChoice(0);
    setError("");
    if (input?.name.toLowerCase().endsWith(".sf2")) {
      void run(async (signal) => {
        const found = await listSoundFontPresets(input, signal);
        signal.throwIfAborted();
        setPresets(found);
      });
    } else if (input && !input.name.toLowerCase().endsWith(".sfz")) {
      setError("Choose an .sfz or .sf2 instrument file.");
    }
  }

  function load() {
    if (!file) return;
    void run(async (signal) => {
      const result = sfz
        ? await importSfz(file, folder, signal)
        : await importSoundFont(file, presets[choice], signal);
      signal.throwIfAborted();
      const store = getStore();
      if (!store.applyImportedInstrument(projectId, trackId, result.instrument, result.samples)) {
        throw new Error("The destination track changed. Open the import dialog from the current track.");
      }
      store.setStatus(`Imported ${result.instrument.definition!.name}`, "info");
      close();
    });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Import multisample instrument</DialogTitle>
          <DialogDescription>
            Choose an SF2 preset or an SFZ with its WAV folder. Imported samples stay with this project.
          </DialogDescription>
        </DialogHeader>
        <label className="grid gap-1 text-sm">
          Instrument file
          <input type="file" accept=".sf2,.sfz" onChange={(event) => choose(event.target.files?.[0])} />
        </label>
        {sfz && (
          <label className="grid gap-1 text-sm">
            {directoryPicker ? "Folder containing the SFZ and WAV files" : "WAV files referenced by the SFZ"}
            <input type="file" {...(directoryPicker ? { webkitdirectory: "" } : { accept: ".wav" })} multiple disabled={pending}
              onChange={(event) => setFolder(Array.from(event.target.files ?? []))} />
          </label>
        )}
        {presets.length > 0 && (
          <label className="grid gap-1 text-sm">
            SoundFont preset
            <select className="rounded border bg-background px-2 py-1" value={choice} disabled={pending}
              onChange={(event) => setChoice(Number(event.target.value))}>
              {presets.map((preset, index) =>
                <option key={`${preset.bank}:${preset.program}`} value={index}>
                  {preset.name} (bank {preset.bank}, program {preset.program})
                </option>)}
            </select>
          </label>
        )}
        {pending && <p role="status" className="text-sm">Reading instrument data…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button type="button" onClick={load} disabled={pending || (sfz ? !folder.length : !presets.length)}
          className="justify-self-end rounded border border-primary/60 px-3 py-2 text-sm disabled:opacity-50">
          Import to track
        </button>
      </DialogContent>
    </Dialog>
  );
}
