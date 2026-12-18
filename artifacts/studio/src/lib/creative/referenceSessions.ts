import { readVaultBytes } from "./recordingAudio";
import { parseProjectJson } from "../storage/db";
import catalog from "./sessions.json";

export const sessions = catalog.sessions;

export async function fetchSession(
  item: (typeof sessions)[number],
  signal: AbortSignal,
) {
  if (
    item.bytes > 2 * 1024 * 1024 ||
    !/^\d\d-[a-z-]+\.snproj\.json$/.test(item.file)
  )
    throw Error("Invalid reference session index.");
  signal.throwIfAborted();
  const transfer = new AbortController();
  const stop = () => transfer.abort();
  const timeout = setTimeout(stop, 45000);
  signal.addEventListener("abort", stop, { once: true });
  try {
    const response = await fetch(
      import.meta.env.BASE_URL + "sessions/" + item.file,
      {
        mode: "same-origin",
        credentials: "omit",
        redirect: "error",
        signal: transfer.signal,
      },
    );
    const bytes = await readVaultBytes(
      response,
      item.bytes,
      transfer.signal,
      true,
    );
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    if (
      Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("") !==
      item.sha256
    )
      throw Error("Session checksum mismatch. Try reloading the Studio.");
    signal.throwIfAborted();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    // A new import ID and fresh media keys keep later edits independent.
    const project = parseProjectJson(text);
    if (
      project.name !== item.title ||
      project.bpm !== item.bpm ||
      project.tracks.length !== item.tracks
    )
      throw Error("The reference session does not match its catalog.");
    return { project, bytes };
  } catch (error) {
    if (transfer.signal.aborted && !signal.aborted)
      throw Error("Session download timed out. Please try again.");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", stop);
  }
}
