import type { AutomationBreakpoint, DrumKitId, InstrumentKind, NoteEvent, Project } from "../../types";
import { createCreativeVariation } from "../creative/creativeCompass";
import { editPianoRollNotes, MIDI_KEY_NAMES, pianoNoteToMidi } from "../midi/pianoRollEdits";
import type { Command } from "./commands";
import { answerVoice, drumPart, genreOf, melodicPart } from "./musicParts";
import { grooveNotes, progression, sourceClip, tonalEvidence, type Tonality } from "./musicTheory";

export { inspectMidi } from "./musicTheory";

export const examples: string[] = [
  "Create a dark trap beat at 145 BPM in F minor.",
  "Give this vocal a polished modern rap sound.",
  "Generate a piano progression with cinematic tension.",
  "Create a country-rock drum arrangement.",
  "Make the bass and kick work better together.",
  "Create an orchestral introduction that builds into a metal arrangement.",
  "Suggest a chord progression",
  "Suggest a melody",
  "Write a bassline",
  "Make a house drum pattern",
  "Write a countermelody",
  "Add a harmony",
  "Suggest an arrangement",
  "Generate a variation",
  "Extract my MIDI groove onto drums",
  "Humanize my MIDI",
];

type Plan = { title: string; description: string; commands: Command[] };

function parse(text: string) {
  if (
    !text ||
    text.length > 640 ||
    /[<>{};=\x00-\x08]|\b(delete|erase|upload|download|run|clone|impersonate|replace|remove|execute|eval)\b/.test(
      text,
    )
  ) {
    throw new Error("Choose a supported musical idea or describe a short production change.");
  }
  const tempo = text.match(/(?:^|\s)(\d{1,3}(?:\.\d+)?)\s*bpm\b/);
  const bpm = tempo && Number(tempo[1]);
  if (/bpm\b/.test(text) && (!bpm || bpm < 40 || bpm > 240 || (text.match(/bpm\b/g)?.length ?? 0) > 1)) {
    throw new Error("Specify one tempo between 40 and 240 BPM.");
  }
  const names = [...text.replace(/\bi am\b/g, "").matchAll(/\b([a-g])([#b]?)\s*(major|minor|maj|min|m)\b/g)];
  if (names.length > 1) throw new Error("Choose one key for this sketch.");
  const named = names[0];
  if (!named && /\b(major|minor)\b/.test(text))
    throw new Error("Name the scale root too, such as F minor or G major.");
  const key: Tonality | undefined = named
    ? {
        root: pianoNoteToMidi(named[1] + named[2] + "4")! % 12,
        mode: named[3].startsWith("maj") ? "major" : "minor",
      }
    : undefined;
  const duration = text.match(/(?:^|\s)(\d+)[ -]*bars?\b/);
  const bars = duration && Number(duration[1]);
  if (/\d[ -]*bars?\b/.test(text) && (!bars || bars > 8)) throw new Error("Choose a one to eight bar sketch.");
  return { bpm, key, bars };
}

// Draw a short fader dip at each actual kick onset and recover before the next.
// Keep the user's baseline level outside the chosen passage.
function kickDips(project: Project, start: number, end: number, level: number) {
  const kicks: number[] = [];
  let inspected = 0;
  outer: for (const track of project.tracks) {
    if (track.reference || track.muted || track.kind !== "drums") continue;
    for (const clip of track.noteClips.slice(0, 512)) {
      if (clip.start >= end || clip.start + clip.length <= start) continue;
      for (const note of clip.notes.slice(0, 512)) {
        if (++inspected > 4096) break outer;
        if (note.note !== "kick" || note.velocity <= 0 || note.probability === 0) continue;
        const beat = clip.start + note.time + (note.microTiming ?? 0);
        if (beat >= start && beat < end - 0.02) kicks.push(beat);
      }
      if (kicks.length >= 128) break;
    }
    if (kicks.length >= 128) break;
  }
  const points: AutomationBreakpoint[] = [];
  for (const beat of kicks.sort((a, b) => a - b)) {
    if (points.length >= 48) break;
    const before = Math.max(0, beat - 0.05);
    if (points.length && before <= points[points.length - 1].beat) continue;
    if (before < beat) points.push({ beat: before, value: level });
    points.push({ beat, value: level * 0.63 }, { beat: Math.min(end, beat + 0.24), value: level });
  }
  return points;
}

function mixPlan(
  project: Project,
  selectedId: string | null,
  text: string,
  start: number,
  bars: number,
): Plan | undefined {
  const tracks = project.tracks.filter((t) => !t.reference);
  const selected = tracks.find((t) => t.id === selectedId);
  if (/\b(vocals?|voice)\b/.test(text)) {
    if (
      !/\b(polish(ed)?|mix|preset|rap|pop|trap|rock)\b/.test(text) ||
      /\b(imitate|copy|mimic|like|recreate|synthesize|generate|transcribe|separate|harmoni[sz]e)\b/.test(text)
    ) {
      throw new Error("For a vocal channel, request a Rap, Trap, Pop or Rock mix preset.");
    }
    const target = selected?.kind === "vocals" ? selected : tracks.find((t) => t.kind === "vocals");
    const commands: Command[] = [];
    if (!target) commands.push({ op: "track", id: "np-voice", name: "Vocal", kind: "vocals" });
    const preset = /\btrap\b/.test(text)
      ? "Trap"
      : /\bpop\b/.test(text)
        ? "Pop"
        : /\brock\b/.test(text)
          ? "Rock"
          : "Rap";
    commands.push({ op: "preset", track: target?.id ?? "np-voice", name: preset });
    return {
      title: preset + " vocal sound",
      description:
        "Apply the Studio " +
        preset +
        " channel preset to " +
        (target?.name ?? "a new vocal track") +
        ". This sets EQ, dynamics and sends." +
        (!target?.audioClips.length ? " Record or import a take to hear it." : ""),
      commands,
    };
  }
  if (
    !/\bbass\b/.test(text) ||
    !/\bkick\b/.test(text) ||
    !/\b(mix|space|room|balance|duck|sidechain|together|separate)\b/.test(text)
  )
    return;
  const bass = selected?.kind === "bass" ? selected : tracks.find((t) => t.kind === "bass");
  if (!bass) throw new Error("Add a bass track before requesting kick and bass separation.");
  if (bass.automationLanes?.some((l) => l.param === "volume"))
    throw new Error(
      "Your bass already has volume automation. Choose a different bass track to keep the lane intact.",
    );
  const points = kickDips(project, start, start + bars * 4, bass.volume);
  if (!points.length || bass.volume <= 0)
    throw new Error("Choose a passage with MIDI kicks and turn up the bass fader to draw the volume dips.");
  const count = points.filter((p) => p.value < bass.volume).length;
  return {
    title: "Make room for the kick",
    description:
      "Dip " +
      bass.name +
      " at " +
      count +
      " MIDI kick onset" +
      (count === 1 ? "" : "s") +
      " and recover in about a quarter beat. This is editable volume automation.",
    commands: [{ op: "automation", track: bass.id, param: "volume", points }],
  };
}

function fit(notes: NoteEvent[], length: number): NoteEvent[] {
  const result: NoteEvent[] = [];
  for (const n of notes) {
    const time = Math.max(0, n.time + (n.microTiming ?? 0));
    const duration = Math.min(n.duration, length - time);
    if (duration < 0.01 || n.velocity <= 0 || n.probability === 0) continue;
    result.push({
      note: n.note,
      time,
      duration,
      velocity: n.velocity,
      ...(n.probability !== undefined ? { probability: n.probability } : {}),
      ...(n.accent !== undefined ? { accent: n.accent } : {}),
    });
  }
  if (!result.length) throw new Error("Choose a MIDI phrase with notes inside the first eight bars.");
  return result.sort((a, b) => a.time - b.time);
}

export function compose(
  project: Project,
  selectedId: string | null,
  prompt: string,
  start: number,
  variant: number,
): Plan {
  if (
    !Number.isFinite(start) ||
    start < 0 ||
    !Number.isInteger(start / 4) ||
    !Number.isInteger(variant) ||
    variant < 0 ||
    variant > 99
  )
    throw new Error("Choose a valid starting bar and variation.");
  const text = prompt.trim().toLowerCase().replaceAll("♯", "#").replaceAll("♭", "b").replace(/[–—‑]/g, "-");
  const request = parse(text);
  const arrangement = /\b(arrange|arrangement|intro|introduction)\b/.test(text);
  const bars = request.bars ?? (arrangement ? 8 : 4);
  const mix = mixPlan(project, selectedId, text, start, bars);
  if (mix) return mix;

  const genre = genreOf(text);
  const tension = /\b(cinematic|tension|tense|orchestral)\b/.test(text);
  const dark = tension || /\b(dark|moody|sad|trap|metal)\b/.test(text);
  const key = request.key ??
    (dark ? ({ root: 9, mode: "minor" } as const) : tonalEvidence(project).key) ?? { root: 0, mode: "major" };
  const keyName = MIDI_KEY_NAMES[key.root] + " " + key.mode;
  const cycle = progression(key, variant, tension)
    .slice(0, bars)
    .map((chord) => chord.name)
    .join(" → ");
  const commands: Command[] = [];
  if (request.bpm && request.bpm !== project.bpm) commands.push({ op: "tempo", bpm: request.bpm });
  function add(
    id: string,
    name: string,
    kind: InstrumentKind,
    notes: NoteEvent[],
    length = bars * 4,
    offset = 0,
    presetId?: string,
    kitId?: DrumKitId,
  ) {
    const track = "np-" + id;
    const preset =
      kind === "drums"
        ? kitId === "trap"
          ? "trap"
          : "acoustic"
        : kind === "guitar"
          ? presetId === "guitar.crunch"
            ? "crunch"
            : "clean"
          : kind === "bass"
            ? presetId === "bass.808"
              ? "sub"
              : "finger"
            : "grand";
    commands.push(
      { op: "track", id: track, name, kind },
      { op: "instrument", track, preset, ...(presetId ? { presetId } : {}), ...(kitId ? { kitId } : {}) },
      {
        op: kind === "drums" ? "pattern" : "midi",
        track,
        name,
        start: start + offset,
        length,
        notes: fit(notes, length),
      },
    );
    return track;
  }
  const plan = (title: string, description: string): Plan => ({
    title,
    description:
      description +
      (request.bpm && request.bpm !== project.bpm ? " Set the whole project to " + request.bpm + " BPM." : ""),
    commands,
  });

  if (/\b(groove|extract timing)\b/.test(text)) {
    const source = sourceClip(project, selectedId, start);
    if (!source) throw new Error("Choose an existing MIDI part to extract its groove.");
    const drums = drumPart(genre, bars, variant);
    add(
      "groove",
      "Extracted groove",
      "drums",
      grooveNotes(source.clip, drums.notes, bars),
      bars * 4,
      0,
      undefined,
      drums.kit,
    );
    return plan(
      "Transfer groove",
      "Apply median timing offsets and blended accents from " +
        source.track.name +
        " to a new " +
        genre +
        " drum pattern.",
    );
  }

  const humanize = /\bhumani[sz](e|ation)\b/.test(text);
  const variation = /\b(variation|variations|vary)\b/.test(text);
  const counter = /\bcounter[ -]?melod(y|ies)\b/.test(text);
  const harmony = /\b(harmony|harmonies|harmoni[sz]e)\b/.test(text);
  if (humanize || variation || harmony || counter) {
    const source = sourceClip(project, selectedId, start, harmony || counter);
    if (!source)
      throw new Error(
        "Add a " + (harmony || counter ? "melodic " : "") + "MIDI clip first, then select its track.",
      );
    const { track, clip } = source;
    const length = Math.min(clip.length, 32);
    const notes = fit(clip.notes.slice(0, 512), length);
    const label = humanize ? "Humanized phrase" : variation ? "Variation" : counter ? "Countermelody" : "Harmony";
    let phrase: NoteEvent[];
    if (humanize) {
      phrase = editPianoRollNotes(
        { notes, length },
        notes.map((_, i) => i),
        0.25,
        { kind: "humanize", seed: variant + 31221 },
      ).notes;
    } else if (variation) {
      const choices = ["answer", "lift", "pocket"] as const;
      phrase = createCreativeVariation({
        id: "np-variation",
        track,
        source: { ...clip, notes },
        start,
        variation: choices[variant % 3],
        rootSemitone: key.root,
        scale: key.mode,
      }).notes;
    } else {
      phrase = answerVoice(
        notes.filter((n) => pianoNoteToMidi(n.note) !== null),
        key,
        counter,
        variant,
      );
    }
    const kind = counter || harmony ? "piano" : track.kind;
    const size = variation ? 8 : length;
    const sourceSound =
      !counter && !harmony && !track.sampleInstrument && kind !== "drums" ? track.presetId : undefined;
    add("phrase", label, kind, phrase, size, 0, sourceSound, kind === "drums" ? track.kitId : undefined);
    const detail = humanize
      ? "Vary timing and velocity on a MIDI copy."
      : variation
        ? "Try a two-bar variation."
        : counter
          ? "Answer the top line half a beat later with an inverted contour in " + keyName + "."
          : "Follow the upper voice in " + keyName + ".";
    return plan(
      label,
      detail + " Source · " + track.name + " · " + size / 4 + " bars. The original stays in place.",
    );
  }

  function section(bar: number, label: string) {
    if (!project.sections?.some((s) => s.bar === bar)) commands.push({ op: "section", bar, label });
  }
  if (text.includes("orchestral") && genre === "metal") {
    if (bars < 2) throw new Error("Use at least two bars for a transition.");
    const intro = Math.floor(bars / 2);
    const hit = bars - intro;
    const entry = intro * 4;
    section(start / 4, "Orchestral intro");
    section(start / 4 + intro, "Metal");
    const track = add(
      "brass",
      "Cinematic brass",
      "piano",
      melodicPart("chords", key, intro, variant, true),
      entry,
      0,
      "brass.cinematic",
    );
    commands.push({
      op: "automation",
      track,
      param: "volume",
      points: [
        { beat: start, value: 0.27 },
        { beat: start + entry - 0.5, value: 0.75 },
      ],
    });
    add(
      "riff",
      "Metal riff",
      "guitar",
      melodicPart("metal", key, hit, variant, true),
      hit * 4,
      entry,
      "guitar.crunch",
    );
    commands.push({ op: "effect", track: "np-riff", effect: "saturation", amount: 0.28 });
    const drums = drumPart("metal", hit, variant);
    add("metal", "Double kick", "drums", drums.notes, hit * 4, entry, undefined, drums.kit);
    return plan(
      "Orchestral intro to metal",
      keyName +
        " · " +
        intro +
        " bars of synthesized brass with a crescendo, then " +
        hit +
        " bars of guitar and double kick.",
    );
  }

  const drumsOnly = /\b(drums?|kick|percussion|hi[- ]?hats?)\b/.test(text);
  const beat = /\b(beat|beats|song|backing track)\b/.test(text) || (arrangement && !drumsOnly);
  const melody = /\b(melody|melodies|lead|motif)\b/.test(text);
  const chords = /\b(chords?|progression)\b/.test(text) || (!melody && /\bpiano\b/.test(text));
  const bass = /\bbass( ?line)?\b/.test(text);
  if (!drumsOnly && !beat && !chords && !melody && !bass)
    throw new Error("Try a beat, chord progression, melody, bassline, drum pattern or a MIDI edit.");
  if (arrangement && bars > 1) {
    section(start / 4, "Verse");
    section(start / 4 + Math.floor(bars / 2), "Hook");
  }
  const parts: string[] = [];
  if (beat || drumsOnly) {
    const drums = drumPart(genre, bars, variant, arrangement);
    add("drums", genre + " drums", "drums", drums.notes, bars * 4, 0, undefined, drums.kit);
    parts.push(genre + " drums");
  }
  if (beat || bass) {
    add(
      "bass",
      genre === "trap" ? "808 bass" : "Bassline",
      "bass",
      melodicPart("bass", key, bars, variant, tension),
      bars * 4,
      0,
      genre === "trap" ? "bass.808" : "bass.finger",
    );
    parts.push("bass");
  }
  if (beat || chords) {
    const pad = dark && !text.includes("piano");
    add(
      "chords",
      pad ? "Dark pad" : "Piano progression",
      "piano",
      melodicPart("chords", key, bars, variant, tension),
      bars * 4,
      0,
      pad ? "pad.dark" : "keys.grand-piano",
    );
    parts.push(pad ? "pad" : "piano");
  }
  if (melody || (beat && arrangement)) {
    const offset = arrangement && beat ? Math.floor(bars / 2) : 0;
    add(
      "lead",
      "Melody",
      "piano",
      melodicPart("melody", key, bars, variant, tension)
        .filter((n) => n.time >= offset * 4)
        .map((n) => ({ ...n, time: n.time - offset * 4 })),
      (bars - offset) * 4,
      offset * 4,
      text.includes("piano") ? "keys.grand-piano" : "lead.silk",
    );
    parts.push("melody");
  }
  const backing = beat || bass || chords || melody;
  return plan(
    (arrangement ? "Arrangement" : parts.join(" + ")) + " · " + bars + " bars",
    (backing ? keyName + " · " + cycle + ". " : "") +
      (arrangement ? parts.join(", ") + ". " : "") +
      (arrangement && bars > 1 ? "Build from verse to hook." : "The new clips are editable in the timeline."),
  );
}
