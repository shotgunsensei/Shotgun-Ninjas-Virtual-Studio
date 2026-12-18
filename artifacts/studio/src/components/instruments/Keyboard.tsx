import "./Keyboard.css";
import { windIds, winds, windSwitches } from "../../lib/creative/windNames";
import { bowIds, bows } from "../../lib/creative/bowNames";
import { fretIds, frets, isFive } from "../../lib/creative/fretNames";
import { drumLayout, forgeName } from "../../lib/creative/forgeStudy";
import { handLayout, handName } from "../../lib/creative/handStudy";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { audio } from "../../lib/audio/engine";
import { noteRecorder } from "../../lib/audio/recorder";
import { useMidiEvents, midiNoteToName } from "../../lib/midi/midi";
import { useStore, getStore } from "../../store";
import { getSettings } from "../../lib/settings";
import type { Track } from "../../types";
import { InputTuner } from "./InputTuner";
import { InstrumentAmp } from "./InstrumentAmp";

const Fretboard = lazy(() =>
  import("./Fretboard").then((module) => ({ default: module.Fretboard })),
);
const ForgeRoom = lazy(() =>
  import("./ForgeRoom").then((module) => ({ default: module.ForgeRoom })),
);

/**
 * QWERTY → relative MIDI offset map. The base offset sits on the lower of
 * the two visible octaves; adding `(octave - 4) * 12` shifts the whole
 * mapping when the user transposes. Both lower- and upper-octave sharps
 * are covered so every visible black key is reachable from the keyboard.
 */
const QWERTY_MAP: Record<string, number> = {
  // Lower-octave whites: a s d f g h j -> C4..B4
  a: 60,
  s: 62,
  d: 64,
  f: 65,
  g: 67,
  h: 69,
  j: 71,
  // Upper-octave whites: k l ; ' -> C5 D5 E5 F5
  k: 72,
  l: 74,
  ";": 76,
  "'": 77,
  // Lower-octave sharps: w e t y u -> C#4 D#4 F#4 G#4 A#4
  w: 61,
  e: 63,
  t: 66,
  y: 68,
  u: 70,
  // Upper-octave sharps: o p [ ] \ -> C#5 D#5 F#5 G#5 A#5
  // (every visible black key in the rendered 2-octave range has a binding)
  o: 73,
  p: 75,
  "[": 78,
  "]": 80,
  "\\": 82,
};

/**
 * Reverse map: relative semitone offset from the lower visible C
 * -> QWERTY label, used to label every visible key. The QWERTY map is
 * authored against C4 (midi 60), so subtracting 60 gives the offset
 * within the rendered 2-octave range that the user is currently viewing.
 */
const OFFSET_TO_LETTER: Record<number, string> = (() => {
  const out: Record<number, string> = {};
  for (const [key, midi] of Object.entries(QWERTY_MAP)) out[midi - 60] = key;
  return out;
})();

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function noteLabel(midi: number) {
  const oct = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[midi % 12]}${oct}`;
}

export function Keyboard({ track }: { track: Track }) {
  const isRecording = useStore((s) => s.isRecording);
  const midiMappings = useStore((s) => s.project.midiMappings);
  const [held, setHeld] = useState<Set<number>>(new Set());
  const qwertyHeld = useRef(new Map<string, number>());
  const [hitVelocity, setHitVelocity] = useState(105);
  const mapped = track.sampleInstrument?.definition;
  const forge = mapped?.name === forgeName && mapped.zones.length === 60 &&
    drumLayout.every(([key]) => mapped.zones.some(zone => zone.lowKey === key && zone.highKey === key));
  const hand = mapped?.name === handName && mapped.zones.length === handLayout.length * 6 &&
    handLayout.every(([key]) => mapped.zones.some(zone => zone.lowKey === key && zone.highKey === key));
  const pads = hand ? handLayout : forge ? drumLayout : undefined;
  const fret = fretIds.find(id => frets[id].name === mapped?.name &&
    mapped?.zones.length === frets[id].files &&
    mapped.zones.some(z => z.rootNote === (isFive(id) ? 23 : 40)));
  const bowId = bowIds.find(id => bows[id].name === mapped?.name &&
    mapped.zones.length === bows[id].files && mapped.keyswitch?.initial === 12);
  const windId = windIds.find(id => winds[id].name === mapped?.name &&
    mapped.zones.length === winds[id].files && mapped.keyswitch?.initial === 12);
  const orchestra = windId ? winds[windId] : bowId && bows[bowId];
  const strength = pads || fret || orchestra ? hitVelocity / 127 : 0.85;
  const [octave, setOctave] = useState(orchestra?.octave ?? (track.kind === "bass" ? 2 : 4));
  useEffect(() => {
    if (orchestra) setOctave(orchestra.octave);
  }, [orchestra, track.id]);

  // One-shot session toasts: fire once the first time the user plays via
  // QWERTY or hardware MIDI so they know which input is active.
  const shownQwertyToast = useRef(false);
  const shownMidiToast = useRef(false);

  // One-shot notes ring out in the mapped bank. Record each strike immediately
  // so a second stroke on the same drum cannot replace a pending note-off.
  const strike = useCallback((midi: number, velocity: number, source?: "qwerty" | "midi") => {
    const note = midiNoteToName(midi);
    audio.triggerNote(track.id, note, .125, velocity, source);
    if (isRecording) noteRecorder.hit(track.id, note, velocity);
  }, [track.id, isRecording]);

  useEffect(() => {
    const keys = qwertyHeld.current;
    const releaseKeys = () => {
      if (hand) { keys.clear(); return; }
      for (const midi of keys.values()) {
        const note = midiNoteToName(midi);
        audio.endNote(track.id, note);
        if (getStore().state.isRecording) noteRecorder.noteOff(track.id, note);
      }
      keys.clear();
    };
    const clear = () => { releaseKeys(); setHeld(new Set()); };
    window.addEventListener("blur", clear);
    setHeld(h=>h.size ? new Set() : h);
    return () => {
      window.removeEventListener("blur", clear);
      releaseKeys();
    };
  }, [track.id, fret, hand]);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element) {
        if (e.target.closest('[role="dialog"], [role="alertdialog"]')) return;
        const padSlider = hand && e.target.matches('.palm-room input[type="range"]');
        if (!padSlider && e.target.closest('input, textarea, select, [contenteditable]')) return;
      }
      const map = pads
        ? pads.find(([, , key]) => key === e.key.toLowerCase())?.[0]
        : QWERTY_MAP[e.key.toLowerCase()];
      if (map === undefined) return;
      e.preventDefault();
      const keyId = e.code || e.key.toLowerCase();
      const midi = pads ? map : fret ? map - 60 + (isFive(fret) ? 24 : 40) : map + (octave - 4) * 12;
      if (orchestra && (midi < orchestra.low || midi > orchestra.high)) return;
      if (qwertyHeld.current.has(keyId)) return;
      qwertyHeld.current.set(keyId, midi);
      if (hand) strike(midi, strength, "qwerty");
      else {
        const note = midiNoteToName(midi);
        audio.startNote(track.id, note, strength, "qwerty");
        if (isRecording) noteRecorder.noteOn(track.id, note, strength);
      }
      setHeld((h) => new Set(h).add(midi));
      if (!shownQwertyToast.current) {
        shownQwertyToast.current = true;
        getStore().setStatus(hand ? "Palm Room · T Y U I and G H J K" : forge ? "Forge Room · Q W E R T Y and A S D F": fret ? frets[fret].name + " · QWERTY active" : "QWERTY keyboard active — A…J whites, W E T Y U O P [ ] \\ sharps", "info");
      }
    };
    const onUp = (e: KeyboardEvent) => {
      const keyId = e.code || e.key.toLowerCase();
      const midi = qwertyHeld.current.get(keyId);
      if (midi === undefined) return;
      qwertyHeld.current.delete(keyId);
      if (hand) {
        if (Array.from(qwertyHeld.current.values()).includes(midi)) return;
      } else {
        const note = midiNoteToName(midi);
        audio.endNote(track.id, note);
        if (isRecording) noteRecorder.noteOff(track.id, note);
      }
      setHeld((h) => {
        const n = new Set(h);
        n.delete(midi);
        return n;
      });
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [track.id, isRecording, octave, forge, hand, pads, fret, orchestra, strength, strike]);

  useMidiEvents(
    (e) => {
      // if any user mapping owns this signature, defer to the central router
      const owned = midiMappings.some((m) => m.signature === e.signature);
      if (owned) return;
      // MIDI passthrough toggle gates the implicit "play the selected
      // instrument" behavior. When off, only explicit learned mappings
      // respond — useful for users who want their controller bound only
      // to specific knobs/pads.
      if (!getSettings().midiPassthrough) return;
      if (hand && (e.type === "noteon" || e.type === "noteoff")) {
        if (!handLayout.some(([midi]) => midi === e.data1)) return;
        const id = "midi:" + e.device + ":" + e.channel + ":" + e.data1;
        if (e.type === "noteon" && e.data2 > 0) {
          strike(e.data1, e.data2 / 127, "midi");
          qwertyHeld.current.set(id, e.data1);
        } else qwertyHeld.current.delete(id);
        setHeld(new Set(qwertyHeld.current.values()));
        return;
      }
      if (e.type === "noteon") {
        const note = midiNoteToName(e.data1);
        audio.startNote(track.id, note, e.data2 / 127, "midi");
        if (isRecording) noteRecorder.noteOn(track.id, note, e.data2 / 127);
        setHeld((h) => new Set(h).add(e.data1));
        if (!shownMidiToast.current) {
          shownMidiToast.current = true;
          getStore().setStatus("Hardware MIDI active — notes routing to selected track", "info");
        }
      } else if (e.type === "noteoff") {
        const note = midiNoteToName(e.data1);
        audio.endNote(track.id, note);
        if (isRecording) noteRecorder.noteOff(track.id, note);
        setHeld((h) => {
          const n = new Set(h);
          n.delete(e.data1);
          return n;
        });
      }
    },
    [track.id, isRecording, midiMappings, hand, strike],
  );

  // Render 2 octaves of keyboard
  const startNote = octave * 12 + 12; // C(octave). For octave=4 => 60 = C4
  const numKeys = 24; // 2 octaves
  const whites: number[] = [];
  const blacks: { midi: number; offset: number }[] = [];
  let wIdx = 0;
  for (let i = 0; i < numKeys; i++) {
    const midi = startNote + i;
    // These wind maps end on natural notes. Leave more room for playable keys
    // by trimming the visible faces at both ends of the recorded range.
    if (windId && (midi < winds[windId].low || midi > winds[windId].high)) continue;
    const isBlack = [1, 3, 6, 8, 10].includes(midi % 12);
    if (!isBlack) {
      whites.push(midi);
      wIdx++;
    } else {
      blacks.push({ midi, offset: wIdx });
    }
  }

  const trigger = (midi: number) => {
    const note = midiNoteToName(midi);
    audio.triggerNote(track.id, note, 0.4, strength);
    if (isRecording) {
      noteRecorder.noteOn(track.id, note, strength);
      window.setTimeout(() => noteRecorder.noteOff(track.id, note), 250);
    }
  };

  const playHeldKey = (midi:number) => {
    const note = midiNoteToName(midi);
    qwertyHeld.current.set("held"+midi,midi);
    audio.startNote(track.id,note,strength);
    if (isRecording) noteRecorder.noteOn(track.id,note,strength);
    setHeld(h=>new Set(h).add(midi));
  };
  const releaseHeldKey = (midi:number) => {
    if (!qwertyHeld.current.delete("held"+midi)) return;
    const note = midiNoteToName(midi);
    audio.endNote(track.id,note);
    if (isRecording) noteRecorder.noteOff(track.id,note);
    setHeld(h=>{const next=new Set(h);next.delete(midi);return next;});
  };
  const keyProps = (midi:number) => orchestra ? {
    disabled: midi < orchestra.low || midi > orchestra.high,
    onPointerDown: (e:React.PointerEvent<HTMLButtonElement>)=>{
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      playHeldKey(midi);
    },
    onLostPointerCapture: ()=>releaseHeldKey(midi),
  } : {
    onMouseDown: (e:React.MouseEvent<HTMLButtonElement>)=>{
      e.preventDefault();
      trigger(midi);
    },
  };

  if (fret) return <Suspense fallback={<span role="status">Loading fretboard…</span>}>
    <Fretboard key={track.id} bank={fret} tap={trigger} velocity={hitVelocity} setVelocity={setHitVelocity} held={held}
      play={playHeldKey} release={releaseHeldKey}
    />
  </Suspense>;

  if (pads) return <Suspense fallback={<span role="status">Loading drum pads…</span>}>
    <ForgeRoom hand={hand} trigger={hand ? midi => strike(midi, strength) : trigger}
      velocity={hitVelocity} setVelocity={setHitVelocity} held={held}/>
  </Suspense>;

  return (
    <div className="instrument-keys p-3 panel panel-glow"
      data-wind={windId ? (windId==="flute" || windId==="clarinet" ? "wood" : "brass") : undefined}
      data-voice={track.sampleInstrument ? "sample" : track.preset}>
      <div className="flex items-center justify-between mb-2">
        <span className="min-w-0 truncate mr-2 font-mono text-xs uppercase tracking-wide text-muted-foreground" title={track.name}>
          {track.name}{!orchestra && <span className="keyboard-suffix"> · Keyboard</span>}
        </span>
        {bowId === "bass" ? <span className="font-mono text-xs">E1–B♭2</span> :
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="text-muted-foreground">Octave</span>
          <button
            onClick={() => setOctave((o) => Math.max(0, o - 1))}
            className="px-2 border border-border rounded hover-elevate"
            disabled={!!orchestra && (held.size > 0 || startNote <= orchestra.low)}
            aria-label="Octave down"
          >
            −
          </button>
          <span className="w-6 text-center">{octave}</span>
          <button
            onClick={() => setOctave((o) => Math.min(7, o + 1))}
            className="px-2 border border-border rounded hover-elevate"
            disabled={!!orchestra && (held.size > 0 || startNote + numKeys > orchestra.high)}
            aria-label="Octave up"
          >
            +
          </button>
        </div>}
      </div>
      {orchestra && (
        <div className="orchestra-touches" role="group" aria-label={orchestra.name + " articulations"}>
          {(windId ? windSwitches(windId) : ["Bow · C0","Spiccato · C♯0","Pizzicato · D0"]).map((label,i) =>
            <button key={label} type="button" onClick={()=>trigger(12+i)}>{label}</button>)}
          <label>
            Velocity
            <input type="range" aria-label={windId ? "Wind velocity" : "Bow velocity"} min={1} max={127} value={hitVelocity}
              onChange={e=>setHitVelocity(Number(e.target.value))} />
            <output>{hitVelocity}</output>
          </label>
        </div>
      )}
      <div className="keybed relative h-32 select-none flex">
        {whites.map((midi) => {
          const isHeld = held.has(midi);
          const offset = midi - startNote;
          const letter = OFFSET_TO_LETTER[offset];
          const showOctaveLabel = midi % 12 === 0;
          return (
            <button
              key={midi}
              {...keyProps(midi)}
              data-held={isHeld}
              onClick={e=>{ if(e.detail===0)trigger(midi); }}
              className={`flex-1 h-full border border-border rounded-b-md flex flex-col items-center justify-end pb-1 font-mono text-[10px] transition-colors ${
                isHeld
                  ? "bg-primary/40 text-foreground"
                  : "bg-foreground/95 text-background/80 hover:bg-foreground"
              }`}
              aria-label={noteLabel(midi)}
            >
              {showOctaveLabel && (
                <span className="text-[9px] opacity-70 leading-none">
                  {noteLabel(midi)}
                </span>
              )}
              {letter && (
                <span
                  className={`uppercase font-semibold mt-0.5 leading-none ${
                    isHeld ? "text-foreground" : "text-background"
                  }`}
                >
                  {letter === ";" || letter === "'" ? letter : letter.toUpperCase()}
                </span>
              )}
            </button>
          );
        })}
        {blacks.map(({ midi, offset }) => {
          const isHeld = held.has(midi);
          const noteOffset = midi - startNote;
          const letter = OFFSET_TO_LETTER[noteOffset];
          return (
            <button
              key={midi}
              {...keyProps(midi)}
              data-held={isHeld}
              onClick={e=>{ if(e.detail===0)trigger(midi); }}
              style={{
                left: `calc(${(offset / whites.length) * 100}% - ${100 / whites.length / 3}%)`,
                width: `${(100 / whites.length) * 0.6}%`,
              }}
              className={`absolute top-0 h-2/3 rounded-b-md border border-black z-10 flex items-end justify-center pb-1 font-mono text-[9px] uppercase font-semibold transition-colors ${
                isHeld
                  ? "bg-primary glow-red text-primary-foreground"
                  : "bg-graphite-2 text-foreground/85 hover:bg-graphite-2/80"
              }`}
              aria-label={noteLabel(midi)}
            >
              {letter ?? ""}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono text-muted-foreground">
        {windId ? <>
          <span>{winds[windId].family}</span>
          <span>{noteLabel(winds[windId].low)}–{noteLabel(winds[windId].high)} · Concert pitch</span>
        </> : <><span>
          Notes: <kbd className="text-foreground">A S D F G H J K L ; '</kbd>
        </span>
        <span>
          Sharps: <kbd className="text-foreground">W E T Y U O P [ ] \</kbd>
        </span></>}
      </div>
      {track.kind === "bass" && <><InputTuner trackId={track.id} /><InstrumentAmp key={track.id} track={track} /></>}
    </div>
  );
}
