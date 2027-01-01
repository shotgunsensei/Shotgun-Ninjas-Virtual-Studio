import type { MixSource } from "./recordedMix";
import handPreviews from "./handPreviews.json";
import keysPreviews from "./keysPreviews.json";
import windPreviews from "./windPreviews.json";
import bowPreviews from "./bowPreviews.json";
import fretPreviews from "./fretPreviews.json";
import index from "./mixPreviews.json";
import { readVaultBytes } from "./recordingAudio";
import { audioFormatHints } from "./packReceipt";

type Encoding = {
  file: string;
  bytes: number;
  frames: number;
  sampleRate: number;
  sha256: string;
};
type Preview = Encoding & {
  alternates?: Partial<Record<"opus" | "vorbis", Encoding>>;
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
  ...keysPreviews,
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

export async function loadMixPreview(item: Encoding, signal: AbortSignal) {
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

// Data Saver applies only to excerpts. Never substitute lossy data for
// playable samples, installed banks, fitted loops or export masters.
export async function decodePreview(
  item: Preview,
  signal: AbortSignal,
  decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>,
  saveData = (navigator as Navigator & { connection?: { saveData?: boolean } })
    .connection?.saveData,
) {
  const duration = item.frames / item.sampleRate;
  if (saveData && item.alternates) {
    const hints = audioFormatHints();
    const codec = (["opus", "vorbis"] as const).find(
      (k) => hints[k] && item.alternates?.[k],
    );
    const alt = codec && item.alternates[codec];
    if (
      alt &&
      alt.frames / alt.sampleRate === duration &&
      alt.bytes < item.bytes
    ) {
      const bytes = await loadMixPreview(alt, signal);
      const decoded = await decode(bytes).catch(() => undefined);
      signal.throwIfAborted();
      if (
        decoded &&
        decoded.numberOfChannels === 2 &&
        Math.abs(decoded.duration - duration) <= 0.001
      )
        return decoded;
    }
  }
  const buffer = await decode(await loadMixPreview(item, signal));
  signal.throwIfAborted();
  if (Math.abs(buffer.duration - duration) > 0.001)
    throw Error("Unexpected preview duration.");
  return buffer;
}
