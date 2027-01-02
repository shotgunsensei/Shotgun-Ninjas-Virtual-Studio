// These are optional upstream downloads. No URL, hash or JavaScript can come
// from a song, preset, or sample. Revalidate local copies on every import.
export const moduleCache = "sn-optional-instrument-modules-v1";
const fluid = "https://cdn.jsdelivr.net/npm/js-synthesizer@1.13.0/";
const sfizz = "https://sfztools.github.io/sfizz-webaudio/";
const resources = {
  fluid: [
    fluid + "externals/libfluidsynth-2.4.6.js",
    571798,
    "42ece3b53ef3289a3b30e0e1ebb4951e9da9987ae6ca975c57a0aabc91237f66",
  ],
  wrapper: [
    fluid + "dist/js-synthesizer.min.js",
    33056,
    "ea3932ef941246960064817bced92ab80a17d9c9e8404cc59fee6cacd1acb6d7",
  ],
  glue: [
    sfizz + "sfizz.js",
    60483,
    "625c61b04e1d82c3aeb13d25542e2893dc5a22a69ef131db3fbc2987ba1d5c37",
  ],
  wasm: [
    sfizz + "sfizz.wasm",
    1420940,
    "71ed854cd876be83514b1767cd435313e146e15e166620f38a39cde8c039dd43",
  ],
} as const;

async function verified(response: Response, expected: number, digest: string) {
  const reader = response.body?.getReader();
  if (!response.ok || !reader)
    throw Error("Cannot download the optional engine. Check your connection.");
  const bytes = new Uint8Array(expected);
  let offset = 0;
  try {
    while (offset <= expected) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength + offset > expected)
        throw Error("Unexpected engine size. Native import remains available.");
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (
    offset !== expected ||
    Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("") !== digest
  ) {
    throw Error(
      "Engine integrity verification failed. Native import remains available.",
    );
  }
  return bytes;
}

async function read(name: keyof typeof resources, online: boolean) {
  const [url, size, digest] = resources[name];
  let cache: Cache | undefined;
  try {
    cache = await caches.open(moduleCache);
  } catch {
    /* storage is optional */
  }
  const key = new URL("/__instrument_modules__/" + digest, location.origin)
    .href;
  const saved = await cache?.match(key).catch(() => undefined);
  if (saved) {
    try {
      return await verified(saved, size, digest);
    } catch {
      await cache?.delete(key).catch(() => false);
    }
  }
  if (!online)
    throw Error(
      "The direct instrument module is missing. Restore the engine online.",
    );
  const response = await fetch(url, {
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
  }).catch(() => {
    throw Error(
      "The engine download is unavailable. Reconnect or uncheck the render option to use native import.",
    );
  });
  const bytes = await verified(response, size, digest);
  await cache?.put(key, new Response(bytes)).catch(() => {});
  return bytes;
}

export async function checkDirectModule(
  engine: "fluidsynth" | "sfizz",
  install = false,
) {
  const pair =
    engine === "fluidsynth"
      ? (["fluid", "wrapper"] as const)
      : (["glue", "wasm"] as const);
  for (const file of pair) {
    if (install) await read(file, true);
    await read(file, false);
  }
}

async function load<T>(parts: BlobPart[]): Promise<T> {
  const url = URL.createObjectURL(new Blob(parts, { type: "text/javascript" }));
  try {
    return (await import(/* @vite-ignore */ url)).default as T;
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface FluidSynth {
  init(
    rate: number,
    settings: {
      polyphony: number;
      reverbActive: boolean;
      chorusActive: boolean;
    },
  ): void;
  loadSFont(bytes: ArrayBuffer): Promise<number>;
  midiProgramSelect(
    channel: number,
    id: number,
    bank: number,
    program: number,
  ): void;
  isPlaying(): boolean;
  midiNoteOn(channel: number, key: number, velocity: number): void;
  midiNoteOff(channel: number, key: number): void;
  midiAllSoundsOff(channel: number): void;
  render(channels: Float32Array[]): void;
  close(): void;
}

export async function fluidModule() {
  return (await fluidFactory(true))();
}

export async function fluidFactory(online: boolean) {
  const [library, wrapper] = await Promise.all([
    read("fluid", online),
    read("wrapper", online),
  ]);
  // Place the unmodified UMD wrapper in a module-local namespace.
  const js = await load<{
    Synthesizer: {
      new (): FluidSynth;
      initializeWithFluidSynthModule(module: unknown): void;
    };
    waitForReady(): Promise<void>;
    heapBytes(): number;
  }>([
    library,
    "\nconst namespace = {}; (function(){\n",
    wrapper,
    "\n}).call(namespace); namespace.JSSynth.Synthesizer.initializeWithFluidSynthModule(Module); namespace.JSSynth.heapBytes=()=>Module.HEAPU8?.byteLength??0; export default namespace.JSSynth;",
  ]);
  await js.waitForReady();
  return Object.assign(() => new js.Synthesizer(), {
    heapBytes: () => js.heapBytes(),
  });
}

interface Sfizz {
  _engine_create(rate: number): void;
  _engine_render(): void;
  _engine_cc(cc: number, value: number): void;
  _engine_num_regions(): number;
  _engine_num_voices(): number;
  _engine_note_on(key: number, velocity: number): void;
  _engine_note_off(key: number, velocity: number): void;
  _engine_output(channel: number): number;
  _malloc(bytes: number): number;
  _free(pointer: number): void;
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  ccall(
    name: string,
    result: string | null,
    types?: string[],
    args?: unknown[],
  ): unknown;
}

export async function sfizzModule() {
  return (await sfizzFactory(true))();
}

export async function sfizzFactory(online: boolean) {
  const [glue, wasmBinary] = await Promise.all([
    read("glue", online),
    read("wasm", online),
  ]);
  // A blob module cannot resolve relative URLs. Supplying locateFile keeps
  // Emscripten on the in-memory binary supplied above.
  const create = await load<
    (args: {
      wasmBinary: Uint8Array;
      locateFile: (name: string) => string;
    }) => Promise<Sfizz>
  >([glue]);
  return () => create({ wasmBinary, locateFile: (name) => name });
}
