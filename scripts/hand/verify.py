"""Verify Palm Room source pins, download bytes and the exact Studio pad mapping.

Standard library by default. Pass --signal for the decoded signal checks.
Use --assets-only before dry and mixed previews have been produced.
"""
from hashlib import sha256
from itertools import product
from pathlib import Path
import argparse
import json
import runpy
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fret.verify import check, flac, studio, creative

repo = studio.parents[1]
root = studio / "public/hand"
index = creative / "hand.json"
mapping = ("key", "label", "layer", "take", "frames", "bytes", "sha256", "trimDb")
generated = set(mapping[4:]) | {"offset48"}
source_lock = "272169a2933f3be1f0edcdf8be2b1588e85992211862ddb0f77a7e1a9ae27e7d"
baseline_lock = "32ad54f292b4b868473d2b034c6a89a3b1c03fbb6a3e0ef4b4b0630d3aefc30a"


def sources(manifest):
    reviewed = {k: v for k, v in manifest.items() if k not in ("optionalMixes", "previews", "assets")}
    assets = manifest["assets"]
    reviewed["assets"] = [{k: v for k, v in a.items() if k not in generated} for a in assets]
    check(sha256(json.dumps(reviewed, sort_keys=True).encode()).hexdigest() == source_lock,
          "Unreviewed Palm Room license, selection or source")
    factory = json.loads((studio / "public/samples/factory/vcsl/SOURCES.json").read_bytes())
    check(manifest["revision"] == factory["sourceCommit"] and
          manifest["notices"]["LICENSE.txt"] == factory["licenseSha256"], "Factory edition changed")
    for field in ("source", "sourceBlobSha1", "sourceSha256"):
        check(len({r[field] for r in assets}) == 48, "Duplicate " + field)
    check(all(r["license"] == "CC0-1.0" and r["credit"] == "Versilian Studios LLC" for r in assets),
          "License or credit changed")
    check([(r["key"], r["layer"], r["take"]) for r in assets] ==
          list(product(range(60, 68), (1, 2, 3), (1, 2))), "Unexpected articulation mapping")
    return reviewed["assets"]


def previous():
    data = json.loads((repo / "docs/evidence/wind/pcm-fingerprints.json").read_bytes())
    pin = sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    check(pin == baseline_lock, "Review updated baseline before changing Palm Room")
    cols = [data["columns"].index(k) for k in ("sourceSha256", "deliveredSha256", "sourcePcm32",
            "deliveredPcm32", "sourceMono16", "deliveredMono16")]
    return {row[i] for row in data["rows"] for i in cols}


# Reuse the exact baseline method. Matching encoded hashes and normalized
# PCM can detect copies but cannot exclude re-edited VCSL performances.
_pcm = runpy.run_path(str(repo / "scripts/check-studio-pcm.py"))["fingerprints"]


def fingerprints(path):
    return _pcm(path)[-2:]


def measure(assets, directory):
    import numpy as np
    import soundfile as sf

    known = previous()
    onset, levels, peaks, tails = [], [], [], []
    for item in assets:
        path = directory / (item["sha256"] + ".flac")
        marks = fingerprints(path)
        check(not known.intersection(marks), "Matching delivery PCM " + item["source"])
        known.update(marks)
        data, rate = sf.read(path, always_2d=True)
        check(rate == 48000 and data.shape == (item["frames"], 2), "Decode mismatch")
        power = np.max(np.abs(data), axis=1)
        peak = float(power.max())
        check(0.01 < peak < 1, "Invalid recording peak")
        onset.append(1000 * int(np.argmax(power >= peak * .05)) / rate)
        peaks.append(float(20 * np.log10(peak)) + item["trimDb"])
        levels.append(float(10 * np.log10(np.mean(data[:24000] ** 2))) + item["trimDb"])
        tails.append(float(np.max(power[-16:])))
    pairs = np.array(levels).reshape(8, 3, 2)
    spread = np.max(np.abs(pairs[:, :, 1] - pairs[:, :, 0]))
    steps = np.diff(np.mean(pairs, axis=2), axis=1)
    check(min(onset) > 1.75 and max(onset) < 2.6, "Attack alignment")
    check(max(tails) < 0.0005 and max(peaks) < -1, "Truncation or headroom")
    check(spread <= .55 and np.min(steps) >= .95 and np.max(steps) <= 1.05, "Velocity response")
    print(f"5% attack {min(onset):.3f}–{max(onset):.3f} ms, max trimmed peak {max(peaks):.2f} dBFS, "
          f"max end {max(tails):.6f}, pair spread {spread:.3f} dB, "
          f"layer steps {np.min(steps):.3f}–{np.max(steps):.3f} dB before velocity gain")


def verify():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--signal", action="store_true")
    parser.add_argument("--assets-only", action="store_true")
    args = parser.parse_args()
    manifest = json.loads((root / "manifest.json").read_bytes())
    sources(manifest)
    for name, digest in manifest["notices"].items():
        check(sha256((root / name).read_bytes()).hexdigest() == digest, name)
    assets = manifest["assets"]
    rows = json.loads(index.read_bytes())
    pins = {r["sha256"] for r in assets}
    check(len(pins) == 48 and pins == {f.stem for f in root.glob("*.flac")}, "Unexpected delivery")
    prior = previous()
    for item, row in zip(assets, rows, strict=True):
        check(row == {k: item[k] for k in mapping}, "Hand index mismatch")
        check(item["sha256"] not in prior and item["sourceSha256"] not in prior, "Previous release duplicate")
        check(-12 <= row["trimDb"] <= 20 and row["bytes"] <= 256 * 1024, "Transfer or gain limit")
        check(-110 <= item["offset48"] <= 480 and row["frames"] >= 24000, "Onset or decay limit")
        flac(root / (row["sha256"] + ".flac"), row, 2)
    pcm = sum(r["frames"] * 8 for r in rows)
    total = sum(r["bytes"] for r in rows)
    check(pcm * 2 <= 96 * 1024**2 and pcm + 1024 * len(rows) <= 48 * 1024**2, "96 kHz limit")
    check(total < 5 * 1024**2, "Download size")
    print(len(rows), "FLACs", total, "encoded bytes", pcm, "PCM at 48 kHz")
    if args.signal:
        measure(assets, root)
    if not args.assets_only:
        previews = json.loads((creative / "handPreviews.json").read_bytes())
        mixes = json.loads((creative / "recordedMixes.json").read_bytes())
        check(manifest["optionalMixes"] == {"hand": mixes["hand"]}, "Optional mix")
        check(manifest["previews"] == previews and set(previews) == {"hand"}, "Preview index")
        for version in ("dry", "mixed"):
            preview = previews["hand"][version]
            check(preview["file"] == f"hand-hand-{version}.flac" and
                  preview["frames"] == 6 * preview["sampleRate"] and max(preview["peaks"]) > 0,
                  "Incorrect preview")
            check(preview["sha256"] not in pins, "Repeated preview")
            pins.add(preview["sha256"])
            flac(studio / "public/demos" / preview["file"], preview, 2, preview["sampleRate"])
            total += preview["bytes"]
        check(total < 7 * 1024**2, "Total download size")
        print("With both previews", total, "encoded bytes")


if __name__ == "__main__":
    verify()
