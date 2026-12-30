import * as Tone from "tone";
import { makeRecordedGroup } from "./recordedMix";
import rows from "./shogun.json";
import keys from "./keys.json";
import { keysRegion, lastTrain, neon } from "./recordedKeys";
import { instrumentDecoder, instrumentRate } from "../audio/instrumentWave";
import { resolveNativeAudioContext } from "../audio/toneConnection";
import { audioFormatHints, packReceipt } from "./packReceipt";
import kit from "./forge.json";
import handRows from "./hand.json";
import { handName, handStudy } from "./handStudy";
import windsIndex from "./wind.json";
import { winds, isWind, type Wind } from "./windNames";
import { windStudy } from "./windStudy";
import chamber from "./bow.json";
import { bows, isBow, type Bow } from "./bowNames";
import {
  bowStudy,
  articulatedRegion,
  type ArticulatedSample,
} from "./bowStudy";
import banks from "./fret.json";
import { frets, isFret, type Fret } from "./fretNames";
import { fretRegion, fretStudy, type FretSample } from "./fretStudy";
import { forgeStudy, forgeName } from "./forgeStudy";
import { readVaultBytes } from "./recordingAudio";
import { exclusivePackOperation, orderedPackFiles } from "./packTransfer";
import { encodeWav } from "../export/wav";
import { importSfz } from "../audio/instrumentImport";
import { MAX_INSTRUMENT_PCM_BYTES } from "../audio/multisampleDefinition";
import { getStore, makeId, makeTrack } from "../../store";
import type { NoteClip } from "../../types";

function folder(profile: Profile) {
  if (profile === "neon" || profile === "Reference") return "keys";
  if (isWind(profile)) return "wind";
  if (isBow(profile)) return "bow";
  if (isFret(profile)) return "fret";
  if (profile === "hand") return "hand";
  return profile === "Forge" ? "forge" : "shogun";
}
const cacheFor = (profile: Profile) =>
  "sn-instruments-" +
  folder(profile) +
  (isWind(profile) ||
  isBow(profile) ||
  isFret(profile) ||
  folder(profile) === "keys"
    ? "-" + profile
    : "") +
  "-v1";
const pianoCredit =
  "Salamander Grand Piano v3 · Alexander Holm · CC BY 3.0 · trimmed and remapped";
export type Profile =
  | "Lite"
  | "Studio"
  | "Reference"
  | "neon"
  | "Forge"
  | "hand"
  | Fret
  | Bow
  | Wind;
type Row =
  | ArticulatedSample
  | FretSample
  | (typeof rows)[number]
  | (typeof keys.neon)[number]
  | (typeof kit)[number];
const url = (profile: Profile, r: Row) =>
  import.meta.env.BASE_URL +
  (profile === "Reference" && r.layer === 0 ? "shogun" : folder(profile)) +
  "/" +
  r.sha256 +
  ".flac";
const reference = [...keys.Reference, ...rows.filter((r) => r.layer === 0)];
function data(profile: Profile): Row[] {
  if (profile === "neon") return keys.neon;
  if (profile === "Reference") return reference;
  if (isWind(profile)) return windsIndex[profile];
  if (isBow(profile)) return chamber[profile];
  if (isFret(profile)) return banks[profile];
  if (profile === "hand") return handRows;
  if (profile === "Forge") return kit;
  return profile === "Studio"
    ? rows
    : rows.filter(
        (r) => ((r.key - 21) % 12 === 0 || r.key === 108) && r.layer !== 9,
      );
}
function study(profile: Profile): NoteClip {
  if (profile === "neon") return lastTrain();
  if (isWind(profile)) return windStudy(profile);
  if (isBow(profile)) return bowStudy(profile);
  if (isFret(profile)) return fretStudy(profile);
  if (profile === "hand") return handStudy();
  return profile === "Forge" ? forgeStudy() : glassSteps();
}

export function profileInfo(profile: Profile) {
  const list = data(profile);
  const rate = instrumentRate(48000, Tone.getContext().sampleRate);
  return {
    bytes: list.reduce((s, r) => s + r.bytes, 0),
    count: list.length,
    pcm: list.reduce(
      (s, r) =>
        s +
        Math.ceil((r.frames * rate) / 48000) *
          4 *
          ("channels" in r ? r.channels : 2),
      0,
    ),
  };
}
async function storedFiles(profile: Profile) {
  const cacheName = cacheFor(profile);
  if (!globalThis.caches || !(await caches.has(cacheName))) return [];
  const keys = new Set(
    (await (await caches.open(cacheName)).keys()).map((k) => k.url),
  );
  return data(profile).filter((r) =>
    keys.has(new URL(url(profile, r), location.href).href),
  );
}
export async function installed(profile: Profile) {
  return (await storedFiles(profile)).length;
}
export const removeShogun = exclusivePackOperation(
  async (profile: Profile = "Studio") => {
    await caches.delete(cacheFor(profile));
    await packReceipt(cacheFor(profile), null);
  },
);

async function checked(response: Response, row: Row, signal: AbortSignal) {
  const bytes = await readVaultBytes(response, row.bytes, signal, true);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (
    Array.from(hash, (x) => x.toString(16).padStart(2, "0")).join("") !==
    row.sha256
  )
    throw Error("Instrument checksum mismatch. Retry the download.");
  return bytes;
}

async function read(
  profile: Profile,
  row: Row,
  cache: Cache | undefined,
  signal: AbortSignal,
) {
  const path = url(profile, row);
  const hit = await cache?.match(path);
  if (hit) {
    try {
      return { path, bytes: await checked(hit, row, signal), cached: true };
    } catch {
      signal.throwIfAborted();
      await cache?.delete(path);
    }
  }
  signal.throwIfAborted();
  const request = () =>
    fetch(path, {
      mode: "same-origin",
      redirect: "error",
      credentials: "omit",
      signal,
      cache: "no-store",
    });
  // Retry a transport failure before response headers once within this slot.
  // Never retry an HTTP error or soften the content and hash checks.
  const response = await request().catch(async (error: unknown) => {
    signal.throwIfAborted();
    if (!(error instanceof TypeError) || !navigator.onLine) throw error;
    await new Promise<void>((resolve) => setTimeout(resolve, 150));
    signal.throwIfAborted();
    return request();
  });
  const bytes = await checked(response, row, signal);
  signal.throwIfAborted();
  return { path, bytes, cached: false };
}

// Original four-bar study. Preserve each event and its dynamics as ordinary MIDI.
export function glassSteps(): NoteClip {
  const cells = [
    "D3 A3 E4 F4 A4 E4 F4 C5",
    "Bb2 F3 D4 A4 G4 F4 D4 A3",
    "G2 D3 Bb3 D4 A4 Bb4 D5 E5",
    "A2 E3 C#4 E4 G4 D5 A4 D4",
  ];
  return {
    id: makeId(),
    start: 0,
    length: 16,
    name: "Glass Steps",
    notes: cells.flatMap((bar, b) =>
      bar.split(" ").map((note, i) => ({
        note,
        time: b * 4 + i / 2,
        duration: i === 0 ? 3.65 : i === 1 ? 2.45 : 0.45,
        velocity:
          [0.38, 0.56, 0.76, 0.91][b] +
          [0.04, -0.06, 0.02, -0.03, 0.07, 0, -0.02, 0.03][i],
      })),
    ),
  };
}

export const addRecordedBank = exclusivePackOperation(async function (
  profile: Profile,
  action: "install" | "playable" | "study",
  signal: AbortSignal,
  onProgress: (done: number) => void,
  withMix = false,
) {
  const cacheName = cacheFor(profile);
  const drums = profile === "Forge";
  const fret = isFret(profile) ? profile : undefined;
  const bow = isBow(profile) ? profile : undefined;
  const wind = isWind(profile) ? profile : undefined;
  const bankInfo =
    profile === "neon"
      ? neon
      : profile === "hand"
        ? { name: handName, credit: "VCSL · Versilian Studios", voices: 16 }
        : wind
          ? winds[wind]
          : bow
            ? bows[bow]
            : fret
              ? frets[fret]
              : undefined;
  const credit = bankInfo
    ? bankInfo.credit + " · CC0 1.0 · trimmed"
    : drums
      ? "MuldjordKit 2020 · Lars Muldjord / FreePats · CC BY 4.0 · trimmed and remapped"
      : pianoCredit;
  const store = getStore();
  const { projectLoadRevision, project } = store.state;
  const install = action === "install";
  function current() {
    signal.throwIfAborted();
    if (
      !install &&
      (store.state.projectLoadRevision !== projectLoadRevision ||
        store.state.project.id !== project.id ||
        store.state.isPlaying ||
        store.state.isRecording ||
        store.state.countingIn)
    )
      throw Error(
        "Stop playback and choose the intended project before adding an instrument.",
      );
  }
  current();
  const { pcm, bytes } = profileInfo(profile);
  if (
    !install &&
    (pcm > MAX_INSTRUMENT_PCM_BYTES || Tone.getContext().sampleRate > 96000)
  )
    throw Error(
      "This audio rate exceeds the instrument memory budget. Use a device rate up to 96 kHz.",
    );
  if (install) {
    const present = await storedFiles(profile);
    const missing = bytes - present.reduce((sum, r) => sum + r.bytes, 0);
    const estimate = await navigator.storage
      ?.estimate?.()
      .catch(() => undefined);
    if (
      estimate?.quota &&
      estimate.usage !== undefined &&
      missing > 0 &&
      estimate.quota - estimate.usage < missing
    )
      throw Error(
        "Insufficient browser space. Remove an offline pack or free storage first.",
      );
  }
  const cache = install
    ? await caches.open(cacheName)
    : globalThis.caches && (await caches.has(cacheName))
      ? await caches.open(cacheName)
      : undefined;
  const list = data(profile);
  const decoder = instrumentDecoder(resolveNativeAudioContext(), 48000);
  const hints = audioFormatHints();
  async function decode(bytes: Uint8Array<ArrayBuffer>, row: Row) {
    const buffer = await decoder.decodeAudioData(bytes.buffer).catch(() => {
      throw Error(
        hints.flac
          ? "This browser could not decode the FLAC recording."
          : "FLAC decoding is unavailable in this browser. Try another browser.",
      );
    });
    if (
      buffer.numberOfChannels !== ("channels" in row ? row.channels : 2) ||
      Math.abs(buffer.duration - row.frames / 48000) > 0.001
    )
      throw Error("Unexpected decoded sample format.");
    current();
    return buffer;
  }
  const roots = [...new Set(list.map((r) => r.key))].sort((a, b) => a - b);
  const files: File[] = [];
  const lines = [
    "<global> loop_mode=no_loop" +
      (wind === "clarinet"
        ? " sw_lokey=12 sw_hikey=13 sw_default=12"
        : bow || wind
          ? " sw_lokey=12 sw_hikey=14 sw_default=12"
          : fret === "finger"
            ? " sw_lokey=60 sw_hikey=61 sw_default=60"
            : ""),
  ];
  let done = 0;
  const progress = (n: number) => {
    current();
    onProgress(n);
  };
  const transfers = orderedPackFiles(list, signal, current, (row, pending) =>
    read(profile, row, cache, pending),
  );
  // A single consumer keeps cache commits, decoding and SFZ generation ordered.
  for await (const {
    row,
    payload: { path, bytes, cached },
  } of transfers) {
    current();
    // canPlayType cannot qualify Web Audio. Decode one verified take before
    // spending storage on the rest of a new installation.
    if (install && done === 0) await decode(bytes.slice(), row);
    if (cache && !cached) {
      await cache.put(
        path,
        new Response(bytes, { headers: { "Content-Type": "audio/flac" } }),
      );
      current();
      try {
        const stored = await cache.match(path);
        if (!stored)
          throw Error(
            "Browser storage did not retain the recording. Free space and retry.",
          );
        await checked(stored, row, signal);
      } catch (error) {
        if (!signal.aborted) await cache.delete(path);
        throw error;
      }
      current();
    }
    if (!install) {
      const buffer = await decode(bytes, row);
      const { blob } = await encodeWav(
        buffer,
        0,
        {
          metadata: {
            title: credit,
            creator: bankInfo
              ? "https://creativecommons.org/publicdomain/zero/1.0/"
              : drums
                ? "Lars Muldjord / FreePats · https://creativecommons.org/licenses/by/4.0/"
                : "Alexander Holm · https://creativecommons.org/licenses/by/3.0/",
          },
        },
        undefined,
        signal,
      );
      const name = row.sha256 + ".wav";
      files.push(new File([blob], name, { type: "audio/wav" }));
      if ("art" in row) {
        lines.push(articulatedRegion(row, name, buffer.sampleRate));
        progress(++done);
        continue;
      }
      if ("variation" in row && fret) {
        lines.push(fretRegion(fret, row, name, roots));
        progress(++done);
        continue;
      }
      if ("take" in row) {
        const layer = [
          "lovel=1 hivel=55",
          "lovel=56 hivel=96",
          "lovel=97 hivel=127",
        ][row.layer - 1];
        // A muted strike closes its own drum. The opposite hand can ring on.
        const group =
          profile === "hand"
            ? ({ 60: 1, 66: 1, 61: 2, 67: 2 } as Record<number, number>)[
                row.key
              ]
            : row.key === 42 || row.key === 46
              ? 1
              : undefined;
        const choke = group ? "group=" + group + " off_by=" + group : "";
        lines.push(
          `<region> sample=${name} lokey=${row.key} hikey=${row.key} pitch_keycenter=${row.key} ${layer} volume=${row.trimDb} loop_mode=one_shot ampeg_attack=0.002 ampeg_decay=0 ampeg_sustain=100 seq_length=2 seq_position=${row.take} ${choke}`,
        );
        progress(++done);
        continue;
      }
      const i = roots.indexOf(row.key);
      const lo = i === 0 ? 21 : Math.floor((roots[i - 1] + row.key) / 2) + 1;
      const hi =
        i === roots.length - 1
          ? profile === "neon"
            ? 96
            : 108
          : Math.floor((roots[i + 1] + row.key) / 2);
      const region =
        row.layer === 0
          ? "trigger=release volume=-37"
          : profile === "Reference" || profile === "neon"
            ? keysRegion(profile, row.layer)
            : row.layer === 4
              ? "lovel=1 hivel=" + (profile === "Lite" ? 79 : 55) + " volume=7"
              : row.layer === 9
                ? "lovel=56 hivel=96 volume=3"
                : "lovel=" +
                  (profile === "Lite" ? 80 : 97) +
                  " hivel=127 volume=-2";
      lines.push(
        `<region> sample=${name} lokey=${lo} hikey=${hi} pitch_keycenter=${row.key} ${region} ampeg_release=0.35`,
      );
    }
    progress(++done);
  }
  if (install) {
    if ((await installed(profile)) !== list.length)
      throw Error("Offline pack incomplete. Resume to recover missing files.");
    current();
    await packReceipt(cacheName, {
      version: 1,
      cache: cacheName,
      profile,
      verifiedAt: Date.now(),
      files: list.map((r) => r.sha256),
      encodedBytes: bytes,
      decodedBytes: pcm,
      sampleRate: decoder.sampleRate,
    });
    return;
  }
  const name = bankInfo
    ? bankInfo.name
    : drums
      ? forgeName
      : "Shogun Grand · " + profile;
  const { instrument, samples } = await importSfz(
    new File([lines.join("\n")], name + ".sfz"),
    files,
    signal,
  );
  current();
  const track = makeTrack("piano", name, "grand");
  const bank = samples.map((s, i) => ({
    ...s,
    name:
      credit +
      " · " +
      list[i].key +
      " v" +
      list[i].layer +
      ("variation" in list[i]
        ? " " + list[i].kind + " #" + list[i].variation
        : "take" in list[i]
          ? " #" + list[i].take
          : ""),
    blobKey: project.id + ":sample:" + s.id,
  }));
  const def = instrument.definition!;
  const assets = def.assets.map((a, i) => ({ ...a, blobKey: bank[i].blobKey }));
  track.sampleInstrument = {
    ...instrument,
    blobKey: assets[0].blobKey,
    definition: {
      ...def,
      assets,
      polyphony: bankInfo ? bankInfo.voices : profile === "Lite" ? 16 : 32,
    },
  };
  track.fx.reverb = 0;
  if (action === "study") track.noteClips = [study(profile)];
  const p = store.state.project;
  const groups = p.mixerBuses ?? [];
  const group = withMix
    ? makeRecordedGroup(
        profile === "hand" || profile === "neon"
          ? profile
          : (wind ?? bow ?? fret ?? drums),
        groups,
        makeId,
      )
    : undefined;
  if (group) track.outputBusId = group.id;
  if (
    !store.commitTrackEdit(
      [...p.tracks, track],
      "Add " + name,
      track.id,
      group ? { mixerBuses: [...groups, group] } : undefined,
      {
        samples: [...(p.samples ?? []), ...bank],
        bars: Math.max(p.bars, action === "study" ? 4 : 1),
      },
    )
  )
    throw Error("Could not add instrument.");
});
