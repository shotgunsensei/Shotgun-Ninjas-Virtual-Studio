import type { MixSource } from "./recordedMix";
import handPreviews from "./handPreviews.json";
import windPreviews from "./windPreviews.json";
import bowPreviews from "./bowPreviews.json";
import fretPreviews from "./fretPreviews.json";
import index from "./mixPreviews.json";
import { readVaultBytes } from "./recordingAudio";

type Preview = {
  file: string;
  bytes: number;
  frames: number;
  sampleRate: number;
  sha256: string;
  peaks: number[];
};
type Pair = {
  title: string;
  source: string;
  mix: string;
  dry: Preview;
  mixed: Preview;
};
const excerpts: Partial<Record<Exclude<MixSource, boolean>, Pair>> = {
  ...handPreviews,
  ...bowPreviews,
  ...windPreviews,
  ...fretPreviews,
};
export function mixPreview(
  source: MixSource,
  mixed: boolean,
): Preview | undefined {
  if (typeof source === "string")
    return excerpts[source]?.[mixed ? "mixed" : "dry"];
  const pair: Pair | undefined = (index as Record<string, Pair>)[
    source ? "drums" : "piano"
  ];
  return pair?.[mixed ? "mixed" : "dry"];
}

export async function loadMixPreview(item: Preview, signal: AbortSignal) {
  const response = await fetch(
    import.meta.env.BASE_URL + "demos/" + item.file,
    {
      signal,
      mode: "same-origin",
      credentials: "omit",
      redirect: "error",
    },
  );
  const bytes = await readVaultBytes(response, item.bytes, signal, true);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (
    Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("") !==
    item.sha256
  )
    throw Error("Preview checksum mismatch. Reload the Studio and try again.");
  signal.throwIfAborted();
  return bytes.buffer;
}
