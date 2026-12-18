"""Rebuild CC0 fretted banks from external, pinned sources. No network access."""
from pathlib import Path
from hashlib import sha256
import json
import re
import sys
import subprocess
import tempfile

from verify import sources

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly, correlate

studio = Path(__file__).resolve().parents[2] / "artifacts/studio"
out = studio / "public/fret"
out.mkdir(exist_ok=True)
root = Path(sys.argv[1]).resolve()
license_url = "https://creativecommons.org/publicdomain/zero/1.0/"
karoryfer = "https://github.com/sfzinstruments/karoryfer.black-and-blue-basses/tree/6e7d674cdb41be7a54dbccb15472401ad01099b9"
source = {
    "bass": dict(edition="Karoryfer Samples · Black And Blue Basses v1.002",
                 url=karoryfer, page="https://shop.karoryfer.com/pages/free-black-and-blue-basses"),
    "clean": dict(edition="FreePats · Electric Guitar FSBS clean bridge 2026-08-07",
                  url="https://github.com/freepats/electric-guitar-FSBS-clean/releases/download/2026-08-07/EGuitarFSBS-clean-SFZ+FLAC-20260807.7z",
                  page="https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html",
                  archiveSha256="a929a3cbfc8289e325be56dab49f5fd560bbc3995c40b69f8f05caee380e8be3"),
    "nylon": dict(edition="Roberto / FreePats · Spanish classical guitar 2019-06-18",
                  url="https://freepats.zenvoid.org/Guitar/SpanishClassicalGuitar/SpanishClassicalGuitar-SFZ+FLAC-20190618.7z",
                  page="https://freepats.zenvoid.org/Guitar/acoustic-guitar.html",
                  archiveSha256="903916921a21662d2237ade7f0e98e55de93cb7b86da219e4e10f4ad385b8f5e")
}
notices, maps, rows, assets = {}, {}, {}, []
manifest = dict(version=1, sources=source, license=license_url, notices=notices, mappings=maps,
                changes="Selected roots and takes, realigned onset, finite faded tails, PCM16 48 kHz FLAC, "
                        "level and tuning trims, custom round robins and dynamics. Bass MIDI shifted down 12 to sounding pitch.",
                assets=assets)

def digest(path):
    return sha256(path.read_bytes()).hexdigest()

def notice(name, path):
    (out/name).write_bytes(path.read_bytes())
    notices[name] = digest(path)

def store(bank, folder, relative, key, layer, take, seconds, mapping, kind="pluck"):
    """Keep original channels. Stage one take in memory at a time."""
    path = folder / relative
    samples, rate = sf.read(path, always_2d=True)
    if rate == 44100:
        samples = resample_poly(samples, 160, 147, axis=0)
    elif rate != 48000:
        raise ValueError(path)
    shape = np.max(np.abs(samples), axis=1)
    start = max(0, int(np.argmax(shape >= np.max(shape) * .032)) - 192)
    x = samples[start:start + round(48000 * seconds)].copy()
    x /= max(1, np.max(np.abs(x)) / .995)
    x[:32] *= np.linspace(0, 1, 32)[:, None]
    fade = min(14400, len(x) // 4)
    x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade))[:, None] ** 2
    power = float(np.mean(x[:24000] ** 2))
    # Estimate the period away from the transient and only accept a small,
    # unambiguous tuning correction around the independently mapped root.
    tune = 0
    if kind == "pluck":
        a = x[4800:24000, 0]
        expected = 48000 / (440 * 2 ** ((key - 69) / 12))
        corr = correlate(a, a, mode="full")[len(a) - 1:]
        low, high = int(expected * .91), int(expected * 1.09) + 1
        i = int(np.argmax(corr[low:high]) + low)
        peak = i + .5 * (corr[i - 1] - corr[i + 1]) / (corr[i - 1] - 2 * corr[i] + corr[i + 1])
        tune = round(1200 * np.log2(peak / expected))
        if abs(tune) > 30 or corr[i] < .55 * corr[0]:
            raise ValueError("Review pitch " + relative)
    temp = out / "staging.flac"
    sf.write(temp, x, 48000, subtype="PCM_16")
    pin = digest(temp)
    temp.replace(out / (pin + ".flac"))
    row = dict(key=key, layer=layer, variation=take, kind=kind, tune=tune, channels=x.shape[1],
               sha256=pin, frames=len(x), bytes=(out / (pin + ".flac")).stat().st_size)
    rows.setdefault(bank, []).append(row)
    edition = bank if bank in source else "bass"
    assets.append(dict(bank=bank, edition=edition, license="CC0-1.0", source=relative,
                       sourceSha256=digest(path), mapping=mapping, start48=start, power=power, **row))


def stage_bass():
    notice("bass-cc0.txt", root / "license")
    if notices["bass-cc0.txt"] != "6d489af6292662d9e36d34ce49423784984a5f6e41d7b58f49b01264df59fa03":
        raise ValueError("Wrong bass notice")
    roots = [23, 26, 28, 31, 33, 36, 38, 40, 43, 45, 48, 52, 55]
    for bank, prefix, variants in [
        ("finger", "darkblack", ["reg_p", "reg_mf", "reg_f", "stac", "rel"]),
        ("pick", "babyblue", ["reg_f", "reg_ff"]),
    ]:
        for layer, variant in enumerate(variants, 1):
            mapping = f"Programs/maps/{prefix}_{variant}_map.sfz"
            maps[mapping] = digest(root / mapping)
            matches = set()
            for group in (root / mapping).read_text().split("<region>")[1:]:
                relative = re.search(r"sample=\.\.\\(.+)", group)[1].strip().replace("\\", "/")
                key = int(re.search(r"lokey=(\d+)", group)[1]) - 12
                take = int(re.search(r"_rr(\d+)", relative)[1])
                if key in roots and take <= (1 if layer >= 4 else 2):
                    matches.add((key, take, relative))
            if len(matches) != len(roots) * (1 if layer >= 4 else 2):
                raise ValueError(mapping)
            for key, take, relative in sorted(matches):
                kind, seconds = {"stac": ("short", .72), "rel": ("release", .38)}.get(variant, ("pluck", 1.9))
                store(bank, root, relative, key, layer, take, seconds, mapping, kind)


def stage_guitar(bank, directory):
    archive = root / (bank + ".7z")
    if digest(archive) != source[bank]["archiveSha256"]:
        raise ValueError(archive)
    subprocess.run(["tar", "-xf", archive, "-C", directory], check=True)
    sfz, = Path(directory).glob("*/*.sfz")
    maps[sfz.name] = digest(sfz)
    folder = sfz.parent
    notice(bank + "-readme.txt", folder / ("README.txt" if bank == "clean" else "readme.txt"))
    notice(bank + "-cc0.txt", folder / ("LICENSE.txt" if bank == "clean" else "cc0.txt"))
    text = sfz.read_text()
    if bank == "nylon":
        for region in text.split("<region>")[1:]:
            key = int(re.search(r"(?:pitch_keycenter|\bkey)=(\d+)", region)[1])
            if 40 <= key <= 79:
                store(bank, folder, re.search("sample=(.+)", region)[1].strip(), key, 1, 1, 2.65, sfz.name)
    else:
        for group in text.split("<group>")[1:]:
            key = int(re.search(r"(?:pitch_keycenter|\bkey)=(\d+)", group)[1])
            if 40 <= key <= 77:
                for take, relative in enumerate(re.findall("sample=(.+)", group)[:2], 1):
                    store(bank, folder, relative.strip(), key, 2 if "lovel=93" in group else 1,
                          take, 2.1, sfz.name)


stage_bass()
for guitar in ["nylon", "clean"]:
    with tempfile.TemporaryDirectory() as directory:
        stage_guitar(guitar, directory)
sources(manifest)
# Equalize mean take power within each root and velocity layer. The SFZ
# renderer already supplies a velocity-squared curve. Preserve take differences.
for row in assets:
    peers = [x for x in assets if (x["bank"], x["key"], x["layer"]) ==
             (row["bank"], row["key"], row["layer"])]
    target = {"release": -36, "short": -20}.get(row["kind"], -18 + .5 * (row["layer"] - 1))
    power = np.mean([x["power"] for x in peers])
    gain = float(np.clip(target - 10 * np.log10(power), -32, 12))
    row["trimDb"] = round(gain, 2)
for bank, items in rows.items():
    for row in items:
        row["trimDb"] = next(a["trimDb"] for a in assets if a["sha256"] == row["sha256"])
    print(bank, len(items), sum(r["bytes"] for r in items), "bytes",
          sum(r["frames"] * r["channels"] * 4 for r in items), "PCM")
for a in assets:
    del a["power"]
for target, value in [(out/"manifest.json", manifest), (studio/"src/lib/creative/fret.json", rows)]:
    target.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
