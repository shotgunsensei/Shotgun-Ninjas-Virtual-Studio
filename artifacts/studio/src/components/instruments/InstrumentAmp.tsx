import { useState } from "react";
import { AMP_PRESETS } from "../../lib/audio/ampProcessing";
import { getStore, useStore } from "../../store";
import type { Track } from "../../types";
import { BUTTON_CLASS, CONTROL_CLASS, LABEL_CLASS } from "../MixerBusControls";

export function InstrumentAmp({ track }: { track: Track }) {
  const [preset, setPreset] = useState<keyof typeof AMP_PRESETS>(track.kind === "bass" ? "Bass" : "Clean");
  const amp = useStore((state) => state.project.mixerBuses?.find((bus) =>
    bus.id === track.outputBusId && bus.inserts?.some(({ kind }) => kind === "amp"),
  ));

  if (amp) return <p className={LABEL_CLASS}>{amp.name}. Edit the amplifier in the mixer.</p>;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <select className={CONTROL_CLASS} aria-label="Amplifier preset" value={preset}
        onChange={(event) => setPreset(event.currentTarget.value as keyof typeof AMP_PRESETS)}>
        {Object.keys(AMP_PRESETS).map((name) => <option key={name}>{name}</option>)}
      </select>
      <button type="button" className={BUTTON_CLASS} onClick={() => getStore().addInstrumentAmp(track.id, preset)}>Add amplifier</button>
    </div>
  );
}
