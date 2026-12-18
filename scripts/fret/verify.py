"""Validate asset rights, source pins, mapping index, downloads and browser limits.

This verifier needs only Python's standard library. Add --pitch for the
NumPy, soundfile and SciPy pitch / layer measurements.
"""
from pathlib import Path
from hashlib import sha256
import json
import sys

studio = Path(__file__).resolve().parents[2] / "artifacts/studio"
root = studio / "public/fret"
creative = studio / "src/lib/creative"


def check(ok, field):
    if not ok:
        raise ValueError(field)


def sources(manifest):
    pins = [manifest["sources"], manifest["notices"], manifest["mappings"],
            [(a["source"], a["sourceSha256"]) for a in manifest["assets"]]]
    check(sha256(json.dumps(pins, sort_keys=True).encode()).hexdigest() ==
          "3bd2697fc1650b4db3070293c98a357f4a48b90485a34c42aee0281642a06863",
          "Changed source recordings or licenses. Review the new edition before staging.")


def flac(path, item, channels, rate=48000):
    data = path.read_bytes()
    check(len(data) == item["bytes"] and sha256(data).hexdigest() == item["sha256"], path)
    check(data[:4] == b"fLaC" and data[4] & 127 == 0, path)
    info = int.from_bytes(data[18:26], "big")
    check(info >> 44 == rate and ((info >> 41) & 7) == channels - 1 and ((info >> 36) & 31) == 15 and
          (info & ((1 << 36) - 1)) == item["frames"], path)


def measure(rows):
    import numpy as np
    import soundfile as sf
    from scipy.signal import correlate
    cents, power = [], {}
    for r in rows:
        if r["kind"] != "pluck":
            continue
        data, rate = sf.read(root / (r["sha256"] + ".flac"), always_2d=True)
        segment = data[4800:24000, 0]
        period = rate / (440 * 2 ** ((r["key"] - 69) / 12))
        corr = correlate(segment, segment, mode="full")[len(segment) - 1:]
        lo = int(.9 * period)
        i = lo + int(np.argmax(corr[lo:int(1.1 * period) + 1]))
        peak = i + .5 * (corr[i - 1] - corr[i + 1]) / (corr[i - 1] - 2 * corr[i] + corr[i + 1])
        cents.append(abs(1200 * np.log2(period / peak) + r["tune"]))
        check(corr[i] > .55 * corr[0] and cents[-1] < 1, "Wrong pitch " + r["sha256"])
        gains = power.setdefault(r["key"], {}).setdefault(r["layer"], [])
        gains.append(np.mean(data[:24000] ** 2) * 10 ** (r["trimDb"] / 10))
    transitions = [db for levels in power.values() for db in
                   np.diff([10 * np.log10(np.mean(levels[k])) for k in sorted(levels)])]
    check(all(.4 <= x <= .6 for x in transitions), "Large mean power jump")
    print("Roots measured", len(power), "plucks", len(cents),
          "median/max residual cents", round(float(np.median(cents)), 3), round(float(max(cents)), 3),
          "dynamic layer jumps", len(transitions))


def verify():
    manifest = json.loads((root / "manifest.json").read_bytes())
    sources(manifest)
    check(manifest["version"] == 1 and manifest["license"] ==
          "https://creativecommons.org/publicdomain/zero/1.0/", "License and version")
    for name, pin in manifest["notices"].items():
        check(sha256((root / name).read_bytes()).hexdigest() == pin, name)
    assets = manifest["assets"]
    for field in ["source", "sourceSha256", "sha256"]:
        check(len({r[field] for r in assets}) == len(assets) == 240 == len(list(root.glob("*.flac"))), field)
    index = json.loads((creative / "fret.json").read_bytes())
    mixes = json.loads((creative / "recordedMixes.json").read_bytes())
    previews = json.loads((creative / "fretPreviews.json").read_bytes())
    check(previews == manifest["previews"] and set(previews) == set(index), "Preview inventory")
    check({k: mixes[k] for k in index} == manifest["optionalMixes"], "Mixer inventory")
    for name, count in {"finger": 104, "pick": 52, "nylon": 34, "clean": 50}.items():
        rows = index[name]
        check(len(rows) == count, name)
        channels = 2 if name == "clean" else 1
        items = [a for a in assets if a["bank"] == name]
        for a, r in zip(items, rows, strict=True):
            check(all(a[k] == r[k] for k in r), "Mismatched index " + name)
            check(a["license"] == "CC0-1.0" and a["mapping"] in manifest["mappings"] and
                  a["edition"] == ("bass" if name in ("finger", "pick") else name), "Rights")
            check(r["channels"] == channels and abs(r["tune"]) <= 30, r["sha256"])
            flac(root / (r["sha256"] + ".flac"), r, channels)
        keys = {r["key"] for r in rows}
        for key in keys:
            positions = {(r["kind"], r["layer"], r["variation"]) for r in rows if r["key"] == key}
            layers = {"finger": 3, "pick": 2, "nylon": 1, "clean": 2 if key <= 64 else 1}[name]
            expected = {("pluck", layer, take) for layer in range(1, layers+1)
                        for take in ([1] if name == "nylon" else [1, 2])}
            if name == "finger":
                expected.update({("short", 4, 1), ("release", 5, 1)})
            check(positions == expected, (name, key))
        pcm = sum(r["frames"] * channels * 4 for r in rows)
        check(pcm * 2 <= 96 * 1024**2 and pcm + count * 1024 <= 48 * 1024**2, "96 kHz budget")
        print(name, count, "takes", sum(r["bytes"] for r in rows), "bytes", pcm, "PCM at 48 kHz")
        if "--pitch" in sys.argv:
            measure(rows)
        for version in ["dry", "mixed"]:
            preview = previews[name][version]
            check(preview["frames"] == 6 * preview["sampleRate"] and max(preview["peaks"]) > 0,
                  "Silent or short excerpt")
            flac(studio / "public/demos" / preview["file"], preview, 2, preview["sampleRate"])
    check(len({p[v]["sha256"] for p in previews.values() for v in ("dry", "mixed")}) == 8, "Repeated preview")


if __name__ == "__main__":
    verify()
