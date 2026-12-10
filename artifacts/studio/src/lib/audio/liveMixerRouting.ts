import type { MixerBus, Track } from "../../types";
import { trackAudioResource } from "../../utils/performanceDiagnostics";
import { normalizeMixerRouting, type MixerRouting } from "./mixerRouting";

type TrackRouting = NonNullable<ReturnType<MixerRouting["tracks"]["get"]>>;

interface LiveBus {
  input: GainNode;
  pan: StereoPannerNode;
  destination?: AudioNode;
  level: number;
  panValue: number;
  untrack: () => void;
}

interface LiveSend {
  gain: GainNode;
  destination: AudioNode;
  level: number;
  untrack: () => void;
}

interface LiveTrack {
  id: string;
  output: AudioNode;
  destination?: AudioNode;
  sends: Map<string, LiveSend>;
}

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
  private routing: MixerRouting = { buses: [], tracks: new Map() };

  constructor(private readonly masterInput: () => AudioNode) {}

  configure(buses: readonly MixerBus[], tracks: readonly Track[]): void {
    if (buses.length === 0 && this.buses.size === 0) return;
    this.routing = normalizeMixerRouting(buses, tracks);
    const master = this.masterInput();
    const context = master.context;
    const keep = new Set(this.routing.buses.map(({ id }) => id));
    const retired: LiveBus[] = [];
    for (const [id, node] of this.buses) {
      if (keep.has(id)) continue;
      if (node.destination) disconnect(node.pan, node.destination);
      this.buses.delete(id);
      retired.push(node);
    }
    for (const bus of this.routing.buses) {
      const level = bus.muted ? 0 : bus.volume;
      const existing = this.buses.get(bus.id);
      if (existing) {
        if (existing.level !== level) smooth(existing.input.gain, level, context);
        if (existing.panValue !== bus.pan) smooth(existing.pan.pan, bus.pan, context);
        existing.level = level;
        existing.panValue = bus.pan;
        continue;
      }
      const input = context.createGain();
      const pan = context.createStereoPanner();
      input.gain.value = level;
      pan.pan.value = bus.pan;
      input.connect(pan);
      this.buses.set(bus.id, { input, pan, level, panValue: bus.pan, untrack: trackAudioResource("live-mixer-bus") });
    }

    // Break changed old edges before connecting any new ones. Either routing
    // graph can be acyclic even when their old and new edges together are not.
    const changed: [LiveBus, AudioNode][] = [];
    for (const bus of this.routing.buses) {
      const node = this.buses.get(bus.id)!;
      const target = this.destination(bus.outputBusId, master);
      if (node.destination === target) continue;
      if (node.destination) disconnect(node.pan, node.destination);
      changed.push([node, target]);
    }
    for (const [node, target] of changed) {
      node.pan.connect(target);
      node.destination = target;
    }
    for (const source of this.tracks) this.updateTrack(source, this.routing.tracks.get(source.id), master);
    for (const node of retired) this.disposeBus(node);
  }

  attach(track: Track, output: AudioNode): () => void {
    const source: LiveTrack = { id: track.id, output, sends: new Map() };
    const route = this.routing.tracks.get(track.id) ??
      (this.buses.size > 0 && (track.outputBusId || track.auxSends)
        ? normalizeMixerRouting(this.routing.buses, [track]).tracks.get(track.id)
        : undefined);
    try {
      this.updateTrack(source, route, this.masterInput());
    } catch (error) {
      this.disposeTrack(source);
      throw error;
    }
    this.tracks.add(source);
    return () => {
      if (this.tracks.delete(source)) this.disposeTrack(source);
    };
  }

  dispose(): void {
    for (const source of this.tracks) this.disposeTrack(source);
    this.tracks.clear();
    for (const node of this.buses.values()) this.disposeBus(node);
    this.buses.clear();
    this.routing = { buses: [], tracks: new Map() };
  }

  private destination(busId: string | undefined, master: AudioNode): AudioNode {
    return (busId && this.buses.get(busId)?.input) || master;
  }

  private updateTrack(track: LiveTrack, route: TrackRouting | undefined, master: AudioNode): void {
    const destination = this.destination(route?.outputBusId, master);
    if (track.destination !== destination) {
      if (track.destination) disconnect(track.output, track.destination);
      track.output.connect(destination);
      track.destination = destination;
    }
    for (const [busId, send] of track.sends) {
      if (route && Object.hasOwn(route.auxSends, busId) && this.buses.get(busId)?.input === send.destination) continue;
      this.disposeSend(track.output, send);
      track.sends.delete(busId);
    }
    for (const [busId, level] of Object.entries(route?.auxSends ?? {})) {
      const target = this.buses.get(busId)?.input;
      if (!target) continue;
      const existing = track.sends.get(busId);
      if (existing) {
        if (existing.level !== level) smooth(existing.gain.gain, level, track.output.context);
        existing.level = level;
      } else if (level > 0) {
        const gain = track.output.context.createGain();
        gain.gain.value = level;
        gain.connect(target);
        try {
          track.output.connect(gain);
        } catch (error) {
          gain.disconnect();
          throw error;
        }
        track.sends.set(busId, { gain, destination: target, level, untrack: trackAudioResource("live-mixer-send") });
      }
    }
  }

  private disposeSend(output: AudioNode, send: LiveSend): void {
    disconnect(output, send.gain);
    send.gain.disconnect();
    send.untrack();
  }

  private disposeTrack(track: LiveTrack): void {
    if (track.destination) disconnect(track.output, track.destination);
    for (const send of track.sends.values()) this.disposeSend(track.output, send);
    track.sends.clear();
  }

  private disposeBus(bus: LiveBus): void {
    bus.input.disconnect();
    bus.pan.disconnect();
    bus.untrack();
  }
}
