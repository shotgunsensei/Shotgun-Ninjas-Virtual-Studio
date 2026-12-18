"""Validate versioned Forge Room delivery and the subset used by the client."""
from pathlib import Path
from hashlib import sha256
from itertools import product
import json

studio = Path(__file__).resolve().parents[2] / "artifacts/studio"
root = studio / "public/forge"
m = json.loads((root / "manifest.json").read_bytes())
rows = json.loads((studio / "src/lib/creative/forge.json").read_bytes())


def check(condition, message):
    if not condition:
        raise ValueError(message)


check(m["version"] == 1 and m["sha256"] == "89261006296a9a4d93dfda2c1c5a3925215e24329f408c2c8bc1bcf6ea123c8f", "Wrong source")
check(m["optionalMix"] == json.loads((studio / "src/lib/creative/recordedMixes.json").read_bytes())["forge"], "Instrument mix mismatch")
check(m["license"] == "https://creativecommons.org/licenses/by/4.0/", "Check recording license")
for name in ["LICENSE.txt", "README.txt"]:
    check(sha256((root / name).read_bytes()).hexdigest() == m["notices"][name], name)
check(len(rows) == len(m["assets"]) == len(list(root.glob("*.flac"))) == 60, "Unexpected inventory")
for field in ["sha256", "source", "sourceSha256"]:
    check(len({r[field] for r in m["assets"]}) == 60, "Duplicate " + field)
pieces = [36, 38, 42, 46, 41, 45, 48, 49, 51, 52]
check({(r["key"], r["layer"], r["take"]) for r in rows} ==
      set(product(pieces, [1, 2, 3], [1, 2])), "Incomplete mapping")
for a, r in zip(m["assets"], rows, strict=True):
    check(all(a[k] == r[k] for k in r), "Mapping differs from manifest")
    check(a["license"] == "CC-BY-4.0" and a["credit"] == "Lars Muldjord / FreePats", a["source"])
    low, high = map(int, a["sourceGroup"])
    check(low <= [32, 76, 117][r["layer"] - 1] <= high, "Incorrect layer")
    b = (root / (a["sha256"] + ".flac")).read_bytes()
    check(len(b) == r["bytes"] and sha256(b).hexdigest() == r["sha256"], a["source"])
    check(b[:4] == b"fLaC" and b[4] & 127 == 0, "Missing FLAC STREAMINFO")
    stream = int.from_bytes(b[18:26], "big")
    check(stream >> 44 == 48000 and ((stream >> 41) & 7) == 1 and ((stream >> 36) & 31) == 15 and
          (stream & ((1 << 36) - 1)) == r["frames"], "Unexpected FLAC format")
frames = sum(r["frames"] for r in rows)
check(frames * 16 <= 96 * 1024**2 and frames * 8 + len(rows) * 1024 < 48 * 1024**2, "96 kHz limit")
print(len(rows), "FLAC files,", sum(r["bytes"] for r in rows), "bytes,", frames * 8, "PCM bytes at 48 kHz")
