import { openDB } from "idb";

// Historical verification metadata only. Cache Storage owns encoded factory
// media. The project database and its media stores are never opened here.
export interface PackReceipt {
  version: 1;
  cache: string;
  profile: string;
  verifiedAt: number;
  files: string[];
  encodedBytes: number;
  decodedBytes: number;
  sampleRate: number;
}

export async function packReceipt(
  cache: string,
  value?: PackReceipt | null,
): Promise<PackReceipt | undefined> {
  try {
    const db = await openDB("sn-factory-receipts", 1, {
      upgrade(database) {
        database.createObjectStore("packs");
      },
    });
    try {
      if (value === undefined) return await db.get("packs", cache);
      if (value === null) await db.delete("packs", cache);
      else await db.put("packs", value, cache);
    } finally {
      db.close();
    }
  } catch {
    // IndexedDB may be unavailable in a private window. A receipt must
    // never qualify a missing file or prevent removal of cached audio.
  }
  return undefined;
}

export function audioFormatHints() {
  const audio = document.createElement("audio");
  return {
    flac: audio.canPlayType("audio/flac"),
    opus: audio.canPlayType('audio/ogg; codecs="opus"'),
    vorbis: audio.canPlayType('audio/ogg; codecs="vorbis"'),
  };
}
