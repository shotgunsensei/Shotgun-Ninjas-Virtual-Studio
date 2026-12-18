import { z } from "zod";
import type { AnyPreset, InstrumentKind, Project, Track } from "../../types";
import { VOCAL_MIX_PRESETS, vocalMixPresetPatch } from "../audio/vocalMixPresets";
import { MAX_JSON_IMPORT_BYTES } from "../storage/importValidation";
import { compactBackupPlan, compactRestoreBytes, projectEnvelope } from "../storage/projectEnvelope";

// A v2 portable backup embeds each region independently. Count its base64
// bytes arithmetically, then measure only the UTF-8 metadata with empty
// payloads. Never read a recording or build the actual backup during review.
export function portableBackupBytes(project: Project): number {
  let audio = 0;
  function media(blob?: Blob) {
    if (!blob) return {};
    audio += 4 * Math.ceil(blob.size / 3);
    return { base64: "", mimeType: blob.type || "application/octet-stream" };
  }
  const tracks = project.tracks.map((t) => ({
    ...t,
    audioClips: t.audioClips.map(({ blob, ...clip }) => ({ ...clip, ...media(blob) })),
  }));
  const samples = (project.samples ?? []).map(({ blob, ...s }) => ({ ...s, ...media(blob) }));
  let chopLab;
  if (project.chopLab) {
    const { sampleBlob, ...chop } = project.chopLab;
    chopLab = { ...chop, ...media(sampleBlob) };
  }
  if (audio >= MAX_JSON_IMPORT_BYTES) return audio;
  const payload = projectEnvelope(project, "project-with-samples", { tracks, samples, chopLab });
  return audio + new Blob([JSON.stringify(payload, null, 2)]).size;
}

// Only structured, bounded data crosses this boundary. In particular, an operation
// cannot carry a URL, processor, expression, file, callback or arbitrary property path.
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\x00-\x1f\x7f]+$/);
const target = z.string().min(1).max(160);
const normalized = z.number().min(0).max(1);
const beat = z.number().min(0).max(16384);
const alias = z.string().regex(/^np-[a-z0-9-]{1,36}$/);
const event = z.strictObject({
  note: z.string().max(12),
  time: beat,
  duration: z.number().positive().max(128),
  velocity: normalized,
  probability: normalized.optional(),
  accent: z.boolean().optional(),
  microTiming: z.number().min(-0.125).max(0.125).optional(),
});
const change = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("track"),
    id: alias,
    name: label,
    kind: z.enum(["piano", "guitar", "drums", "bass", "vocals"]),
  }),
  z.strictObject({
    op: z.literal("instrument"),
    track: target,
    preset: z.enum([
      "grand",
      "electric",
      "synth",
      "clean",
      "crunch",
      "acoustic",
      "electronic",
      "trap",
      "finger",
      "sub",
      "warm",
      "lofi",
    ]),
    presetId: label.optional(),
    kitId: z
      .enum([
        "trap",
        "boombap",
        "cyberpunk",
        "lofi",
        "cinematic",
        "demontruck",
        "neondojo",
        "garageband",
        "southerndirt",
        "cybertrap",
        "arcadeghosts",
      ])
      .optional(),
  }),
  z.strictObject({
    op: z.enum(["midi", "pattern"]),
    track: target,
    name: label,
    start: beat,
    length: z.number().positive().max(128),
    notes: z.array(event).min(1).max(512),
  }),
  z.strictObject({ op: z.literal("section"), bar: z.number().int().min(0).max(4095), label }),
  z.strictObject({ op: z.literal("tempo"), bpm: z.number().min(40).max(240) }),
  z.strictObject({
    op: z.literal("automation"),
    track: target,
    param: z.enum(["volume", "pan"]),
    points: z
      .array(z.strictObject({ beat, value: normalized }))
      .min(2)
      .max(128),
  }),
  z.strictObject({
    op: z.literal("effect"),
    track: target,
    effect: z.enum(["compressor", "saturation", "stereoWidth"]),
    amount: normalized,
  }),
  z.strictObject({ op: z.literal("preset"), track: target, name: label }),
  z.strictObject({
    op: z.literal("adjust"),
    track: target,
    param: z.enum(["volume", "pan", "low", "mid", "high", "reverb", "trimDb"]),
    value: z.number().min(-24).max(24),
  }),
  z.strictObject({ op: z.literal("master"), value: normalized }),
  z.strictObject({ op: z.literal("ambience"), track: target, scale: normalized }),
  z.strictObject({
    op: z.literal("split"),
    track: target,
    clip: target,
    seconds: z.array(z.number().positive()).min(1).max(64),
  }),
]);
export type Command = z.infer<typeof change>;
const planSchema = z.array(change).min(1).max(64);
export interface Permission {
  projectId: string;
  mode: "preview" | "add" | "edit";
  editableIds: ReadonlySet<string>;
}
export interface Host {
  id: () => string;
  create: (kind: InstrumentKind, name: string, preset: AnyPreset) => Track;
  supports: (kind: InstrumentKind, id: string) => boolean;
}
const presets: Record<InstrumentKind, AnyPreset[]> = {
  piano: ["electric", "grand", "synth"],
  bass: ["finger", "sub", "synth"],
  drums: ["acoustic", "electronic", "trap"],
  guitar: ["clean", "acoustic", "crunch"],
  vocals: ["clean", "warm", "lofi"],
};
const drum = /^(kick|snare|hat|ohat|clap|tomLow|tomHigh|crash|fx)$/;
const melodic = /^[A-G](?:#|b)?[0-8]$/;
const precision = (n: number) => Number(n.toFixed(3));
function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
export function parseCommands(data: unknown): Command[] {
  const parsed = planSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new Error("Invalid producer operation at " + issue.path.join(".") + ". " + issue.message.slice(0, 150));
  }
  return parsed.data;
}

/** Build an isolated candidate. Never mutate the source, its tracks, or any clip media. */
export function planChanges(source: Project, data: unknown, rights: Permission, host: Host) {
  check(rights.projectId === source.id, "This request belongs to another project.");
  const ops = parseCommands(data);
  const project = { ...source, tracks: [...source.tracks] };
  const aliases = new Map<string, string>();
  const summaries: string[] = [];
  let notes = 0,
    needsEdit = false;
  const extend = (end: number) => {
    check(end <= 16384, "That part exceeds the supported arrangement range.");
    project.bars = Math.max(project.bars, Math.ceil(end / 4));
  };
  for (const op of ops) {
    if (op.op === "track") {
      check(!aliases.has(op.id) && !source.tracks.some((t) => t.id === op.id), "Ambiguous new track reference.");
      check(aliases.size < 12, "Split this request into smaller groups of tracks.");
      const next = host.create(op.kind, op.name, presets[op.kind][0]!);
      next.volume = 0.65;
      project.tracks.push(next);
      aliases.set(op.id, next.id);
      summaries.push("Add " + op.name + " · " + op.kind + " track");
      continue;
    }
    if (op.op === "section") {
      check(
        !project.sections?.some((s) => s.bar === op.bar),
        "A section already starts at bar " + (op.bar + 1) + ". Choose another start bar.",
      );
      extend(4 * (op.bar + 1));
      project.sections = [...(project.sections ?? []), { id: host.id(), bar: op.bar, label: op.label }].sort(
        (a, b) => a.bar - b.bar,
      );
      summaries.push("Bar " + (op.bar + 1) + " · " + op.label);
      continue;
    }
    if (op.op === "tempo" || op.op === "master") {
      needsEdit = true;
      if (op.op === "tempo") {
        summaries.push(
          "Project tempo · " + project.bpm + " → " + precision(op.bpm) + " BPM (existing audio keeps its speed)",
        );
        project.bpm = op.bpm;
      } else {
        summaries.push("Master level · " + precision(project.masterVolume) + " → " + precision(op.value));
        project.masterVolume = op.value;
      }
      continue;
    }
    const created = aliases.get(op.track);
    const index = project.tracks.findIndex((t) => t.id === (created ?? op.track));
    const current = project.tracks[index];
    check(current && !current.reference, "Choose an editable project track. Reference tracks are protected.");
    if (!created) {
      check(rights.editableIds.has(current.id), "You cannot edit this track.");
      needsEdit = true;
    }
    const t = { ...current };
    project.tracks[index] = t;
    const prefix = t.name + " · ";
    switch (op.op) {
      case "instrument": {
        check(created && presets[t.kind].includes(op.preset), "Choose a compatible instrument for a new track.");
        check(!op.presetId || host.supports(t.kind, op.presetId), "Unknown or incompatible instrument.");
        check(!op.kitId || t.kind === "drums", "Choose a drum track for that kit.");
        t.preset = op.preset;
        t.presetId = op.presetId;
        t.kitId = op.kitId;
        summaries.push(prefix + "Use " + (op.presetId ?? op.kitId ?? op.preset).replace(/[.\-]/g, " "));
        break;
      }
      case "midi":
      case "pattern": {
        notes += op.notes.length;
        check(
          notes <= 2048 && t.kind !== "vocals" && (t.kind === "drums") === (op.op === "pattern"),
          "Check the MIDI destination, part size and instrument.",
        );
        const test = t.kind === "drums" ? drum : melodic;
        for (const n of op.notes) {
          const onset = n.time + (n.microTiming ?? 0);
          check(
            test.test(n.note) && n.time < op.length && onset >= 0 && onset + n.duration <= op.length + 0.00001,
            "An invalid note or hit exceeds the clip.",
          );
        }
        extend(op.start + op.length);
        t.noteClips = [
          ...t.noteClips,
          { id: host.id(), start: op.start, length: op.length, name: op.name, notes: op.notes },
        ];
        summaries.push(
          prefix +
            op.notes.length +
            " " +
            (op.op === "pattern" ? "hits" : "notes") +
            " from bar " +
            precision(op.start / 4 + 1) +
            " for " +
            precision(op.length / 4) +
            " bars",
        );
        break;
      }
      case "automation": {
        check(
          !t.automationLanes?.some((l) => l.param === op.param),
          "Keep the existing " + op.param + " lane. Choose another track.",
        );
        check(
          op.points.every((p, i) => !i || p.beat > op.points[i - 1]!.beat),
          "Automation points must be in time order.",
        );
        extend(op.points.at(-1)!.beat);
        t.automationLanes = [
          ...(t.automationLanes ?? []),
          { id: host.id(), param: op.param, breakpoints: op.points, interpolation: "linear" },
        ];
        summaries.push(prefix + op.points.length + " " + op.param + " automation points");
        break;
      }
      case "preset": {
        const p = VOCAL_MIX_PRESETS.find((x) => x.name === op.name);
        check(p && t.kind === "vocals", "This preset requires a vocal track.");
        Object.assign(t, vocalMixPresetPatch(t, p));
        summaries.push(prefix + p.name + " preset · replace EQ, compression, saturation, bitcrusher and sends");
        break;
      }
      case "effect":
        t.fxRack = { ...t.fxRack, [op.effect]: { enabled: true, amount: op.amount, preset: "custom" } };
        summaries.push(prefix + op.effect + " · " + precision(op.amount * 100) + "%");
        break;
      case "ambience": {
        const wet = t.sends?.roomReverb ?? t.sound?.reverbSend ?? t.fx.reverb;
        t.sends = {
          ...t.sends,
          roomReverb: wet * op.scale,
          neonHall: (t.sends?.neonHall ?? (t.sound?.chorusSend ?? 0) * 0.45) * op.scale,
        };
        t.fx = { ...t.fx, reverb: t.fx.reverb * op.scale };
        const reverb = t.fxRack?.reverb;
        if (reverb?.enabled)
          t.fxRack = { ...t.fxRack, reverb: { ...reverb, amount: (reverb.amount ?? 0.5) * op.scale } };
        summaries.push(prefix + "Scale room, hall and reverb to " + precision(op.scale * 100) + "%");
        break;
      }
      case "adjust": {
        const k = op.param,
          v = op.value;
        let before: number;
        if (k === "low" || k === "mid" || k === "high") {
          check(Math.abs(v) <= 12, "EQ must be within ±12 dB.");
          const eq = t.eq ?? { low: 0, mid: 0, high: 0, hpfOn: false, hpfHz: 80 };
          before = eq[k];
          t.eq = { ...eq, [k]: v };
          if (t.fxRack?.eq?.enabled === false) t.fxRack = { ...t.fxRack, eq: { ...t.fxRack.eq, enabled: true } };
        } else if (k === "trimDb") {
          before = t.trimDb ?? 0;
          t.trimDb = v;
        } else {
          check(v >= (k === "pan" ? -1 : 0) && v <= 1, "Invalid channel setting.");
          if (k === "reverb") {
            before = t.fx.reverb;
            t.fx = { ...t.fx, reverb: v };
            if (t.fxRack?.reverb)
              t.fxRack = { ...t.fxRack, reverb: { ...t.fxRack.reverb, amount: v, enabled: v > 0 } };
          } else {
            check(
              !t.automationLanes?.some((l) => l.param === k),
              "That control is automated. Edit its lane instead.",
            );
            before = t[k];
            t[k] = v;
          }
        }
        summaries.push(prefix + k + " · " + precision(before) + " → " + precision(v));
        break;
      }
      case "split": {
        const clip = t.audioClips.find((c) => c.id === op.clip);
        check(clip?.blob, "The original recording must be available locally.");
        const edges = [0, ...op.seconds, clip.durationSec];
        // Match Store.splitAudioClip. Locally all regions share the same
        // immutable source, even if this is an as-yet unsaved recording.
        const blobKey = clip.blobKey ?? [project.id, t.id, clip.id].join(":");
        const parts = edges.slice(1).map((end, i) => {
          const start = edges[i]!;
          check(end - start >= 0.02, "Split points must be within the clip and at least 20 ms apart.");
          return {
            ...clip,
            blobKey,
            id: i ? host.id() : clip.id,
            start: clip.start + (start * project.bpm) / 60,
            durationSec: end - start,
            offsetSec: (clip.offsetSec ?? 0) + start,
            envelope: clip.envelope && { ...clip.envelope, skipSec: clip.envelope.skipSec + start },
            sourceDurationSec: clip.sourceDurationSec ?? (clip.offsetSec ?? 0) + clip.durationSec,
          };
        });
        t.audioClips = t.audioClips.flatMap((c) => (c === clip ? parts : [c]));
        summaries.push(
          prefix + "Split into " + parts.length + " editable regions, retaining the complete recording.",
        );
        break;
      }
    }
  }
  if (project.bars !== source.bars) {
    if (source.loopEnabled && source.loopEndBeat === source.bars * 4) {
      project.loopEndBeat = project.bars * 4;
      summaries.push("Extend loop to bar " + project.bars);
    }
    summaries.push("Timeline · " + source.bars + " → " + project.bars + " bars");
  }
  if (ops.some((op) => op.op === "split")) {
    const { bytes, complete, payload } = compactBackupPlan(project);
    const compatible = portableBackupBytes(project);
    check(
      (complete ? bytes : compatible) <= MAX_JSON_IMPORT_BYTES && compactRestoreBytes(payload) <= MAX_JSON_IMPORT_BYTES,
      "These regions would exceed the 150 MiB backup or restore limit. Try a shorter recording.",
    );
    summaries.push(
      !complete ? "Relink missing audio before making a full backup. The v2 backup omits unavailable audio." :
      `Choose Compact backup in Advanced export options for a portable backup of about ${(bytes / 1048576).toFixed(1)} MiB. ` +
      (compatible > MAX_JSON_IMPORT_BYTES
        ? "The older v2 export would exceed 150 MiB."
        : `The older v2 format repeats audio and uses about ${(compatible / 1048576).toFixed(1)} MiB.`),
    );
  }
  const allowed = rights.mode === "edit" || (rights.mode === "add" && !needsEdit);
  return { project, summaries, allowed, needsEdit };
}
