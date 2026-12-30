import type { MixerBus, Track } from "../../types";
import { trackAudioResource } from "../../utils/performanceDiagnostics";
import { normalizeMixerRouting, soloMixerRouting, type MixerRouting } from "./mixerRouting";
import { createMixerBusProcessing } from "./mixerBusProcessing";
import { planMixerDelayCompensation } from "./mixerDelayCompensation";
import { MIXER_EDIT_FADE_SECONDS, createMixerFade, mixerEditStart, mixerFadeValue, scheduleMixerCleanup, setMixerFade, type MixerFade } from "./mixerTransitions";
import { createStereoSignalMeter } from "./meterTypes";

interface LiveOutput { output: AudioNode; edges: Set<LiveEdge>; }
interface LiveBus extends LiveOutput {
  processing: ReturnType<typeof createMixerBusProcessing>;
  meter?: ReturnType<typeof createStereoSignalMeter>;
  untrack: () => void;
}
interface LiveTrack extends LiveOutput { id: string; preFader?: AudioNode; }

interface EdgeSpec {
  sendId?: string;
  sourceTap?: AudioNode;
  target: AudioNode;
  targetBus?: LiveBus;
  latency: number;
  level: number;
  automated?: boolean;
}

interface LiveEdge extends EdgeSpec {
  gate: GainNode;
  sendLevel?: GainNode;
  delay?: DelayNode;
  fade: MixerFade;
  connectAtFullLevel: boolean;
  desired: boolean;
  connected: boolean;
  untrack: () => void;
}

type TrackRouting = NonNullable<ReturnType<MixerRouting["tracks"]["get"]>>;
type OutputRoute = Partial<Pick<TrackRouting, "outputBusId" | "auxSends" | "preFaderAuxSends">> & { dryEnabled: boolean };

function disconnect(source: AudioNode, destination: AudioNode): void {
  try { source.disconnect(destination); } catch { /* already retired by the owning graph */ }
}

function edgeInput(edge: LiveEdge): AudioNode {
  return edge.delay ?? edge.sendLevel ?? edge.gate;
}

/** Own custom mixer edges. Track meters and the four fixed wet paths stay track-owned. */
export class LiveMixerRouting {
  private readonly buses = new Map<string, LiveBus>();
  private readonly retiringBuses = new Set<LiveBus>();
  private readonly meterReaders = new Map<string, number>();
  private readonly tracks = new Set<LiveTrack>();
  private readonly keyed = new Map<string, Set<LiveBus>>();
  private bind(source: LiveTrack, active: boolean) {
    this.keyed.get(source.id)?.forEach(bus=>bus.processing.bindKey(source.id,source.output,active));
  }
  compressionDb(busId: string, insertId: string) {
    return this.buses.get(busId)?.processing.compressionDb(insertId);
  }
  filterResponse(busId: string, insertId: string, hz: Float32Array<ArrayBuffer>, db: Float32Array<ArrayBuffer>, phase: Float32Array<ArrayBuffer>) {
    return this.buses.get(busId)?.processing.filterResponse(insertId, hz, db, phase);
  }
  keyReduction(busId:string, insertId:string) {
    return this.buses.get(busId)?.processing.keyReduction(insertId);
  }
  private baseRouting = normalizeMixerRouting([], []);
  private routing = this.baseRouting;
  private readonly automation = new Set<ReturnType<typeof createMixerBusProcessing>>();
  private cleanupTime?: number;
  private cancelCleanup?: () => void;
  private lastConfigurationTime?: number;
  private pendingConfiguration?: { buses: readonly MixerBus[]; tracks: readonly Track[]; master: AudioNode };

  constructor(
    private readonly masterInput: () => AudioNode,
    private readonly setMasterLatency?: (seconds: number) => void,
    private readonly onDeferredAutomationChange?: () => void,
  ) {}

  get hasAutomation(): boolean { return this.automation.size > 0; }

  observeBusLevels(id: string) {
    this.meterReaders.set(id, (this.meterReaders.get(id) ?? 0) + 1);
    let active = true;
    return {
      read: () => {
        const bus = active ? this.buses.get(id) : undefined;
        if (!bus || bus.output.context.state !== "running") return undefined;
        return (bus.meter ??= createStereoSignalMeter(() => bus.output)).getLevels();
      },
      dispose: () => {
        if (!active) return;
        active = false;
        const count = this.meterReaders.get(id) ?? 1;
        if (count > 1) {
          this.meterReaders.set(id, count - 1);
        } else {
          this.meterReaders.delete(id);
          const bus = this.buses.get(id);
          bus?.meter?.dispose();
          if (bus) bus.meter = undefined;
        }
      },
    };
  }

  scheduleAutomation(beat: number, endBeat: number, time: number, secondsPerBeat: number | ((beats: number) => number)): void {
    for (const bus of this.automation) bus.schedule(beat, endBeat, time, secondsPerBeat);
  }

  resetAutomation(beat: number, time: number): void {
    for (const bus of this.automation) bus.reset(beat, time);
  }

  configure(buses: readonly MixerBus[], tracks: readonly Track[]): boolean {
    if (!this.pendingConfiguration && buses.length === 0 && this.buses.size === 0 && this.retiringBuses.size === 0) return false;
    const master = this.masterInput();
    if (master.context.state === "running" &&
        (this.pendingConfiguration || this.lastConfigurationTime === master.context.currentTime)) {
      // A burst of undo/reorder operations can publish multiple views before
      // the next render quantum. Preserve only the final deferred graph.
      if (this.pendingConfiguration) Object.assign(this.pendingConfiguration, { buses, tracks, master });
      else {
        const pending = { buses, tracks, master };
        this.pendingConfiguration = pending;
        queueMicrotask(() => {
          if (this.pendingConfiguration !== pending) return;
          this.pendingConfiguration = undefined;
          if (this.configureNow(pending.buses, pending.tracks, pending.master)) this.onDeferredAutomationChange?.();
        });
      }
      return false;
    }
    this.pendingConfiguration = undefined;
    return this.configureNow(buses, tracks, master);
  }

  private configureNow(buses: readonly MixerBus[], tracks: readonly Track[], master: AudioNode): boolean {
    const previous = this.routing.buses;
    this.baseRouting = normalizeMixerRouting(buses, tracks);
    this.routing = soloMixerRouting(this.baseRouting);
    const context = master.context;
    this.lastConfigurationTime = context.currentTime;
    // Publish the route gates together. A same-task edit can otherwise
    // disconnect a gain the browser has already rendered for one block.
    const fadeAt = mixerEditStart(context);
    const plan = planMixerDelayCompensation(this.routing, context.sampleRate);
    this.setMasterLatency?.(plan.masterLatencySamples ? plan.masterLatencySamples / context.sampleRate : 0);
    const nextBuses = new Map(this.routing.buses.map(bus => [bus.id, bus]));
    const replaced = context.state === "running" ? this.reversalReplacements(previous, nextBuses) : new Set<LiveBus>();
    let automationChanged = false;
    for (const [id, node] of this.buses) {
      const next = nextBuses.get(id);
      if (next && !replaced.has(node)) continue;
      if (this.automation.delete(node.processing)) automationChanged = true;
      this.buses.delete(id);
      node.meter?.dispose();
      node.meter = undefined;
      this.retiringBuses.add(node);
      if (!next) this.setRoutes(node, [], false, fadeAt);
    }

    this.keyed.clear();
    const created = new Set<LiveBus>();
    for (const bus of this.routing.buses) {
      const node = this.buses.get(bus.id);
      if (node) {
        automationChanged = node.processing.setSettings(bus) || automationChanged;
      } else {
        const processing = createMixerBusProcessing(context, bus, true);
        const next = { processing, output: processing.output, edges: new Set<LiveEdge>(), untrack: trackAudioResource("live-mixer-bus") };
        this.buses.set(bus.id, next);
        created.add(next);
        automationChanged = processing.automated || automationChanged;
      }
    }
    for (const bus of this.routing.buses) {
      const node = this.buses.get(bus.id)!;
      for (const insert of bus.inserts ?? []) {
        if (insert.kind !== "sidechain" || !insert.enabled || !insert.keyTrackId) continue;
        const targets=this.keyed.get(insert.keyTrackId) ?? new Set<LiveBus>();
        targets.add(node);
        this.keyed.set(insert.keyTrackId,targets);
      }
      const route = { outputBusId: bus.outputBusId, auxSends: bus.auxSends, dryEnabled: this.routing.busDryEnabled.has(bus.id) };
      const sendAutomation = new Set(bus.automationLanes?.flatMap((lane) => lane.param === "send" ? [lane.targetId] : []));
      this.setRoutes(node, this.edgeSpecs(route, master, (id) => plan.busDelay(bus.id, id), sendAutomation), created.has(node), fadeAt);
      const sendTargets = new Map<string, AudioParam>();
      for (const edge of node.edges) {
        if (edge.desired && edge.sendId !== undefined && edge.sendLevel) sendTargets.set(edge.sendId, edge.sendLevel.gain);
      }
      automationChanged = node.processing.setTiming(plan.busInputLatency(bus.id), plan.busOutputLatency(bus.id)) || automationChanged;
      automationChanged = node.processing.setSendTargets(sendTargets) || automationChanged;
      if (node.processing.automated) this.automation.add(node.processing);
      else this.automation.delete(node.processing);
    }
    for (const source of this.tracks) {
      this.bind(source,true);
      // A voice can briefly outlive its snapshot. Suppress a new direct path when a custom bus is soloed.
      const route = this.routing.tracks.get(source.id) ?? (this.routing === this.baseRouting ? undefined : { dryEnabled: false });
      this.setRoutes(source, this.edgeSpecs(route, master, plan.trackDelay, undefined, source.preFader), false, fadeAt);
    }
    // The incoming edges already crossfade. Keep the old output at unity
    // through that fade so a shared dry signal isn't attenuated twice.
    for (const node of replaced) this.setRoutes(node, [], false, fadeAt + MIXER_EDIT_FADE_SECONDS);
    this.reconcile(context, fadeAt);
    return automationChanged;
  }

  attach(track: Track, output: AudioNode, preFader?: AudioNode): () => void {
    const source: LiveTrack = { id: track.id, output, preFader, edges: new Set() };
    const master = this.masterInput();
    const route = this.routing.tracks.get(track.id) ?? (this.buses.size > 0
      ? soloMixerRouting(normalizeMixerRouting(this.baseRouting.buses, [track])).tracks.get(track.id)
      : undefined);
    const plan = planMixerDelayCompensation(this.routing, master.context.sampleRate);
    try {
      this.setRoutes(source, this.edgeSpecs(route, master, plan.trackDelay, undefined, preFader), true);
      for (const edge of source.edges) this.connectEdge(source, edge);
    } catch (error) {
      this.disposeOutput(source);
      throw error;
    }
    this.tracks.add(source);
    this.bind(source,true);
    return () => {
      this.bind(source,false);
      if (this.tracks.delete(source)) this.disposeOutput(source);
    };
  }

  dispose(): void {
    this.pendingConfiguration = undefined;
    this.lastConfigurationTime = undefined;
    this.cancelCleanup?.();
    this.cancelCleanup = undefined;
    this.cleanupTime = undefined;
    for (const source of this.tracks) this.disposeOutput(source);
    this.tracks.clear();
    this.keyed.clear();
    for (const node of this.buses.values()) this.disposeBus(node);
    for (const node of this.retiringBuses) this.disposeBus(node);
    this.buses.clear();
    this.retiringBuses.clear();
    this.baseRouting = normalizeMixerRouting([], []);
    this.routing = this.baseRouting;
    this.automation.clear();
    this.setMasterLatency?.(0);
  }

  private edgeSpecs(
    route: OutputRoute | undefined, master: AudioNode, delay: (id?: string) => number, automated?: ReadonlySet<string>,
    preFader?: AudioNode,
  ): EdgeSpec[] {
    const specs: EdgeSpec[] = [];
    if (route?.dryEnabled !== false) {
      const id = route?.outputBusId;
      const targetBus = id === undefined ? undefined : this.buses.get(id);
      specs.push({ target: targetBus?.processing.input ?? master, targetBus, latency: delay(id), level: 1 });
    }
    for (const [id, level] of Object.entries(route?.auxSends ?? {})) {
      const targetBus = this.buses.get(id);
      if (targetBus) specs.push({ target: targetBus.processing.input, targetBus, sendId: id, latency: delay(id), level,
        automated: automated?.has(id), sourceTap: route?.preFaderAuxSends?.includes(id) ? preFader : undefined });
    }
    return specs;
  }

  private setRoutes(source: LiveOutput, specs: readonly EdgeSpec[], initial: boolean, fadeAt = source.output.context.currentTime): void {
    const context = source.output.context;
    const now = context.currentTime;
    const hot = context.state === "running";
    const byRole = new Map<string | undefined, LiveEdge[]>();
    for (const edge of source.edges) {
      edge.desired = false;
      const sameRole = byRole.get(edge.sendId) ?? [];
      sameRole.push(edge);
      byRole.set(edge.sendId, sameRole);
    }
    for (const spec of specs) {
      const previous = byRole.get(spec.sendId);
      const existing = previous?.find((edge) => edge.target === spec.target && edge.latency === spec.latency &&
        edge.sourceTap === spec.sourceTap);
      if (existing) {
        existing.desired = true;
        if (existing.connected && existing.fade.to !== 1) {
          const aligned = hot && this.alignDelayChange(source, existing, previous, fadeAt);
          if (!aligned) setMixerFade(existing.gate.gain, existing.fade, 1, Math.max(now, fadeAt), hot ? undefined : 0);
        }
        if (existing.sendLevel && !spec.automated && !existing.automated && existing.level !== spec.level) {
          const gain = existing.sendLevel.gain;
          if (typeof gain.cancelAndHoldAtTime === "function") gain.cancelAndHoldAtTime(now);
          else gain.cancelScheduledValues(now);
          gain.setTargetAtTime(spec.level, now, 0.008);
        }
        existing.level = spec.level;
        existing.automated = spec.automated;
        continue;
      }

      const gate = context.createGain();
      const connectAtFullLevel = initial || !hot;
      gate.gain.value = connectAtFullLevel ? 1 : 0;
      const sendLevel = spec.sendId !== undefined ? context.createGain() : undefined;
      if (sendLevel) {
        sendLevel.gain.value = spec.level;
        sendLevel.connect(gate);
      }
      const delay = spec.latency > 0 ? context.createDelay(spec.latency + 1 / context.sampleRate) : undefined;
      if (delay) {
        delay.delayTime.value = spec.latency;
        delay.connect(sendLevel ?? gate);
      }
      const edge = { ...spec, gate, sendLevel, delay, connectAtFullLevel, fade: createMixerFade(gate.gain.value),
        desired: true, connected: false, untrack: trackAudioResource(sendLevel ? "live-mixer-send" : "live-mixer-output") };
      source.edges.add(edge);
      if (!connectAtFullLevel) this.alignDelayChange(source, edge, previous, fadeAt);
    }
    for (const edge of source.edges) {
      if (edge.desired) continue;
      if (!hot || !edge.connected || mixerFadeValue(edge.fade, now) === 0) this.disposeEdge(source, edge);
      else if (edge.fade.to !== 0) setMixerFade(edge.gate.gain, edge.fade, 0, Math.max(now, fadeAt));
    }
  }

  // A compensation delay can outlast the normal edit lead. Only an already
  // connected route with identical endpoints can start filling here. Topology
  // changes still wait for reconcile and its feedback guard.
  private alignDelayChange(source: LiveOutput, next: LiveEdge, previous: LiveEdge[] | undefined, fadeAt: number): boolean {
    const matches = previous?.filter(edge => edge.connected && edge.target === next.target && edge.sourceTap === next.sourceTap);
    if (!matches?.some(edge => edge.latency !== next.latency)) return false;
    const reuse = next.connected;
    if (!reuse) {
      if (this.closesCycle(source, next.targetBus)) return false;
      // The audio thread can pick up a new connection one render block
      // after the clock reading, even when returning to a direct path.
      const context = source.output.context;
      const frames = (context as BaseAudioContext & { renderQuantumSize?: number }).renderQuantumSize ?? 128;
      this.connectEdge(source, next, fadeAt, frames / context.sampleRate);
    }
    const now = source.output.context.currentTime;
    const start = reuse ? Math.max(fadeAt, now) : next.fade.start;
    for (const edge of matches) {
      // An undo can arrive mid-fade. Hold the entire audible mix at its
      // current weights until the replacement can contribute a sample.
      const level = mixerFadeValue(edge.fade, now);
      setMixerFade(edge.gate.gain, edge.fade, level, now, 0);
      setMixerFade(edge.gate.gain, edge.fade, edge === next ? 1 : 0, start);
    }
    return true;
  }

  private connectEdge(source: LiveOutput, edge: LiveEdge, fadeAt = source.output.context.currentTime, fillMargin = 0): void {
    const context = source.output.context;
    const tap = edge.sourceTap ?? source.output;
    tap.connect(edgeInput(edge));
    try {
      edge.gate.connect(edge.target);
    } catch (error) {
      disconnect(tap, edgeInput(edge));
      throw error;
    }
    edge.connected = true;
    if (!edge.connectAtFullLevel) {
      const start = Math.max(fadeAt, context.currentTime + edge.latency + fillMargin);
      setMixerFade(edge.gate.gain, edge.fade, 1, start, context.state === "running" ? undefined : 0);
    }
  }

  private reconcile(context: BaseAudioContext, fadeAt = context.currentTime): void {
    const sources = [...this.buses.values(), ...this.retiringBuses, ...this.tracks];
    const incoming = new Set<LiveBus>();
    let nextCleanup = Infinity;
    for (const source of sources) {
      for (const edge of source.edges) {
        if (!edge.desired) {
          if (context.state !== "running" || edge.fade.end <= context.currentTime) {
            this.disposeEdge(source, edge);
            continue;
          }
          nextCleanup = Math.min(nextCleanup, edge.fade.end);
        }
        if (edge.targetBus) incoming.add(edge.targetBus);
      }
    }
    for (const bus of this.retiringBuses) {
      if (incoming.has(bus) || bus.edges.size > 0) continue;
      this.disposeBus(bus);
      this.retiringBuses.delete(bus);
    }
    for (const source of sources) {
      for (const edge of source.edges) {
        // Gain zero still forms a feedback cycle. Wait for a conflicting old edge to disconnect at silence.
        if (edge.desired && !edge.connected && !this.closesCycle(source, edge.targetBus)) this.connectEdge(source, edge, fadeAt);
      }
    }
    if (this.cleanupTime === nextCleanup) return;
    this.cancelCleanup?.();
    this.cancelCleanup = undefined;
    this.cleanupTime = undefined;
    if (Number.isFinite(nextCleanup)) {
      this.cleanupTime = nextCleanup;
      this.cancelCleanup = scheduleMixerCleanup(context, nextCleanup, () => {
        this.cancelCleanup = undefined;
        this.cleanupTime = undefined;
        this.reconcile(context);
      });
    }
  }

  private reversalReplacements(previous: readonly MixerBus[], next: ReadonlyMap<string, MixerBus>): Set<LiveBus> {
    // Plan before removing anything. A protected source may need a fresh
    // destination that comes earlier in bus order. Never replace a processor
    // with insert history or automation on either side of the edit.
    const replaced = new Set<LiveBus>();
    const hasState = (bus: MixerBus) => !!(bus.inserts?.length || bus.automationLanes?.length);
    let retained: Set<string> | undefined;
    const canReplace = (bus: MixerBus) => {
      retained ??= new Set(previous.filter(hasState).map(item => item.id));
      return !retained.has(bus.id) && !hasState(bus);
    };
    for (const bus of next.values()) {
      const source = this.buses.get(bus.id);
      if (!source || replaced.has(source) || (bus.outputBusId === undefined && !bus.auxSends)) continue;
      const connected = new Set<LiveBus>();
      for (const edge of source.edges) if (edge.connected && edge.targetBus) connected.add(edge.targetBus);
      const destinations = Object.keys(bus.auxSends ?? {});
      if (bus.outputBusId !== undefined && this.routing.busDryEnabled.has(bus.id)) destinations.push(bus.outputBusId);
      for (const id of destinations) {
        const target = this.buses.get(id);
        if (!target || connected.has(target) || replaced.has(target) || !this.closesCycle(source, target)) continue;
        if (canReplace(bus)) {
          replaced.add(source);
          break;
        }
        const destination = next.get(id);
        if (destination && canReplace(destination)) replaced.add(target);
      }
    }
    return replaced;
  }

  private closesCycle(source: LiveOutput, target: LiveBus | undefined): boolean {
    if (!target || !("processing" in source)) return false;
    const reachable = new Set([target]);
    for (const bus of reachable) {
      if (bus === source) return true;
      for (const edge of bus.edges) if (edge.connected && edge.targetBus) reachable.add(edge.targetBus);
    }
    return false;
  }

  private disposeEdge(source: LiveOutput, edge: LiveEdge): void {
    if (edge.connected) disconnect(edge.sourceTap ?? source.output, edgeInput(edge));
    edge.delay?.disconnect();
    edge.sendLevel?.disconnect();
    edge.gate.disconnect();
    edge.untrack();
    source.edges.delete(edge);
  }

  private disposeOutput(source: LiveOutput): void {
    for (const edge of source.edges) this.disposeEdge(source, edge);
  }

  private disposeBus(bus: LiveBus): void {
    bus.meter?.dispose();
    this.disposeOutput(bus);
    bus.processing.dispose();
    bus.untrack();
  }
}
