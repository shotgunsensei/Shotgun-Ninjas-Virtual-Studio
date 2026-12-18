"""Check shipped WAVs and rights receipts, and measure 4/4 rhythm loop grids."""
from pathlib import Path
import json
import runpy
import sys
import wave
from array import array

root = Path(__file__).resolve().parents[1]
studio = root / "artifacts/studio"
vault = studio / "public/vault"
staging = runpy.run_path(str(root / "scripts/build-recording-catalog.py"))
sha, require = staging["sha"], staging["require"]
catalog = (vault / "catalog-v1.json").read_bytes()
require(len(catalog) <= 512 * 1024 and sha(catalog) in
        (studio / "src/lib/creative/recordingManifest.ts").read_text(), "Catalog mismatch")
items = json.loads(catalog)["recordings"]
credits = json.loads((vault / "credits/provenance.json").read_bytes())
sources = {item["id"]: item for item in credits["recordings"]}
require(len(items) == len(sources) == len(credits["recordings"]), "Provenance count")
for info in credits["notices"].values():
    require(sha((vault / "credits" / info["file"]).read_bytes()) == info["sha256"], "Notice mismatch")


def rhythm(path, item):
    with wave.open(str(path), "rb") as r:
        rate, frames, channels = r.getframerate(), r.getnframes(), r.getnchannels()
        require(r.getsampwidth() == 3 and r.getcomptype() == "NONE", "Expected PCM24")
        pcm = r.readframes(frames)
        padded = bytearray(len(pcm) // 3 * 4)
        for index in range(3):
            padded[index + 1::4] = pcm[index::3]
        samples = array("i", padded)
    if sys.byteorder != "little":
        samples.byteswap()
    beats = round(frames * item["bpm"] / (60 * rate))
    require(beats % 4 == 0 and abs(frames - beats * rate * 60 / item["bpm"]) < 1,
            "Loop differs from its grid by a frame or more")
    # Estimate fresh attacks by a 5 ms RMS rise. These are visual cues only.
    hop = round(rate * .005)
    onsets, previous = [], 0
    for i in range(0, frames, hop):
        block = samples[i * channels:(i + hop) * channels]
        energy = sum(x * x for x in block) / len(block)
        if energy > max((500 * 65536) ** 2, previous * 5) and (not onsets or i - onsets[-1] >= rate * .04):
            onsets.append(i)
        previous = energy
    return {**{k: item[k] for k in ("id", "sha256", "name", "bpm", "instrument", "license", "creator")},
            "sampleRate": rate, "durationFrames": frames, "timeSignature": [4, 4], "bars": beats // 4,
            "startFrame": 0, "endExclusive": frames, "downbeatFrame": 0, "encoderDelay": 0,
            "genre": None, "key": None, "mode": None, "estimatedTransientFrames": onsets}


unique, loops, total = set(), [], 0
for item in items:
    path = vault / "audio" / (item["sha256"] + ".wav")
    wav = path.read_bytes()
    total += len(wav)
    require(len(wav) == item["bytes"] <= 24 * 1024 ** 2 and sha(wav) == item["sha256"], str(path))
    source = sources[item["id"]]
    require(all(item[k] == source[k] for k in ("creator", "license", "collection", "sha256"))
            and item["license"] == "CC0-1.0" and source["notices"]
            and set(source["notices"]) <= credits["notices"].keys(), item["id"])
    pcm, stats = staging["inspect_wav"](wav)
    require(pcm == source["pcmSha256"] and pcm not in unique, "Duplicate or changed recording")
    require(all(stats[k] == item[k] for k in stats), "WAV metadata changed")
    unique.add(pcm)
    if item["kind"] == "loop":
        loops.append(rhythm(path, item))

require(len(unique) == len(list((vault / "audio").glob("*.wav"))) and len(loops) == 5, "Inventory changed")
manifest = {"version": 1, "catalogSha256": sha(catalog), "loops": loops}
target = studio / "src/lib/creative/loopGrid.json"
if sys.argv[1:] == ["--write"]:
    target.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
else:
    require(json.loads(target.read_bytes()) == manifest, "Regenerate reviewed loop grid with --write")
print(len(unique), "recordings,", total, "bytes,", len(credits["notices"]), "notices,", len(loops), "loops")
