import { useEffect, useRef, useState } from "react";
import { ArrowRight, Play, Square } from "lucide-react";
import { frets } from "../lib/creative/fretNames";
import { bows } from "../lib/creative/bowNames";
import { winds } from "../lib/creative/windNames";
import fret from "../lib/creative/fretPreviews.json";
import bow from "../lib/creative/bowPreviews.json";
import wind from "../lib/creative/windPreviews.json";
import percussion from "../lib/creative/handPreviews.json";
import kit from "../lib/creative/mixPreviews.json";
import mixes from "../lib/creative/recordedMixes.json";
import "./InstrumentShowcase.css";

// Share the catalog's exact filenames, measured peaks and production notes.
// No Studio engine, sample bank or AudioContext is needed on the public page.
const previews = { ...fret, ...bow, ...wind, ...percussion, forge: kit.drums };
const instruments = {
  ...frets, ...bows, ...winds,
  hand: { name: "Palm Room", family: "Conga and bongo", credit: "VCSL · Versilian Studios" },
  forge: { name: "Forge Room", family: "Acoustic drum kit", credit: "MuldjordKit · Lars Muldjord / FreePats" },
};
type Source = keyof typeof previews;
const groups: { label: string; sources: Source[]; catalog: string }[] = [
  { label: "Bass", sources: ["finger", "pick"], catalog: "Bass & guitar" },
  { label: "Strings", sources: ["violin", "viola", "cello", "bass"], catalog: "Bowed strings" },
  { label: "Woodwinds", sources: ["flute", "clarinet"], catalog: "Brass & woodwinds" },
  { label: "Brass", sources: ["horn", "trumpet", "trombone"], catalog: "Brass & woodwinds" },
  { label: "Guitar", sources: ["nylon", "clean"], catalog: "Bass & guitar" },
  { label: "Percussion", sources: ["hand", "forge"], catalog: "Percussion" },
];

function release(audio: HTMLAudioElement) {
  audio.pause();
  if (audio.hasAttribute("src")) {
    audio.removeAttribute("src");
    audio.load();
  }
}

function clock(seconds: number) {
  return "0:" + Math.floor(seconds).toString().padStart(2, "0");
}

export default function InstrumentShowcase() {
  const [source, setSource] = useState<Source>("finger");
  const [mixed, setMixed] = useState(false);
  const [status, setStatus] = useState<"ready" | "loading" | "playing" | "failed">("ready");
  const [elapsed, setElapsed] = useState(0);
  const player = useRef<HTMLAudioElement>(null);
  const request = useRef(0);
  const group = groups.find(g => g.sources.includes(source))!;
  const instrument = instruments[source];
  const performance = previews[source];
  const sample = mixed ? performance.mixed : performance.dry;
  const duration = sample.frames / sample.sampleRate;
  const peak = Math.max(...sample.peaks, 1);
  const active = status === "playing" || status === "loading";
  const version = mixed ? "mixed" : "dry";
  const title = performance.title + " · " + version;

  useEffect(() => {
    const audio = player.current!;
    return () => {
      request.current++;
      release(audio);
    };
  }, []);

  function stop(failed = false) {
    request.current++;
    release(player.current!);
    setElapsed(0);
    setStatus(failed ? "failed" : "ready");
  }

  function choose(next: Source) {
    if (source === next) return;
    stop();
    setMixed(false);
    setSource(next);
  }

  function toggle() {
    if (active) { stop(); return; }
    const audio = player.current!;
    const token = ++request.current;
    document.querySelectorAll<HTMLAudioElement>(".studio-landing audio").forEach(other => {
      if (other !== audio) other.pause();
    });
    setStatus("loading");
    audio.src = import.meta.env.BASE_URL + "demos/" + sample.file;
    // Start in the actual gesture. A late rejection from a cancelled selection
    // must never interrupt a new performance.
    void audio.play().then(() => {
      if (request.current === token && !audio.paused) setStatus("playing");
    }).catch(error => {
      if (request.current === token) stop(error.name !== "AbortError");
    });
  }

  const folder = source === "hand" || source === "forge" ? instrument.name : group.catalog;
  return (
    <div className="vault-showcase">
      <div role="group" aria-label="Instrument families" className="vs-families">
        {groups.map((category, i) => (
          <button type="button" key={category.label} aria-pressed={group === category}
            onClick={() => { if (group !== category) choose(category.sources[0]); }}>
            <span aria-hidden="true">0{i + 1}</span>{category.label}
          </button>
        ))}
      </div>
      <div className="vs-deck">
        <div className="vs-caption">
          <span>Recorded instruments</span>
          <span>{group.sources.indexOf(source) + 1} / {group.sources.length}</span>
        </div>
        <div className="vs-sources" role="group" aria-label="Recorded instrument">
          {group.sources.map(id => (
            <button type="button" key={id} aria-pressed={id === source} onClick={() => choose(id)}>
              {instruments[id].family}
            </button>
          ))}
        </div>
        <div className="vs-title">
          <div>
            <h3>{instrument.name}</h3>
            <p>{performance.title}</p>
          </div>
          <div role="group" aria-label="Preview sound" className="vs-versions">
            {[false, true].map(withMix => (
              <button type="button" key={String(withMix)} aria-pressed={mixed === withMix}
                onClick={() => { if (mixed !== withMix) { stop(); setMixed(withMix); } }}>
                {withMix ? "Mixed" : "Dry"}
              </button>
            ))}
          </div>
        </div>
        <div className="vs-monitor">
          <button type="button" className="vs-play" onClick={toggle}
            aria-label={(active ? "Stop " : "Play ") + title}>
            {active ? <Square size={16} fill="currentColor" aria-hidden="true" /> :
              <Play size={18} fill="currentColor" aria-hidden="true" />}
            {active ? "Stop" : "Play"}
          </button>
          <div className="vs-wave" aria-hidden="true">
            <svg viewBox="0 0 800 100" preserveAspectRatio="none" focusable="false">
              <defs>
                <linearGradient id="vs-position">
                  <stop offset={elapsed / duration} stopColor="#ff6069" />
                  <stop offset={elapsed / duration} stopColor="#51d9ff" />
                </linearGradient>
              </defs>
              <path fill="none" stroke="url(#vs-position)" strokeWidth="6"
                d={sample.peaks.map((level, i) => {
                  const height = Math.max(1, Math.round(47 * level / peak));
                  return "M" + (i + .5) * 800 / sample.peaks.length + " " + (50 - height) + "v" + height * 2;
                }).join("")}/>
            </svg>
          </div>
          <span className="vs-time" aria-hidden="true">{clock(elapsed)} / {clock(duration)}</span>
          <audio ref={player} preload="none" hidden aria-label="Instrument preview"
            onTimeUpdate={e => { if (!e.currentTarget.paused) setElapsed(Math.min(duration, e.currentTarget.currentTime)); }}
            onPause={e => { if (e.currentTarget.paused && e.currentTarget.hasAttribute("src")) stop(); }}
            onEnded={e => { if (e.currentTarget.ended) stop(); }}
            onError={e => { if (e.currentTarget.error && e.currentTarget.hasAttribute("src")) stop(true); }}/>
        </div>
        <span className="sr-only" role="status">
          {active ? (status === "loading" ? "Loading " : "Playing ") + title : instrument.name + " · " + title}
        </span>
        {status === "failed" && <p className="vs-warning" role="alert">Preview unavailable. Check your connection and FLAC playback support, then press Play to retry.</p>}
        <p className="vs-mix">
          <strong>{performance.mix} mix</strong> {mixes[source].summary}
        </p>
        <p className="vs-credit">{instrument.credit} · <a href="/credits">Recording credits</a></p>
      </div>
      <div className="vs-invite">
        <p>To edit <strong>{performance.title}</strong>, choose Advanced, open Sound Vault and select <strong>Browse Sound Vault catalog</strong>. Look for <strong>{folder}</strong>.</p>
        <a href="/studio" onClick={() => stop()}>Open Studio <ArrowRight size={17} aria-hidden="true" /></a>
      </div>
    </div>
  );
}
