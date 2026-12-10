import { useCallback, useEffect, useId, useState, type ChangeEvent, type FormEvent } from "react";
import { downloadBlob, safeFilename } from "../lib/export/download";
import {
  USER_SYNTH_PRESET_MAX_BYTES,
  USER_SYNTH_PRESET_MAX_NAME_LENGTH,
  USER_SYNTH_PRESET_STORAGE_PREFIX,
  captureUserSynthPreset,
  findModeledPreset,
  parseUserSynthPreset,
  readLocalUserSynthPresets,
  serializeUserSynthPreset,
  userSynthCaptureError,
  writeLocalUserSynthPreset,
  type StoredUserSynthPreset,
  type UserSynthPreset,
} from "../lib/audio/sounds/userSynthPresets";
import { getStore } from "../store";
import type { Track } from "../types";

const actionClass = "shrink-0 rounded border border-border px-1.5 py-0.5 font-mono text-[10px] hover:border-primary/60 disabled:cursor-not-allowed disabled:opacity-50";

export function UserSynthPresets({ track }: { track: Track }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="rounded border border-border/60 px-2 py-1"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-mono text-[10px] text-foreground">My synth presets</summary>
      {open && <UserSynthPresetLibrary track={track} />}
    </details>
  );
}

function UserSynthPresetLibrary({ track }: { track: Track }) {
  const [name, setName] = useState("");
  const [presets, setPresets] = useState<StoredUserSynthPreset[]>([]);
  const [storageError, setStorageError] = useState("");
  const [message, setMessage] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const saveDescription = useId();
  const captureError = userSynthCaptureError(track);

  const refresh = useCallback(() => {
    try {
      const { presets: current, invalidCount } = readLocalUserSynthPresets(window.localStorage);
      setPresets(current);
      setStorageError(invalidCount > 0 ? `Some locally stored synth presets could not be read (${invalidCount}).` : "");
    } catch {
      setStorageError("Could not read synth presets from this browser’s storage.");
    }
  }, []);

  useEffect(() => {
    refresh();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(USER_SYNTH_PRESET_STORAGE_PREFIX)) refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [refresh]);

  const error = (text: string) => setMessage({ kind: "error", text });
  const info = (text: string) => setMessage({ kind: "info", text });

  const persist = (preset: UserSynthPreset): boolean => {
    try {
      writeLocalUserSynthPreset(window.localStorage, preset);
    } catch {
      error("Could not save the synth preset to this browser’s storage. Check whether local storage is available and has space.");
      return false;
    }
    refresh();
    return true;
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const current = getStore().state.project.tracks.find((entry) => entry.id === track.id);
    if (!current) {
      error("Select a track to save its sound controls.");
      return;
    }
    try {
      const preset = captureUserSynthPreset(name, current);
      if (persist(preset)) {
        setName("");
        info(`Saved ${preset.name}.`);
      }
    } catch (cause) {
      error(cause instanceof Error ? cause.message : "Could not save the synth preset.");
    }
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > USER_SYNTH_PRESET_MAX_BYTES) {
      error("Synth preset files must be 16 KB or smaller.");
      return;
    }
    let contents: string;
    try {
      contents = await file.text();
    } catch {
      error("Could not read the selected synth preset file.");
      return;
    }
    try {
      const preset = parseUserSynthPreset(contents);
      if (persist(preset)) info(`Imported ${preset.name}.`);
    } catch (cause) {
      error(cause instanceof Error ? cause.message : "Could not import the synth preset.");
    }
  };

  const apply = (preset: UserSynthPreset) => {
    try {
      if (!getStore().applyMelodicPreset(track.id, preset.presetId, preset.sound)) {
        error("The current track does not support this synth preset.");
        return;
      }
      info(`Applied ${preset.name}.`);
    } catch {
      error("Could not apply the synth preset. Check the current track before retrying.");
    }
  };

  const download = (preset: UserSynthPreset) => {
    try {
      const blob = new Blob([serializeUserSynthPreset(preset)], { type: "application/json" });
      downloadBlob(blob, `shotgun-ninjas-${safeFilename(preset.name)}.synthpreset.json`);
    } catch {
      error("Could not download the synth preset.");
    }
  };

  return (
    <div className="mt-1.5 space-y-1.5 text-[10px]">
      <p id={saveDescription} className="text-muted-foreground">
        {captureError ?? "Save the current modeled sound controls in this browser."}
      </p>
      <form className="flex gap-1" onSubmit={save}>
        <input
          aria-label="Synth preset name"
          aria-describedby={saveDescription}
          type="text"
          maxLength={USER_SYNTH_PRESET_MAX_NAME_LENGTH}
          placeholder="Preset name"
          disabled={Boolean(captureError)}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="min-w-0 flex-1 rounded border border-border bg-graphite/60 px-1.5 py-0.5 font-mono disabled:opacity-50"
        />
        <button type="submit" aria-describedby={saveDescription} className={actionClass} disabled={Boolean(captureError)}>
          Save current sound
        </button>
      </form>
      <label className={`${actionClass} inline-block cursor-pointer focus-within:outline focus-within:outline-1`}>
        <input type="file" accept=".json,application/json" className="sr-only" onChange={(event) => void importFile(event)} />
        Import synth preset
      </label>
      {storageError && <p className="text-destructive" role="alert">{storageError}</p>}
      {message && <p className={message.kind === "error" ? "text-destructive" : "text-primary"} role={message.kind === "error" ? "alert" : "status"}>{message.text}</p>}
      {presets.length > 0 ? (
        <ul aria-label="Saved synth presets" className="max-h-36 space-y-0.5 overflow-y-auto">
          {presets.map(({ id, preset }) => {
            const base = findModeledPreset(preset.presetId);
            const compatible = base?.compatibleWith.includes(track.kind) === true;
            return (
              <li key={id} className="flex items-center gap-1 rounded border border-border/60 px-1 py-0.5">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-mono text-foreground">{preset.name}</p>
                  <p className="text-muted-foreground">
                    {base?.name}{!compatible && " · Unavailable for this track type"}
                  </p>
                </div>
                <button type="button" aria-label={`Apply ${preset.name}`} className={actionClass} disabled={!compatible} onClick={() => apply(preset)}>
                  Apply
                </button>
                <button type="button" aria-label={`Export ${preset.name}`} className={actionClass} onClick={() => download(preset)}>
                  Export
                </button>
              </li>
            );
          })}
        </ul>
      ) : !storageError && <p className="text-muted-foreground">No synth presets saved in this browser.</p>}
    </div>
  );
}
