import type {
  AudioClip,
  AutomationBreakpoint,
  FxModuleSettings,
  DrumPieceSettings,
  MasterBusSettings,
  MixerBus,
  NoteEvent,
  Project,
  SendBusId,
  Track,
  TrackEq,
} from "../../types";
import { SEND_BUS_IDS } from "../../types";
import { type DrumPiece } from "./engine";
import { DEFAULT_MASTER_BUS } from "./master-defaults";
import { normalizeMixerRouting, scopeMixerRouting, soloMixerRouting, type MixerRouting } from "./mixerRouting";
import { createMixerBusProcessing } from "./mixerBusProcessing";
import { planMixerDelayCompensation } from "./mixerDelayCompensation";
import { findKit } from "./sounds/kits";
import { getGroove, GROOVE_TEMPLATES } from "./sounds/groove";
import { findPreset } from "./sounds/presets";
import { Tuned808, usesTuned808 } from "./tuned808";
import { scheduleModeledNote } from "./soundQuality";
import { createSendEffect } from "./spatialEffects";
import { scheduleSampleEnvelope, releaseSampleEnvelope } from "./sampleEnvelope";
import { instrumentSampleKeys, MAX_INSTRUMENT_PCM_BYTES, type MultisampleDefinition } from "./multisampleDefinition";
import { openMappedInstrument, validateInstrumentBank, applySampleControls, sampleAttack, sampleRelease, type InstrumentBank, type MappedInstrument, type MappedToken } from "./instrumentBackend";
import { clipEnvelope, connectClip } from "./clipEnvelope";
import { reverseAudioClipSource } from "./audioClipSource";
import { trackTrimGain } from "./trackMixControls";
import {
  compareMappedArrangementEvents,
  compareMappedArrangementTimes,
  getMappedArrangementHitPattern,
  mappedArrangementHitVelocity,
  MAX_MAPPED_ARRANGEMENT_ADVANCE_SEC,
  type MappedArrangementOrder,
} from "./mappedArrangementTiming";
import { inspectInstrumentWave, instrumentPcmBytes, instrumentDecoder, instrumentRate } from "./instrumentWave";
import {
  loadSampleLayers,
  type DecodedSampleLayer,
} from "./sounds/samples";
import {
  startPerfTimer,
  trackAudioResource,
} from "../../utils/performanceDiagnostics";
import { recordExportTrace } from "../performance/exportTrace";
import type { CeilingReport } from "../export/truePeak";
import { safeFilename } from "../export/download";
import {
  DEFAULT_EXPORT_SAMPLE_RATE,
  DEFAULT_EXPORT_TAIL_SECONDS,
  WAV_BIT_DEPTHS,
  WAV_SAMPLE_RATES,
  encodeWav,
  encodeWavWindows,
  wavFileSize,
  type WavExportOptions,
} from "../export/wav";

export {
  downloadBlob,
  safeFilename,
  studioExportFilename,
  studioProjectFilename,
} from "../export/download";

const CHANNELS = 2;
const MAX_RENDER_SEC = 20 * 60;
const MAX_RENDER_PCM_BYTES = 512 * 1024 * 1024;
// Warm six seconds of the same DSP graph, bounded independently of the
// requested timeline position. Align a later warm start to the project's
// render quantum so k-rate parameters retain the full mix's block phase.
const MAX_BUS_PREROLL_SECONDS = 6;
const MAX_BUS_VOICE_PREROLL_SECONDS = 30;
const RENDER_QUANTUM_FRAMES = 128;
const TRUNCATED_BUS_HISTORY_WARNING = "An earlier sustained note or pad began before the available bus insert history. Its remaining sound may differ in this range. Export from an earlier position to include the full note.";

function padSampleBufferKey(blobKey: string): string {
  return `pad:${blobKey}`;
}

function instrumentSampleBufferKey(blobKey: string): string {
  return `instrument:${blobKey}`;
}

function timelineClipBufferKey(trackId: string, clipId: string): string {
  // Legacy projects can reuse clip IDs across tracks.
  return `timeline:${JSON.stringify([trackId, clipId])}`;
}

function hasInstrumentNotesInRange(track: Track, range: ExportRange): boolean {
  return Boolean(track.sampleInstrument) && track.noteClips.some((clip) =>
    clip.notes.some((event) => {
      const beat = clip.start + event.time + (event.microTiming ?? 0);
      return event.time >= 0 && event.time < clip.length && beat >= range.startBeat && beat < range.endBeat;
    }),
  );
}

// ── export concurrency guard ─────────────────────────────────────────────
// Prevents a second export from launching while one is already rendering.
// The OfflineAudioContext render is CPU-intensive; stacking two would cause
// severe main-thread jank and likely page-unresponsive errors.
let _exportInProgress = false;

/** True while a renderProject call is still pending. */
export function isExportInProgress(): boolean {
  return _exportInProgress;
}

export type RenderPhase = "decoding" | "rendering" | "encoding";
export type RenderProgress =
  | { phase: "decoding"; progress: null }
  | { phase: "rendering"; progress: number | null }
  | { phase: "encoding"; progress: number };

export type ExportFormat = "wav" | "flac" | "mp3";

export interface ExportResult {
  blob: Blob;
  extension: string;
  mimeType: string;
  clipping?: { clipped: boolean; peakDb: number };
  /** Estimated peaks before integer quantization. Only present for limited stereo mixdowns. */
  truePeak?: CeilingReport;
  route?: "native-wav" | "native-flac" | "native-offline";
  warnings?: string[];
}

export async function renderProjectToWav(
  project: Project,
  onProgress?: (p: RenderProgress) => void,
): Promise<Blob> {
  const result = await renderProject(project, "wav", onProgress);
  return result.blob;
}

export interface RenderOptions {
  /** When true, only the loop region [loopStartBeat..loopEndBeat) is rendered. */
  loopOnly?: boolean;
  /**
   * Custom render range in beats. When both are provided and customEndBeat >
   * customStartBeat, this takes precedence over loopOnly.
   */
  customStartBeat?: number;
  customEndBeat?: number;
  /** Extra seconds to capture already-triggered voices and effects after the range. */
  tailSeconds?: number;
  /** Encoding and sample rate for WAV and FLAC. MP3 uses its fixed existing settings. */
  wav?: WavExportOptions;
  /** Offline final stereo integer WAV or FLAC only. Omit for transparent bypass. */
  truePeakCeilingDbtp?: number;
  /** Discard cancelled output once an already-running native render settles. */
  signal?: AbortSignal;
  /** Warm the existing range renderer between adjacent Producer measurements. */
  analysisWindow?: boolean;
}

export interface StemRenderOptions extends RenderOptions {
  stemMode?: "processed" | "dry-source";
}

type RoutingTarget =
  | { kind:"processed-track"; id:string }
  | { kind: "bus"; id: string; inMix?: boolean }
  | { kind: "dry-source"; id: string };

export async function renderProject(
  project: Project,
  format: ExportFormat,
  onProgress?: (p: RenderProgress) => void,
  options: RenderOptions = {},
): Promise<ExportResult> {
  return renderRoutingTarget(project, format, onProgress, options);
}

export interface RenderedProjectPcm {
  /** Native PCM including any leading DSP history. Use startFrame for analysis. */
  buffer: AudioBuffer;
  startFrame: number;
  warnings: string[];
}

/** Render the master on the same offline path used for audio downloads. */
export async function renderProjectPcm(
  project: Project,
  options: RenderOptions = {},
  onProgress?: (p: RenderProgress) => void,
): Promise<RenderedProjectPcm> {
  return withExportSlot(project, "wav", async () => {
    const { buffer, startFrame, warnings } = await renderMixPcm(project, "wav", onProgress, options);
    return { buffer, startFrame, warnings };
  });
}

async function withExportSlot<T>(project: Project, format: ExportFormat, render: () => Promise<T>): Promise<T> {
  if (_exportInProgress) {
    throw new Error(
      "An export is already in progress. Please wait for it to complete before starting another.",
    );
  }
  const endTiming = startPerfTimer(`${format}-export`, {
    tracks: project.tracks.length,
    bars: project.bars,
    format,
  });
  _exportInProgress = true;
  try {
    return await render();
  } finally {
    _exportInProgress = false;
    endTiming();
  }
}

async function renderRoutingTarget(
  project: Project,
  format: ExportFormat,
  onProgress: ((progress: RenderProgress) => void) | undefined,
  options: RenderOptions,
  target?: RoutingTarget,
): Promise<ExportResult> {
  // A frozen print passes through the ordinary track graph. Do not load an
  // instrument bank that has no live notes to play in this render.
  if (project.tracks.some(t => t.frozenMidi)) project = {
    ...project, tracks: project.tracks.map(t => t.frozenMidi && t.noteClips.length === 0
      ? { ...t, sampleInstrument: undefined, presetId: undefined } : t),
  };
  return withExportSlot(project, format, () => encodeRoutingTarget(project, format, onProgress, options, target));
}

interface ExportRange {
  startBeat: number;
  endBeat: number;
  projectSec: number;
  renderSec: number;
}

type LinearAutomation = Partial<Record<"pan" | "volume", AutomationBreakpoint[]>>;
// Bound native AudioParam queue growth, including malformed imported projects.
const MAX_TRACK_POINTS = 1024;
const MAX_RENDER_POINTS = 16384;

function linearAutomation(track: Track, budget: { remaining: number; omitted: boolean }) {
  const linear: LinearAutomation = {};
  const lanes = track.automationLanes ?? [];
  if (lanes.length > 32) {
    budget.omitted = true;
    return linear;
  }
  const seen = new Set<string>();
  for (const { param, interpolation, breakpoints } of lanes) {
    if (!breakpoints.length) continue;
    if (param !== "volume" && param !== "pan") {
      budget.omitted = true;
      continue;
    }
    const duplicate = seen.has(param);
    seen.add(param);
    if (duplicate || interpolation !== "linear" ||
        breakpoints.length > Math.min(MAX_TRACK_POINTS, budget.remaining) ||
        breakpoints.some(p => !Number.isFinite(p.beat) || p.beat < 0 ||
          !Number.isFinite(p.value) || p.value < 0 || p.value > 1)) {
      delete linear[param];
      budget.omitted = true;
      continue;
    }
    const points = [...breakpoints].sort((a, b) => a.beat - b.beat);
    if (points.some((p, i) => i && points[i-1].beat === p.beat)) {
      budget.omitted = true;
      continue;
    }
    budget.remaining -= points.length;
    linear[param] = points;
  }
  return linear;
}

// Evaluate both cropped boundaries on the original curve. Starting the lane
// at the first in-range point would lose the pickup into a duck or crescendo.
function scheduleTrackLane(
  target: AudioParam, points: AutomationBreakpoint[], range: ExportRange,
  bpm: number, native: (value: number) => number,
) {
  const { startBeat, endBeat } = range;
  let next = 0;
  function at(beat: number) {
    if (!next) return native(points[0].value);
    const left = points[next - 1], right = points[next];
    if (!right) return native(left.value);
    const fraction = (beat - left.beat) / (right.beat - left.beat);
    return native(left.value) * (1 - fraction) + native(right.value) * fraction;
  }
  while (next < points.length && points[next].beat <= startBeat) next++;
  target.setValueAtTime(at(startBeat), 0);
  for (; next < points.length && points[next].beat < endBeat; next++) {
    const point = points[next];
    target.linearRampToValueAtTime(native(point.value), beatToSeconds(point.beat, bpm, startBeat));
  }
  if (next < points.length) {
    target.linearRampToValueAtTime(at(endBeat), beatToSeconds(endBeat, bpm, startBeat));
  }
}

interface ExportPlan extends ExportRange {
  sampleRate: number;
  audibleTracks: Track[];
  detectorOnly: Set<string>;
  trackAutomation: Map<Track, LinearAutomation>;
  drySource: boolean;
  mixerRouting: MixerRouting;
  delayCompensation: ReturnType<typeof planMixerDelayCompensation>;
  reachableBusIds: ReadonlySet<string>;
  preRollFrames: number;
  timelineOriginFrame?: number;
  outputFrames: number;
  connectsBuiltInSends: boolean;
  noteEvents: number;
  drumEvents: number;
  melodicEvents: number;
  audioClips: number;
  approximatedTracks: number;
  estimatedPcmBytes: number;
  estimatedWavBytes: number;
  route: "native-wav" | "native-flac" | "native-offline";
  warnings: string[];
}

async function renderMixPcm(
  project: Project,
  format: ExportFormat,
  onProgress?: (p: RenderProgress) => void,
  options: RenderOptions = {},
  target?: RoutingTarget,
  plan = createExportPlan(project, format, options, target),
): Promise<RenderedProjectPcm & { plan: ExportPlan }> {
  const { signal } = options;
  signal?.throwIfAborted();
  if (typeof OfflineAudioContext === "undefined") {
    throw new Error("Offline audio export is unavailable in this browser.");
  }
  recordExportTrace("preflight", {
    format,
    route: plan.route,
    audibleTracks: plan.audibleTracks.length,
    noteEvents: plan.noteEvents,
    drumEvents: plan.drumEvents,
    melodicEvents: plan.melodicEvents,
    audioClips: plan.audioClips,
    approximatedTracks: plan.approximatedTracks,
    durationSec: Math.round(plan.outputFrames / plan.sampleRate * 100) / 100,
    preRollSec: plan.preRollFrames / plan.sampleRate,
    mixerLatencyFrames: plan.delayCompensation.masterLatencySamples,
    estimatedPcmMB: Math.round((plan.estimatedPcmBytes / (1024 * 1024)) * 10) / 10,
    estimatedWavMB: Math.round((plan.estimatedWavBytes / (1024 * 1024)) * 10) / 10,
    warnings: plan.warnings,
  });

  if (plan.outputFrames > MAX_RENDER_SEC * plan.sampleRate || plan.estimatedPcmBytes > MAX_RENDER_PCM_BYTES) {
    const message =
      `${format.toUpperCase()} export range is too large for the in-browser renderer. Export a shorter range or split the project first.`;
    recordExportTrace("error", { format, route: plan.route, message });
    throw new Error(message);
  }

  onProgress?.({ phase: "decoding", progress: null });
  const decoded = await decodeAudioClips(project, plan, signal);
  signal?.throwIfAborted();
  const nativeSampleBanks = await decodeNativeSampleBanks(plan.audibleTracks, decoded, plan.warnings, signal);
  signal?.throwIfAborted();

  recordExportTrace("route", { format, route: plan.route });
  // All formats share the bounded native renderer. MP3 is an encoding choice,
  // not permission to reconstruct the retired thousands-of-node Tone drum
  // graph inside an OfflineContext.
  onProgress?.({ phase: "rendering", progress: null });
  const buffer = await renderNativeMix(project, decoded, nativeSampleBanks, plan, signal, onProgress);
  signal?.throwIfAborted();
  return { buffer, startFrame: plan.preRollFrames + plan.delayCompensation.masterLatencySamples, warnings: plan.warnings, plan };
}

// Bound the largest master PCM allocation. Keep the existing single graph
// for shorter bounces, including PCM analysis and MP3. A small overlap is
// blended at unity sum after warming the next graph from the same timeline.
const WAV_WINDOW_SECONDS = 90;

async function encodeLongPcm(
  project: Project,
  format: "wav" | "flac",
  plan: ExportPlan,
  options: RenderOptions,
  onProgress?: (p: RenderProgress) => void,
): Promise<ExportResult> {
  const { signal, wav } = options;
  const { sampleRate, outputFrames, warnings, audibleTracks } = plan;
  const delay = plan.delayCompensation.masterLatencySamples;
  const step = WAV_WINDOW_SECONDS * sampleRate;
  const overlap = Math.round(sampleRate * 0.025);
  if (!Number.isSafeInteger(outputFrames) || plan.estimatedWavBytes - 8 > 0xffffffff) {
    throw new Error("This mix exceeds the PCM size limit. Choose a smaller range or lower resolution.");
  }
  onProgress?.({ phase: "decoding", progress: null });
  const decoded = await decodeAudioClips(project, plan, signal);
  signal?.throwIfAborted();
  const banks = await decodeNativeSampleBanks(audibleTracks, decoded, warnings, signal);
  signal?.throwIfAborted();
  // Never replay inputs before the selected range's original render origin.
  const origin = plan.timelineOriginFrame ?? Math.round(plan.startBeat * 60 / project.bpm * sampleRate);
  const first = origin + plan.preRollFrames;
  const beatAt = (frame: number) => frame / sampleRate * project.bpm / 60;
  const tailFrames = Math.max(0, outputFrames - Math.round((plan.endBeat - beatAt(first)) * 60 / project.bpm * sampleRate));
  warnings.push(`Long ${format.toUpperCase()} rendered in sections. Extended effect tails can sound different near joins.`);
  recordExportTrace("route", { format, route: plan.route });
  async function* windows() {
    let previous: Float32Array[] | undefined;
    for (let cursor = 0; cursor < outputFrames; cursor += step) {
      signal?.throwIfAborted();
      const remaining = outputFrames - cursor;
      // Keep the final release tail entirely within the final section.
      const final = remaining <= step + Math.max(tailFrames, sampleRate) + overlap;
      const count = final ? remaining : step;
      const extra = final ? 0 : overlap;
      const start = first + cursor;
      const warm = Math.max(origin, start - MAX_BUS_PREROLL_SECONDS * sampleRate);
      const onset = cursor === 0 ? origin : earliestSustainedOnsetFrame(project, audibleTracks, warm, sampleRate);
      const from = Math.max(origin, Math.floor(onset / RENDER_QUANTUM_FRAMES) * RENDER_QUANTUM_FRAMES);
      const preRollFrames = start - from;
      const frames = count + extra + preRollFrames + delay;
      if (frames * CHANNELS * 4 > MAX_RENDER_PCM_BYTES) {
        throw new Error("A sustained voice needs too much history. Export the affected passage separately.");
      }
      // Leave room past the overlap for early groove attacks and clip fades.
      const endBeat = final ? plan.endBeat : Math.min(plan.endBeat, beatAt(start + count + extra + sampleRate));
      const section: ExportPlan = {
        ...plan, startBeat: cursor ? beatAt(from) : plan.startBeat, endBeat,
        outputFrames: count + extra, preRollFrames, timelineOriginFrame: from,
        projectSec: (endBeat - beatAt(from)) * 60 / project.bpm,
        renderSec: (count + extra + preRollFrames) / sampleRate,
      };
      const buffer = await renderNativeMix(project, decoded, banks, section, signal);
      signal?.throwIfAborted();
      const offset = preRollFrames + delay;
      const channels = Array.from({ length: CHANNELS }, (_, c) =>
        buffer.getChannelData(c).subarray(offset, offset + count));
      if (previous) {
        for (let c = 0; c < CHANNELS; c++) {
          for (let i = 0; i < overlap; i++) {
            const weight = i / (overlap - 1);
            channels[c][i] = previous[c][i] * (1 - weight) + channels[c][i] * weight;
          }
        }
      }
      previous = final ? undefined : channels.map((_, c) =>
        buffer.getChannelData(c).slice(offset + count, offset + count + extra));
      yield channels;
      if (final) break;
    }
  }
  onProgress?.({ phase: "rendering", progress: 0 });
  const encoded = await encodeWavWindows(outputFrames, sampleRate, CHANNELS, windows, wav,
    progress => onProgress?.({ phase: "rendering", progress }), signal, format);
  return finishPcm(format, plan, options, encoded);
}

async function encodeRoutingTarget(
  project: Project,
  format: ExportFormat,
  onProgress: ((progress: RenderProgress) => void) | undefined,
  options: RenderOptions,
  target?: RoutingTarget,
): Promise<ExportResult> {
  const { signal } = options;
  signal?.throwIfAborted();
  const plan = createExportPlan(project, format, options, target, true);
  if (format !== "mp3" && plan.outputFrames > WAV_WINDOW_SECONDS * plan.sampleRate * 2) {
    return encodeLongPcm(project, format, plan, options, onProgress);
  }
  const { buffer, startFrame, warnings } = await renderMixPcm(project, format, onProgress, options, target, plan);
  signal?.throwIfAborted();
  // Cropping uses channel views and does not allocate a second AudioBuffer.
  const reportEncodingProgress = (progress: number) => {
    signal?.throwIfAborted();
    onProgress?.({ phase: "encoding", progress });
  };
  reportEncodingProgress(0);
  if (format === "mp3") {
    const { data, sourcePeak } = await encodeMp3(buffer, startFrame, reportEncodingProgress, signal);
    signal?.throwIfAborted();
    return {
      blob: new Blob([data.buffer], { type: "audio/mpeg" }),
      extension: "mp3",
      mimeType: "audio/mpeg",
      clipping: clippingFromPeak(sourcePeak),
      route: "native-offline",
      warnings,
    };
  }
  if (options.truePeakCeilingDbtp !== undefined) {
    const { prepareCeiling } = await import("../export/truePeakJob");
    const { windows, report } = await prepareCeiling(buffer, startFrame, options.truePeakCeilingDbtp,
      fraction => reportEncodingProgress(0.75 * fraction), signal);
    const encoded = await encodeWavWindows(plan.outputFrames, plan.sampleRate, CHANNELS, windows, options.wav,
      fraction => reportEncodingProgress(0.75 + fraction * 0.25), signal, format);
    signal?.throwIfAborted();
    return { ...finishPcm(format, plan, options, encoded), truePeak: report };
  }
  const encoded = await encodeWav(buffer, startFrame, options.wav, reportEncodingProgress, signal, format);
  signal?.throwIfAborted();
  return finishPcm(format, plan, options, encoded);
}

function finishPcm(
  format: "wav" | "flac",
  plan: ExportPlan,
  options: RenderOptions,
  { blob, sourcePeak, nonFiniteSamples }: Awaited<ReturnType<typeof encodeWav>>,
): ExportResult {
  const { warnings } = plan;
  if (nonFiniteSamples) warnings.push(`Export replaced ${nonFiniteSamples} invalid audio samples with silence.`);
  if (options.wav?.normalize && sourcePeak >= 0.999) {
    warnings.push("The master reached full scale before normalization. Normalization cannot remove distortion already present in the mix.");
  }
  recordExportTrace("result", {
    format,
    route: plan.route,
    [format === "wav" ? "wavBytes" : "flacBytes"]: blob.size,
    warnings,
  });
  return {
    blob,
    extension: format,
    mimeType: blob.type,
    clipping: clippingFromPeak(sourcePeak),
    route: plan.route,
    warnings,
  };
}

function tracksForMixdown(project: Project): Track[] {
  const tracks = project.tracks.filter((track) => !track.reference);
  const anySolo = tracks.some((track) => track.solo);
  return tracks.filter((track) => !track.muted && (!anySolo || track.solo));
}

function trackHasRoute(routing: MixerRouting, track: Track): boolean {
  const route = routing.tracks.get(track.id);
  return route !== undefined && (route.dryEnabled || Object.keys(route.auxSends).length > 0);
}

function reachableMixerBusIds(routing: MixerRouting, audibleTracks: readonly Track[]): Set<string> {
  const reachable = new Set<string>();
  if (routing.buses.length === 0) return reachable;
  const byId = new Map(routing.buses.map((bus) => [bus.id, bus]));
  for (const track of audibleTracks) {
    const route = routing.tracks.get(track.id);
    if (!route) continue;
    if (route.dryEnabled && route.outputBusId !== undefined) reachable.add(route.outputBusId);
    for (const id of Object.keys(route.auxSends)) reachable.add(id);
  }
  for (const id of reachable) {
    const bus = byId.get(id);
    if (!bus) continue;
    if (routing.busDryEnabled.has(id) && bus.outputBusId !== undefined) reachable.add(bus.outputBusId);
    for (const target of Object.keys(bus.auxSends ?? {})) reachable.add(target);
  }
  return reachable;
}

/** Restore attacks of notes that already sound at the regular warm-up start.
 * Recorded timeline clips seek within their original source, so only note
 * sources need a longer window. Estimate sampler tails conservatively here
 * without decoding an unrelated asset library. */
function earliestSustainedOnsetFrame(project: Project, tracks: readonly Track[], warmFrame: number, sampleRate: number): number {
  if (warmFrame === 0) return 0;
  const secondsPerBeat = 60 / project.bpm;
  const warmTime = warmFrame / sampleRate;
  const sampleDurations = new Map(project.samples?.map(({ blobKey, blob, durationSec }) => [blobKey, blob ? durationSec : 0]));
  let earliest = warmFrame;
  for (const track of tracks) {
    const isDrum = track.kind === "drums";
    if (isDrum && !track.padSamples) continue;
    const definition = track.sampleInstrument?.definition;
    let release = Math.max(3, (track.sound?.release ?? 0) * 3);
    let triggeredSampleSpan = 0;
    if (definition) {
      const sourceKeys = new Map(definition.assets.map((asset) => [asset.id, asset.blobKey]));
      for (const zone of definition.zones) {
        release = Math.max(release, zone.envelope?.release ?? 0);
        if (zone.trigger !== "one-shot" && zone.trigger !== "release") continue;
        const duration = sampleDurations.get(sourceKeys.get(zone.sampleId) ?? "") ?? 0;
        const lowestPitch = zone.lowKey - zone.rootNote + (zone.tuneCents ?? 0) / 100;
        triggeredSampleSpan = Math.max(triggeredSampleSpan, duration / 2 ** (lowestPitch / 12));
      }
    }
    const groove = getGroove(track.groove, project.globalGroove);
    const anyPieceSolo = isDrum && Object.values(track.pieceSettings ?? {}).some((piece) => piece?.solo);
    for (const clip of track.noteClips) {
      for (const event of clip.notes) {
        if (event.time < 0 || event.time >= clip.length || event.velocity <= 0.001) continue;
        const authoredTime = (clip.start + event.time + (event.microTiming ?? 0)) * secondsPerBeat;
        if (authoredTime >= warmTime + 0.25) continue;
        let tail = release + triggeredSampleSpan;
        if (isDrum) {
          const pad = event.note as DrumPiece;
          const settings = track.pieceSettings?.[pad];
          if (settings?.muted || (anyPieceSolo && !settings?.solo)) continue;
          const sample = sampleDurations.get(track.padSamples?.[pad] ?? "") ?? 0;
          if (sample <= 0) continue;
          tail = sample * clamp(settings?.decay ?? 1, 0.05, 1) / 2 ** (clamp(settings?.pitch ?? 0, -24, 24) / 12);
        }
        const gate = Math.max(0.05, event.duration * secondsPerBeat);
        if (authoredTime + gate + tail + 0.25 < warmTime) continue;
        const eventKey = `${project.id}:${track.id}:${clip.id}:${event.time}:${event.note}`;
        const performance = applyNativeGroove(event.time, event.velocity, event.probability, groove, project.bpm, eventKey);
        if (performance.skip) continue;
        const audioTime = definition ? (clip.start + event.time) * secondsPerBeat + Math.max(
          -MAX_MAPPED_ARRANGEMENT_ADVANCE_SEC, (event.microTiming ?? 0) * secondsPerBeat + performance.timeOffsetSec,
        ) : authoredTime + performance.timeOffsetSec;
        if (audioTime + gate + tail <= warmTime) continue;
        // Selection uses authored time, while the render needs room for the
        // actual sound onset if it leads the grid.
        const onsetFrame = Math.max(0, Math.floor(Math.min(authoredTime, audioTime) * sampleRate));
        earliest = Math.min(earliest, onsetFrame);
      }
    }
  }
  return earliest;
}

function createExportPlan(
  project: Project,
  format: ExportFormat,
  options: RenderOptions,
  target?: RoutingTarget,
  encodeToFile = false,
): ExportPlan {
  const wav = format !== "mp3" ? options.wav : undefined;
  const sampleRate = wav?.sampleRate ?? DEFAULT_EXPORT_SAMPLE_RATE;
  const bitDepth = wav?.bitDepth ?? 16;
  if (!WAV_SAMPLE_RATES.includes(sampleRate) || !WAV_BIT_DEPTHS.includes(bitDepth)) {
    throw new Error(`Choose a supported ${format.toUpperCase()} sample rate and bit depth.`);
  }
  if (format === "flac" && bitDepth === 32) throw new Error("Choose 16-bit or 24-bit PCM for FLAC.");
  if (wav?.dither && bitDepth === 32) throw new Error("Dither is available for 16-bit and 24-bit PCM only.");
  const ceiling = options.truePeakCeilingDbtp;
  if (ceiling !== undefined) {
    if (!encodeToFile || target || format === "mp3" || bitDepth === 32)
      throw Error("True-peak limiting requires a final stereo 16-bit or 24-bit WAV or FLAC mix.");
    if (wav?.normalize) throw Error("Turn off sample-peak normalization to use true-peak limiting.");
    if (!Number.isFinite(ceiling) || ceiling < -12 || ceiling > 0)
      throw Error("Choose a true-peak ceiling from −12 to 0 dBTP.");
    if (typeof Worker === "undefined") throw Error("True-peak limiting requires a Web Worker.");
  }
  const outputRange = resolveExportRange(project, options);
  const source = target?.kind === "dry-source" ? target : undefined;
  const busStem = target?.kind === "bus" ? target : undefined;
  const baseRouting = source ? normalizeMixerRouting(undefined, []) : normalizeMixerRouting(project.mixerBuses, project.tracks);
  if (busStem && !baseRouting.buses.some((bus) => bus.id === busStem.id)) {
    throw new Error("Choose an available mixer bus to render a stem.");
  }
  const mixRouting = !busStem || busStem.inMix ? soloMixerRouting(baseRouting) : baseRouting;
  const mixerRouting = busStem
    ? scopeMixerRouting(mixRouting, new Set([busStem.id]), false)
    : mixRouting;
  const connectsBuiltInSends = !source && !busStem && !baseRouting.buses.some((bus) => bus.solo);
  const isolated = source ?? (target?.kind === "processed-track" ? target : undefined);
  const audibleTracks = isolated
    ? project.tracks.filter((track) => track.id === isolated.id && !track.reference)
    : tracksForMixdown(project).filter((track) => trackHasRoute(mixerRouting, track));
  const reachableBusIds = reachableMixerBusIds(mixerRouting, audibleTracks);
  // Process keys excluded by stem routing without adding their sends or audio
  // to the stem. Reference, muted and track-solo exclusions remain silent.
  const detectorOnly = new Set<string>();
  const keyIds = new Set(mixerRouting.buses.flatMap(bus => !reachableBusIds.has(bus.id) ? [] :
    bus.inserts?.flatMap(i => i.enabled && i.kind === "sidechain" && i.keyTrackId ? [i.keyTrackId] : []) ?? []));
  if(keyIds.size) for(const track of tracksForMixdown(project)){
    if(keyIds.has(track.id) && !audibleTracks.includes(track)){
      detectorOnly.add(track.id);
      audibleTracks.push(track);
    }
  }
  const delayCompensation = planMixerDelayCompensation(mixerRouting, sampleRate);
  const delayFrames = delayCompensation.masterLatencySamples;
  // A decimal effect tail can land a fraction of an ulp above an exact
  // frame (e.g. 1.1 s at 48 kHz). Keep real fractional frames rounded up.
  const exactFrames = outputRange.renderSec * sampleRate;
  const outputFrames = Math.ceil(exactFrames - Number.EPSILON * exactFrames * 2);
  if (ceiling !== undefined && outputFrames > WAV_WINDOW_SECONDS * sampleRate * 2)
    throw Error("True-peak limiting supports up to 180 seconds including tail. Shorten the range or turn off the ceiling.");
  const needsPreRoll = outputRange.startBeat > 0 && (options.analysisWindow || mixerRouting.buses.some((bus) =>
    reachableBusIds.has(bus.id) && !bus.muted && bus.inserts?.some((insert) => insert.enabled),
  ));
  const outputFirstFrame = Math.round(outputRange.startBeat * 60 / project.bpm * sampleRate);
  // A long file only needs space for its first section and bus history.
  // Whole-buffer callers (analysis and MP3) still reserve the full render.
  const firstSection = encodeToFile && format !== "mp3" && outputFrames > 2 * WAV_WINDOW_SECONDS * sampleRate
    ? WAV_WINDOW_SECONDS * sampleRate : outputFrames;
  const availablePreRollFrames = Math.max(0,
    Math.min(MAX_RENDER_SEC * sampleRate, MAX_RENDER_PCM_BYTES / (CHANNELS * 4)) - firstSection - delayFrames,
  );
  let renderFirstFrame = outputFirstFrame;
  let truncatedHistory = false;
  if (needsPreRoll && Number.isSafeInteger(outputFirstFrame)) {
    const warmFrame = (frames: number) => Math.min(outputFirstFrame, Math.ceil(Math.max(0,
      outputFirstFrame - Math.min(availablePreRollFrames, frames),
    ) / RENDER_QUANTUM_FRAMES) * RENDER_QUANTUM_FRAMES);
    const start = earliestSustainedOnsetFrame(project, audibleTracks, warmFrame(MAX_BUS_PREROLL_SECONDS * sampleRate), sampleRate);
    const earliestAllowed = warmFrame(MAX_BUS_VOICE_PREROLL_SECONDS * sampleRate);
    truncatedHistory = earliestAllowed > start;
    renderFirstFrame = Math.max(earliestAllowed, Math.floor(start / RENDER_QUANTUM_FRAMES) * RENDER_QUANTUM_FRAMES);
  }
  const preRollFrames = needsPreRoll && Number.isSafeInteger(outputFirstFrame) ? outputFirstFrame - renderFirstFrame : 0;
  const range = preRollFrames === 0 ? outputRange : {
    ...outputRange,
    startBeat: renderFirstFrame / sampleRate * project.bpm / 60,
    renderSec: (outputFrames + preRollFrames) / sampleRate,
  };
  let noteEvents = 0;
  let drumEvents = 0;
  let melodicEvents = 0;
  let audioClips = 0;
  let approximatedTracks = 0;
  const trackAutomation = new Map<Track, LinearAutomation>();
  const automationBudget = { remaining: MAX_RENDER_POINTS, omitted: false };
  let hasDeterministicPerformance = false;
  const missingTimelineAudio = new Set<string>();
  const warnings: string[] = [];
  if (truncatedHistory) warnings.push(TRUNCATED_BUS_HISTORY_WARNING);
  if (!source) for (const bus of mixerRouting.buses) {
    for(const insert of bus.inserts ?? []) {
      if (reachableBusIds.has(bus.id) && insert.kind === "cabinet" && insert.enabled && !insert.response) {
        warnings.push("Missing cabinet response on " + bus.name + ". Load its WAV in the mixer. This insert was bypassed.");
      }
      if(reachableBusIds.has(bus.id) && insert.kind==="sidechain" && insert.enabled && insert.keyTrackId && !audibleTracks.some(t=>t.id===insert.keyTrackId))
        warnings.push("Sidechain on "+bus.name+" has no audible key track in this render.");
    }
  }

  for (const track of audibleTracks) {
    let trackNeedsApproximation = false;
    const preset = findPreset(track.presetId);
    const hasDecodedPresetPath = Boolean(preset?.layers?.length);
    if (
      track.kind !== "drums" &&
      !track.sampleInstrument &&
      !hasDecodedPresetPath && !usesTuned808(track) &&
      track.noteClips.some((clip) => clip.notes.length > 0)
    ) {
      trackNeedsApproximation = true;
    }
    if (!source && usesTuned808(track) && (track.sound?.drive || track.sound?.delaySend || track.sound?.chorusSend)) {
      // The source matches. The existing channel distortion and send algorithms still differ.
      trackNeedsApproximation = true;
    }
    if (!source && track.fxRack && Object.values(track.fxRack).some((fx) => fx?.enabled)) {
      // Native export preserves the enabled rack topology and amount, but its
      // bounded Web Audio algorithms are not sample-identical to Tone effects.
      trackNeedsApproximation = true;
    }
    if (
      track.sound && !usesTuned808(track) &&
      ["attack", "decay", "sustain", "release", "glide"].some(
        (param) => track.sound?.[param as keyof typeof track.sound] !== undefined,
      )
    ) {
      trackNeedsApproximation = true;
    }
    if (!source && track.automationLanes?.length) {
      trackAutomation.set(track, linearAutomation(track, automationBudget));
    }
    if (trackNeedsApproximation) approximatedTracks += 1;
    for (const clip of track.noteClips) {
      for (const ev of clip.notes) {
        if (ev.time < 0 || ev.time >= clip.length) continue;
        const absT = clip.start + ev.time + (ev.microTiming ?? 0);
        if (absT < range.startBeat || absT >= range.endBeat) continue;
        if (
          (ev.probability !== undefined && ev.probability < 1) ||
          (ev.retrigger ?? 1) > 1 ||
          ev.flam ||
          (track.groove?.humanizeTiming ?? project.globalGroove?.humanizeTiming ?? 0) > 0 ||
          (track.groove?.humanizeVelocity ?? project.globalGroove?.humanizeVelocity ?? 0) > 0
        ) {
          hasDeterministicPerformance = true;
        }
        noteEvents += 1;
        if (track.kind === "drums") drumEvents += 1;
        else melodicEvents += 1;
      }
    }
    for (const clip of track.audioClips) {
      if (clip.start >= range.endBeat) continue;
      const clipEndBeat = clip.start + clip.durationSec * (project.bpm / 60);
      if (clipEndBeat <= range.startBeat) continue;
      audioClips += 1;
      if (!clip.blob) missingTimelineAudio.add(clip.name ?? clip.id);
    }
  }

  if (approximatedTracks > 0) {
    warnings.push(
      source
        ? "Dry source WAV used native instrument rendering. Unsampled melodic voices and ADSR/glide retain their controls with native approximations."
        : `${format.toUpperCase()} export used the stabilized native renderer. Unsampled melodic voices, ADSR/glide, and enabled effect racks retain their controls but use bounded native approximations.`,
    );
  }
  if (automationBudget.omitted) {
    warnings.push("Some track automation used static settings. Offline replay supports unique linear volume and pan lanes up to 1,024 points each and 16,384 points per render.");
  }
  if (!source && project.modulationRoutings?.length) {
    warnings.push("Track modulation is unavailable offline. Automated tracks use their unmodulated curves.");
  }
  if (hasDeterministicPerformance) {
    warnings.push(
      "Probability and humanized groove choices were rendered deterministically so repeated exports remain identical.",
    );
  }
  if (missingTimelineAudio.size > 0) {
    warnings.push(
      `Timeline audio unavailable during export: ${Array.from(missingTimelineAudio).join(", ")}. Relink those clips for a complete mix.`,
    );
  }

  const missingAssignedSamples = new Set<string>();
  const sampleByBlobKey = new Map(
    (project.samples ?? []).map((sample) => [sample.blobKey, sample]),
  );
  for (const track of audibleTracks) {
    if (hasInstrumentNotesInRange(track, range)) {
      if (instrumentSampleKeys(track.sampleInstrument!).some((key) => !sampleByBlobKey.get(key)?.blob)) warnings.push(
        `Custom instrument source unavailable on "${track.name}" during export. That instrument was silent; relink its source for a complete mix.`,
      );
    }
    for (const blobKey of assignedPadBlobKeysForRange(track, range)) {
      const sample = sampleByBlobKey.get(blobKey);
      if (!sample?.blob) missingAssignedSamples.add(sample?.name ?? blobKey);
    }
  }
  if (missingAssignedSamples.size > 0) {
    warnings.push(
      `Assigned drum samples unavailable during export: ${Array.from(missingAssignedSamples).join(", ")}. Their modeled kit fallbacks were rendered.`,
    );
  }

  return {
    ...range,
    sampleRate,
    audibleTracks,
    detectorOnly,
    trackAutomation,
    drySource: source !== undefined,
    mixerRouting,
    delayCompensation,
    reachableBusIds,
    preRollFrames,
    timelineOriginFrame: preRollFrames > 0 ? renderFirstFrame : undefined,
    outputFrames,
    connectsBuiltInSends,
    noteEvents,
    drumEvents,
    melodicEvents,
    audioClips,
    approximatedTracks,
    estimatedPcmBytes: (outputFrames + preRollFrames + delayFrames) * CHANNELS * 4,
    estimatedWavBytes: wavFileSize(outputFrames, CHANNELS, bitDepth, wav?.metadata),
    route: format === "wav" ? "native-wav" : format === "flac" ? "native-flac" : "native-offline",
    warnings,
  };
}

function resolveExportRange(project: Project, options: RenderOptions): ExportRange {
  const beatsPerSec = project.bpm / 60;
  const tailSeconds = options.tailSeconds ?? DEFAULT_EXPORT_TAIL_SECONDS;
  if (!Number.isFinite(tailSeconds) || tailSeconds < 0 || tailSeconds > 30) {
    throw new Error("Choose an effect tail between 0 and 30 seconds.");
  }
  let startBeat: number;
  let endBeat: number;
  if (options.customStartBeat !== undefined || options.customEndBeat !== undefined) {
    const { customStartBeat, customEndBeat } = options;
    if (customStartBeat === undefined || customEndBeat === undefined ||
      !Number.isFinite(customStartBeat) || !Number.isFinite(customEndBeat)) {
      throw new Error("Choose a start and end for the custom export range.");
    }
    startBeat = Math.max(0, customStartBeat);
    endBeat = Math.min(project.bars * 4, customEndBeat);
  } else if (
    options.loopOnly &&
    project.loopEnabled &&
    project.loopEndBeat > project.loopStartBeat
  ) {
    startBeat = project.loopStartBeat;
    endBeat = project.loopEndBeat;
  } else {
    startBeat = 0;
    endBeat = project.bars * 4;
  }
  const projectSec = (endBeat - startBeat) / beatsPerSec;
  if (!Number.isFinite(projectSec) || projectSec <= 0) throw new Error("Choose a non-empty export range.");
  return {
    startBeat,
    endBeat,
    projectSec,
    renderSec: projectSec + tailSeconds,
  };
}

async function decodeAudioClips(
  project: Project,
  plan: ExportPlan,
  signal?: AbortSignal,
): Promise<Map<string, AudioBuffer>> {
  const out = new Map<string, AudioBuffer>();
  const failedAssignedSamples = new Set<string>();
  const failedTimelineClips = new Set<string>();
  const failedInstrumentSamples = new Set<string>();
  const sampleByBlobKey = new Map(
    (project.samples ?? []).map((sample) => [sample.blobKey, sample]),
  );

  // Decode only material that can contribute to this export range. Large
  // project libraries otherwise make a one-bar bounce decode unrelated PCM.
  const pending = new Map<
    string,
    { blob: Blob; assignedSampleName?: string; timelineClipName?: string; reversed?: boolean; instrumentSampleName?: string }
  >();
  const forwardTimelineSources = new Set<Blob>();
  const mappedRates = new WeakMap<Blob, number>();
  for (const t of plan.audibleTracks) {
    if (hasInstrumentNotesInRange(t, plan) && !t.sampleInstrument?.definition?.direct) {
      const samples = instrumentSampleKeys(t.sampleInstrument!).map((key) => sampleByBlobKey.get(key));
      let canDecode = samples.every((sample) => sample?.blob);
      if (canDecode && t.sampleInstrument?.definition) {
        try {
          let estimatedBytes = 0;
          for (const sample of samples) {
            signal?.throwIfAborted();
            const info = await inspectInstrumentWave(sample!.blob!, sample!.name);
            mappedRates.set(sample!.blob!, info.sampleRate);
            estimatedBytes += instrumentPcmBytes(info, Math.max(instrumentRate(info.sampleRate, plan.sampleRate), info.sampleRate));
            if (estimatedBytes > MAX_INSTRUMENT_PCM_BYTES) throw new Error("Decoded instrument exceeds the 96 MiB PCM budget.");
          }
        } catch (error) {
          signal?.throwIfAborted();
          const detail = error instanceof Error ? error.message : "The source WAV could not be read.";
          plan.warnings.push(`Multisample instrument "${t.name}" was omitted. ${detail}`);
          canDecode = false;
        }
      }
      if (canDecode) {
        for (const sample of samples) {
          if (sample?.blob) pending.set(instrumentSampleBufferKey(sample.blobKey), {
            blob: sample.blob,
            instrumentSampleName: sample.name || t.name,
          });
        }
      }
    }
    for (const c of t.audioClips) {
      if (!c.blob || c.start >= plan.endBeat) continue;
      const clipEndBeat = c.start + c.durationSec * (project.bpm / 60);
      if (clipEndBeat <= plan.startBeat) continue;
      pending.set(timelineClipBufferKey(t.id, c.id), { blob: c.blob, timelineClipName: c.name ?? c.id, reversed: c.reversed });
      if (!c.reversed) forwardTimelineSources.add(c.blob);
    }
  }
  const assignedBlobKeys = new Set(
    plan.audibleTracks.flatMap((track) =>
      Array.from(assignedPadBlobKeysForRange(track, plan)),
    ),
  );
  for (const blobKey of assignedBlobKeys) {
    const sample = sampleByBlobKey.get(blobKey);
    if (!sample?.blob) continue;
    pending.set(padSampleBufferKey(blobKey), {
      blob: sample.blob,
      assignedSampleName: sample.name || blobKey,
    });
  }
  if (pending.size === 0) return out;

  const entries = Array.from(
    pending,
    ([bufferKey, media]) => ({ bufferKey, ...media }),
  );

  // Decode uploaded sources at the requested render rate, independent of the
  // output device rate. The decoder never starts a render or owns live audio.
  const ac = new OfflineAudioContext(1, 1, plan.sampleRate);
  const timelineSources = new Map<Blob, { forward: Promise<AudioBuffer>; reversed?: Promise<AudioBuffer> }>();
  const decode = async (blob: Blob, mapped = false) => {
    const data = await blob.arrayBuffer();
    signal?.throwIfAborted();
    return (mapped ? instrumentDecoder(ac, mappedRates.get(blob) ?? plan.sampleRate) : ac).decodeAudioData(data);
  };
  const decodeTimelineSource = (blob: Blob, reversed: boolean): Promise<AudioBuffer> => {
    let source = timelineSources.get(blob);
    if (!source) {
      source = { forward: decode(blob) };
      timelineSources.set(blob, source);
    }
    if (!reversed) return source.forward;
    return source.reversed ??= source.forward.then((forward) => {
      signal?.throwIfAborted();
      // Clip offsets run from the playback-order start of the source.
      // Reuse the decode in place when no export clip needs it forward.
      return reverseAudioClipSource(ac, forward, forwardTimelineSources.has(blob));
    });
  };
  // Limit concurrent decodeAudioData calls to prevent memory and CPU spikes.
  const BATCH = 2;
  for (let i = 0; i < entries.length; i += BATCH) {
    signal?.throwIfAborted();
    const batch = entries.slice(i, i + BATCH);
    await Promise.all(
      batch.map(async ({ bufferKey, blob, assignedSampleName, timelineClipName, reversed, instrumentSampleName }) => {
        try {
          const decoded = timelineClipName === undefined
            ? await decode(blob, instrumentSampleName !== undefined)
            : await decodeTimelineSource(blob, !!reversed);
          if (!signal?.aborted) out.set(bufferKey, decoded);
        } catch {
          if (signal?.aborted) return;
          // Assigned pads use their modeled kit fallback. Omitted media is
          // reported after the batch so cancellation can also drain decodes.
          if (assignedSampleName) failedAssignedSamples.add(assignedSampleName);
          if (timelineClipName) failedTimelineClips.add(timelineClipName);
          if (instrumentSampleName) failedInstrumentSamples.add(instrumentSampleName);
        }
      }),
    );
    signal?.throwIfAborted();
    if (i + BATCH < entries.length) {
      await yieldToMain();
    }
  }
  if (failedAssignedSamples.size > 0) {
    plan.warnings.push(
      `Assigned drum samples could not be decoded during export: ${Array.from(failedAssignedSamples).join(", ")}. Their modeled kit fallbacks were rendered.`,
    );
  }
  if (failedTimelineClips.size > 0) {
    plan.warnings.push(
      `Timeline audio could not be decoded during export: ${Array.from(failedTimelineClips).join(", ")}. Those clips were omitted; relink or replace them for a complete mix.`,
    );
  }
  if (failedInstrumentSamples.size > 0) {
    plan.warnings.push(
      `Custom instrument sources could not be decoded during export: ${Array.from(failedInstrumentSamples).join(", ")}. Those instruments were silent; relink or replace their source audio for a complete mix.`,
    );
  }
  return out;
}

interface NativeSampleZone {
  buffer: AudioBuffer;
  rootNote: string;
  minVelocity: number;
  maxVelocity: number;
}

interface NativeSampleBank {
  presetId: string;
  attackSec: number;
  releaseSec: number;
  zones: NativeSampleZone[];
  custom?: boolean;
  mapped?: InstrumentBank;
}

type NativeSampleBanks = Map<string, NativeSampleBank>;

/**
 * Decode each audible sampled preset once before the OfflineAudioContext is
 * created. The shared resolver de-duplicates live-preview/export work and
 * limits decode concurrency; AudioBuffers can then be attached directly to
 * native offline buffer sources without routing WAV export through Tone.
 */
async function decodeNativeSampleBanks(
  tracks: Track[],
  decodedAudio: Map<string, AudioBuffer>,
  warnings: string[],
  signal?: AbortSignal,
): Promise<NativeSampleBanks> {
  const banks: NativeSampleBanks = new Map();
  for (const track of tracks) {
    signal?.throwIfAborted();
    if (!track.sampleInstrument) continue;
    const definition = track.sampleInstrument.definition;
    if (definition) {
      const buffers = new Map<string, AudioBuffer>();
      for (const asset of definition.assets) {
        const buffer = decodedAudio.get(instrumentSampleBufferKey(asset.blobKey));
        if (!buffer) break;
        buffers.set(asset.id, buffer);
      }
      if (buffers.size === definition.assets.length) {
        try {
          validateInstrumentBank({ definition, buffers });
        } catch {
          warnings.push(`Multisample instrument "${definition.name}" exceeds the PCM budget or has invalid loop bounds. Its notes were omitted.`);
          continue;
        }
        banks.set(`custom:${track.id}`, { presetId: definition.id, attackSec: 0.002, releaseSec: 0.6,
          zones: [], custom: true, mapped: { definition, buffers } });
      }
      continue;
    }
    const buffer = decodedAudio.get(instrumentSampleBufferKey(track.sampleInstrument.blobKey));
    if (!buffer) continue;
    const midi = track.sampleInstrument.rootNote;
    const pitch = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][midi % 12];
    banks.set(`custom:${track.id}`, {
      presetId: "custom-instrument",
      custom: true,
      attackSec: 0.002,
      releaseSec: 0.6,
      zones: [{ buffer, rootNote: `${pitch}${Math.floor(midi / 12) - 1}`, minVelocity: 0, maxVelocity: 1 }],
    });
  }
  const presets = new Map(
    tracks
      .filter((track) => !track.sampleInstrument)
      .map((track) => findPreset(track.presetId))
      .filter((preset): preset is NonNullable<ReturnType<typeof findPreset>> =>
        Boolean(preset?.layers?.length),
      )
      .map((preset) => [preset.id, preset]),
  );

  await Promise.all(
    Array.from(presets.values()).map(async (preset) => {
      const decoded: DecodedSampleLayer[] = await loadSampleLayers(preset.layers);
      if (signal?.aborted) return;
      const zones = decoded.flatMap(({ layer, buffer }) =>
        layer.rootNote
          ? [{
              buffer,
              rootNote: layer.rootNote,
              minVelocity: layer.minVelocity,
              maxVelocity: layer.maxVelocity,
            }]
          : [],
      );
      if (!zones.length) return;
      banks.set(preset.id, {
        presetId: preset.id,
        attackSec: sampleAttack(preset.synth.attack),
        releaseSec: sampleRelease(preset.synth.release),
        zones,
      });
      recordExportTrace("native-sample-bank", {
        presetId: preset.id,
        zones: zones.length,
      });
    }),
  );
  return banks;
}

interface NativeTrackGraph {
  postFader?: GainNode;
  input: GainNode;
  nodes: AudioNode[];
  pieceSends?: Record<SendBusId, GainNode>;
}

interface NativeMasterGraph {
  input: GainNode;
  nodes: AudioNode[];
}

interface NativeSendBusGraph {
  inputs: Record<SendBusId, GainNode>;
  nodes: AudioNode[];
}

interface NativeMixerBusGraph {
  bindKey(id:string,source:AudioNode):void;
  inputs: Map<string, GainNode>;
  dispose(): void;
}

type NativeDrumChokeState = Map<string, AudioScheduledSourceNode[]>;

export interface NativeTrackRenderControls {
  eq: TrackEq;
  width: number;
  driveAmount: number;
  bits: number;
}

/** Resolve the final persisted static controls in the same order as live
 * voice rehydration: sound/EQ first, then explicit FX-rack bypasses. */
export function resolveNativeTrackRenderControls(
  track: Pick<Track, "eq" | "sound" | "fxRack">,
): NativeTrackRenderControls {
  const eq: TrackEq = track.fxRack?.eq?.enabled === false
    ? { low: 0, mid: 0, high: 0, hpfOn: false, hpfHz: 20 }
    : (track.eq ?? { low: 0, mid: 0, high: 0, hpfOn: false, hpfHz: 20 });

  const saturation = track.fxRack?.saturation;
  const baseDrive = clamp01(track.sound?.drive ?? 0) * 0.9;
  const driveAmount = saturation?.enabled === false
    ? 0
    : Math.max(
        baseDrive,
        saturation
          ? 0.05 + clamp01(saturation.amount ?? 0.5) * 0.75
          : 0,
      );

  const bitcrusher = track.fxRack?.bitcrusher;
  const bits = bitcrusher && bitcrusher.enabled !== false
    ? Math.round(
        16 - 14 * clamp01(bitcrusher.params?.bits ?? bitcrusher.amount ?? 0.5),
      )
    : 16;

  const widthModule = track.fxRack?.stereoWidth;
  const width = clamp(
    widthModule?.enabled === false
      ? 0.5
      : widthModule
        ? widthModule.amount ?? 0.5
        : track.sound?.width ?? 0.5,
    0,
    1,
  );
  return { eq, width, driveAmount, bits };
}

export function resolveNativeAssignedPadVolume(
  settings: Partial<DrumPieceSettings> | undefined,
  kitDefaultVolume: number | undefined,
): number {
  return clamp01(settings?.volume ?? kitDefaultVolume ?? 1);
}

const DRUM_DECAY: Record<string, number> = {
  kick: 0.36,
  snare: 0.16,
  hat: 0.045,
  ohat: 0.32,
  clap: 0.11,
  tomLow: 0.24,
  tomHigh: 0.18,
  crash: 0.8,
  fx: 0.48,
};

// Never create a whole song's future oscillator and modulation graphs at
// once. Pause the same offline clock a second before each upcoming batch.
// This keeps the filter, bus, delay and release state alive across boundaries.
const SYNTH_WINDOW_SECONDS = 12;

async function renderWithSynthWindows(
  ctx: OfflineAudioContext,
  windows: Map<number, Array<() => void | Promise<void>>>,
  signal?: AbortSignal,
  onProgress?: (p: RenderProgress) => void,
) {
  const times = [...windows.keys()].sort((a, b) => a - b);
  if (!times.length) return ctx.startRendering();
  let pause = ctx.suspend(times[0]!);
  const rendered = ctx.startRendering();
  try {
    for (const [index, at] of times.entries()) {
      const premature = await Promise.race([pause, rendered]);
      if (premature) throw new Error("The offline renderer missed a note scheduling boundary.");
      signal?.throwIfAborted();
      onProgress?.({ phase: "rendering", progress: ctx.currentTime * ctx.sampleRate / ctx.length });
      const notes = windows.get(at)!;
      for (const [i, start] of notes.entries()) {
        if (i && i % 256 === 0) {
          await yieldToMain();
          signal?.throwIfAborted();
        }
        const pending = start();
        if (pending) await pending;
      }
      windows.delete(at);
      const next = times[index + 1];
      if (next !== undefined) pause = ctx.suspend(next);
      await ctx.resume();
    }
    return await rendered;
  } catch (error) {
    // OfflineAudioContext has no close(). Let a paused render release its
    // resources after the graph is disconnected by the caller's finally.
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    throw error;
  }
}

async function renderNativeMix(
  project: Project,
  audioBuffers: Map<string, AudioBuffer>,
  nativeSampleBanks: NativeSampleBanks,
  plan: ExportPlan,
  signal?: AbortSignal,
  onProgress?: (p: RenderProgress) => void,
): Promise<AudioBuffer> {
  signal?.throwIfAborted();
  const untrackOfflineRender = trackAudioResource("native-offline-render");
  const cleanupNodes: AudioNode[] = [];
  const bassVoices: Tuned808[] = [];
  const directBounces: Array<{ dispose(): void }> = [];
  let mixerBuses: NativeMixerBusGraph | undefined;

  try {
    const { delayCompensation } = plan;
    const frames = Math.max(1, plan.outputFrames + plan.preRollFrames + delayCompensation.masterLatencySamples);
    const ctx = new OfflineAudioContext(CHANNELS, frames, plan.sampleRate);
    const windows = new Map<number, Array<() => void | Promise<void>>>();
    const deferSynth = frames > SYNTH_WINDOW_SECONDS * 2 * plan.sampleRate &&
      typeof ctx.suspend === "function" && typeof ctx.resume === "function";
    const startSynth = (time: number, start: () => void) => {
      if (!deferSynth || time < SYNTH_WINDOW_SECONDS || time * plan.sampleRate >= frames) {
        start();
        return;
      }
      const at = Math.floor(time / SYNTH_WINDOW_SECONDS) * SYNTH_WINDOW_SECONDS - 1;
      const queue = windows.get(at);
      if (queue) queue.push(start);
      else windows.set(at, [start]);
    };
    const master = plan.drySource ? undefined : createNativeMasterGraph(ctx, project.masterVolume, project.masterBus);
    let sendBuses: NativeSendBusGraph | undefined;
    if (master) {
      cleanupNodes.push(...master.nodes);
      const fixedSendOutput = plan.connectsBuiltInSends
        ? compensatedNativeTarget(ctx, master.input, delayCompensation.masterLatencySamples / plan.sampleRate, cleanupNodes)
        : undefined;
      sendBuses = createNativeSendBuses(ctx, fixedSendOutput, project.bpm);
      cleanupNodes.push(...sendBuses.nodes);
      mixerBuses = createNativeMixerBusGraph(ctx, master.input, plan, project.bpm);
    }
    const noiseBuffer = makeNativeNoiseBuffer(ctx);
    let scheduled = 0;

    for (const track of plan.audibleTracks) {
      let graph: NativeTrackGraph;
      if (master && mixerBuses && sendBuses) {
        const control = plan.detectorOnly.has(track.id);
        const route = control ? undefined : plan.mixerRouting.tracks.get(track.id);
        const dryDestination = route?.dryEnabled
          ? route.outputBusId === undefined ? master.input : mixerBuses.inputs.get(route.outputBusId)
          : undefined;
        const destination = dryDestination && compensatedNativeTarget(ctx, dryDestination,
          delayCompensation.trackDelay(route?.outputBusId), cleanupNodes);
        const auxSends: Array<{ destination: AudioNode; level: number; preFader: boolean }> = [];
        for (const [busId, level] of Object.entries(route?.auxSends ?? {})) {
          const input = mixerBuses.inputs.get(busId);
          if (input) auxSends.push({
            destination: compensatedNativeTarget(ctx, input, delayCompensation.trackDelay(busId), cleanupNodes),
            level,
            preFader: route?.preFaderAuxSends?.includes(busId) ?? false,
          });
        }
        const sink = control ? ctx.createGain() : undefined;
        if(sink) cleanupNodes.push(sink);
        const returns = sink ? Object.fromEntries(SEND_BUS_IDS.map(id=>[id,sink])) as Record<SendBusId,GainNode> : sendBuses.inputs;
        graph = createNativeTrackGraph(ctx, track, destination, returns, auxSends, plan, project.bpm);
        if(control) graph.pieceSends ??= returns;
        if(graph.postFader) mixerBuses.bindKey(track.id,graph.postFader);
      } else {
        // Both source types feed the same pre-mixer point as a processed stem.
        const input = ctx.createGain();
        input.connect(ctx.destination);
        graph = { input, nodes: [input] };
      }
      cleanupNodes.push(...graph.nodes);
      recordExportTrace("native-track", { trackId: track.id, kind: track.kind });
      const anyDrumPieceSolo =
        track.kind === "drums" &&
        Object.values(track.pieceSettings ?? {}).some((settings) => settings?.solo);
      const groove = getGroove(track.groove, project.globalGroove);
      const chokeState: NativeDrumChokeState = new Map();
      const mappedBank = nativeSampleBanks.get(`custom:${track.id}`)?.mapped;
      const isMappedTrack = track.kind !== "drums" && track.sampleInstrument?.definition !== undefined;
      const bassPreset = usesTuned808(track) ? findPreset(track.presetId) : null;
      if (bassPreset) {
        const voice = new Tuned808(ctx, graph.input, { ...bassPreset.synth, ...track.sound });
        bassVoices.push(voice);
        await scheduleMappedExportNotes((midi, velocity, time, duration) => {
          // A roll may straddle the range end. Do not publish its inaudible
          // future pitches before the deferred windows are scheduled.
          if (time * plan.sampleRate >= frames) return;
          startSynth(time, () => voice.play(440 * 2 ** ((midi - 69) / 12), time, velocity, duration));
          scheduled++;
        }, undefined, project, track, plan, groove, signal);
        recordExportTrace("native-source", { kind: "ModeledVoice", trackKind: track.kind, presetId: bassPreset.id, engine: "808" });
      } else if (isMappedTrack && track.sampleInstrument?.definition?.direct && hasInstrumentNotesInRange(track, plan)) {
        const definition = track.sampleInstrument.definition;
        const files = definition.assets.map(asset => {
          const file = project.samples?.find(s => s.blobKey === asset.blobKey)?.blob;
          if (!file) throw Error("Missing direct instrument source for " + track.name);
          return file;
        });
        const events: import("./multisamplePlayback").DirectEvent[] = [];
        const mapped = openMappedInstrument(ctx, graph.input, { definition, buffers: new Map() }, "offline", {
          active: () => 0, stop: () => { events.length = 0; },
          send: event => {
            if (events.length >= 262144) throw Error("Too many direct synthesis events in this range.");
            events.push(event);
          },
        });
        applySampleControls(mapped, track.sound);
        await scheduleMappedExportNotes(mapped, definition, project, track, plan, groove, signal);
        const { openDirectBounce } = await import("./directInstrument");
        if (directBounces.length >= 2) throw Error("Freeze a direct instrument before mixing more than two.");
        const bounce = await openDirectBounce(definition, files, plan.sampleRate, events, signal);
        directBounces.push(bounce);
        const stride = deferSynth ? SYNTH_WINDOW_SECONDS * plan.sampleRate : frames;
        const destination = graph.input;
        for (let offset = 0; offset < frames; offset += stride) {
          const schedule = async () => {
            const size = Math.min(stride, frames - offset);
            const { pcm } = await bounce.next(size);
            signal?.throwIfAborted();
            const buffer = ctx.createBuffer(2, size, plan.sampleRate);
            const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
            for (let i = 0; i < size; i++) { left[i] = pcm[i*2]; right[i] = pcm[i*2+1]; }
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.connect(destination);
            source.start(offset / plan.sampleRate);
            source.onended = () => source.disconnect();
          };
          if (offset === 0) await schedule();
          else {
            const at = offset / plan.sampleRate - 1;
            const pending = windows.get(at) ?? [];
            pending.push(schedule);
            windows.set(at, pending);
          }
        }
      } else if (isMappedTrack && mappedBank) {
        const mapped = openMappedInstrument(ctx, graph.input, mappedBank, "offline");
        applySampleControls(mapped, track.sound);
        await scheduleMappedExportNotes(mapped, mappedBank.definition, project, track, plan, groove, signal);
      }

      // Chokes and retriggers are time-order dependent. Projects imported from
      // older versions do not guarantee clip/note array ordering, so normalize
      // it here before scheduling the offline graph.
      const noteEntries = isMappedTrack || bassPreset ? [] : track.noteClips
        .flatMap((clip) => clip.notes.map((ev) => ({ clip, ev, beat: clip.start + ev.time + (ev.microTiming ?? 0) })))
        .filter(({ clip, ev }) => shouldRenderNote(clip.start, clip.length, ev, plan))
        .sort((a, b) => a.beat - b.beat);
      for (const { clip, ev, beat } of noteEntries) {
          const eventKey = `${project.id}:${track.id}:${clip.id}:${ev.time}:${ev.note}`;
          const performance = applyNativeGroove(
            ev.time,
            ev.velocity,
            ev.probability,
            groove,
            project.bpm,
            eventKey,
          );
          if (performance.skip) continue;
          const time = Math.max(0, plan.timelineOriginFrame === undefined
            ? ((beat - plan.startBeat) * 60) / project.bpm + performance.timeOffsetSec
            : timeFromTimelineFrame(beat * 60 / project.bpm + performance.timeOffsetSec, plan.timelineOriginFrame, plan.sampleRate));
          const velocity = clamp01(
            performance.velocity * (ev.accent ? 1.25 : 1),
          );
          const retrigger = Math.max(1, Math.min(8, ev.retrigger ?? 1));
          const stepSec = Math.max(0.025, (ev.duration * 60) / project.bpm);
          let hitOrdinal = 0;
          const scheduleAt = (
            eventTime: number,
            eventVelocity: number,
            eventDurationSec = stepSec,
          ) => {
            if (track.kind === "drums") {
              const piece = ev.note as DrumPiece;
              const assignedBlobKey = track.padSamples?.[piece];
              scheduleNativeDrumHit(
                ctx,
                graph.input,
                graph.pieceSends ?? sendBuses?.inputs,
                noiseBuffer,
                track,
                ev.note,
                eventTime,
                eventVelocity,
                anyDrumPieceSolo,
                chokeState,
                deterministicUnit(eventKey + ":" + hitOrdinal++ + ":noise"),
                assignedBlobKey
                  ? audioBuffers.get(padSampleBufferKey(assignedBlobKey))
                  : undefined,
                assignedBlobKey,
                graph.pieceSends ? 1 : track.volume,
              );
            } else {
              const bank = track.sampleInstrument
                ? nativeSampleBanks.get(`custom:${track.id}`)
                : track.presetId ? nativeSampleBanks.get(track.presetId) : undefined;
              const start = () => scheduleNativeMelodicNote(
                ctx,
                graph.input,
                track,
                ev,
                eventTime,
                eventDurationSec,
                eventVelocity,
                bank,
              );
              if (bank || track.sampleInstrument) start();
              else startSynth(eventTime, start);
            }
            scheduled += 1;
          };

          if (
            track.kind === "drums" &&
            (ev.flam || performance.flam) &&
            ev.note !== "hat" &&
            ev.note !== "ohat"
          ) {
            scheduleAt(Math.max(0, time - 0.025), velocity * 0.45);
          }
          if (
            track.kind === "drums" &&
            performance.ghost &&
            (ev.note === "snare" || ev.note === "clap")
          ) {
            scheduleAt(time + 0.06, Math.max(0.05, velocity * 0.22));
          }
          for (let index = 0; index < retrigger; index += 1) {
            const retriggerVelocity = track.kind === "drums"
              ? velocity * (1 - index * 0.15)
              : velocity * (1 - index * 0.1);
            scheduleAt(
              time + (stepSec / retrigger) * index,
              Math.max(0.05, retriggerVelocity),
              retrigger > 1
                ? Math.max(0.025, (stepSec / retrigger) * 0.9)
                : stepSec,
            );
          }
          recordExportTrace("native-note", { trackId: track.id, kind: track.kind });
          if (scheduled % 256 === 0) {
            recordExportTrace("native-yield", { scheduled });
            await yieldToMain();
            signal?.throwIfAborted();
          }
      }

      for (const clip of track.audioClips) {
        const buffer = audioBuffers.get(timelineClipBufferKey(track.id, clip.id));
        scheduleNativeAudioClip(ctx, graph.input, buffer, clip, project.bpm, plan);
      }
    }

    signal?.throwIfAborted();
    return await renderWithSynthWindows(ctx, windows, signal, onProgress);
  } finally {
    for (const bounce of directBounces) bounce.dispose();
    for (const bass of bassVoices) bass.dispose();
    mixerBuses?.dispose();
    for (const node of cleanupNodes) {
      try {
        node.disconnect();
      } catch {
        // ignore offline cleanup races
      }
    }
    untrackOfflineRender();
  }
}

type MappedNoteToken = MappedToken;
// A duration-aware synth only needs the ordered attacks. Sample voices retain
// the original attack, release, articulation and sequence history semantics.
type OrderedInstrument = MappedInstrument |
  ((midi: number, velocity: number, time: number, duration: number) => void);

/** An attack stream and its parallel release stream share one cursor per parent. */
class MappedExportNote implements MappedArrangementOrder {
  time = 0;
  end = false;
  hitIndex = 0;
  private nextAttack = 0;
  private nextRelease = 0;
  private notes?: (MappedNoteToken | undefined)[];

  constructor(
    readonly clipIndex: number,
    readonly noteIndex: number,
    private readonly midi: number,
    private readonly velocity: number,
    private readonly start: number,
    private readonly audibleStart: number | null,
    private readonly count: number,
    private readonly spacing: number,
    private readonly duration: number,
    private readonly horizon: number,
    private readonly releaseEnabled: boolean,
  ) {
    this.chooseNext();
  }

  private eventTime(index: number, end: boolean): number {
    if (index >= this.count || (end && !this.releaseEnabled)) return Infinity;
    const attack = this.start + this.spacing * index;
    const time = end ? attack + this.duration : attack;
    return this.audibleStart === null && time >= this.horizon ? Infinity : time;
  }

  private chooseNext(): void {
    const attack = this.eventTime(this.nextAttack, false);
    const release = this.eventTime(this.nextRelease, true);
    this.end = compareMappedArrangementTimes(release, attack) <= 0;
    this.hitIndex = this.end ? this.nextRelease : this.nextAttack;
    this.time = this.end ? release : attack;
  }

  playNext(mapped: OrderedInstrument): boolean {
    const { hitIndex } = this;
    const audibleAttack = this.audibleStart === null ? null : this.audibleStart + this.spacing * hitIndex;
    const time = audibleAttack === null ? this.time : this.end ? audibleAttack + this.duration : audibleAttack;
    if (this.end) {
      const note = this.notes?.[hitIndex];
      if (note && typeof mapped !== "function") {
        mapped.noteOff(note, time);
        this.notes![hitIndex] = undefined;
      }
      this.nextRelease++;
    } else {
      const velocity = mappedArrangementHitVelocity(this.count, this.velocity, hitIndex);
      if (typeof mapped === "function") mapped(this.midi, Math.max(0.05, velocity), time, this.duration);
      const note = typeof mapped === "function" ? undefined : mapped.noteOn(this.midi, velocity, time, this.audibleStart === null);
      if (note && this.eventTime(hitIndex, true) !== Infinity) {
        (this.notes ??= [])[hitIndex] = note;
      }
      this.nextAttack++;
    }
    this.chooseNext();
    return this.time !== Infinity;
  }
}

/** Ordered roots can advance in place because their next event only moves forward. */
class MappedExportHeap<T> {
  private readonly items: T[] = [];

  constructor(private readonly compare: (left: T, right: T) => number) {}

  get first(): T | undefined { return this.items[0]; }

  push(value: T): void {
    const { items, compare } = this;
    let index = items.length;
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      if (compare(items[parent], value) <= 0) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = value;
  }

  advance(keepFirst: boolean): void {
    const { items, compare } = this;
    const value = keepFirst ? items[0] : items.pop()!;
    if (!items.length) return;
    let index = 0;
    while (index * 2 + 1 < items.length) {
      let child = index * 2 + 1;
      if (child + 1 < items.length && compare(items[child + 1], items[child]) < 0) child++;
      if (compare(value, items[child]) <= 0) break;
      items[index] = items[child];
      index = child;
    }
    items[index] = value;
  }
}

const MAPPED_EXPORT_SORT_RUN = 1024;
const MAPPED_EXPORT_WORK_CHECK = 128;
const MAPPED_EXPORT_SLICE_MS = 8;

async function scheduleMappedExportNotes(
  mapped: OrderedInstrument,
  definition: MultisampleDefinition | undefined,
  project: Project,
  track: Track,
  plan: ExportPlan,
  groove: ReturnType<typeof getGroove>,
  signal?: AbortSignal,
): Promise<void> {
  const beatSec = 60 / project.bpm;
  const startSec = plan.startBeat * beatSec;
  const horizon = startSec + plan.renderSec;
  const history = { startBeat: 0, endBeat: plan.startBeat };
  const keyswitch = definition?.keyswitch;
  const historyKeys = new Uint8Array(128);
  const releaseSequenceKeys = new Uint8Array(128);
  if (definition && plan.startBeat > 0) {
    if (keyswitch) historyKeys.fill(1, keyswitch.low, keyswitch.high + 1);
    for (const zone of definition.zones) {
      if (!zone.sequence) continue;
      historyKeys.fill(1, zone.lowKey, zone.highKey + 1);
      if (zone.trigger === "release") releaseSequenceKeys.fill(1, zone.lowKey, zone.highKey + 1);
    }
  }

  const hasHistory = historyKeys.includes(1);
  const runs = new MappedExportHeap<MappedExportNote[]>((left, right) =>
    compareMappedArrangementEvents(left[left.length - 1], right[right.length - 1]));
  const pending = new MappedExportHeap<MappedExportNote>(compareMappedArrangementEvents);
  let batch: MappedExportNote[] = [];
  let work = 0;
  let sliceStart = performance.now();
  const shouldYield = () => {
    if (++work < MAPPED_EXPORT_WORK_CHECK) return false;
    work = 0;
    signal?.throwIfAborted();
    return performance.now() - sliceStart >= MAPPED_EXPORT_SLICE_MS;
  };
  const yieldForInput = async () => {
    await yieldToMain();
    signal?.throwIfAborted();
    sliceStart = performance.now();
  };
  const finishBatch = () => {
    batch.sort(compareMappedArrangementEvents);
    batch.reverse();
    runs.push(batch);
    batch = [];
  };

  for (const [clipIndex, clip] of track.noteClips.entries()) {
    for (const [noteIndex, ev] of clip.notes.entries()) {
      if (shouldYield()) await yieldForInput();
      const audible = shouldRenderNote(clip.start, clip.length, ev, plan);
      if (!audible && (!hasHistory || !shouldRenderNote(clip.start, clip.length, ev, history))) continue;
      const midi = noteToMidi(ev.note);
      if (!audible && !historyKeys[midi]) continue;
      const eventKey = `${project.id}:${track.id}:${clip.id}:${ev.time}:${ev.note}`;
      const performance = applyNativeGroove(ev.time, ev.velocity, ev.probability, groove, project.bpm, eventKey);
      if (performance.skip) continue;

      const authoredTime = Math.max(0, (clip.start + ev.time) * beatSec + Math.max(
        -MAX_MAPPED_ARRANGEMENT_ADVANCE_SEC,
        (ev.microTiming ?? 0) * beatSec + performance.timeOffsetSec,
      ));
      // Event order is the full project's audio order. Separately preserve the
      // existing crop: selected parents can start at range zero, while earlier
      // parents and their overlapping taps and releases never start sources.
      const audibleStart = audible ? Math.max(0, plan.timelineOriginFrame === undefined
        ? authoredTime - startSec
        : timeFromTimelineFrame(authoredTime, plan.timelineOriginFrame, plan.sampleRate)) : null;
      const velocity = clamp01(performance.velocity * (ev.accent ? 1.25 : 1));
      const { count, spacing, durationSec } = getMappedArrangementHitPattern(ev.duration * beatSec, ev.retrigger);
      if (Number.isFinite(authoredTime) && Number.isFinite(spacing) && (audible || authoredTime < horizon)) {
        batch.push(new MappedExportNote(
          clipIndex, noteIndex, midi, velocity, authoredTime, audibleStart, count, spacing, durationSec,
          horizon, !!definition && (audible || Boolean(releaseSequenceKeys[midi])),
        ));
        if (batch.length === MAPPED_EXPORT_SORT_RUN) finishBatch();
      }
      if (audible) recordExportTrace("native-note", { trackId: track.id, kind: track.kind });
    }
  }

  signal?.throwIfAborted();
  if (batch.length) finishBatch();
  while (runs.first || pending.first) {
    if (shouldYield()) await yieldForInput();
    const run = runs.first;
    const active = pending.first;
    if (run && (!active || compareMappedArrangementEvents(run[run.length - 1], active) < 0)) {
      const next = run.pop()!;
      runs.advance(run.length > 0);
      if (next.playNext(mapped)) pending.push(next);
    } else {
      pending.advance(active!.playNext(mapped));
    }
  }
  signal?.throwIfAborted();
}

function createNativeMasterGraph(
  ctx: OfflineAudioContext,
  projectVolume: number,
  partialSettings: Partial<MasterBusSettings> | undefined,
): NativeMasterGraph {
  const settings: MasterBusSettings = {
    ...DEFAULT_MASTER_BUS,
    ...(partialSettings ?? {}),
  };
  const input = ctx.createGain();
  const glue = ctx.createDynamicsCompressor();
  const softClip = ctx.createWaveShaper();
  const splitter = ctx.createChannelSplitter(2);
  const leftToLeft = ctx.createGain();
  const leftToRight = ctx.createGain();
  const rightToRight = ctx.createGain();
  const rightToLeft = ctx.createGain();
  const merger = ctx.createChannelMerger(2);
  const limiter = ctx.createDynamicsCompressor();
  const output = ctx.createGain();

  glue.threshold.value = settings.glueEnabled
    ? clamp(settings.glueThresholdDb, -36, 0)
    : 0;
  glue.ratio.value = settings.glueEnabled ? clamp(settings.glueRatio, 1, 10) : 1;
  glue.knee.value = settings.glueEnabled ? 6 : 0;
  glue.attack.value = clamp(settings.glueAttack, 0, 0.1);
  glue.release.value = clamp(settings.glueRelease, 0.05, 1);
  softClip.curve = settings.softClip ? makeNativeSaturationCurve(0.72, 16) : null;
  softClip.oversample = settings.oversample ? "2x" : "none";

  const width = clamp(settings.width, 0, 2);
  const main = (1 + width) / 2;
  const cross = (1 - width) / 2;
  leftToLeft.gain.value = main;
  rightToRight.gain.value = main;
  leftToRight.gain.value = cross;
  rightToLeft.gain.value = cross;

  limiter.threshold.value = clamp(settings.limiterThresholdDb, -24, 0);
  limiter.ratio.value = 20;
  limiter.knee.value = 0;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.12;
  output.gain.value = clamp01(projectVolume) * dbToGain(settings.limiterGainDb);

  input.connect(glue);
  glue.connect(softClip);
  softClip.connect(splitter);
  splitter.connect(leftToLeft, 0);
  splitter.connect(leftToRight, 0);
  splitter.connect(rightToRight, 1);
  splitter.connect(rightToLeft, 1);
  leftToLeft.connect(merger, 0, 0);
  rightToLeft.connect(merger, 0, 0);
  rightToRight.connect(merger, 0, 1);
  leftToRight.connect(merger, 0, 1);
  merger.connect(limiter);
  limiter.connect(output);
  output.connect(ctx.destination);

  return {
    input,
    nodes: [
      input,
      glue,
      softClip,
      splitter,
      leftToLeft,
      leftToRight,
      rightToRight,
      rightToLeft,
      merger,
      limiter,
      output,
    ],
  };
}

function createNativeSendBuses(
  ctx: OfflineAudioContext,
  destination: AudioNode | undefined,
  bpm: number,
): NativeSendBusGraph {
  const inputs = Object.fromEntries(
    SEND_BUS_IDS.map((busId) => [busId, ctx.createGain()]),
  ) as Record<SendBusId, GainNode>;
  const nodes: AudioNode[] = [...Object.values(inputs)];

  if (destination) {
    for (const id of SEND_BUS_IDS) {
      const effect = createSendEffect(ctx, id, bpm);
      inputs[id].connect(effect.input);
      effect.output.connect(destination);
      nodes.push(...effect.nodes);
    }
  }
  return { inputs, nodes };
}

function compensatedNativeTarget(
  ctx: OfflineAudioContext,
  destination: AudioNode,
  seconds: number,
  nodes: AudioNode[],
): AudioNode {
  if (seconds <= 0) return destination;
  const delay = ctx.createDelay(Math.max(1, seconds));
  delay.delayTime.value = seconds;
  delay.connect(destination);
  nodes.push(delay);
  return delay;
}

function createNativeMixerBusGraph(
  ctx: OfflineAudioContext,
  destination: AudioNode,
  plan: ExportPlan,
  bpm: number,
): NativeMixerBusGraph {
  const { buses, busDryEnabled } = plan.mixerRouting;
  // Only materialize processors reachable from tracks in this render. A stem
  // should not allocate insert chains for the rest of a large mixer.
  const active = buses.filter((bus) => plan.reachableBusIds.has(bus.id));
  const processors = new Map<string, ReturnType<typeof createMixerBusProcessing>>();
  const inputs = new Map<string, GainNode>();
  const ownedNodes: AudioNode[] = [];
  const dispose = () => {
    for (const node of ownedNodes) node.disconnect();
    for (const processor of processors.values()) processor.dispose();
  };
  try {
    for (const bus of active) {
      const processor = createMixerBusProcessing(ctx, bus);
      processors.set(bus.id, processor);
      inputs.set(bus.id, processor.input);
      processor.setTiming(plan.delayCompensation.busInputLatency(bus.id), plan.delayCompensation.busOutputLatency(bus.id));
    }
    for (const bus of active) {
      const processor = processors.get(bus.id)!;
      const output = processor.output;
      if (busDryEnabled.has(bus.id)) {
        const target = bus.outputBusId === undefined ? destination : inputs.get(bus.outputBusId);
        if (target) output.connect(compensatedNativeTarget(ctx, target,
          plan.delayCompensation.busDelay(bus.id, bus.outputBusId), ownedNodes));
      }
      const sendTargets = new Map<string, AudioParam>();
      for (const [auxId, level] of Object.entries(bus.auxSends ?? {})) {
        const target = inputs.get(auxId);
        if (!target) continue;
        const send = ctx.createGain();
        ownedNodes.push(send);
        send.gain.value = level;
        sendTargets.set(auxId, send.gain);
        output.connect(send);
        send.connect(compensatedNativeTarget(ctx, target, plan.delayCompensation.busDelay(bus.id, auxId), ownedNodes));
      }
      processor.setSendTargets(sendTargets);
      // Start automation with the warm input and hold the range end through
      // its rendered effects tail.
      processor.schedule(plan.startBeat, plan.endBeat, 0, 60 / bpm);
    }
    const keyed=active.filter(bus=>bus.inserts?.some(i=>i.enabled && i.kind==="sidechain"));
    return { inputs, dispose, bindKey(id,source){
      for(const bus of keyed)processors.get(bus.id)?.bindKey(id,source,true);
    } };
  } catch (error) {
    dispose();
    throw error;
  }
}

function createNativeTrackGraph(
  ctx: OfflineAudioContext,
  track: Track,
  destination: AudioNode | undefined,
  sendDestinations: Record<SendBusId, GainNode>,
  auxSends: Array<{ destination: AudioNode; level: number; preFader: boolean }>,
  plan: ExportPlan,
  bpm: number,
): NativeTrackGraph {
  const input = ctx.createGain();
  // Upmix mono sources before the width matrix splits discrete L/R channels.
  input.channelCount = 2;
  input.channelCountMode = "explicit";
  const hpf = ctx.createBiquadFilter();
  const lowShelf = ctx.createBiquadFilter();
  const midPeak = ctx.createBiquadFilter();
  const highShelf = ctx.createBiquadFilter();
  const filter = ctx.createBiquadFilter();
  const compressor = ctx.createDynamicsCompressor();
  const drive = ctx.createWaveShaper();
  const splitter = ctx.createChannelSplitter(2);
  const leftToLeft = ctx.createGain();
  const leftToRight = ctx.createGain();
  const rightToRight = ctx.createGain();
  const rightToLeft = ctx.createGain();
  const merger = ctx.createChannelMerger(2);
  const preFader = ctx.createGain();
  const pan = ctx.createStereoPanner();
  const fader = ctx.createGain();
  const nodes: AudioNode[] = [
    input,
    hpf,
    lowShelf,
    midPeak,
    highShelf,
    filter,
    compressor,
    drive,
    splitter,
    leftToLeft,
    leftToRight,
    rightToRight,
    rightToLeft,
    merger,
    preFader,
    pan,
    fader,
  ];

  const renderControls = resolveNativeTrackRenderControls(track);
  const { eq } = renderControls;
  hpf.type = "highpass";
  hpf.frequency.value = eq.hpfOn ? clamp(eq.hpfHz, 20, 2_000) : 20;
  lowShelf.type = "lowshelf";
  lowShelf.frequency.value = 160;
  lowShelf.gain.value = clamp(eq.low, -12, 12);
  midPeak.type = "peaking";
  midPeak.frequency.value = 1_200;
  midPeak.Q.value = 0.8;
  midPeak.gain.value = clamp(eq.mid, -12, 12);
  highShelf.type = "highshelf";
  highShelf.frequency.value = 6_500;
  highShelf.gain.value = clamp(eq.high, -12, 12);
  filter.type = "lowpass";
  const cutoff = track.sound?.cutoff ?? track.fx.filter;
  filter.frequency.value = 200 + clamp01(cutoff) ** 2 * 17_800;
  filter.Q.value = 0.1 + clamp01(track.sound?.resonance ?? 0.04) * 16;

  const compressorSettings = track.fxRack?.compressor;
  const compressorEnabled = Boolean(
    compressorSettings && compressorSettings.enabled !== false,
  );
  const compressorAmount = clamp01(compressorSettings?.amount ?? 0.5);
  const compressorParams = compressorSettings?.params ?? {};
  compressor.threshold.value = compressorEnabled
    ? -6 - 24 * clamp01(compressorParams.threshold ?? compressorAmount)
    : 0;
  compressor.ratio.value = compressorEnabled
    ? 1.5 + 8.5 * clamp01(compressorParams.ratio ?? compressorAmount)
    : 1;
  compressor.knee.value = compressorEnabled ? 6 : 0;
  compressor.attack.value = 0.005 + 0.04 * (1 - compressorAmount);
  compressor.release.value = 0.08 + 0.4 * compressorAmount;

  const { driveAmount, bits } = renderControls;
  drive.curve = driveAmount > 0 || bits < 16
    ? makeNativeSaturationCurve(driveAmount, bits)
    : null;
  drive.oversample = driveAmount > 0 ? "2x" : "none";

  const { width } = renderControls;
  const main = 0.5 + width;
  const cross = 0.5 - width;
  leftToLeft.gain.value = main;
  rightToRight.gain.value = main;
  leftToRight.gain.value = cross;
  rightToLeft.gain.value = cross;
  pan.pan.value = clampPan(track.pan);
  preFader.gain.value = trackTrimGain(track);
  fader.gain.value = clamp01(track.volume);
  const lanes = plan.trackAutomation.get(track);
  if (lanes?.pan) scheduleTrackLane(pan.pan, lanes.pan, plan, bpm, value => value * 2 - 1);
  let pieceSends: Record<SendBusId, GainNode> | undefined;
  if (lanes?.volume) {
    // The live melodic channel floors its dB ramp at -60 dB. The native
    // drum mixer uses linear gain to zero, including both per-pad returns.
    const gain = (value: number) => track.kind !== "drums" && value <= 0.005 ? 0.001 : value;
    scheduleTrackLane(fader.gain, lanes.volume, plan, bpm, gain);
    if (track.kind === "drums") {
      pieceSends = { ...sendDestinations };
      for (const id of ["roomReverb", "tapeDelay"] as const) {
        const gate = ctx.createGain();
        scheduleTrackLane(gate.gain, lanes.volume, plan, bpm, gain);
        gate.connect(sendDestinations[id]);
        pieceSends[id] = gate;
        nodes.push(gate);
      }
    }
  }

  input.connect(hpf);
  hpf.connect(lowShelf);
  lowShelf.connect(midPeak);
  midPeak.connect(highShelf);
  highShelf.connect(filter);
  filter.connect(compressor);
  compressor.connect(drive);
  drive.connect(splitter);
  splitter.connect(leftToLeft, 0);
  splitter.connect(leftToRight, 0);
  splitter.connect(rightToRight, 1);
  splitter.connect(rightToLeft, 1);
  leftToLeft.connect(merger, 0, 0);
  rightToLeft.connect(merger, 0, 0);
  rightToRight.connect(merger, 0, 1);
  leftToRight.connect(merger, 0, 1);
  merger.connect(preFader);
  preFader.connect(pan);
  pan.connect(fader);
  if (destination) fader.connect(destination);
  for (const { destination: auxDestination, level, preFader: usePreFader } of auxSends) {
    const send = ctx.createGain();
    send.gain.value = level;
    (usePreFader ? preFader : fader).connect(send);
    send.connect(auxDestination);
    nodes.push(send);
  }

  const sendLevels = nativeTrackSendLevels(track);
  for (const busId of SEND_BUS_IDS) {
    const send = ctx.createGain();
    send.gain.value = sendLevels[busId];
    fader.connect(send);
    send.connect(sendDestinations[busId]);
    nodes.push(send);
  }
  return { input, nodes, pieceSends, postFader:fader };
}

function nativeTrackSendLevels(track: Track): Record<SendBusId, number> {
  const levels: Record<SendBusId, number> = {
    roomReverb: clamp01(track.fx.reverb),
    neonHall: 0,
    tapeDelay: clamp01(track.fx.delay),
    darkSlapback: 0,
  };
  if (track.sound?.reverbSend !== undefined) {
    levels.roomReverb = clamp01(track.sound.reverbSend);
  }
  if (track.sound?.delaySend !== undefined) {
    levels.tapeDelay = clamp01(track.sound.delaySend);
  }
  if (track.sound?.chorusSend !== undefined) {
    levels.neonHall = clamp01(track.sound.chorusSend) * 0.45;
  }
  for (const busId of SEND_BUS_IDS) {
    const explicit = track.sends?.[busId];
    if (explicit !== undefined) levels[busId] = clamp01(explicit);
  }
  const effectSends: Array<[SendBusId, FxModuleSettings | undefined]> = [
    ["roomReverb", track.fxRack?.reverb],
    ["tapeDelay", track.fxRack?.delay],
    ["neonHall", track.fxRack?.chorus],
  ];
  for (const [busId, settings] of effectSends) {
    if (!settings || settings.enabled === false) continue;
    const multiplier = busId === "neonHall" ? 0.45 : 1;
    levels[busId] = Math.max(
      levels[busId],
      clamp01(settings.amount ?? 0.5) * multiplier,
    );
  }
  return levels;
}

function makeNativeSaturationCurve(amount: number, bits: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(2_048);
  const drive = 1 + clamp01(amount) * 28;
  const boundedBits = Math.max(2, Math.min(16, Math.round(bits)));
  const levels = 2 ** (boundedBits - 1) - 1;
  for (let index = 0; index < curve.length; index += 1) {
    const input = (index / (curve.length - 1)) * 2 - 1;
    const saturated = Math.tanh(input * drive) / Math.tanh(drive);
    curve[index] = boundedBits < 16
      ? Math.round(saturated * levels) / levels
      : saturated;
  }
  return curve;
}

function dbToGain(db: number): number {
  return Math.pow(10, clamp(db, -60, 24) / 20);
}

/** Return only assigned pads that can contribute a note inside this render.
 * Large project libraries often contain old pad assignments; decoding those
 * unrelated blobs made short bounces slower and more memory intensive. */
function assignedPadBlobKeysForRange(
  track: Track,
  range: ExportRange,
): Set<string> {
  const blobKeys = new Set<string>();
  if (track.kind !== "drums") return blobKeys;
  const anyPieceSolo = Object.values(track.pieceSettings ?? {}).some(
    (settings) => settings?.solo,
  );
  for (const clip of track.noteClips) {
    for (const event of clip.notes) {
      if (!shouldRenderNote(clip.start, clip.length, event, range)) continue;
      if ((event.probability ?? 1) <= 0.001) continue;
      const piece = event.note as DrumPiece;
      const settings = track.pieceSettings?.[piece];
      if (settings?.muted || (anyPieceSolo && !settings?.solo)) continue;
      const blobKey = track.padSamples?.[piece];
      if (blobKey) blobKeys.add(blobKey);
    }
  }
  return blobKeys;
}

function shouldRenderNote(
  clipStart: number,
  clipLength: number,
  ev: NoteEvent,
  plan: Pick<ExportRange, "startBeat" | "endBeat">,
): boolean {
  const absT = clipStart + ev.time + (ev.microTiming ?? 0);
  return (
    ev.time >= 0 &&
    ev.time < clipLength &&
    absT >= plan.startBeat &&
    absT < plan.endBeat &&
    ev.velocity > 0.001
  );
}

function applyNativeGroove(
  beatInClip: number,
  baseVelocity: number,
  noteProbability: number | undefined,
  settings: ReturnType<typeof getGroove>,
  bpm: number,
  eventKey: string,
): {
  timeOffsetSec: number;
  velocity: number;
  skip: boolean;
  flam: boolean;
  ghost: boolean;
} {
  const template = GROOVE_TEMPLATES[settings.template] ?? GROOVE_TEMPLATES.straight;
  const stepIndex = ((Math.round(beatInClip * 4) % 16) + 16) % 16;
  const grooveProbability = settings.stepProbability?.[stepIndex]
    ?? template.probability[stepIndex]
    ?? 1;
  const noteChance = clamp01(noteProbability ?? 1);
  const grooveChance = clamp01(grooveProbability);
  if (
    (noteChance < 1 && deterministicUnit(`${eventKey}:note-probability`) > noteChance) ||
    (grooveChance < 1 && deterministicUnit(`${eventKey}:groove-probability`) > grooveChance)
  ) {
    return { timeOffsetSec: 0, velocity: baseVelocity, skip: true, flam: false, ghost: false };
  }

  const timingDepth = clamp01(settings.humanizeTiming);
  const velocityDepth = clamp01(settings.humanizeVelocity);
  const timingNoise = timingDepth === 0
    ? 0
    : (deterministicUnit(`${eventKey}:timing`) * 2 - 1) * template.humanTimingScaleMs * timingDepth;
  let totalMs = (template.microMs[stepIndex] ?? 0) + timingNoise;
  const swing = clamp(template.swing + settings.swing, 0, 1);
  if (stepIndex % 2 === 1 && swing > 0) {
    totalMs += ((60_000 / Math.max(40, bpm)) / 4) * swing * 0.5;
  }
  const velocityNoise = velocityDepth === 0
    ? 0
    : (deterministicUnit(`${eventKey}:velocity`) * 2 - 1) * 0.25 * velocityDepth;
  const velocity = clamp(
    baseVelocity * (template.velocityCurve[stepIndex] ?? 1) + velocityNoise,
    0.05,
    1,
  );
  const templateFlamProbability =
    template.flamProbability * (0.4 + timingDepth * 0.6);
  const flam = Boolean(settings.stepFlam?.[stepIndex]) ||
    (templateFlamProbability > 0 && deterministicUnit(`${eventKey}:flam`) < templateFlamProbability);
  const ghostProbability =
    template.ghostProbability * (0.6 + velocityDepth * 0.4);
  const ghost = ghostProbability > 0 && deterministicUnit(`${eventKey}:ghost`) < ghostProbability;
  return { timeOffsetSec: totalMs / 1_000, velocity, skip: false, flam, ghost };
}

function deterministicUnit(value: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0) / 0xffffffff;
}

function beatToSeconds(beat: number, bpm: number, startBeat: number): number {
  return Math.max(0, ((beat - startBeat) * 60) / bpm);
}

function makeNativeNoiseBuffer(ctx: OfflineAudioContext): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * 2));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Reuse the same noise for two passes of an A/B comparison. The event
  // key selects a different offset per stroke, including flams and rolls.
  let state = 0x534e5653;
  for (let i = 0; i < length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    data[i] = state / 0x80000000;
  }
  return buffer;
}

function scheduleNativeDrumHit(
  ctx: OfflineAudioContext,
  destination: AudioNode,
  sendDestinations: Record<SendBusId, GainNode> | undefined,
  noiseBuffer: AudioBuffer,
  track: Track,
  pieceValue: string,
  time: number,
  velocity: number,
  anyPieceSolo: boolean,
  chokeState: NativeDrumChokeState,
  noisePhase: number,
  assignedBuffer?: AudioBuffer,
  assignedBlobKey?: string,
  pieceVolumeScale = track.volume,
): void {
  const piece = pieceValue as DrumPiece;
  const settings = track.pieceSettings?.[piece];
  if (settings?.muted || (anyPieceSolo && !settings?.solo)) return;
  const kitId = track.kitId ?? (
    track.preset === "acoustic"
      ? "garageband"
      : track.preset === "electronic"
        ? "cyberpunk"
        : "trap"
  );
  const def = findKit(kitId).pieces[piece];
  chokeNativeDrumGroup(chokeState, def?.chokeGroup, time);

  // Assigned user samples replace the modeled pad during live playback, so
  // export must make the same substitution. The sample enters the track graph
  // and therefore still inherits track gain, pan and filtering.
  if (assignedBuffer) {
    const source = ctx.createBufferSource();
    const userFilter = ctx.createBiquadFilter();
    const sourceGain = ctx.createGain();
    const piecePan = ctx.createStereoPanner();
    const pitchSemis = Math.max(-24, Math.min(24, settings?.pitch ?? 0));
    const pieceVolume = resolveNativeAssignedPadVolume(
      settings,
      def?.defaultVolume,
    );
    const playbackRate = Math.pow(2, pitchSemis / 12);
    const sourceDuration = Math.max(
      0.02,
      assignedBuffer.duration * clamp(settings?.decay ?? 1, 0.05, 1),
    );
    source.buffer = assignedBuffer;
    source.playbackRate.setValueAtTime(playbackRate, time);
    userFilter.type = "lowpass";
    userFilter.frequency.setValueAtTime(
      20 * Math.pow(1000, clamp01(settings?.cutoff ?? def?.defaultCutoff ?? 1)),
      time,
    );
    userFilter.Q.setValueAtTime(0.5, time);
    sourceGain.gain.setValueAtTime(
      Math.max(0.0001, clamp01(velocity) * pieceVolume),
      time,
    );
    piecePan.pan.setValueAtTime(
      clampPan(settings?.pan ?? def?.defaultPan ?? 0),
      time,
    );
    source.connect(userFilter);
    userFilter.connect(sourceGain);
    sourceGain.connect(piecePan);
    piecePan.connect(destination);
    connectNativePieceSends(
      ctx,
      piecePan,
      sendDestinations,
      settings?.reverbSend ?? def?.defaultReverbSend ?? 0,
      settings?.delaySend ?? def?.defaultDelaySend ?? 0,
      pieceVolumeScale,
      trackTrimGain(track),
    );
    source.start(time, 0, sourceDuration);
    registerNativeDrumSource(chokeState, def?.chokeGroup, source);
    recordExportTrace("native-assigned-pad", {
      piece,
      blobKey: assignedBlobKey,
      durationSec: sourceDuration / playbackRate,
    });
    recordExportTrace("native-source", {
      kind: "AssignedPadAudioBufferSourceNode",
      piece,
    });
    return;
  }

  if (!def) return;

  const recipe = def.synth;
  const pitchSemis = Math.max(-24, Math.min(24, settings?.pitch ?? def.defaultPitch ?? 0));
  const spread = recipe.pitchSpread ?? 0;
  const deterministicJitter = spread * Math.sin(time * 104729 + piece.length * 17);
  const midiPitch =
    (recipe.pitch ?? (recipe.engine === "kick" ? 40 : 56)) +
    pitchSemis +
    deterministicJitter;
  const decayMul = Math.max(0.05, Math.min(1, settings?.decay ?? 1));
  const decay = Math.max(
    0.025,
    Math.min(2.5, (recipe.decay ?? def.defaultDecay ?? DRUM_DECAY[piece] ?? 0.12) * decayMul),
  );
  const pieceVolume = clamp01(settings?.volume ?? def.defaultVolume ?? 0.85);
  const bodyGain =
    typeof recipe.bodyLevelDb === "number"
      ? Math.pow(10, recipe.bodyLevelDb / 20)
      : 1;
  const amp = clamp01(velocity) * pieceVolume * bodyGain;
  const sourceGain = ctx.createGain();
  const recipeFilter = ctx.createBiquadFilter();
  const userFilter = ctx.createBiquadFilter();
  const piecePan = ctx.createStereoPanner();
  sourceGain.gain.setValueAtTime(Math.max(0.0001, amp), time);
  sourceGain.gain.exponentialRampToValueAtTime(0.0001, time + decay);
  const usesNoise =
    recipe.engine === "snare" ||
    recipe.engine === "clap" ||
    recipe.engine === "hat" ||
    recipe.engine === "crash" ||
    (recipe.engine === "fx" && Boolean(recipe.noise));
  recipeFilter.type = usesNoise && recipe.highpass ? "highpass" : "lowpass";
  recipeFilter.frequency.setValueAtTime(
    Math.max(
      20,
      Math.min(20_000, usesNoise && recipe.highpass ? recipe.highpass : recipe.lowpass ?? 18_000),
    ),
    time,
  );
  recipeFilter.Q.setValueAtTime(
    Math.max(0.1, Math.min(18, recipe.Q ?? (recipe.engine === "snare" ? 1.1 : 0.7))),
    time,
  );
  userFilter.type = "lowpass";
  userFilter.frequency.setValueAtTime(
    20 * Math.pow(1000, clamp01(settings?.cutoff ?? def.defaultCutoff ?? 1)),
    time,
  );
  userFilter.Q.setValueAtTime(0.5, time);
  piecePan.pan.setValueAtTime(
    clampPan(settings?.pan ?? def.defaultPan ?? 0),
    time,
  );
  recipeFilter.connect(userFilter);
  userFilter.connect(sourceGain);
  sourceGain.connect(piecePan);
  piecePan.connect(destination);
  connectNativePieceSends(
    ctx,
    piecePan,
    sendDestinations,
    settings?.reverbSend ?? def.defaultReverbSend ?? 0,
    settings?.delaySend ?? def.defaultDelaySend ?? 0,
    pieceVolumeScale,
    trackTrimGain(track),
  );
  recordExportTrace("native-drum-hit", { piece, kitId });

  const addNoise = (duration = decay) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    src.playbackRate.setValueAtTime(Math.pow(2, pitchSemis / 12), time);
    src.connect(recipeFilter);
    src.start(time, noisePhase * (noiseBuffer.length - 1) / noiseBuffer.sampleRate);
    src.stop(time + duration);
    registerNativeDrumSource(chokeState, def.chokeGroup, src);
    recordExportTrace("native-source", { kind: "AudioBufferSourceNode", piece });
  };
  const addOscillator = (duration = decay) => {
    const osc = ctx.createOscillator();
    osc.type = recipe.engine === "kick" ? "sine" : recipe.engine === "fx" ? "sawtooth" : "triangle";
    const frequency = Math.max(24, Math.min(12_000, 440 * Math.pow(2, (midiPitch - 69) / 12)));
    osc.frequency.setValueAtTime(frequency, time);
    if (recipe.engine === "kick") {
      const octaves = Math.max(0, Math.min(10, recipe.octaves ?? 4));
      osc.frequency.setValueAtTime(
        Math.max(30, Math.min(16_000, frequency * Math.pow(2, octaves / 2))),
        time,
      );
      osc.frequency.exponentialRampToValueAtTime(
        frequency,
        time + Math.max(0.015, Math.min(Math.min(0.3, decay), recipe.pitchDecay ?? 0.06)),
      );
    }
    osc.connect(recipeFilter);
    osc.start(time);
    osc.stop(time + duration);
    registerNativeDrumSource(chokeState, def.chokeGroup, osc);
    recordExportTrace("native-source", { kind: "OscillatorNode", piece });
  };

  if (usesNoise) addNoise();
  else addOscillator();
  if (recipe.engine === "snare") addOscillator(Math.min(decay, 0.16));
}

function chokeNativeDrumGroup(
  state: NativeDrumChokeState,
  chokeGroup: string | undefined,
  time: number,
): void {
  if (!chokeGroup) return;
  const active = state.get(chokeGroup);
  if (!active) return;
  for (const source of active) {
    try {
      source.stop(time);
    } catch {
      // A naturally completed source is already silent.
    }
  }
  state.delete(chokeGroup);
}

function registerNativeDrumSource(
  state: NativeDrumChokeState,
  chokeGroup: string | undefined,
  source: AudioScheduledSourceNode,
): void {
  if (!chokeGroup) return;
  const active = state.get(chokeGroup) ?? [];
  active.push(source);
  state.set(chokeGroup, active);
}

function connectNativePieceSends(
  ctx: OfflineAudioContext,
  source: AudioNode,
  destinations: Record<SendBusId, GainNode> | undefined,
  reverbAmount: number,
  delayAmount: number,
  trackVolume: number,
  polarityTrim: number,
): void {
  if (!destinations) return;
  const sendLevels: Array<[SendBusId, number]> = [
    ["roomReverb", reverbAmount],
    ["tapeDelay", delayAmount],
  ];
  for (const [busId, amount] of sendLevels) {
    const level = clamp01(amount) * clamp01(trackVolume) * polarityTrim;
    if (Math.abs(level) <= 0.0001) continue;
    const send = ctx.createGain();
    send.gain.value = level;
    source.connect(send);
    send.connect(destinations[busId]);
  }
}

function scheduleNativeMelodicNote(
  ctx: OfflineAudioContext,
  destination: AudioNode,
  track: Track,
  ev: NoteEvent,
  time: number,
  durationSec: number,
  velocity: number,
  sampleBank?: NativeSampleBank,
): void {
  const dur = Math.max(0.05, durationSec);
  if (sampleBank?.zones.length) {
    const bank = {
      ...sampleBank,
      attackSec: track.sound?.attack === undefined ? sampleBank.attackSec : sampleAttack(track.sound.attack),
      releaseSec: track.sound?.release === undefined ? sampleBank.releaseSec : sampleRelease(track.sound.release),
    };
    scheduleNativeSampledNote(ctx, destination, bank, ev.note, time, dur, velocity);
    return;
  }
  // A missing custom source must never silently become an unrelated factory voice.
  if (track.sampleInstrument) return;
  const legacyId = track.kind === "bass"
    ? (track.preset === "sub" ? "bass.sub" : "bass.finger")
    : track.kind === "guitar" ? "guitar.nylon"
      : track.preset === "grand" ? "keys.grand-piano" : "keys.electric";
  const preset = findPreset(track.presetId) ?? findPreset(legacyId) ?? findPreset("keys.electric")!;
  const recipe = { ...preset.synth, ...track.sound };
  scheduleModeledNote(ctx, destination, recipe, noteToFrequency(ev.note), time, dur, velocity, preset.id);
  recordExportTrace("native-source", { kind: "ModeledVoice", trackKind: track.kind, presetId: preset.id, engine: recipe.engine });
}

function scheduleNativeSampledNote(
  ctx: OfflineAudioContext,
  destination: AudioNode,
  bank: NativeSampleBank,
  note: string,
  time: number,
  durationSec: number,
  velocity: number,
): void {
  const targetFrequency = noteToFrequency(note);
  const eligible = bank.zones.filter(
    (zone) => velocity >= zone.minVelocity && velocity <= zone.maxVelocity,
  );
  const candidates = eligible.length ? eligible : bank.zones;
  const zone = candidates.reduce((nearest, candidate) => {
    const nearestDistance = Math.abs(
      Math.log2(targetFrequency / noteToFrequency(nearest.rootNote)),
    );
    const candidateDistance = Math.abs(
      Math.log2(targetFrequency / noteToFrequency(candidate.rootNote)),
    );
    return candidateDistance < nearestDistance ? candidate : nearest;
  });
  const rootFrequency = noteToFrequency(zone.rootNote);
  const playbackRate = bank.custom
    ? targetFrequency / rootFrequency
    : Math.max(0.125, Math.min(8, targetFrequency / rootFrequency));
  const naturalDuration = zone.buffer.duration / playbackRate;
  let audibleDuration = Math.max(
    0.03,
    Math.min(naturalDuration, durationSec + bank.releaseSec),
  );
  const attack = Math.min(bank.attackSec, audibleDuration * 0.2);
  const release = Math.min(bank.releaseSec, Math.max(0.01, audibleDuration * 0.4));
  const fadeAt = Math.max(time + attack, time + audibleDuration - release);

  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = zone.buffer;
  source.playbackRate.setValueAtTime(playbackRate, time);
  const amplitude = velocity * 10 ** (-8 / 20); // Same -8 dB as the live factory sampler.
  if (bank.custom) {
    const envelope = scheduleSampleEnvelope(gain.gain, time, naturalDuration, bank.attackSec, amplitude);
    audibleDuration = releaseSampleEnvelope(gain.gain, envelope, time + durationSec, bank.releaseSec) - time;
  } else {
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, amplitude), time + attack);
    gain.gain.setValueAtTime(Math.max(0.0001, amplitude), fadeAt);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + audibleDuration);
  }
  source.connect(gain);
  gain.connect(destination);
  source.start(time);
  source.stop(time + audibleDuration);
  recordExportTrace("native-source", {
    kind: "SampledAudioBufferSourceNode",
    presetId: bank.presetId,
    rootNote: zone.rootNote,
    note,
  });
}

function scheduleNativeAudioClip(
  ctx: OfflineAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer | undefined,
  clip: AudioClip,
  bpm: number,
  plan: ExportPlan,
): void {
  if (!buffer) return;
  const fromOrigin = plan.timelineOriginFrame === undefined
    ? ((clip.start - plan.startBeat) * 60) / bpm
    : timeFromTimelineFrame(clip.start * 60 / bpm, plan.timelineOriginFrame, plan.sampleRate);
  const rangeEnd = plan.timelineOriginFrame === undefined
    ? ((plan.endBeat - plan.startBeat) * 60) / bpm
    : timeFromTimelineFrame(plan.endBeat * 60 / bpm, plan.timelineOriginFrame, plan.sampleRate);
  // decodeAudioClips already oriented reversed sources. The clip window and
  // any range lead-in advance from that same playback-order start as live.
  const offset = Math.max(0, clip.offsetSec ?? 0);
  const duration = Math.max(0, clip.durationSec);
  const when = Math.max(0, fromOrigin);
  let sourceOffset = offset;
  let sourceDuration = duration;
  if (fromOrigin < 0) {
    const skipSec = -fromOrigin;
    if (skipSec >= duration) return;
    sourceOffset += skipSec;
    sourceDuration -= skipSec;
  }
  const available = Math.min(sourceDuration, buffer.duration - sourceOffset);
  const outputDuration = Math.min(available, rangeEnd - when);
  if (outputDuration <= 0) return;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const env = !plan.drySource && clip.envelope ? clipEnvelope(clip) : undefined;
  let target = destination;
  if (outputDuration < available) {
    // Only the selected clip audio drives the effect tail. Fade the range
    // cutoff over its final few milliseconds to avoid driving a click.
    const edge = ctx.createGain();
    const end = when + outputDuration;
    edge.gain.setValueAtTime(1, Math.max(when, end - 0.003));
    edge.gain.linearRampToValueAtTime(0, end);
    edge.connect(destination);
    target = edge;
  }
  connectClip(src, target, env, when, sourceOffset-offset, outputDuration);
  src.start(when, sourceOffset, outputDuration);
  recordExportTrace("native-audio-clip", { clipId: clip.id, reversed: !!clip.reversed });
  recordExportTrace("native-source", { kind: "AudioBufferSourceNode", clipId: clip.id });
}

function timeFromTimelineFrame(projectSeconds: number, originFrame: number, sampleRate: number): number {
  return (projectSeconds * sampleRate - originFrame) / sampleRate;
}

function noteToFrequency(note: string): number {
  return 440 * Math.pow(2, (noteToMidi(note) - 69) / 12);
}

function noteToMidi(note: string): number {
  const match = note.match(/^([A-Ga-g][#b]?)(-?\d+)$/);
  if (!match) return 69;
  const semitones: Record<string, number> = {
    C: 0,
    "C#": 1,
    Db: 1,
    D: 2,
    "D#": 3,
    Eb: 3,
    E: 4,
    F: 5,
    "F#": 6,
    Gb: 6,
    G: 7,
    "G#": 8,
    Ab: 8,
    A: 9,
    "A#": 10,
    Bb: 10,
    B: 11,
  };
  const pitch = match[1][0].toUpperCase() + match[1].slice(1);
  const octave = Number.parseInt(match[2], 10);
  return (octave + 1) * 12 + (semitones[pitch] ?? 0);
}

function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as typeof globalThis & {
    scheduler?: { postTask?: (callback: () => void, options: { priority: "background" }) => Promise<void> };
  }).scheduler;
  if (typeof scheduler?.postTask === "function") {
    return scheduler.postTask(() => undefined, { priority: "background" });
  }
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}
function clamp(x: number, min: number, max: number) {
  return Math.max(min, Math.min(max, x));
}
function clampPan(x: number) {
  return Math.max(-1, Math.min(1, x));
}

// ---------- MP3 encoding ----------

async function encodeMp3(
  buffer: AudioBuffer,
  firstFrame: number,
  onProgress?: (p: number) => void,
  signal?: AbortSignal,
): Promise<{ data: Uint8Array<ArrayBuffer>; sourcePeak: number }> {
  const { default: lamejs } = await import("@breezystack/lamejs");
  signal?.throwIfAborted();
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const kbps = 192;
  const encoder = new lamejs.Mp3Encoder(numChannels, sampleRate, kbps);

  const blockSize = 1152;
  const leftInput = buffer.getChannelData(0).subarray(firstFrame);
  const rightInput = numChannels > 1 ? buffer.getChannelData(1).subarray(firstFrame) : leftInput;
  const left = new Int16Array(blockSize);
  const right = numChannels > 1 ? new Int16Array(blockSize) : left;
  const numFrames = leftInput.length;
  const chunks: Uint8Array[] = [];
  let sourcePeak = 0;

  for (let i = 0; i < numFrames; i += blockSize) {
    const end = Math.min(i + blockSize, numFrames);
    const frameCount = end - i;
    for (let frame = 0; frame < frameCount; frame++) {
      const leftSample = leftInput[i + frame];
      const rightSample = rightInput[i + frame];
      const peak = Math.max(Math.abs(leftSample), Math.abs(rightSample));
      if (peak > sourcePeak) sourcePeak = peak;
      left[frame] = floatSampleTo16(leftSample);
      if (numChannels > 1) right[frame] = floatSampleTo16(rightSample);
    }
    const lChunk = left.subarray(0, frameCount);
    const rChunk = right.subarray(0, frameCount);
    const mp3buf =
      numChannels > 1
        ? encoder.encodeBuffer(lChunk, rChunk)
        : encoder.encodeBuffer(lChunk);
    if (mp3buf.length > 0) chunks.push(mp3buf);
    if (onProgress && i % (blockSize * 64) === 0) {
      onProgress(Math.min(0.99, i / numFrames));
      await yieldToMain();
      signal?.throwIfAborted();
    }
  }
  const flush = encoder.flush();
  if (flush.length > 0) chunks.push(flush);
  onProgress?.(1);

  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return { data: out, sourcePeak };
}

function floatSampleTo16(sample: number): number {
  const bounded = Math.max(-1, Math.min(1, sample));
  return bounded < 0 ? bounded * 0x8000 : bounded * 0x7fff;
}

// ---------- Stems & DAW Pack export ----------

export interface StemProgress {
  trackIndex: number;
  trackCount: number;
  trackName: string;
  phase: RenderPhase | "packaging";
}

export type StemsProgressCallback = (p: StemProgress) => void;

/**
 * Render a single track in isolation and return a WAV Blob.
 * All other tracks are muted for this render pass.
 */
export async function renderStemForTrack(
  project: Project,
  trackId: string,
  options: StemRenderOptions = {},
): Promise<Blob> {
  return (await renderTrackStemResult(project, trackId, options)).blob;
}

export async function renderTrackStemResult(project: Project, trackId: string, options: StemRenderOptions): Promise<ExportResult> {
  const track = project.tracks.find(({ id }) => id === trackId);
  if (!track || track.reference) throw new Error("Choose a production track to render a stem.");
  if (options.stemMode === "dry-source") {
    return renderRoutingTarget(project, "wav", undefined, options, { kind: "dry-source", id: trackId });
  }
  return renderRoutingTarget(project, "wav", undefined, options, { kind:"processed-track", id:trackId });
}

/** Render the bus contribution through its downstream faders without adding other feeds. */
export async function renderStemForBus(
  project: Project,
  busId: string,
  options: RenderOptions = {},
): Promise<Blob> {
  return (await renderRoutingTarget(project, "wav", undefined, options, { kind: "bus", id: busId })).blob;
}

interface RenderedStem {
  name: string;
  wav: Blob;
  truncatedBusHistory?: true;
  warnings?: string[];
}

/** Render aligned dry sources or eligible processed tracks and mixer buses. */
export async function renderStems(
  project: Project,
  options: StemRenderOptions = {},
  onProgress?: StemsProgressCallback,
): Promise<RenderedStem[]> {
  options.signal?.throwIfAborted();
  // Preserve relative stem levels and keep the project title on the mix.
  const stemOptions = { ...options, wav: options.wav && { ...options.wav, normalize: false, metadata: undefined } };
  const dry = options.stemMode === "dry-source";
  const routing = dry ? undefined : soloMixerRouting(normalizeMixerRouting(project.mixerBuses, project.tracks));
  const eligible = routing
    ? tracksForMixdown(project).filter((track) =>
      trackHasRoute(routing, track) && (track.kind !== "vocals" || track.audioClips.length > 0))
    : project.tracks.filter((track) => !track.reference &&
      (track.audioClips.length > 0 || track.noteClips.some((clip) => clip.notes.length > 0)));
  if (dry && eligible.length === 0) throw new Error("Add audio or MIDI clips before exporting dry source stems.");
  const targets = eligible.map(({ id, name }) => ({ id, name, bus: false }));
  if (routing) {
    const busesById = new Map(routing.buses.map((bus) => [bus.id, bus]));
    for (const bus of routing.buses) {
      // Bus stems keep the selected bus's dry parent chain. Under solo that
      // chain may be disconnected even when the mix reaches another aux by send.
      if (!busHasDryExit(bus, busesById, routing.busDryEnabled)) continue;
      const scope = scopeMixerRouting(routing, new Set([bus.id]), false);
      if (eligible.some((track) => trackHasRoute(scope, track))) {
        targets.push({ id: bus.id, name: `${bus.name} (${bus.kind === "group" ? "Group" : "Aux"})`, bus: true });
      }
    }
  }
  const out: RenderedStem[] = [];
  for (const [i, target] of targets.entries()) {
    options.signal?.throwIfAborted();
    onProgress?.({
      trackIndex: i,
      trackCount: targets.length,
      trackName: target.name,
      phase: "rendering",
    });
    const result = target.bus
      ? await renderRoutingTarget(project, "wav", undefined, stemOptions, { kind: "bus", id: target.id, inMix: true })
      : await renderTrackStemResult(project, target.id, stemOptions);
    out.push({ name: target.name, wav: result.blob,
      ...(result.warnings?.includes(TRUNCATED_BUS_HISTORY_WARNING) ? { truncatedBusHistory: true } : {}),
      ...(dry && result.warnings?.length ? { warnings: result.warnings } : {}),
    });
  }
  return out;
}

function stemHistoryWarnings(stems: readonly RenderedStem[]): string[] {
  return stems.filter((stem) => stem.truncatedBusHistory).map((stem) => `${stem.name} — ${TRUNCATED_BUS_HISTORY_WARNING}`);
}

function busHasDryExit(bus: MixerBus, buses: ReadonlyMap<string, MixerBus>, dryEnabled: ReadonlySet<string>): boolean {
  for (let output: MixerBus | undefined = bus; output; output = buses.get(output.outputBusId ?? "")) {
    if (!dryEnabled.has(output.id)) return false;
    if (output.outputBusId === undefined) return true;
  }
  return false;
}

/**
 * Assemble a Stems ZIP with aligned WAV files and any render warnings.
 */
export async function exportStemsZip(
  project: Project,
  options: StemRenderOptions = {},
  onProgress?: StemsProgressCallback,
): Promise<Blob> {
  options.signal?.throwIfAborted();
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  const stems = await renderStems(project, options, onProgress);
  const names = new Set<string>();
  onProgress?.({ trackIndex: stems.length, trackCount: stems.length, trackName: "Packaging stems…", phase: "packaging" });
  for (const s of stems) {
    zip.file(nextPackFilename(s.name, "wav", names), s.wav);
  }
  const warnings = options.stemMode === "dry-source"
    ? stems.flatMap(({ name, warnings }) => (warnings ?? []).map((warning) => `${name} — ${warning}`))
    : stemHistoryWarnings(stems);
  if (warnings.length) zip.file("render-warnings.txt", warnings.join("\n"));
  options.signal?.throwIfAborted();
  const archive = await zip.generateAsync({ type: "blob" });
  options.signal?.throwIfAborted();
  return archive;
}

/**
 * Build the full DAW Pack ZIP containing:
 *   mix.wav, stems/<track>.wav, midi/<track>.mid,
 *   project.snproj.json, README.txt
 */
export async function exportDawPack(
  project: Project,
  projectJson: string,
  midiFiles: Array<{ name: string; bytes: Uint8Array }>,
  options: RenderOptions = {},
  onProgress?: StemsProgressCallback,
): Promise<Blob> {
  options.signal?.throwIfAborted();
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();

  // Full mix
  onProgress?.({ trackIndex: 0, trackCount: 1, trackName: "Full mix", phase: "rendering" });
  const mixResult = await renderProject(project, "wav", undefined, options);
  zip.file("mix.wav", mixResult.blob);

  // Stems
  const stems = await renderStems(project, options, (p) => {
    onProgress?.(p);
  });
  const stemsFolder = zip.folder("stems")!;
  const stemNames = new Set<string>();
  for (const s of stems) {
    stemsFolder.file(nextPackFilename(s.name, "wav", stemNames), s.wav);
  }

  // MIDI files
  const midiFolder = zip.folder("midi")!;
  const midiNames = new Set<string>();
  for (const m of midiFiles) {
    midiFolder.file(nextPackFilename(m.name, "mid", midiNames), m.bytes);
  }

  // Project file
  zip.file("project.snproj.json", projectJson);

  // README
  const trackLines = tracksForMixdown(project)
    .map((t) => `  - ${t.name} (${t.kind})`)
    .join("\n");
  const now = new Date();
  const warnings = [...(mixResult.warnings ?? []), ...stemHistoryWarnings(stems)];
  const renderWarnings = warnings.length
    ? `Render warnings\n---------------\n${warnings.map((warning) => `  - ${warning}`).join("\n")}\n\n`
    : "";
  const readme =
    `Shotgun Ninjas Virtual Studio — DAW Pack\n` +
    `=========================================\n\n` +
    `Project : ${project.name}\n` +
    `BPM     : ${project.bpm}\n` +
    `Bars    : ${project.bars}\n` +
    `Exported: ${now.toISOString()}\n\n` +
    renderWarnings +
    `Tracks\n------\n${trackLines}\n\n` +
    `Contents\n--------\n` +
    `  mix.wav            — Full stereo mixdown\n` +
    `  stems/<name>.wav   — Individual track and labeled mixer-bus renders\n` +
    `  midi/<name>.mid    — MIDI data for melodic tracks\n` +
    `  project.snproj.json — Re-importable project file\n\n` +
    `Open mix.wav or any stems/*.wav in Ableton, Logic, FL Studio, Reaper, etc.\n` +
    `Bus stems contain routed source material. Use them as alternatives to the corresponding track stems.\n` +
    `Import midi/*.mid into any DAW or notation app (MuseScore, Sibelius, Finale).\n` +
    `Import project.snproj.json back into Shotgun Ninjas Virtual Studio.\n\n` +
    `Made with Shotgun Ninjas Virtual Studio — https://shotgunninjas.studio/studio\n`;
  zip.file("README.txt", readme);

  onProgress?.({ trackIndex: 0, trackCount: 1, trackName: "Packaging…", phase: "packaging" });
  options.signal?.throwIfAborted();
  const archive = await zip.generateAsync({ type: "blob" });
  options.signal?.throwIfAborted();
  return archive;
}

function nextPackFilename(name: string, extension: string, used: Set<string>): string {
  const base = safeFilename(name);
  let filename = `${base}.${extension}`;
  let duplicate = 2;
  while (used.has(filename.toLowerCase())) filename = `${base}_${duplicate++}.${extension}`;
  used.add(filename.toLowerCase());
  return filename;
}

/**
 * Scan an AudioBuffer for samples above 0 dBFS. Returns the peak in dBFS
 * and a clipping flag, used to surface the master clipping warning in the
 * Export modal.
 */
export function detectClipping(buffer: AudioBuffer, firstFrame = 0): { clipped: boolean; peakDb: number } {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = firstFrame; i < data.length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }
  return clippingFromPeak(peak);
}

function clippingFromPeak(peak: number): { clipped: boolean; peakDb: number } {
  const peakDb = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
  return { clipped: peak >= 0.999, peakDb };
}
