"""Stage only the selected, licensed recordings from an external checkout."""
import sys
import json
from hashlib import sha256
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly, correlate

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bow.verify import BOW_LOCK, BOW_SIZES, check, studio, creative, sources, tuning


def sustain(x, key, wind):
    # Choose the best matching seam within two periods and blend with a
    # correlation-compensated crossfade. Preserve interpolation guard samples.
    fade = 7200
    first = 30240 if wind else 33600
    end = 71800 if wind else 79200
    radius = round(96000 / (440 * 2 ** ((key - 69) / 12)))
    target = x[first-fade:first]
    area = x[end-fade-radius:end+radius]
    offset = np.argmax(correlate(area, target, mode="valid"))
    end += int(offset) - radius
    tail = x[end-fade:end]
    rho = np.clip(np.corrcoef(target, tail)[0, 1], 0, 1)
    weight = np.sin(np.linspace(0, np.pi / 2, fade)) ** 2
    normal = np.sqrt(1 - 2 * (1 - rho) * weight * (1 - weight))
    tail[:] = ((1 - weight) * tail + weight * target) / normal
    return np.concatenate((x[:end], x[first:first+960])), first, end


def build(family="bow", sizes=BOW_SIZES, source_lock=BOW_LOCK):
    root = studio / "public" / family
    folder = Path(sys.argv[1]).resolve()
    manifest = json.loads((root / "manifest.json").read_bytes())
    sources(manifest, root, source_lock, sum(n for n, _, _ in sizes.values()))
    for name, pin in manifest["notices"].items():
        data = (folder / name).read_bytes()
        check(sha256(data).hexdigest() == pin, name)
        (root / name).write_bytes(data)
    banks = {}
    for a in manifest["assets"]:
        path = folder / a["source"]
        check(sha256(path.read_bytes()).hexdigest() == a["sourceSha256"], path)
        data, rate = sf.read(path, always_2d=True)
        x = data[:3 * rate].mean(axis=1)
        if rate == 44100:
            x = resample_poly(x, 160, 147)
        else:
            check(rate == 48000, rate)
        long = a["kind"] not in ("spic", "short", "pizz")
        start = max(0, int(np.argmax(np.abs(x) > .05 * np.max(np.abs(x)))) - (960 if long else 288))
        x = x[start:]
        x[:32] *= np.linspace(0, 1, 32)
        if long:
            x, loop_start, loop_end = sustain(x, a["key"], family == "wind")
        else:
            loop_start = loop_end = 0
            x = x[:{"spic": 23040, "short": 20320, "pizz": 39360}[a["kind"]]]
            n = min(9600, len(x) // 3)
            x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
        x *= .88 / np.max(np.abs(x))
        tune = -round(float(tuning(x, a)))
        # Keep adjacent dynamic layers close. The engine adds its own velocity curve.
        rms = np.mean(x[:24000] ** 2)
        target = -19 + .6 * (a["layer"] - 1)
        trim = round(float(np.clip(target - 10 * np.log10(rms), -20, 4)), 2)
        temp = root / "staging.flac"
        sf.write(temp, x, 48000, subtype="PCM_16")
        pin = sha256(temp.read_bytes()).hexdigest()
        check(pin == a["sha256"], "Encoding changed. Verify source or tool versions " + a["source"])
        a.update(start48=start, frames=len(x), channels=1, loopStart=loop_start, loopEnd=loop_end,
                 tune=tune, trimDb=trim, bytes=temp.stat().st_size, sha256=pin)
        temp.replace(root / (pin + ".flac"))
        banks.setdefault(a["bank"], []).append({k: v for k, v in a.items()
            if k not in ("bank", "source", "license", "sourceSha256", "start48")})
    for name, rows in banks.items():
        print(name, len(rows), sum(r["bytes"] for r in rows), sum(r["frames"] * 4 for r in rows))
    for path, value in [(root / "manifest.json", manifest), (creative / f"{family}.json", banks)]:
        path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    build()
