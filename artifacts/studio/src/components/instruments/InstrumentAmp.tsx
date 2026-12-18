import { useState } from "react";
import { AMP_PRESETS } from "../../lib/audio/ampProcessing";
import { getStore, useStore } from "../../store";
import type { Track } from "../../types";
import { CabinetControl } from "../CabinetControl";
import { BUTTON_CLASS, CONTROL_CLASS, LABEL_CLASS } from "../MixerBusControls";

export function InstrumentAmp({ track }: { track: Track }) {
  const [preset, setPreset] = useState<keyof typeof AMP_PRESETS>(track.kind === "bass" ? "Bass" : "Clean");
  const amp = useStore((state) => state.project.mixerBuses?.find((bus) =>
    bus.id === track.outputBusId && bus.inserts?.some(({ kind }) => kind === "amp"),
  ));

  if (amp?.inserts) {
    const index = amp.inserts.findIndex(insert => insert.kind === "amp");
    const next = amp.inserts[index + 1];
    return <div className="min-w-0 space-y-1">
      <p className={LABEL_CLASS}>{amp.name} · Edit the amplifier in the mixer.</p>
      <CabinetControl busId={amp.id} afterAmp={amp.inserts[index].id}
        insert={next?.kind === "cabinet" ? next : undefined} label="Amplifier cabinet" />
    </div>;
  }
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
