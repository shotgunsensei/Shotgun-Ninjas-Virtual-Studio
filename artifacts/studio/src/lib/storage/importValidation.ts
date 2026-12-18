import type { MixerBus, MixerBusAutomationLane, MixerBusInsert } from "../../types";
import type { ProjectJson } from "./db";
import { busAutomationTarget, mixerBusAutomationBounds, mixerBusAutomationKey, supportsBusAutomationTarget } from "../audio/mixerBusAutomation";
import { busSendDestinations, normalizeMixerRouting } from "../audio/mixerRouting";
import { CABINET_BUDGET, cabinetCost, validateCabinetResponse } from "../audio/cabinetResponse";
import { isMixerInsertKind, MIXER_INSERTS } from "../plugins/mixerInserts";

/** Import-only checks run before migration, media decoding, or persistence.
 * Missing legacy optional fields keep the migrator's defaults. Explicitly
 * malformed containers are rejected rather than silently losing user data. */
type JsonObject = Record<string, unknown>;

// Stability budgets for a parsed JSON tree, not project/feature entitlements.
// The persisted schema is far shallower; iterative traversal bounds validation
// work and rejects non-finite JSON number overflow even in optional fields.
export const MAX_PROJECT_IMPORT_DEPTH = 32;
export const MAX_PROJECT_IMPORT_VALUES = 1_000_000;
export const MAX_JSON_IMPORT_BYTES = 150 * 1024 * 1024;

function invalid(path: string, requirement: string): never {
  throw new Error(`Invalid project file: ${path} ${requirement}.`);
}

function object(value: unknown, path: string): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    invalid(path, "must be an object");
  }
  return value as JsonObject;
}

function array(value: unknown, path: string, optional = true): unknown[] {
  if (value === undefined && optional) return [];
  if (!Array.isArray(value)) invalid(path, "must be an array");
  return value;
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string" || !value.trim()) invalid(path, "must be a non-empty string");
  return value;
}

function number(value: unknown, path: string, minimum = -Infinity, positive = false): number {
  if (typeof value !== "number" || !Number.isFinite(value)) invalid(path, "must be a finite number");
  if (value < minimum || (positive && value === minimum)) {
    invalid(path, `must be ${positive ? "greater than" : "at least"} ${minimum}`);
  }
  return value;
}

function boundedNumber(value: unknown, path: string, minimum: number, maximum: number): number {
  const parsed = number(value, path, minimum);
  if (parsed > maximum) invalid(path, `must be at most ${maximum}`);
  return parsed;
}

function optionalFields(value: JsonObject, path: string, strings: string[], numbers: string[], booleans: string[] = []): void {
  for (const key of strings) {
    if (value[key] !== undefined && typeof value[key] !== "string") invalid(`${path}.${key}`, "must be a string");
  }
  for (const key of numbers) {
    if (value[key] !== undefined) number(value[key], `${path}.${key}`);
  }
  for (const key of booleans) {
    if (value[key] !== undefined && typeof value[key] !== "boolean") invalid(`${path}.${key}`, "must be a boolean");
  }
}

function unique(value: unknown, path: string, seen: Set<string>): string {
  const id = string(value, path);
  if (seen.has(id)) invalid(path, "must be unique");
  seen.add(id);
  return id;
}

function checkTree(root: unknown): void {
  const pending = [{ value: root, path: "project", depth: 0 }];
  let visited = 0;
  while (pending.length) {
    const entry = pending.pop()!;
    if (++visited > MAX_PROJECT_IMPORT_VALUES) invalid("project", "exceeds the safe import structure budget");
    if (typeof entry.value === "number") number(entry.value, entry.path);
    if (!entry.value || typeof entry.value !== "object") continue;
    if (entry.depth >= MAX_PROJECT_IMPORT_DEPTH) invalid(entry.path, "is nested too deeply to import safely");
    if (Array.isArray(entry.value) && visited + pending.length + entry.value.length > MAX_PROJECT_IMPORT_VALUES) {
      invalid("project", "exceeds the safe import structure budget");
    }
    const entries = Object.entries(entry.value);
    if (visited + pending.length + entries.length > MAX_PROJECT_IMPORT_VALUES) {
      invalid("project", "exceeds the safe import structure budget");
    }
    for (const [key, value] of entries) {
      pending.push({ value, path: `${entry.path}.${key}`, depth: entry.depth + 1 });
    }
  }
}

function media(value: JsonObject, path: string): void {
  optionalFields(value, path, ["blobKey", "base64", "mimeType"], []);
  if (value.base64 !== undefined && value.base64 !== "") {
    string(value.mimeType, `${path}.mimeType`);
    // Reject malformed media during summary, before atob allocates its output.
    const encoded = value.base64 as string;
    const padding = encoded.indexOf("=");
    if (
      encoded.length % 4 === 1 || /[^A-Za-z0-9+/=]/.test(encoded) ||
      (padding !== -1 && (encoded.length % 4 !== 0 || padding < encoded.length - 2 || !/^={1,2}$/.test(encoded.slice(padding))))
    ) {
      invalid(`${path}.base64`, "must contain valid base64 audio data");
    }
  }
}

// Adler-32 over the original ASCII fields, batched to avoid overflow.
// This detects accidental corruption, not malicious modifications.
export function mediaChecksum(mimeType: string, base64: string): string {
  let a = 1;
  let b = 0;
  for (const text of [mimeType, base64]) {
    for (let i = 0; i < text.length;) {
      const end = Math.min(i + 5552, text.length);
      while (i < end) {
        a += text.charCodeAt(i++);
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
  }
  return (b * 65536 + a).toString(16).padStart(8, "0");
}

/** Run after structural validation and before decoding any audio. Resolve
 * references only into this file. A reference never selects a local key. */
export function validateMediaTable(data: ProjectJson): void {
  const compact = data.version === 3;
  if (compact !== (data.brand?.exportMode === "project-compact") ||
      compact !== (data.sources !== undefined)) {
    invalid("sources", "does not match the backup version");
  }
  const used = new Set<number>();
  if (compact) {
    checkTree(data.sources);
    for (const [i, source] of array(data.sources, "sources", false).entries()) {
      const path = `sources[${i}]`;
      const entry = object(source, path);
      const mime = string(entry.mimeType, `${path}.mimeType`);
      if (/[^ -~]/.test(mime)) invalid(path, "has invalid media type");
      const audio = string(entry.base64, `${path}.base64`);
      media(entry, path);
      const padding = audio.endsWith("==") ? 2 : audio.endsWith("=") ? 1 : 0;
      if (audio.length % 4 !== 0 || entry.bytes !== (audio.length / 4) * 3 - padding ||
          entry.checksum !== mediaChecksum(mime, audio)) {
        invalid(path, "failed its audio length or checksum check");
      }
    }
  }
  function reference(item: { mediaIndex?: number; base64?: string; mimeType?: string }, optional = false) {
    const ref = item.mediaIndex;
    if (!compact) {
      if (ref !== undefined) invalid("mediaIndex", "requires a compact backup");
      return;
    }
    if (item.base64 !== undefined || item.mimeType !== undefined) invalid("sources", "cannot mix inline audio and references");
    if (optional && ref === undefined) return;
    if (ref === undefined || !Number.isSafeInteger(ref) || ref < 0 || ref >= data.sources!.length) {
      invalid("mediaIndex", "must reference an embedded source");
    }
    used.add(ref);
  }
  for (const track of data.project.tracks) for (const clip of track.audioClips ?? []) reference(clip);
  for (const sample of data.project.samples ?? []) reference(sample);
  const chop = data.project.chopLab;
  if (chop) reference(chop, !chop.sampleName);
  if (used.size !== (data.sources?.length ?? 0)) invalid("sources", "contains unused audio");
}

function validateMixerBuses(value: unknown): Map<string, MixerBus> {
  let cabinetBytes = 0;
  const busIds = new Set<string>();
  const buses = array(value, "project.mixerBuses").map((item, index): MixerBus => {
    const path = `project.mixerBuses[${index}]`;
    const bus = object(item, path);
    const id = unique(bus.id, `${path}.id`, busIds);
    const name = string(bus.name, `${path}.name`);
    const { kind } = bus;
    if (kind !== "group" && kind !== "aux") invalid(`${path}.kind`, "must be group or aux");
    const volume = boundedNumber(bus.volume, `${path}.volume`, 0, 1);
    const pan = boundedNumber(bus.pan, `${path}.pan`, -1, 1);
    if (typeof bus.muted !== "boolean") invalid(`${path}.muted`, "must be a boolean");
    if (bus.solo !== undefined && typeof bus.solo !== "boolean") invalid(`${path}.solo`, "must be a boolean");
    const outputBusId = bus.outputBusId === undefined ? undefined : string(bus.outputBusId, `${path}.outputBusId`);
    const insertIds = new Set<string>();
    const inserts = new Map<string, MixerBusInsert>();
    for (const [insertIndex, item] of array(bus.inserts, `${path}.inserts`).entries()) {
      const insertPath = `${path}.inserts[${insertIndex}]`;
      const insert = object(item, insertPath);
      const id = unique(insert.id, `${insertPath}.id`, insertIds);
      if (typeof insert.enabled !== "boolean") invalid(`${insertPath}.enabled`, "must be a boolean");
      if (!isMixerInsertKind(insert.kind)) invalid(`${insertPath}.kind`, "is unsupported");
      if (insert.parameterVersion !== undefined && insert.parameterVersion !== MIXER_INSERTS[insert.kind].version) {
        invalid(`${insertPath}.parameterVersion`, "is unsupported");
      }
      if (insert.kind === "sidechain") optionalFields(insert, insertPath, ["keyTrackId"], []);
      let cabinet = {};
      if (insert.kind === "cabinet") {
        cabinetBytes += cabinetCost(insert.response);
        if (cabinetBytes > CABINET_BUDGET) invalid(insertPath, "exceeds the cabinet processing budget");
        try { cabinet = { response: insert.response === null ? null : validateCabinetResponse(insert.response) }; }
        catch { invalid(insertPath + ".response", "must be a valid bounded cabinet impulse"); }
      }
      const values = Object.fromEntries(MIXER_INSERTS[insert.kind].parameters.flatMap(({ id: param, min, max }) => {
        const optional = param === "q" || param === "gain" || param === "mix";
        return optional && insert[param] === undefined ? [] : [[param, boundedNumber(insert[param], `${insertPath}.${param}`, min, max)]];
      }));
      inserts.set(id, { id, kind: insert.kind, enabled: insert.enabled, parameterVersion: insert.parameterVersion, ...cabinet, ...values } as MixerBusInsert);
    }
    const params = new Set<string>();
    const automationLanes: MixerBusAutomationLane[] = [];
    for (const [laneIndex, item] of array(bus.automationLanes, `${path}.automationLanes`).entries()) {
      const lanePath = `${path}.automationLanes[${laneIndex}]`;
      const lane = object(item, lanePath);
      const target = busAutomationTarget(lane.param, lane.targetId);
      if (!target || (!("targetId" in target) && lane.targetId !== undefined)) invalid(`${lanePath}.param`, "must specify a supported automation target");
      if (!supportsBusAutomationTarget(target, inserts)) invalid(`${lanePath}.targetId`, "must reference a compatible insert");
      unique(mixerBusAutomationKey(target), `${lanePath}.param`, params);
      if (lane.interpolation !== "linear" && lane.interpolation !== "step" && lane.interpolation !== "smooth") {
        invalid(`${lanePath}.interpolation`, "must be linear, stepped or smooth");
      }
      const beats = new Set<number>();
      const breakpoints: MixerBusAutomationLane["breakpoints"] = [];
      const [min, max] = mixerBusAutomationBounds(target, inserts);
      for (const [pointIndex, item] of array(lane.breakpoints, `${lanePath}.breakpoints`, false).entries()) {
        const pointPath = `${lanePath}.breakpoints[${pointIndex}]`;
        const point = object(item, pointPath);
        const beat = number(point.beat, `${pointPath}.beat`, 0);
        if (beats.has(beat)) invalid(`${pointPath}.beat`, "must be unique within the lane");
        beats.add(beat);
        breakpoints.push({ beat, value: boundedNumber(point.value, `${pointPath}.value`, min, max) });
      }
      automationLanes.push({ ...target, interpolation: lane.interpolation, breakpoints });
    }
    const auxSends = bus.auxSends === undefined ? undefined : Object.fromEntries(Object.entries(
      object(bus.auxSends, `${path}.auxSends`),
    ).map(([id, amount]) => [id, boundedNumber(amount, `${path}.auxSends.${id}`, 0, 1)]));
    return { id, name, kind, volume, pan, muted: bus.muted, outputBusId, auxSends, inserts: [...inserts.values()], automationLanes };
  });
  const byId = new Map(buses.map((bus) => [bus.id, bus]));
  for (const [index, bus] of buses.entries()) {
    for (const id of Object.keys(bus.auxSends ?? {})) {
      if (byId.get(id)?.kind !== "aux") invalid(`project.mixerBuses[${index}].auxSends.${id}`, "must target an auxiliary bus");
    }
    for (const [laneIndex, lane] of (bus.automationLanes ?? []).entries()) {
      if (lane.param === "send" && "targetId" in lane && byId.get(lane.targetId)?.kind !== "aux") {
        invalid(`project.mixerBuses[${index}].automationLanes[${laneIndex}].targetId`, "must target an auxiliary bus");
      }
    }
  }
  const valid = normalizeMixerRouting(buses, []).buses;
  for (const [index, bus] of buses.entries()) {
    if (bus.outputBusId !== valid[index].outputBusId) {
      invalid(`project.mixerBuses[${index}].outputBusId`, "must target a group without creating a feedback loop");
    }
    for (const id of busSendDestinations(bus)) {
      if (!Object.hasOwn(valid[index].auxSends ?? {}, id)) {
        invalid(`project.mixerBuses[${index}].auxSends.${id}`, "must not create a feedback loop");
      }
    }
  }
  return byId;
}

/** Validate only external JSON. IndexedDB/draft migration and its defaults are
 * unchanged; this does not claim a full audio/cross-reference schema audit. */
export function validateProjectImport(raw: unknown, brand?: unknown): void {
  checkTree(raw);
  const project = object(raw, "project");
  optionalFields(project, "project", ["id", "name"], ["masterVolume", "createdAt", "updatedAt"], ["loopEnabled", "metronome", "countIn"]);
  if (project.bpm !== undefined) number(project.bpm, "project.bpm", 0, true);
  if (project.bars !== undefined) number(project.bars, "project.bars", 0, true);
  for (const key of ["loopStartBeat", "loopEndBeat"]) {
    if (project[key] !== undefined) number(project[key], `project.${key}`, 0);
  }
  if (brand !== undefined) {
    const value = object(brand, "brand");
    string(value.appVersion, "brand.appVersion");
    optionalFields(value, "brand", ["appName", "appUrl", "createdWith", "exportMode"], ["schemaVersion", "exportedAt"]);
  }

  const trackIds = new Set<string>();
  const mixerBuses = validateMixerBuses(project.mixerBuses);
  for (const [index, item] of array(project.tracks, "project.tracks", false).entries()) {
    const path = `project.tracks[${index}]`;
    const track = object(item, path);
    // Clip mutations address a track first. Legacy files may reuse clip IDs
    // on different tracks; only ambiguity within the same owner is rejected.
    const clipIds = new Set<string>();
    unique(track.id, `${path}.id`, trackIds);
    optionalFields(track, path, ["name", "preset", "presetId", "kitId"], ["volume", "pan"], ["muted", "solo", "armed", "polarityInverted"]);
    if (track.trimDb !== undefined) boundedNumber(track.trimDb, `${path}.trimDb`, -24, 24);
    if (track.kind !== undefined && !["piano", "guitar", "drums", "bass", "vocals"].includes(track.kind as string)) invalid(`${path}.kind`, "is unsupported");
    if (track.reference !== undefined && typeof track.reference !== "boolean") invalid(`${path}.reference`, "must be a boolean");
    if (track.reference === true && track.kind !== "vocals") invalid(`${path}.reference`, "requires an audio track");
    if (track.outputBusId !== undefined && mixerBuses.get(string(track.outputBusId, `${path}.outputBusId`))?.kind !== "group") {
      invalid(`${path}.outputBusId`, "must target a group");
    }
    if (track.auxSends !== undefined) {
      for (const [id, amount] of Object.entries(object(track.auxSends, `${path}.auxSends`))) {
        const sendPath = `${path}.auxSends.${id}`;
        if (mixerBuses.get(id)?.kind !== "aux") invalid(sendPath, "must target an auxiliary bus");
        if (number(amount, sendPath, 0) > 1) invalid(sendPath, "must be at most 1");
      }
    }
    const preFader = new Set<string>();
    for (const [index, target] of array(track.preFaderAuxSends, `${path}.preFaderAuxSends`).entries()) {
      const targetPath = `${path}.preFaderAuxSends[${index}]`;
      const busId = string(target, targetPath);
      unique(busId, targetPath, preFader);
      if (mixerBuses.get(busId)?.kind !== "aux" || !Object.hasOwn((track.auxSends ?? {}) as object, busId) ||
          !((track.auxSends as Record<string, number>)[busId] > 0)) invalid(targetPath, "must name an active auxiliary send");
    }
    const score = array(track.noteClips, `${path}.noteClips`).slice();
    if (track.frozenMidi !== undefined) {
      const archive = object(track.frozenMidi, `${path}.frozenMidi`);
      string(archive.printId, `${path}.frozenMidi.printId`);
      number(archive.bpm, `${path}.frozenMidi.bpm`, 0, true);
      const notes = array(archive.notes, `${path}.frozenMidi.notes`, false);
      if (!notes.length || !["piano", "bass", "guitar"].includes(track.kind as string))
        invalid(`${path}.frozenMidi`, "must hold a pitched score");
      // Validate and count dormant notes exactly as we do editable MIDI.
      for (const clip of notes) score.push(clip);
    }
    for (const [clipIndex, item] of score.entries()) {
      const clipPath = `${path}.noteClips[${clipIndex}]`;
      const clip = object(item, clipPath);
      unique(clip.id, `${clipPath}.id`, clipIds);
      number(clip.start, `${clipPath}.start`, 0);
      number(clip.length, `${clipPath}.length`, 0, true);
      optionalFields(clip, clipPath, ["name", "color", "division", "scaleRoot", "scaleMode"], ["bars"]);
      for (const [noteIndex, item] of array(clip.notes, `${clipPath}.notes`, false).entries()) {
        const notePath = `${clipPath}.notes[${noteIndex}]`;
        const note = object(item, notePath);
        string(note.note, `${notePath}.note`);
        number(note.time, `${notePath}.time`, 0);
        number(note.duration, `${notePath}.duration`, 0);
        number(note.velocity, `${notePath}.velocity`);
        optionalFields(note, notePath, [], ["probability", "microTiming", "retrigger"], ["flam", "accent", "reversed"]);
      }
    }
    for (const [clipIndex, item] of array(track.audioClips, `${path}.audioClips`).entries()) {
      const clipPath = `${path}.audioClips[${clipIndex}]`;
      const clip = object(item, clipPath);
      unique(clip.id, `${clipPath}.id`, clipIds);
      number(clip.start, `${clipPath}.start`, 0);
      number(clip.durationSec, `${clipPath}.durationSec`, 0);
      optionalFields(clip, clipPath, ["name", "color"], ["offsetSec", "sourceDurationSec"], ["reversed"]);
      if (clip.envelope !== undefined) {
        const e = object(clip.envelope, clipPath + ".envelope");
        boundedNumber(e.gainDb, clipPath + ".gainDb", -60, 18);
        const span = number(e.spanSec, clipPath + ".spanSec", 0, true);
        const skip = number(e.skipSec, clipPath + ".skipSec", 0);
        const a = number(e.inSec, clipPath + ".inSec", 0);
        const b = number(e.outSec, clipPath + ".outSec", 0);
        if (a+b > span+1e-6 || skip+Number(clip.durationSec)>span+1e-6)
          invalid(clipPath + ".envelope", "must cover the clip with non-overlapping fades");
      }
      if (clip.recording !== undefined) {
        const recording = object(clip.recording, `${clipPath}.recording`);
        optionalFields(recording, `${clipPath}.recording`, ["mimeType", "pcmWarning"], []);
        if (recording.pcmRate !== undefined) number(recording.pcmRate, clipPath + ".recording.pcmRate", 0, true);
        if (recording.pcmChannels !== undefined && recording.pcmChannels !== 1 && recording.pcmChannels !== 2) {
          invalid(clipPath + ".recording.pcmChannels", "must be one or two");
        }
        if (recording.inputSampleRate !== undefined) number(recording.inputSampleRate, `${clipPath}.recording.inputSampleRate`, 0, true);
        if (recording.inputChannels !== undefined &&
            !Number.isInteger(number(recording.inputChannels, `${clipPath}.recording.inputChannels`, 1))) {
          invalid(`${clipPath}.recording.inputChannels`, "must be a whole number");
        }
      }
      media(clip, clipPath);
    }
    for (const key of ["fx", "eq", "sends", "sound", "groove", "meta", "fxRack", "pieceSettings", "padSamples"]) {
      if (track[key] !== undefined) object(track[key], `${path}.${key}`);
    }
    for (const [laneIndex, item] of array(track.automationLanes, `${path}.automationLanes`).entries()) {
      const lanePath = `${path}.automationLanes[${laneIndex}]`;
      const lane = object(item, lanePath);
      string(lane.id, `${lanePath}.id`);
      string(lane.param, `${lanePath}.param`);
      for (const [pointIndex, item] of array(lane.breakpoints, `${lanePath}.breakpoints`, false).entries()) {
        const pointPath = `${lanePath}.breakpoints[${pointIndex}]`;
        const point = object(item, pointPath);
        number(point.beat, `${pointPath}.beat`, 0);
        number(point.value, `${pointPath}.value`);
      }
    }
  }
  const sampleIds = new Set<string>();
  for (const [index, item] of array(project.samples, "project.samples").entries()) {
    const path = `project.samples[${index}]`;
    const sample = object(item, path);
    unique(sample.id, `${path}.id`, sampleIds);
    string(sample.blobKey, `${path}.blobKey`);
    if (typeof sample.name !== "string") invalid(`${path}.name`, "must be a string");
    number(sample.durationSec, `${path}.durationSec`, 0);
    optionalFields(sample, path, ["name"], ["durationSec", "createdAt"]);
    media(sample, path);
  }
  for (const key of ["sections", "midiMappings", "modulationSources", "modulationRoutings"]) {
    for (const [index, item] of array(project[key], `project.${key}`).entries()) {
      const path = `project.${key}[${index}]`;
      const value = object(item, path);
      if (key === "midiMappings") object(value.target, `${path}.target`);
      if (key === "sections") {
        number(value.bar, `${path}.bar`, 0);
        optionalFields(value, path, ["id", "label", "color"], []);
      }
    }
  }
  for (const key of ["masterBus", "globalGroove", "performance"]) {
    if (project[key] !== undefined) object(project[key], `project.${key}`);
  }
  if (project.chopLab !== undefined) {
    const chop = object(project.chopLab, "project.chopLab");
    for (const [index, marker] of array(chop.markers, "project.chopLab.markers").entries()) number(marker, `project.chopLab.markers[${index}]`, 0);
    for (const [index, setting] of array(chop.sliceSettings, "project.chopLab.sliceSettings").entries()) object(setting, `project.chopLab.sliceSettings[${index}]`);
    optionalFields(chop, "project.chopLab", ["sampleName", "sampleBlobKey"], ["sensitivity"]);
    media(chop, "project.chopLab");
  }
}
