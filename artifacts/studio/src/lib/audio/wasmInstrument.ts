import type { SoundFontPreset } from "./soundFontImport";
import type { InstrumentImport } from "./instrumentImportData";

export type RenderRequest =
  | {
      engine: "fluidsynth";
      file: File;
      preset: SoundFontPreset;
      first: number;
      last: number;
      seconds: number;
      layers: number;
    }
  | { engine: "sfizz"; file: File; folder: File[] };

export async function renderInstrument(
  request: RenderRequest,
  signal: AbortSignal,
  progress: (text: string) => void,
) {
  signal.throwIfAborted();
  if (
    typeof Worker === "undefined" ||
    !globalThis.crypto?.subtle ||
    typeof WebAssembly === "undefined"
  ) {
    throw Error(
      "This device cannot run verified instrument modules. Use the native importer.",
    );
  }
  const worker = new Worker(
    new URL("../../workers/instrumentRenderer.ts", import.meta.url),
    { type: "module" },
  );
  let abort: () => void = () => {};
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<InstrumentImport>((resolve, reject) => {
      abort = () => reject(signal.reason);
      timeout = setTimeout(
        () =>
          reject(
            Error("Instrument preparation timed out. Try a smaller bank."),
          ),
        120_000,
      );
      signal.addEventListener("abort", abort, { once: true });
      worker.onmessage = ({ data }) => {
        if (data.error) reject(Error(data.error));
        else if (data.progress) progress(data.progress);
        else if (data.result) resolve(data.result);
        else reject(Error("Incomplete instrument response."));
      };
      worker.onerror = () =>
        reject(
          Error(
            "The instrument worker stopped. Try a smaller bank or use native import.",
          ),
        );
      worker.onmessageerror = () =>
        reject(Error("Could not transfer instrument samples."));
      worker.postMessage(request);
    });
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
    worker.terminate();
  }
}
