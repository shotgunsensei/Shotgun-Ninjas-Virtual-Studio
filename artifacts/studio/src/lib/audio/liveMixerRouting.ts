import type { MixerBus, Track } from "../../types";
import { trackAudioResource } from "../../utils/performanceDiagnostics";
import { normalizeMixerRouting, soloMixerRouting, type MixerRouting } from "./mixerRouting";
import { createMixerBusProcessing } from "./mixerBusProcessing";

type TrackRouting = NonNullable<ReturnType<MixerRouting["tracks"]["get"]>>;

interface LiveBus extends LiveOutput {
  processing: ReturnType<typeof createMixerBusProcessing>;
  untrack: () => void;
}

interface LiveSend {
  gain: GainNode;
  destination: AudioNode;
  level: number;
  untrack: () => void;
}

interface LiveOutput {
  output: AudioNode;
  destination?: AudioNode;
  sends: Map<string, LiveSend>;
}

interface LiveTrack extends LiveOutput { id: string; }

type OutputRoute = Partial<Pick<TrackRouting, "outputBusId" | "auxSends">> & { dryEnabled: boolean };

function disconnect(source: AudioNode, destination: AudioNode): void {
  try { source.disconnect(destination); } catch { /* already retired by the owning graph */ }
}

function smooth(param: AudioParam, value: number, context: BaseAudioContext): void {
  param.cancelScheduledValues(context.currentTime);
  param.setTargetAtTime(value, context.currentTime, 0.008);
}

/** Own only custom mixer edges. Track meters and built-in wet paths stay track-owned. */
export class LiveMixerRouting {
  private readonly buses = new Map<string, LiveBus>();
  private readonly tracks = new Set<LiveTrack>();
  private baseRouting = normalizeMixerRouting([], []);
  private routing = this.baseRouting;
  private readonly automation = new Set<ReturnType<typeof createMixerBusProcessing>>();

  constructor(private readonly masterInput: () => AudioNode) {}

  get hasAutomation(): boolean { return this.automation.size > 0; }

  scheduleAutomation(beat: number, endBeat: number, time: number, secondsPerBeat: number | ((beats: number) => number), replace = true): void {
    for (const bus of this.automation) bus.schedule(beat, endBeat, time, secondsPerBeat, replace);
  }

  resetAutomation(beat: number, time: number): void {
    for (const bus of this.automation) bus.reset(beat, time);
  }

  configure(buses: readonly MixerBus[], tracks: readonly Track[]): boolean {
    if (buses.length === 0 && this.buses.size === 0) return false;
    this.baseRouting = normalizeMixerRouting(buses, tracks);
    this.routing = soloMixerRouting(this.baseRouting);
    const master = this.masterInput();
    const context = master.context;
    const keep = new Set(this.routing.buses.map(({ id }) => id));
    let automationChanged = false;
    for (const [id, node] of this.buses) {
      if (keep.has(id)) continue;
      if (this.automation.delete(node.processing)) automationChanged = true;
      this.disposeBus(node);
      this.buses.delete(id);
    }
    for (const bus of this.routing.buses) {
      let node = this.buses.get(bus.id);
      if (node) {
        automationChanged = node.processing.setSettings(bus) || automationChanged;
      } else {
        const processing = createMixerBusProcessing(context, bus);
        node = { processing, output: processing.output, sends: new Map(), untrack: trackAudioResource("live-mixer-bus") };
        this.buses.set(bus.id, node);
        automationChanged = processing.automated || automationChanged;
      }
      if (node.processing.automated) this.automation.add(node.processing);
      else this.automation.delete(node.processing);
    }

    // Old and new routes can each be acyclic while their union is not. Break
    // every changed dry and send edge before connecting any new bus edge.
    const plans = this.routing.buses.map((bus) => ({
      source: this.buses.get(bus.id)!,
      route: { outputBusId: bus.outputBusId, auxSends: bus.auxSends, dryEnabled: this.routing.busDryEnabled.has(bus.id) },
    }));
    for (const { source, route } of plans) this.disconnectObsoleteRoutes(source, route, master);
    for (const { source, route } of plans) this.connectRoutes(source, route, master);
    for (const source of this.tracks) this.updateTrack(source, master);
    return automationChanged;
  }

  attach(track: Track, output: AudioNode): () => void {
    const source: LiveTrack = { id: track.id, output, sends: new Map() };
    try {
      const route = this.routing.tracks.get(track.id) ?? (this.buses.size > 0
        ? soloMixerRouting(normalizeMixerRouting(this.baseRouting.buses, [track])).tracks.get(track.id)
        : undefined);
      this.connectRoutes(source, route, this.masterInput());
    } catch (error) {
      this.disposeOutput(source);
      throw error;
    }
    this.tracks.add(source);
    return () => {
      if (this.tracks.delete(source)) this.disposeOutput(source);
    };
  }

  dispose(): void {
    for (const source of this.tracks) this.disposeOutput(source);
    this.tracks.clear();
    for (const node of this.buses.values()) this.disposeBus(node);
    this.buses.clear();
    this.baseRouting = normalizeMixerRouting([], []);
    this.routing = this.baseRouting;
    this.automation.clear();
  }

  private destination(busId: string | undefined, master: AudioNode): AudioNode {
    return (busId && this.buses.get(busId)?.processing.input) || master;
  }

  private updateTrack(source: LiveTrack, master: AudioNode): void {
    // A removed voice can briefly outlive its project snapshot. It must not
    // acquire a new direct Master edge while a custom bus is soloed.
    const route = this.routing.tracks.get(source.id) ?? (this.routing === this.baseRouting ? undefined : { dryEnabled: false });
    this.disconnectObsoleteRoutes(source, route, master);
    this.connectRoutes(source, route, master);
  }

  private disconnectObsoleteRoutes(source: LiveOutput, route: OutputRoute | undefined, master: AudioNode): void {
    const destination = route?.dryEnabled === false ? undefined : this.destination(route?.outputBusId, master);
    if (source.destination && source.destination !== destination) {
      disconnect(source.output, source.destination);
      source.destination = undefined;
    }
    for (const [busId, send] of source.sends) {
      if (route?.auxSends && Object.hasOwn(route.auxSends, busId) && this.buses.get(busId)?.processing.input === send.destination) continue;
      this.disposeSend(source.output, send);
      source.sends.delete(busId);
    }
  }

  private connectRoutes(source: LiveOutput, route: OutputRoute | undefined, master: AudioNode): void {
    if (!source.destination && route?.dryEnabled !== false) {
      const destination = this.destination(route?.outputBusId, master);
      source.output.connect(destination);
      source.destination = destination;
    }
    for (const [busId, level] of Object.entries(route?.auxSends ?? {})) {
      const target = this.buses.get(busId)?.processing.input;
      if (!target) continue;
      const existing = source.sends.get(busId);
      if (existing) {
        if (existing.level !== level) smooth(existing.gain.gain, level, source.output.context);
        existing.level = level;
      } else if (level > 0) {
        const gain = source.output.context.createGain();
        gain.gain.value = level;
        gain.connect(target);
        try {
          source.output.connect(gain);
        } catch (error) {
          gain.disconnect();
          throw error;
        }
        source.sends.set(busId, { gain, destination: target, level, untrack: trackAudioResource("live-mixer-send") });
      }
    }
  }

  private disposeSend(output: AudioNode, send: LiveSend): void {
    disconnect(output, send.gain);
    send.gain.disconnect();
    send.untrack();
  }

  private disposeOutput(source: LiveOutput): void {
    if (source.destination) disconnect(source.output, source.destination);
    for (const send of source.sends.values()) this.disposeSend(source.output, send);
    source.sends.clear();
  }

  private disposeBus(bus: LiveBus): void {
    this.disposeOutput(bus);
    bus.processing.dispose();
    bus.untrack();
  }
}
