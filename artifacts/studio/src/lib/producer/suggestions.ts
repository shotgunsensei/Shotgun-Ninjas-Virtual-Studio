import type { Project, Track } from "../../types";
import type { MixFinding, SignalReport } from "./analysis";
import type { Command } from "./commands";
import { parseCommands } from "./commands";

function clamp(x: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(x, hi));
}
export function fixFor(m: MixFinding, p: Project): Command | undefined {
  const d = m.amount;
  if (d === undefined || !Number.isFinite(d)) return;
  if (m.action === "master") {
    const value = clamp(p.masterVolume * 10 ** (d / 20), 0, 1);
    return value !== p.masterVolume ? { op: "master", value } : undefined;
  }
  const t = p.tracks.find((t) => t.id === m.trackId && !t.reference);
  if (!t) return;
  const track = t.id;
  switch (m.action) {
    case "gain": {
      const value = clamp((t.trimDb ?? 0) + d, -24, 24);
      if (value !== (t.trimDb ?? 0)) return { op: "adjust", track, param: "trimDb", value };
      break;
    }
    case "low":
    case "mid":
    case "high": {
      const level = t.eq?.[m.action] ?? 0;
      const value = clamp(level + d, -12, 12);
      if (value !== level) return { op: "adjust", track, param: m.action, value };
      break;
    }
    case "reverb": {
      const wet = Math.max(
        t.fxRack?.reverb?.enabled ? (t.fxRack.reverb.amount ?? 0.5) : 0,
        t.sends?.roomReverb ?? t.sound?.reverbSend ?? t.fx.reverb,
        t.sends?.neonHall ?? 0,
      );
      if (wet > 0.001) return { op: "ambience", track, scale: clamp(d, 0, 1) };
      break;
    }
    case "pan":
      if (t.pan && !t.automationLanes?.some((l) => l.param === "pan"))
        return { op: "adjust", track, param: "pan", value: clamp(t.pan * d, -1, 1) };
      break;
    case "compressor":
      if (!t.fxRack?.compressor?.enabled) return { op: "effect", track, effect: "compressor", amount: d };
  }
  return undefined;
}

// A pair of findings can point at the same control. Do not stack gain cuts or
// count a control twice when the user accepts multiple recommendations.
export function uniqueFixes(fixes: Command[]) {
  const unique = new Map<string, Command>();
  for (const c of fixes) {
    const key =
      c.op === "adjust"
        ? JSON.stringify([c.track, c.param])
        : c.op === "effect"
          ? JSON.stringify([c.track, c.effect])
          : c.op === "ambience"
            ? JSON.stringify([c.track, c.op])
            : c.op;
    if (!unique.has(key)) unique.set(key, c);
  }
  return [...unique.values()];
}

export function transcribe(r: SignalReport, bpm: number, start: number, drums: boolean): Command[] {
  const track = "np-transcript";
  const length = Math.min(128, (r.duration * bpm) / 60);
  const notes = (drums ? r.drums : r.notes)
    .filter((n) => n.time >= 0 && n.time < length)
    .map((n) => ({ ...n, duration: Math.min(n.duration, length - n.time) }));
  if (!notes.length) throw new Error("No reliable events in this excerpt. Try an isolated recording.");
  return [
    {
      op: "track",
      id: track,
      name: drums ? "Detected rhythm" : "Detected melody",
      kind: drums ? "drums" : "piano",
    },
    { op: "instrument", track, preset: drums ? "acoustic" : "electric" },
    { op: drums ? "pattern" : "midi", track, length, name: "Transcription", start, notes },
  ];
}

// Only offer split operations for a single, unambiguous recording. The
// analysis time origin is the start of the rendered bar, not the source file.
export function segment(t: Track, r: SignalReport, bpm: number, start: number): Command | undefined {
  if (t.noteClips.length || t.audioClips.length !== 1) return;
  const clip = t.audioClips[0]!;
  if (!clip.blob) return;
  const offset = ((start - clip.start) * 60) / bpm;
  const seconds: number[] = [];
  const edges = r.regions.length > 1 ? r.regions.slice(1).map((x) => x.start) : r.transients.slice(1);
  for (const e of edges) {
    const point = e + offset;
    if (point > (seconds.at(-1) ?? 0) + 0.05 && point < clip.durationSec - 0.05) seconds.push(point);
    if (seconds.length === 64) break;
  }
  if (seconds.length) return { op: "split", clip: clip.id, track: t.id, seconds };
  return undefined;
}

interface Recipe {
  name: string;
  commands: Command[];
}
function key(id: string) {
  return "studio.ninja-producer.v1." + id;
}
export function recipes(id: string): Recipe[] {
  try {
    const raw = localStorage.getItem(key(id));
    if (!raw || raw.length > 500000) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((x) => typeof x?.name === "string" && x.name.length <= 60 && Array.isArray(x.commands));
  } catch {
    return [];
  }
}
export function saveRecipe(id: string, name: string, commands: Command[] | null) {
  const label = name.trim();
  if (!label || label.length > 60) throw new Error("Enter a preset name of up to 60 characters.");
  const list = recipes(id);
  if (commands && list.some((r) => r.name === label)) throw new Error("That preset name is already in use.");
  const result = commands
    ? [...list, { name: label, commands: parseCommands(commands) }]
    : list.filter((r) => r.name !== label);
  const json = JSON.stringify(result);
  if (json.length > 500000)
    throw new Error("This preset exceeds the local preset storage budget. Remove unused presets.");
  localStorage.setItem(key(id), json);
  return result;
}
