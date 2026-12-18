"""Offline verification of pinned sources, loops, browser limits and previews."""
from pathlib import Path
from hashlib import sha256
import json
import sys
import re

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fret.verify import check, flac, studio, creative

BOW_SIZES = {"violin": (90, 55, 81), "viola": (90, 48, 77), "cello": (72, 36, 65), "bass": (55, 28, 46)}
BOW_LOCK = "48a274ed51fcd26236cc3ccdc5ff7bf848e60d8f068e59c114f9dbf07357f559"
generated = {"frames", "loopStart", "loopEnd", "trimDb", "channels", "start48", "bytes", "sha256", "tune"}


def sources(manifest, root, source_lock, expected_count):
    lock = {k: v for k, v in manifest.items() if k not in ("previews", "optionalMixes", "assets")}
    assets = manifest["assets"]
    lock["assets"] = [{k: v for k, v in r.items() if k not in generated} for r in assets]
    check(sha256(json.dumps(lock, sort_keys=True).encode()).hexdigest() ==
          source_lock,
          "Review changes to source, licenses or mappings before staging")
    afterglow = json.loads((root.parent / "afterglow/Sources.json").read_bytes())
    acoustic = json.loads((root.parent / "acoustic/MANIFEST.json").read_bytes())["samples"]
    previous = {i["sha256"] for i in afterglow + acoustic}
    for file in ("fret/manifest.json", "forge/manifest.json", "vault/catalog-v1.json", "shogun/manifest.json"):
        previous.update(re.findall(r"[a-f0-9]{64}", (root.parent / file).read_text(encoding="utf-8")))
    paths = {i["path"] for i in afterglow} | {i["sourcePath"] for i in acoustic}
    if root.name == "wind":
        recorded = json.loads((root.parent / "bow/manifest.json").read_bytes())["assets"]
        previous.update(a[k] for a in recorded for k in ("sourceSha256", "sha256"))
        paths.update(a["source"] for a in recorded)
    for a in assets:
        check(a["sourceSha256"] not in previous and a.get("sha256") not in previous and
              a["source"] not in paths, a["source"])
        check(a["license"] == "CC0-1.0", a["source"])
    for field in ("sourceSha256", "source"):
        check(len({a[field] for a in assets}) == len(assets) == expected_count, field)


def tuning(x, row):
    import numpy as np
    from scipy.signal import correlate
    period = 48000 / (440 * 2 ** ((row["key"] - 69) / 12))
    long = row["kind"] not in ("short", "spic", "pizz")
    start = np.argmax(np.abs(x) > np.max(np.abs(x)) * .1)
    measurements = []
    for t in ([.15, .35, .55, .75, 1.1] if long else [0, .03, .08]):
        i = start + round(48000 * t)
        seg = x[i:i + (10560 if long else 5520)]
        corr = correlate(seg, seg)[len(seg) - 1:]
        lo = int(period * .875)
        j = lo + int(np.argmax(corr[lo:int(1.125 * period) + 1]))
        peak = j + .5 * (corr[j-1] - corr[j+1]) / (corr[j-1] - 2 * corr[j] + corr[j+1])
        measurements.append((1200 * np.log2(period / peak), corr[j] / corr[0]))
    cents, confidence = np.median(measurements, axis=0)
    check(confidence > .32 and abs(cents) < 52, (row.get("source"), cents, confidence))
    return cents


def measure(rows, root):
    import numpy as np
    import soundfile as sf
    errors, joins, sustained, powers = [], [], [], {}
    for a in rows:
        data, rate = sf.read(root / (a["sha256"] + ".flac"))
        residual = abs(tuning(data, a) + a["tune"])
        check(rate == 48000 and residual < .55, a["sha256"])
        errors.append(residual)
        if a["loopEnd"]:
            i, j = a["loopStart"], a["loopEnd"]
            check(np.array_equal(data[i:i+960], data[j:j+960]), "Loop guard")
            # Compare the join to natural one-frame deltas in the same sustain.
            jump = abs(data[j-1] - data[i]) / np.max(np.abs(np.diff(data[i:j])))
            check(jump <= 1, "Loop discontinuity")
            joins.append(jump)
            # A longer, separate evaluation window in the sustained part.
            from scipy.signal import correlate
            segment = data[38000:64000]
            period = rate / (440 * 2 ** ((a["key"] - 69) / 12))
            corr = correlate(segment, segment)[len(segment)-1:]
            lo = int(.9 * period)
            k = lo + int(np.argmax(corr[lo:int(1.1 * period) + 1]))
            peak = k + .5 * (corr[k-1] - corr[k+1]) / (corr[k-1] - 2*corr[k] + corr[k+1])
            sustained.append(abs(1200 * np.log2(period / peak) + a["tune"]))
            check(sustained[-1] < 8, a["source"])
        power = 10 * np.log10(np.mean(data[:24000] ** 2)) + a["trimDb"]
        powers.setdefault((a["kind"], a["key"], a["layer"]), []).append(power)
    jumps = [np.mean(v) - np.mean(powers[(kind, key, layer - 1)])
             for (kind, key, layer), v in powers.items() if layer >= 2]
    print("Absolute residual cents median/max", round(float(np.median(errors)), 3),
          round(float(max(errors)), 3), "max sustained cents", round(float(max(sustained)), 2),
          "max seam / ordinary delta", round(float(max(joins)), 3),
          "layer gain steps dB", round(float(min(jumps)), 2), round(float(max(jumps)), 2))
    check(min(jumps) > -3 and max(jumps) < 4, "Large gain step")


def verify(family="bow", sizes=BOW_SIZES, source_lock=BOW_LOCK):
    root = studio / "public" / family
    expected_count = sum(n for n, _, _ in sizes.values())
    manifest = json.loads((root / "manifest.json").read_bytes())
    sources(manifest, root, source_lock, expected_count)
    for name, pin in manifest["notices"].items():
        check(sha256((root / name).read_bytes()).hexdigest() == pin, name)
    assets = manifest["assets"]
    pins = {r["sha256"] for r in assets}
    check(len(pins) == expected_count and pins == {f.stem for f in root.glob("*.flac")}, "Distinct takes")
    index = json.loads((creative / f"{family}.json").read_bytes())
    previews = json.loads((creative / f"{family}Previews.json").read_bytes())
    mixes = json.loads((creative / "recordedMixes.json").read_bytes())
    check(previews == manifest["previews"] and set(previews) == set(index), "Preview inventory")
    check({k: mixes[k] for k in index} == manifest["optionalMixes"], "Mixer inventory")
    check(set(index) == set(sizes), "Unexpected instrument")
    for name, (count, low, high) in sizes.items():
        rows = index[name]
        check(len(rows) == count, name)
        items = [a for a in assets if a["bank"] == name]
        for a, r in zip(items, rows, strict=True):
            check(r == {k: v for k, v in a.items() if k not in
                        ("source", "license", "sourceSha256", "bank", "start48")}, "Index " + name)
            check(r["channels"] == 1 and abs(r["tune"]) <= 52, r["sha256"])
            if r["kind"] not in ("short", "spic", "pizz"):
                check(0 < r["loopStart"] < r["loopEnd"] == r["frames"] - 960, "Loop")
            else:
                check(r["loopStart"] == r["loopEnd"] == 0, "Unexpected sustain")
            flac(root / (r["sha256"] + ".flac"), r, 1)
        for key in range(low, high+1):
            for art in ([12, 13] if name == "clarinet" else [12, 13, 14]):
                matching = [r for r in rows if r["lo"] <= key <= r["hi"] and r["art"] == art]
                roots = {(a["key"], a["layers"], a["takes"]) for a in matching}
                check(len(roots) == 1, (name, key, art))
                note, layers, takes = roots.pop()
                check(abs(note - key) <= (3 if family == "wind" else 2), name)
                check(art != 12 or layers == (3 if name == "clarinet" else 2), name)
                check(sorted((a["layer"], a["variation"]) for a in matching) ==
                      [(v, t) for v in range(1, layers + 1) for t in range(1, takes + 1)], "Round robin")
        pcm = sum(r["frames"] * 4 for r in rows)
        check(pcm * 2 <= 96 * 1024**2 and pcm + count * 1024 <= 48 * 1024**2, "96 kHz budget")
        print(name, count, "takes", sum(r["bytes"] for r in rows), "bytes", pcm, "PCM at 48 kHz")
        if "--pitch" in sys.argv:
            measure(items, root)
        for version in ["dry", "mixed"]:
            preview = previews[name][version]
            check(preview["file"] == f"{family}-{name}-{version}.flac", "Preview URL")
            check(preview["frames"] == 6 * preview["sampleRate"] and max(preview["peaks"]) > 0,
                  "Silent or short preview")
            flac(root.parent / "demos" / preview["file"], preview, 2, preview["sampleRate"])
            pins.add(preview["sha256"])
    check(len(pins) == expected_count + 2 * len(sizes), "Repeated preview")
    total = sum(r["bytes"] for r in assets)
    total += sum(p[s]["bytes"] for p in previews.values() for s in ["dry", "mixed"])
    check(total < 15 * 1024**2, "Content size")
    print("Encoded bytes including", 2 * len(sizes), "previews", total)


if __name__ == "__main__":
    verify()
