import type { Track } from "../types";
import { SampleInstrumentPanel } from "./SampleInstrumentPanel";
import { PresetBrowser } from "./PresetBrowser";
import { MelodicParams } from "./MelodicParams";

export default function MelodicInspector({track}: {track: Track}) {
  return <>
    <SampleInstrumentPanel track={track} />
    <PresetBrowser track={track} />
    <MelodicParams track={track} />
  </>;
}
