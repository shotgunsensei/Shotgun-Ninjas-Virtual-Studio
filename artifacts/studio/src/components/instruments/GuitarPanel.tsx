import { useEffect, useRef, useState } from "react";
import { audio } from "../../lib/audio/engine";
import { noteRecorder } from "../../lib/audio/recorder";
import { useMidiEvents, midiNoteToName } from "../../lib/midi/midi";
import { useStore } from "../../store";
import { getSettings } from "../../lib/settings";
import type { Track } from "../../types";
import { InputTuner } from "./InputTuner";
import { InstrumentAmp } from "./InstrumentAmp";

type ChordDef = {
  name: string;
  notes: string[];
  key: string;
};

const CHORDS: ChordDef[] = [
  { name: "Em", key: "1", notes: ["E2", "B2", "E3", "G3", "B3", "E4"] },
  { name: "G", key: "2", notes: ["G2", "B2", "D3", "G3", "B3", "G4"] },
  { name: "D", key: "3", notes: ["D3", "A3", "D4", "F#4"] },
  { name: "A", key: "4", notes: ["A2", "E3", "A3", "C#4", "E4"] },
  { name: "C", key: "5", notes: ["C3", "E3", "G3", "C4", "E4"] },
  { name: "Am", key: "6", notes: ["A2", "E3", "A3", "C4", "E4"] },
  { name: "F", key: "7", notes: ["F2", "C3", "F3", "A3", "C4", "F4"] },
  { name: "Dm", key: "8", notes: ["D3", "A3", "D4", "F4"] },
];

// The displayed frets follow the actual open-position voicings in CHORDS.
const tuning = [40,45,50,55,59,64];
function Fingering({chord}: {chord:ChordDef}) {
  return <svg aria-hidden="true" viewBox="0 0 66 46" width="60" height="42" className="max-w-full">
    <path d="M8 9h50m-50 11h50m-50 11h50m-50 11h50" fill="none" stroke="#958477" strokeWidth="1.3"/>
    {tuning.map((open,string)=>{
      const name=chord.notes[string-6+chord.notes.length];
      const note=name ? 12*(1+Number(name.at(-1)))+"C D EF G A B".indexOf(name[0])+Number(name.includes("#")):0;
      const fret=note-open;
      return <g key={string} transform={"translate("+(8+string*10)+" 0)"}>
        <path d="M0 9v33" stroke="#dac8b8" strokeWidth={1.45-string*.17}/>
        {!name?<path d="M-2 2l4 4m0-4l-4 4" stroke="#ddd"/>:
          <circle cy={fret?3.5+11*fret:4} r={fret?3.5:2.2} stroke="#71e2ff" fill={fret?"#71e2ff":"none"}/>}
      </g>;
    })}
  </svg>;
}

type Direction = "down" | "up";

export function GuitarPanel({ track }: { track: Track }) {
  const isRecording = useStore((s) => s.isRecording);
  const project = useStore((s) => s.project);
  const [direction, setDirection] = useState<Direction>("down");
  const [pluckMode, setPluckMode] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const heldRef = useRef<Map<string, string[]>>(new Map());

  const strum = (chord: ChordDef) => {
    const notes = direction === "down" ? chord.notes : [...chord.notes].reverse();
    setActive(chord.name);
    window.setTimeout(() => setActive((cur) => (cur === chord.name ? null : cur)), 220);
    const stagger = pluckMode ? 0.06 : 0.022; // seconds between strings
    notes.forEach((n, i) => {
      const delayMs = i * stagger * 1000;
      window.setTimeout(() => {
        const vel = pluckMode ? 0.85 : 0.7 + Math.random() * 0.2;
        audio.startNote(track.id, n, vel);
        if (isRecording) noteRecorder.noteOn(track.id, n, vel);
        // auto-release after a moment
        window.setTimeout(() => {
          audio.endNote(track.id, n);
          if (isRecording) noteRecorder.noteOff(track.id, n);
        }, 320);
      }, delayMs);
    });
  };

  // QWERTY: 1..8 strum chords
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const c = CHORDS.find((c) => c.key === e.key);
      if (c) {
        e.preventDefault();
        strum(c);
      }
      if (e.key === "/") {
        setDirection((d) => (d === "down" ? "up" : "down"));
      }
    };
    window.addEventListener("keydown", onDown);
    return () => window.removeEventListener("keydown", onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track.id, isRecording, direction, pluckMode]);

  // MIDI: noteon below 48 selects chord index (36..43); above 48 = single pluck note
  useMidiEvents(
    (e) => {
      const owned = project.midiMappings.some((m) => m.signature === e.signature);
      if (owned) return;
      if (!getSettings().midiPassthrough) return;
      if (e.type === "noteon") {
        if (e.data1 >= 36 && e.data1 <= 43) {
          const c = CHORDS[e.data1 - 36];
          if (c) strum(c);
        } else {
          const note = midiNoteToName(e.data1);
          const v = e.data2 / 127;
          audio.startNote(track.id, note, v);
          if (isRecording) noteRecorder.noteOn(track.id, note, v);
          heldRef.current.set(`midi-${e.data1}`, [note]);
        }
      } else if (e.type === "noteoff") {
        const held = heldRef.current.get(`midi-${e.data1}`);
        if (held) {
          held.forEach((n) => {
            audio.endNote(track.id, n);
            if (isRecording) noteRecorder.noteOff(track.id, n);
          });
          heldRef.current.delete(`midi-${e.data1}`);
        }
      }
    },
    [track.id, isRecording, project.midiMappings, direction, pluckMode],
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
          {track.name} · {pluckMode ? "Pluck" : "Strum"} {direction === "down" ? "↓" : "↑"}
        </span>
        <div className="flex gap-1">
          <button
            onClick={() => setDirection((d) => (d === "down" ? "up" : "down"))}
            className="px-2 py-1 text-[10px] font-mono panel-inset rounded hover:border-primary/60 border border-border"
          >
            {direction === "down" ? "Down ↓" : "Up ↑"}
          </button>
          <button
            onClick={() => setPluckMode((p) => !p)}
            className={`px-2 py-1 text-[10px] font-mono rounded border ${
              pluckMode ? "border-neon text-neon" : "panel-inset border-border"
            }`}
          >
            {pluckMode ? "Pluck" : "Strum"}
          </button>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {CHORDS.map((c) => (
          <button
            key={c.name}
            onPointerDown={e=>{ if(e.button===0)strum(c); }}
            onClick={e=>{ if(e.detail===0)strum(c); }}
            className={`min-h-24 bg-gradient-to-b from-[#372a24] to-[#171515] rounded-md border-2 flex flex-col items-center justify-center transition-colors ${
              active === c.name
                ? "border-primary bg-primary/30 glow-red"
                : "border-border hover:border-primary/60"
            }`}
          >
            <Fingering chord={c} />
            <span className="font-mono text-base font-semibold">{c.name}</span>
            <span className="font-mono text-[9px] text-muted-foreground mt-0.5">
              {c.key}
            </span>
          </button>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground font-mono">
        Press 1–8 to strum chords, "/" toggles direction. Pluck mode arpeggiates
        slower. Arm + Record to capture a take.
      </p>
      <InputTuner trackId={track.id} />
      <InstrumentAmp key={track.id} track={track} />
    </div>
  );
}
