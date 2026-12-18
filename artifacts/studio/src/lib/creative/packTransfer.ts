let busy = false;

/** A single owner covers quota checks, cache writes, decoding and the final
 * project edit. Do not enqueue a stale request behind another install. */
export function exclusivePackOperation<Args extends unknown[]>(
  run: (...args: Args) => Promise<void>,
) {
  return async (...args: Args) => {
    const occupied = "Another instrument transfer is active. Finish or cancel it first.";
    if (busy) throw Error(occupied);
    busy = true;
    try {
      const locks = globalThis.navigator?.locks;
      if (!locks) return await run(...args);
      await locks.request("sn-recorded-bank", { ifAvailable: true }, (lock) => {
        if (!lock) throw Error(occupied);
        return run(...args);
      });
    } finally {
      busy = false;
    }
  };
}

function transferLimits() {
  const constrained = globalThis.navigator?.maxTouchPoints > 0 ||
    globalThis.matchMedia?.("(pointer: coarse), (max-width: 1024px)").matches ||
    (globalThis.navigator as (Navigator & { connection?: { saveData?: boolean } }) | undefined)?.connection?.saveData;
  const slots = constrained ? 2 : 4;
  return { slots, bytes: slots * 256 * 1024 };
}

/** Read ahead by a bounded number of verified, encoded files. The consumer
 * owns cache writes, decoding and progress in manifest order. A stalled first
 * file cannot allow a growing queue of completed later responses. */
export async function* orderedPackFiles<Row extends { bytes: number }, Payload>(
  rows: readonly Row[],
  signal: AbortSignal,
  current: () => void,
  read: (row: Row, signal: AbortSignal) => Promise<Payload>,
) {
  signal.throwIfAborted();
  const controller = new AbortController();
  const stop = () => controller.abort(signal.reason);
  signal.addEventListener("abort", stop, { once: true });
  const limit = transferLimits();
  const pending: Array<Promise<{ row: Row; payload: Payload } | undefined>> = [];
  let next = 0, reserved = 0;
  try {
    while (next < rows.length || pending.length) {
      current();
      controller.signal.throwIfAborted();
      while (next < rows.length && pending.length < limit.slots) {
        const row = rows[next];
        if (!Number.isSafeInteger(row.bytes) || row.bytes < 1 || row.bytes > limit.bytes)
          throw Error("Instrument take exceeds the encoded transfer budget.");
        if (reserved + row.bytes > limit.bytes) break;
        reserved += row.bytes;
        next++;
        // Observe every rejection immediately, including failures out of order.
        // Abort the other readers and retain the first error for the caller.
        pending.push(read(row, controller.signal).then(
          payload => ({ row, payload }),
          error => { controller.abort(error); return undefined; },
        ));
      }
      const ready = await pending[0];
      controller.signal.throwIfAborted();
      current();
      if (!ready) throw Error("Instrument transfer interrupted.");
      yield ready;
      pending.shift();
      reserved -= ready.row.bytes;
    }
    current();
  } finally {
    signal.removeEventListener("abort", stop);
    controller.abort();
    // A retry must not race a previous cache lookup, digest or stream reader.
    await Promise.allSettled(pending);
  }
}
