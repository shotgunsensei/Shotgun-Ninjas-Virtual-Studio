import { fluidFactory, sfizzFactory } from "../lib/audio/instrumentModules";
import { parseSoundFont } from "../lib/audio/soundFont";
import {
  inspectInstrumentWave,
  instrumentPcmBytes,
} from "../lib/audio/instrumentWave";
import {
  normalizeInstrumentDefinition,
  type MultisampleDefinition,
} from "../lib/audio/multisampleDefinition";
import type { DirectEvent } from "../lib/audio/multisamplePlayback";

type Attack = Extract<DirectEvent, { type: "on" }>;
type Engine = {
  start(e: Attack): void;
  stop(key: number): void;
  render(channels: Float32Array[]): void;
  bytes(): number;
  playing(): boolean;
};
const block = 128;
const maxBytes = 12 * 1024 * 1024;

// Each lane starts at the requested frame. The libraries may compute ahead by
// 64/128 samples internally, but no other note shares that block's phase.
async function engines(
  def: MultisampleDefinition,
  files: Blob[],
  rate: number,
  online: boolean,
) {
  const program = def.direct;
  if (
    !program ||
    files.length !== def.assets.length ||
    files.some((f, i) => !f || f.size !== def.assets[i].bytes) ||
    files.reduce((n, f) => n + f.size, 0) > maxBytes
  )
    throw Error(
      "Direct synthesis needs a complete source bank up to 12 MiB. Use rendered import for larger banks.",
    );
  const list: Engine[] = [];
  if (program.engine === "fluidsynth") {
    const bytes = await files[0].arrayBuffer();
    const bank = parseSoundFont(bytes);
    if (
      !bank.presets.some(
        (p) => p.bank === program.bank && p.program === program.program,
      )
    )
      throw Error("SoundFont program unavailable.");
    const create = await fluidFactory(online);
    for (let i = 0; i < def.polyphony; i++) {
      const synth = create();
      synth.init(rate, {
        polyphony: 16,
        reverbActive: false,
        chorusActive: false,
      });
      const font = await synth.loadSFont(bytes);
      if (font < 0) throw Error("FluidSynth could not load the selected bank.");
      synth.midiProgramSelect(0, font, program.bank, program.program);
      // The first active block applies an extra 64-sample gain ramp. Prime
      // that mixer state privately so the first strike matches a retrigger.
      const silent = [new Float32Array(block), new Float32Array(block)];
      for (let j = 0; j < 128; j++) {
        const key = (60 + j) % 128;
        synth.midiNoteOn(0, key, 100);
        if (!synth.isPlaying()) continue;
        synth.render(silent);
        synth.midiNoteOff(0, key);
        synth.midiAllSoundsOff(0);
        synth.render(silent);
        synth.render(silent);
        break;
      }
      list.push({
        playing() {
          return synth.isPlaying();
        },
        start(e) {
          synth.midiNoteOn(0, e.key, e.velocity);
        },
        stop(key) {
          synth.midiNoteOff(0, key);
          synth.midiAllSoundsOff(0);
        },
        render(channels) {
          synth.render(channels);
        },
        bytes() {
          return create.heapBytes();
        },
      });
    }
  } else {
    const sources: {
      info: Awaited<ReturnType<typeof inspectInstrumentWave>>;
      data: Uint8Array;
    }[] = [];
    let pcm = 0;
    for (const [i, file] of files.entries()) {
      const info = await inspectInstrumentWave(file, def.assets[i].path);
      pcm += instrumentPcmBytes(info, info.sampleRate);
      if (pcm > 24 * 1024 * 1024)
        throw Error(
          "Use rendered import for SFZ banks over 24 MiB of source PCM.",
        );
      sources.push({ info, data: new Uint8Array(await file.arrayBuffer()) });
    }
    // Studio owns articulation/rotation and selects one region on a private CC.
    // Only normalized numbers and worker-assigned filenames reach the SFZ parser.
    const text = def.zones
      .map((z, i) => {
        const index = def.assets.findIndex((a) => a.id === z.sampleId);
        const { sampleRate, frames } = sources[index].info;
        const start = Math.round((z.loop?.start ?? 0) * sampleRate);
        const end = Math.round((z.loop?.end ?? 0) * sampleRate) - 1;
        if (z.loop && (end >= frames || start >= end))
          throw Error("Invalid direct loop");
        const loop = z.loop
          ? "loop_mode=loop_continuous loop_start=" + start + " loop_end=" + end
          : "loop_mode=no_loop";
        return (
          "<region> sample=" +
          index +
          ".wav locc20=" +
          i +
          " hicc20=" +
          i +
          " pitch_keycenter=" +
          z.rootNote +
          " lovel=1 hivel=127 tune=" +
          (z.tuneCents ?? 0) +
          " volume=" +
          (z.gainDb ?? 0) +
          // Apply one ordered ADSR on the Studio clock, including attack.
          " ampeg_attack=0 ampeg_release=0 ampeg_decay=0 ampeg_sustain=100 " +
          loop +
          " " +
          program.effects[i]
        );
      })
      .join("\n");
    const mapping = new TextEncoder().encode(text);
    const create = await sfizzFactory(online);
    for (let i = 0; i < def.polyphony; i++) {
      const s = await create();
      s._engine_create(rate);
      function add(path: string, data: Uint8Array) {
        const p = s._malloc(data.length);
        if (!p) throw Error("sfizz source memory exhausted");
        try {
          s.HEAPU8.set(data, p);
          s.ccall(
            "engine_add_file",
            null,
            ["string", "number", "number"],
            [path, p, data.length],
          );
        } finally {
          s._free(p);
        }
      }
      for (const [j, source] of sources.entries())
        add("/" + j + ".wav", source.data);
      add("/bank.sfz", mapping);
      if (
        !s.ccall("engine_load", "boolean", ["string"], ["/bank.sfz"]) ||
        s.ccall("engine_missing_files", "string") ||
        s._engine_num_regions() !== def.zones.length
      )
        throw Error("sfizz failed to resolve the selected regions.");
      const left = s._engine_output(0) / 4,
        right = s._engine_output(1) / 4;
      list.push({
        playing() {
          return s._engine_num_voices() > 0;
        },
        start(e) {
          s._engine_cc(20, e.zone / 127);
          s._engine_note_on(e.key, e.velocity / 127);
        },
        stop(key) {
          s._engine_note_off(key, 0);
          s._engine_cc(120, 0);
        },
        render(channels) {
          s._engine_render();
          const heap = s.HEAPF32;
          for (let j = 0; j < block; j++) {
            channels[0][j] = heap[left + j];
            channels[1][j] = heap[right + j];
          }
        },
        bytes() {
          return s.HEAPU8.byteLength;
        },
      });
    }
  }
  return list;
}

class Lane {
  readonly channels = [new Float32Array(block), new Float32Array(block)];
  note?: Attack;
  finished = false;
  at = 0;
  index = 0;
  phase = 0;
  lastL = 0;
  lastR = 0;
  nextL = 0;
  nextR = 0;
  attackFrames = 1;
  decayFrames = 1;
  sustain = 1;
  releaseAt = Infinity;
  end = Infinity;
  level = 0;
  // Short de-click when the oldest note must yield its lane.
  carryL = 0;
  carryR = 0;
  lastOutL = 0;
  lastOutR = 0;
  carry = 0;
  constructor(
    readonly engine: Engine,
    readonly rate: number,
  ) {
    engine.render(this.channels);
  }
  clear() {
    if (this.note) {
      this.engine.stop(this.note.key);
      this.engine.render(this.channels);
      this.engine.render(this.channels);
    }
    this.note = undefined;
    this.carry = 0;
    this.lastOutL = this.lastOutR = 0;
  }
  start(e: Attack, frame: number) {
    const l = this.lastOutL,
      r = this.lastOutR;
    this.clear();
    this.carryL = l;
    this.carryR = r;
    this.carry = 64;
    this.finished = false;
    this.note = e;
    this.at = frame;
    this.phase = 0;
    this.index = block;
    this.attackFrames = Math.max(0.002, e.attack) * this.rate;
    this.decayFrames = Math.max(1, (e.decay ?? 0) * this.rate);
    this.sustain = e.sustain ?? 1;
    this.releaseAt = this.end = Infinity;
    this.engine.start(e);
    this.advance();
    this.advance();
  }
  advance() {
    if (this.index >= block) {
      if (this.finished) {
        if (this.index > block) {
          this.clear();
          return;
        }
        this.index++;
        this.lastL = this.nextL;
        this.lastR = this.nextR;
        this.nextL = this.nextR = 0;
        return;
      }
      this.engine.render(this.channels);
      this.index = 0;
      this.finished = !this.engine.playing();
    }
    this.lastL = this.nextL;
    this.lastR = this.nextR;
    this.nextL = this.channels[0][this.index];
    this.nextR = this.channels[1][this.index++];
  }
  gain(frame: number) {
    if (frame >= this.releaseAt)
      return (
        (this.level * Math.max(0, this.end - frame)) /
        (this.end - this.releaseAt)
      );
    const elapsed = frame - this.at;
    if (elapsed <= this.attackFrames) return elapsed / this.attackFrames;
    const decay = Math.min(1, (elapsed - this.attackFrames) / this.decayFrames);
    return 1 + (this.sustain - 1) * decay;
  }
  release(frame: number, seconds: number) {
    const end = frame + Math.max(1, Math.round(this.rate * seconds));
    if (end >= this.end) return;
    this.level = this.gain(frame);
    this.releaseAt = frame;
    this.end = end;
  }
  mix(pcm: Float32Array, j: number, frame: number, step: number) {
    if (frame >= this.end) {
      this.clear();
      return;
    }
    const gain = this.gain(frame) * 0.39810717;
    const fade = this.carry / 64;
    if (this.carry) this.carry--;
    this.lastOutL =
      gain * (this.lastL + (this.nextL - this.lastL) * this.phase) +
      this.carryL * fade;
    this.lastOutR =
      gain * (this.lastR + (this.nextR - this.lastR) * this.phase) +
      this.carryR * fade;
    pcm[j] += this.lastOutL;
    pcm[j + 1] += this.lastOutR;
    this.phase += step;
    while (this.phase >= 1 && this.note) {
      this.advance();
      this.phase--;
    }
  }
}

export class DirectDsp {
  private readonly lanes: Lane[];
  private bend = 0;
  private mod = 0;
  private phase = 0;
  private constructor(
    readonly def: MultisampleDefinition,
    readonly rate: number,
    list: Engine[],
  ) {
    this.lanes = list.map((engine) => new Lane(engine, rate));
  }
  static async open(
    raw: MultisampleDefinition,
    files: Blob[],
    rate: number,
    online: boolean,
  ) {
    const def = normalizeInstrumentDefinition(raw);
    if (!Number.isInteger(rate) || rate < 8000 || rate > 192000)
      throw Error("Unsupported direct sample rate");
    return new DirectDsp(def, rate, await engines(def, files, rate, online));
  }
  get heapBytes() {
    let bytes = 0;
    for (let i = 0; i < this.lanes.length; i++)
      if (!i || this.def.direct?.engine === "sfizz")
        bytes += this.lanes[i].engine.bytes();
    return bytes;
  }
  get active() {
    let count = 0;
    for (let i = 0; i < this.lanes.length; i++) if (this.lanes[i].note) count++;
    return count;
  }
  stolen = 0;
  reset() {
    this.bend = this.mod = this.phase = 0;
    for (const lane of this.lanes) lane.clear();
  }
  apply(e: DirectEvent, frame: number) {
    if (e.type === "bend") {
      this.bend = Math.min(1, Math.max(-1, e.value)) * 2;
      return;
    }
    if (e.type === "mod") {
      this.mod = Math.min(1, Math.max(0, e.value)) * 0.35;
      return;
    }
    if (e.type === "on") {
      if (!e.velocity) return;
      const z = this.def.zones[e.zone];
      const limit = Math.min(this.lanes.length, e.limit);
      let target = this.lanes[0];
      for (let i = 0; i < this.lanes.length; i++) {
        const lane = this.lanes[i];
        if (lane.end <= frame && lane.note) lane.clear();
        if (
          lane.note &&
          z.group &&
          this.def.zones[lane.note.zone].offBy === z.group
        )
          lane.release(frame, 0.005);
        if (
          i < limit &&
          target.note &&
          (!lane.note ||
            lane.end < target.end ||
            (lane.end === target.end &&
              (lane.at < target.at ||
                (lane.at === target.at && lane.note.id < target.note.id))))
        )
          target = lane;
      }
      if (target.note) this.stolen++;
      target.start(e, frame);
      return;
    }
    if (e.type !== "off" && e.type !== "cancel") return;
    for (let i = 0; i < this.lanes.length; i++) {
      const lane = this.lanes[i];
      if (!lane.note || lane.note.id !== e.id) continue;
      if (e.type === "cancel") lane.release(frame, 0.005);
      else if (
        !["release", "one-shot"].includes(
          this.def.zones[lane.note.zone].trigger ?? "",
        )
      )
        lane.release(frame, Math.max(0.005, lane.note.release));
    }
  }
  // Bend and modulation advance a continuous fractional source position. The
  // host pedal and release envelope never wait for a library block boundary.
  mix(pcm: Float32Array, offset: number, length: number, frame: number) {
    if (!this.active) return;
    const base = 2 ** (this.bend / 12);
    for (let j = 0; j < length; j++) {
      let step = base;
      if (this.mod) {
        step *= 2 ** ((this.mod * Math.sin(this.phase)) / 12);
        this.phase += (10 * Math.PI) / this.rate;
      }
      for (let i = 0; i < this.lanes.length; i++) {
        const lane = this.lanes[i];
        if (lane.note) lane.mix(pcm, (offset + j) * 2, frame + j, step);
      }
    }
  }
}
