import { useEffect, useRef, useState } from "react";
import { getStore } from "../store";
import {
  importSfz,
  importSoundFont,
  listSoundFontPresets,
} from "../lib/audio/instrumentImport";
import { renderInstrument } from "../lib/audio/wasmInstrument";
import { usesDirectInstrument } from "../lib/audio/directTiming";
import { moduleCache } from "../lib/audio/instrumentModules";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

type Preset = Awaited<ReturnType<typeof listSoundFontPresets>>[number];

export default function InstrumentImportDialog({
  trackId,
  projectId,
  close,
}: {
  trackId: string;
  projectId: string;
  close: () => void;
}) {
  const [file, setFile] = useState<File>();
  const [folder, setFolder] = useState<File[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [choice, setChoice] = useState(0);
  const [render, setRender] = useState(false);
  const [direct, setDirect] = useState(false);
  const [progress, setProgress] = useState("");
  const [first, setFirst] = useState(48);
  const [last, setLast] = useState(72);
  const [seconds, setSeconds] = useState(3);
  const [layers, setLayers] = useState(2);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const task = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => task.current?.abort(), []);
  const sfz = file?.name.toLowerCase().endsWith(".sfz");
  const sf2 = file?.name.toLowerCase().endsWith(".sf2");
  const engine = sfz ? "sfizz" : "FluidSynth";
  const count = (last - first + 1) * layers;
  const bytes = count * (44 + 48000 * 6 * seconds);
  const tooLarge = count > 128 || bytes > 48 * 1024 * 1024;
  const invalid =
    render &&
    !direct &&
    sf2 &&
    (tooLarge ||
      first < 0 ||
      last > 127 ||
      last < first ||
      !Number.isInteger(first) ||
      !Number.isInteger(last));
  const directoryPicker =
    typeof HTMLInputElement !== "undefined" &&
    "webkitdirectory" in HTMLInputElement.prototype;

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    task.current?.abort();
    const controller = new AbortController();
    task.current = controller;
    setError("");
    setProgress("");
    setPending(true);
    try {
      await work(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : "Instrument import failed.",
        );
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
    setRender(false);
    setDirect(false);
    setProgress("");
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
      const destination = getStore().state.project.tracks.find(
        (track) => track.id === trackId,
      );
      const checkCapacity = () => {
        if (!direct) return;
        const others = getStore().state.project.tracks.filter(
          (track) => track.id !== trackId && usesDirectInstrument(track),
        );
        if (others.length >= 2)
          throw Error(
            "Two direct instruments are in this project. Freeze a track or use rendered import.",
          );
      };
      checkCapacity();
      const result = render
        ? await (
            direct
              ? (await import("../lib/audio/directInstrument"))
                  .prepareDirectInstrument
              : renderInstrument
          )(
            sfz
              ? { engine: "sfizz", file, folder }
              : {
                  engine: "fluidsynth",
                  file,
                  preset: presets[choice],
                  first,
                  last,
                  layers,
                  seconds,
                },
            signal,
            setProgress,
          )
        : sfz
          ? await importSfz(file, folder, signal)
          : await importSoundFont(file, presets[choice], signal);
      signal.throwIfAborted();
      checkCapacity();
      const store = getStore();
      if (
        store.state.project.tracks.find((track) => track.id === trackId) !==
          destination ||
        !store.applyImportedInstrument(
          projectId,
          trackId,
          result.instrument,
          result.samples,
        )
      ) {
        throw new Error(
          "The destination track changed. Open the import dialog from the current track.",
        );
      }
      store.setStatus(`Imported ${result.instrument.definition!.name}`, "info");
      close();
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Import multisample instrument</DialogTitle>
          <DialogDescription>
            Choose an SF2 preset or an SFZ with its WAV folder. Imported samples
            stay with this project.
          </DialogDescription>
        </DialogHeader>
        <label className="grid gap-1 text-sm">
          Instrument file
          <input
            type="file"
            accept=".sf2,.sfz"
            onChange={(event) => choose(event.target.files?.[0])}
          />
        </label>
        {sfz && (
          <label className="grid gap-1 text-sm">
            {directoryPicker
              ? "Folder containing the SFZ and WAV files"
              : "WAV files referenced by the SFZ"}
            <input
              type="file"
              {...(directoryPicker
                ? { webkitdirectory: "" }
                : { accept: ".wav" })}
              multiple
              disabled={pending}
              onChange={(event) =>
                setFolder(Array.from(event.target.files ?? []))
              }
            />
          </label>
        )}
        {presets.length > 0 && (
          <label className="grid gap-1 text-sm">
            SoundFont preset
            <select
              className="rounded border bg-background px-2 py-1"
              value={choice}
              disabled={pending}
              onChange={(event) => setChoice(Number(event.target.value))}
            >
              {presets.map((preset, index) => (
                <option key={`${preset.bank}:${preset.program}`} value={index}>
                  {preset.name} (bank {preset.bank}, program {preset.program})
                </option>
              ))}
            </select>
          </label>
        )}
        {(sfz || sf2) && (
          <fieldset
            className="grid gap-2 rounded-md border p-3 text-sm"
            disabled={pending}
          >
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={render}
                onChange={(event) => {
                  setRender(event.target.checked);
                  setDirect(false);
                  setProgress("");
                  setError("");
                }}
              />
              Render with {engine} (WASM)
            </label>
            {render && (
              <>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={direct}
                    onChange={(e) => setDirect(e.target.checked)}
                  />
                  Play directly with {engine} in real time
                </label>
                {direct ? (
                  <p className="text-xs text-muted-foreground">
                    Live synthesis and offline export use the same engine. The
                    project keeps the original{" "}
                    {sfz ? "samples" : "SoundFont, including all presets"}. Up
                    to 4 voices, 12 MiB of source material and 2 live
                    instruments. Allow {sfz ? "256" : "64"} MiB of engine memory
                    per instrument, plus extra memory during export. Keep the
                    verified engine download for offline use. Keep the engine
                    installed for future playback.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {sfz
                      ? "Bake SFZ pan, width, cutoff and resonance into stereo samples. Studio keeps the region mappings."
                      : "Capture each selected key at fixed velocities. Held notes fade at the capture length. Studio handles release and pedal."}{" "}
                    The project keeps{" "}
                    {sfz
                      ? "24-bit samples, or 16-bit for larger banks"
                      : "24-bit samples"}
                    . Playback and export use Studio’s native sampler.
                  </p>
                )}
                {sf2 && !direct && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="grid gap-1">
                        First MIDI key
                        <input
                          type="number"
                          min={0}
                          max={127}
                          value={Number.isNaN(first) ? "" : first}
                          className="w-full rounded border bg-background p-1"
                          onChange={(event) =>
                            setFirst(event.target.valueAsNumber)
                          }
                        />
                      </label>
                      <label className="grid gap-1">
                        Last MIDI key
                        <input
                          type="number"
                          min={0}
                          max={127}
                          value={Number.isNaN(last) ? "" : last}
                          className="w-full rounded border bg-background p-1"
                          onChange={(event) =>
                            setLast(event.target.valueAsNumber)
                          }
                        />
                      </label>
                      <label className="grid gap-1">
                        Velocities
                        <select
                          value={layers}
                          onChange={(event) =>
                            setLayers(Number(event.target.value))
                          }
                          className="w-full rounded border bg-background p-1"
                        >
                          <option value={1}>110</option>
                          <option value={2}>56, 112</option>
                          <option value={3}>42, 84, 122</option>
                        </select>
                      </label>
                      <label className="grid gap-1">
                        Capture length
                        <select
                          value={seconds}
                          onChange={(event) =>
                            setSeconds(Number(event.target.value))
                          }
                          className="w-full rounded border bg-background p-1"
                        >
                          {[1, 2, 3, 4, 6, 8, 12].map((n) => (
                            <option key={n} value={n}>
                              {n} s
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <p className="text-xs">
                      {tooLarge
                        ? "Reduce the range, layers or length to fit 128 samples and 48 MiB."
                        : invalid
                          ? "Choose a MIDI range from 0 to 127."
                          : `Up to ${count} stereo samples · ${(bytes / 1048576).toFixed(1)} MiB`}
                    </p>
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  Import downloads verified {engine} files from{" "}
                  {sfz ? "sfztools.github.io (1.5 MB)" : "jsDelivr (0.6 MB)"} if
                  needed. Your instrument stays on this device.
                </p>
                {"caches" in globalThis && (
                  <button
                    className="justify-self-start text-xs underline"
                    type="button"
                    onClick={async () => {
                      try {
                        await caches.delete(moduleCache);
                        setProgress(
                          "Cleared both engine downloads. Project samples are unchanged.",
                        );
                      } catch {
                        setError(
                          "Cannot clear engine downloads. Check browser storage permissions.",
                        );
                      }
                    }}
                  >
                    Clear engine downloads
                  </button>
                )}
              </>
            )}
          </fieldset>
        )}
        {(pending || progress) && !error && (
          <p role="status" className="text-sm">
            {progress || "Reading instrument data…"}
          </p>
        )}
        {pending && (
          <button
            type="button"
            onClick={() => {
              task.current?.abort();
              setPending(false);
              setProgress("");
              setError("");
            }}
            className="justify-self-start text-sm underline"
          >
            Cancel import
          </button>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={load}
          disabled={
            pending || invalid || (sfz ? !folder.length : !presets.length)
          }
          className="justify-self-end rounded border border-primary/60 px-3 py-2 text-sm disabled:opacity-50"
        >
          Import to track
        </button>
      </DialogContent>
    </Dialog>
  );
}
