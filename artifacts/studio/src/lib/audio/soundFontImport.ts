import { buildInstrumentImport, type InstrumentImport } from "./instrumentImportData";
import { MAX_INSTRUMENT_ASSETS, MAX_INSTRUMENT_PCM_BYTES, MAX_INSTRUMENT_ZONES } from "./multisampleDefinition";
import { parseSoundFont, type SoundFontBank } from "./soundFont";

export type SoundFontPreset = SoundFontBank["presets"][number];

export async function readSoundFont(
  file: File, selection?: SoundFontPreset,
): Promise<SoundFontPreset[] | InstrumentImport> {
  const bank = parseSoundFont(await file.arrayBuffer());
  if (!selection) return [...bank.presets];
  const preset = bank.getPreset(selection.bank, selection.program);
  const zones = [...preset.zones];
  const ids = [...new Set(zones.map((zone) => zone.sampleId))];
  if (zones.length > MAX_INSTRUMENT_ZONES || ids.length > MAX_INSTRUMENT_ASSETS) {
    throw new Error("This SoundFont preset exceeds the instrument zone or sample budget.");
  }
  let pcmBytes = 0;
  const assets = ids.map((id) => {
    const sample = bank.getSample(id);
    pcmBytes += sample.frames * 4;
    if (pcmBytes > MAX_INSTRUMENT_PCM_BYTES) throw new Error("This SoundFont preset exceeds the decoded PCM budget.");
    return { id, name: sample.name, blob: sample.wav, durationSec: sample.durationSec };
  });
  return buildInstrumentImport("sf2", preset.name, zones, assets);
}
