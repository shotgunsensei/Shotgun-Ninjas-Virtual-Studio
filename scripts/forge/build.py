"""Stage the FreePats 2020-10-18 MuldjordKit stereo edition from the external .7z.
Requires bsdtar, Python, soundfile, numpy and scipy. No source archive is committed.
"""
import hashlib
import json
import math
import re
import subprocess
import sys
import tempfile
from pathlib import Path
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

repo = Path(__file__).resolve().parents[2]
studio = repo / "artifacts/studio"
dest = studio / "public/forge"
archive = Path(sys.argv[1]).resolve()
expected = "89261006296a9a4d93dfda2c1c5a3925215e24329f408c2c8bc1bcf6ea123c8f"
url = "https://github.com/freepats/muldjordkit/releases/download/2020-10-18/MuldjordKit-SFZ+FLAC-20201018.7z"


def digest(p):
    with p.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


if digest(archive) != expected:
    raise ValueError("Use the reviewed 2020-10-18 FreePats FLAC edition.")
pieces = [
    (36, "KdrumR", "Kick", .85), (38, "Snare1", "Snare", 1.05),
    (42, "HihatClosed", "Closed hat", .58), (46, "HihatOpen", "Open hat", 1.45),
    (41, "Tom4", "Floor tom", 1.55), (45, "Tom2", "Mid tom", 1.25),
    (48, "Tom1", "High tom", 1.10), (49, "CrashR", "Crash", 2.40),
    (51, "RideR", "Ride", 2.15), (52, "China", "China", 2.0),
]
assets, rows = [], []
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(["tar", "-xf", str(archive), "-C", tmp], check=True)
    folder = Path(tmp) / "MuldjordKit SFZ+FLAC-20201018"
    mapping = folder / "MuldjordKit 20201018.sfz"
    dest.mkdir(exist_ok=True)
    notices = {}
    for file in ["README.txt", "LICENSE.txt"]:
        (dest / file).write_bytes((folder / file).read_bytes())
        notices[file] = digest(folder / file)
    mapping_hash = digest(mapping)
    groups = mapping.read_text().split("<group>")[1:]
    for key, piece, label, limit in pieces:
        used = set()
        for layer, velocity in enumerate([32, 76, 117], 1):
            group = next(g for g in groups if "samples/" + piece + "/" in g and
                         (interval := re.search(r"lovel=(\d+) hivel=(\d+)", g)) and
                         int(interval[1]) <= velocity <= int(interval[2]))
            options = [p for p in re.findall(r"sample=(samples/[^\r\n]+\.flac)", group)
                       if p not in used]
            selected = options[:2] if layer < 3 else options[-2:]
            if len(selected) != 2:
                raise ValueError(piece)
            for take, source in enumerate(selected, 1):
                used.add(source)
                data, rate = sf.read(folder / source, dtype="float32", always_2d=True)
                if rate != 44100 or data.shape[1] != 2 or not np.isfinite(data).all():
                    raise ValueError(source)
                # Preserve onset and dynamic balance. Fade only the truncated tail.
                size = round(limit * rate)
                if len(data) > size:
                    data = data[:size].copy()
                    fade = round(min(.26, limit / 4) * rate)
                    data[-fade:] *= np.cos(np.linspace(0, math.pi/2, fade))[:, None] ** 2
                data = resample_poly(data, 160, 147, axis=0)
                peak = float(np.max(abs(data)))
                if not 0 < peak < 1.005:
                    raise ValueError((source, peak))
                path = Path(tmp) / "staged.flac"
                sf.write(path, data, 48000, subtype="PCM_16")
                sha = digest(path)
                (dest / (sha + ".flac")).write_bytes(path.read_bytes())
                row = dict(key=key, label=label, layer=layer, take=take,
                           frames=len(data), bytes=path.stat().st_size, sha256=sha)
                rows.append(row)
                assets.append(dict(**row, source=source, sourceSha256=digest(folder / source),
                                   sourceGroup=interval.groups(), credit="Lars Muldjord / FreePats",
                                   license="CC-BY-4.0"))
if len({r["sha256"] for r in rows}) != 60 or len({r["sourceSha256"] for r in assets}) != 60:
    raise ValueError("Repeated recording")
# Compensate for the player's quadratic velocity response, without normalizing individual takes.
# Match the mean stereo power of each pair against the hardest pair, leaving a small upward step.
for i in range(0,len(rows),6):
    rms = []
    for row in rows[i:i+6]:
        signal, _ = sf.read(dest / (row["sha256"] + ".flac"), frames=24000)
        rms.append(np.mean(signal ** 2))
    pair = np.array(rms).reshape(3, 2).mean(axis=1)
    for j in range(6):
        layer = j // 2
        db = round(10 * math.log10(pair[2] / pair[layer]) - .5 * (2-layer), 2)
        if not -12 <= db <= 20:
            raise ValueError(("Velocity calibration", db))
        rows[i+j]["trimDb"] = assets[i+j]["trimDb"] = db
manifest = dict(version=1, name="Forge Room", edition="FreePats MuldjordKit 2020-10-18",
                artist="Lars Muldjord", mapping="Roberto, FreePats", archive=url, sha256=expected,
                sfzSha256=mapping_hash,
                license="https://creativecommons.org/licenses/by/4.0/", notices=notices,
                changes="Selected, tail trimmed and faded as needed, resampled to stereo 48 kHz PCM16 FLAC, remapped to MIDI percussion with deterministic rotation.",
                assets=assets)
manifest["optionalMix"] = json.loads((studio / "src/lib/creative/recordedMixes.json").read_bytes())["forge"]
for f, obj in [(dest / "manifest.json", manifest), (studio / "src/lib/creative/forge.json", rows)]:
    f.write_text(json.dumps(obj, indent=2)+"\n", encoding="utf-8", newline="\n")
print(len(rows), "takes,", sum(r["bytes"] for r in rows), "bytes,", sum(r["frames"] for r in rows)*8, "PCM bytes")
