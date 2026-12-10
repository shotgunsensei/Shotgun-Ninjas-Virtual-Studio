import { readSoundFont, type SoundFontPreset } from "../lib/audio/soundFontImport";

self.onmessage = (event: MessageEvent<{ file: File; selection?: SoundFontPreset }>) => {
  void readSoundFont(event.data.file, event.data.selection).then(
    (result) => self.postMessage({ result }),
    (error: unknown) => self.postMessage({ error: error instanceof Error ? error.message : "SoundFont import failed." }),
  );
};
