"""Verify Studio PCM fingerprints against the on-disk audio inventories.

python scripts/check-studio-pcm.py               # nine original Wind inventories
python scripts/check-studio-pcm.py --hand        # include Palm Room as the tenth
python scripts/check-studio-pcm.py --decode      # also decode shipped WAV and FLAC
python scripts/check-studio-pcm.py --source afterglow=... --source shogun=... ...

Decode modes use numpy and soundfile. A complete independent rerun needs all
eight --source NAME=DIR roots. Afterglow expects the flat set of original WAV
files named by Processed.json. Shogun, Forge, bass, clean, nylon, bow and wind
expect extracted trees containing the manifest's relative source paths. Bass,
clean and nylon correspond to the three Fret editions. Bow and wind may use
the same VSCO 2 CE checkout. With --hand also pass --source hand=DIR for
the ninth root, a VCSL tree containing Membranophones. Passing just that
root checks the new originals alongside archived Wind source fingerprints.
Add --related with all nine source roots and --hand to run the attack
comparison. This additional pass needs SciPy. No downloads are made.
"""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "artifacts/studio/public"
REPORT = ROOT / "docs/evidence/wind/pcm-fingerprints.json"
ROOTS = {"afterglow", "shogun", "forge", "bass", "clean", "nylon", "bow", "wind"}
CATALOGS = {
    "factory": ("samples/factory/vcsl/SOURCES.json", "samples", "samples/factory/vcsl"),
    "vault": ("vault/credits/provenance.json", "recordings", "vault/audio"),
    "acoustic": ("acoustic/MANIFEST.json", "samples", "acoustic/audio"),
    "afterglow": ("afterglow/Processed.json", None, "afterglow/audio"),
    **{name: (name + "/manifest.json", "assets", name)
       for name in ("shogun", "forge", "fret", "bow", "wind")},
}
# A change to the Wind baseline requires an explicit review of all nine source ledgers.
EXPECTED = "32ad54f292b4b868473d2b034c6a89a3b1c03fbb6a3e0ef4b4b0630d3aefc30a"
HAND_REPORT = ROOT / "docs/evidence/hand/pcm-fingerprints.json"
HAND_EXPECTED = "69567d20be05e4464fa5b3833dd79e7dbed39e0e6095aaae83a667490046b2ec"
RELATED_REPORT = HAND_REPORT.with_name("pcm-related.json")
RELATED_EXPECTED = "494776839ab57a90df658677c57472249544da510c7cd5ba61c93a3a3023dcb8"
HAND_CATALOGS = {**CATALOGS, "hand": ("hand/manifest.json", "assets", "hand")}
FIELDS = [
    "id", "sourceRoot", "sourcePath", "license", "deliveredBytes",
    "deliveredSha256", "sourceSha256", "sourceRate", "sourceChannels", "sourceFrames",
    "sourcePcm32", "sourceMono16", "deliveredPcm32", "deliveredMono16",
]


def require(condition, detail):
    if not condition:
        raise ValueError(detail)


def read(path):
    return json.loads(path.read_bytes())


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def fingerprints(path):
    import numpy as np
    import soundfile as sf

    samples, rate = sf.read(path, dtype="float64", always_2d=True)
    pcm = np.asarray(samples * 2**31, dtype="<i4")
    mono = samples.mean(axis=1)
    nz = np.flatnonzero(mono)
    require(len(nz), f"Empty or silent mono mix in {path}")
    mono = mono[nz[0]:nz[-1] + 1]
    normalized = np.asarray(mono / np.max(np.abs(mono)) * 32760, dtype="<i2")
    return [rate, samples.shape[1], len(samples),
            sha256(pcm.tobytes()).hexdigest(), sha256(normalized.tobytes()).hexdigest()]


def inventory(catalogs=CATALOGS):
    originals = {a["sha256"]: a["path"] for a in read(PUBLIC / "afterglow/Sources.json")}
    for group, (manifest, key, directory) in catalogs.items():
        data = read(PUBLIC / manifest)
        assets = data[key] if key else data
        base = PUBLIC / directory
        disk = {p for p in base.rglob("*") if p.suffix.lower() in {".wav", ".flac"}}
        for index, item in enumerate(assets):
            delivered = item["sha256"]
            source = item.get("sourceSha256", item.get("originalHash", delivered))
            bank = item.get("bank", item.get("instrument", item.get("collection", group)))
            root = item.get("edition", group)
            license_id = item.get("license")
            if group == "hand":
                bank = item["label"]
            if group == "factory":
                path = base / item["file"]
                license_id = data["license"]
            elif group == "acoustic":
                path = base / (delivered + ".wav")
                license_id = next(a["spdx"] for a in data["licenses"] if a["id"] == item["licenseId"])
            elif group in {"vault", "afterglow"}:
                path = base / (delivered + ".wav")
            else:
                path = base / (delivered + ".flac")
                if group == "shogun":
                    license_id = data["license"]
            if group == "afterglow":
                upstream = originals[source]
                require(Path(upstream).name == item["name"], f"Source name mismatch in {manifest}")
                bank = upstream.split("/")[1]
                relative = item["name"]
            else:
                upstream = relative = item.get("sourcePath", item.get("source"))
            row_id = f"{group}/{bank}/{index:03d}"
            require(path in disk and digest(path) == delivered, f"Delivery mismatch at {row_id}")
            disk.remove(path)
            size = path.stat().st_size
            require(size == item.get("bytes", size), f"Size mismatch at {row_id}")
            require(license_id and upstream, f"Missing license or source at {row_id}")
            yield [row_id, root, upstream, license_id, size, delivered, source], path, relative
        require(not disk, f"Unlisted files in {directory}")


def collect(roots, decode, archived, catalogs=CATALOGS):
    rows = []
    for metadata, path, relative in inventory(catalogs):
        row_id, root = metadata[:2]
        # The three unedited WAV catalogs already carry the original bytes.
        same = root in {"factory", "acoustic", "vault"}
        old = archived.get(row_id, [])
        delivery = fingerprints(path) if decode else None
        if same:
            require(metadata[5] == metadata[6], f"Unexpected source edit at {row_id}")
            raw = delivery or old[7:12]
        elif root in roots:
            base = roots[root]
            original = (base / relative).resolve()
            require(original.is_relative_to(base) and digest(original) == metadata[6],
                    f"Original does not match {root} source pin at {row_id}")
            raw = fingerprints(original)
        else:
            raw = old[7:12]
        row = metadata + raw + (delivery[-2:] if delivery else old[12:])
        require(len(row) == len(FIELDS), f"Missing PCM fingerprints for {row_id}")
        if archived:
            require(row == old, f"PCM fingerprint or metadata mismatch at {row_id}")
        rows.append(row)
    return rows


def report(rows, catalogs=CATALOGS):
    counts = Counter()
    sizes = Counter()
    by_hash = {name: defaultdict(list) for name in FIELDS[5:7] + FIELDS[10:]}
    for values in rows:
        row = dict(zip(FIELDS, values))
        group = row["id"].split("/")[0]
        counts[group] += 1
        sizes[group] += row["deliveredBytes"]
        for name, mapping in by_hash.items():
            mapping[row[name]].append(row["id"])
    unique = {k: len(v) for k, v in by_hash.items()}
    for key in ("sourceSha256", "deliveredSha256", "deliveredPcm32", "deliveredMono16"):
        require(unique[key] == len(rows), f"Unexpected distinct {key} count")

    def pairs(name):
        return sorted(sorted(ids) for ids in by_hash[name].values() if len(ids) > 1)

    require(len(rows) == (1637 if "hand" in catalogs else 1589), "Unexpected PCM inventory size")
    overlap = pairs("sourcePcm32")
    require(overlap == pairs("sourceMono16") and len(overlap) == 34 and
            all(len(pair) == 2 and pair[0].startswith("fret/nylon/") and
                pair[1].startswith("vault/Spanish Classical/") for pair in overlap),
            "Expected only 34 matching Cedar Nylon and Vault Spanish Classical pairs")
    return {
        "schema": "studio-pcm-fingerprints/1",
        "scope": "Nine primary audio inventories. Excludes archive mirrors, previews, MIDI, kit aliases and mix variants.",
        "limit": "Fingerprints identify matching decoded samples. They do not count distinct performances or prove independence after edits, resampling or transposition. Includes loops and sampled synthesizers.",
        "method": {
            "Pcm32": "SHA-256 of float64 decoded samples scaled by 2^31 and truncated to interleaved little-endian signed PCM32, without rate or channel headers.",
            "Mono16": "SHA-256 of channel mean, exact zero edges removed, peak normalized to 32760, truncated to little-endian signed PCM16.",
            "id": "Catalog, bank and zero-based manifest row. Source columns describe the original before editing. The source root for factory, vault and acoustic is the shipped file.",
        },
        "files": len(rows),
        "deliveredBytes": sum(sizes.values()),
        "catalogs": {g: {"manifest": catalogs[g][0], "files": counts[g], "bytes": sizes[g]}
                     for g in catalogs},
        "distinct": unique,
        "matchingSourcePairs": overlap,
        "columns": FIELDS,
        "rows": rows,
    }


def canonical_hash(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def hand_report(rows, base):
    # Compute all six hash sets together. Store just the additions to the pinned base.
    require(rows[:base["files"]] == base["rows"], "Wind inventory changed")
    merged = report(rows, HAND_CATALOGS)
    merged["schema"] = "studio-pcm-fingerprints/extension-1"
    merged["scope"] = (
        "Ten primary audio inventories. Totals and pairs cover the full set. "
        "Append these Palm Room rows to the base rows. Excludes archive mirrors, "
        "previews, MIDI, kit aliases and mix variants.")
    merged["base"] = {
        "audit": REPORT.relative_to(ROOT).as_posix(),
        "canonicalSha256": EXPECTED,
        "files": base["files"],
    }
    merged["rows"] = rows[base["files"]:]
    require(len(merged["rows"]) == 48, "Expected 48 Palm Room recordings")
    return merged


def related_report(roots, rows):
    """Screen related sample editions for probable shared takes, separate from PCM identity."""
    import math
    import numpy as np
    import soundfile as sf
    from scipy.signal import resample_poly

    factory = read(PUBLIC / CATALOGS["factory"][0])["samples"]

    def signal(row, channel=None):
        name, group, source = row[:3]
        if group == "factory":
            path = PUBLIC / CATALOGS["factory"][2] / factory[int(name.split("/")[-1])]["file"]
        elif group in {"vault", "acoustic"}:
            path = PUBLIC / group / "audio" / (row[5] + ".wav")
        else:
            path = (roots[group] / (Path(source).name if group == "afterglow" else source)).resolve()
            require(path.is_relative_to(roots[group]), f"Unexpected source path for {name}")
        require(digest(path) == row[6], f"Original hash mismatch for {name}")
        audio, rate = sf.read(path, always_2d=True)
        x = audio.mean(axis=1) if channel is None else audio[:, channel]
        if rate != 44100:
            divisor = math.gcd(rate, 44100)
            x = resample_poly(x, 44100 // divisor, rate // divisor)
        onset = np.flatnonzero(np.abs(x) >= .02 * np.max(np.abs(x)))[0]
        start = max(0, onset - 650)
        x = x[start:start + 14500]
        spectrum = np.fft.rfft(x, n=32768)
        spectrum[0] = 0
        # Reduce the influence of shared pitched resonances and suppress quiet noise.
        magnitude = np.abs(spectrum)
        whitened = spectrum / np.maximum(magnitude, magnitude.max() * .001) ** .85
        whitened /= np.sqrt(np.sum(np.fft.irfft(whitened) ** 2))
        raw = np.fft.irfft(spectrum)
        return raw / np.sqrt(np.sum(raw ** 2)), whitened

    def select(*prefixes):
        return [row for row in rows if row[0].startswith(prefixes)]

    def compare(title, left, right=None, channel=None):
        internal = right is None
        right = left if internal else right
        require(len(left) and len(right), f"Empty comparison for {title}")
        pairs = []
        compared = 0
        strongest_other = 0
        # Keep the working set bounded to one comparison group.
        pool = [signal(row) for row in right]
        for index, a in enumerate(left):
            raw, spectrum = pool[index] if internal else signal(a, channel)
            for start in range(index + 1 if internal else 0, len(right), 16):
                batch = pool[start:start + 16]
                compared += len(batch)
                xcorr = np.fft.irfft(spectrum * np.conj([s[1] for s in batch]))
                for i, curve in enumerate(xcorr):
                    offset = int(np.abs(curve).argmax())
                    score = abs(float(curve[offset]))
                    if score < .70:
                        strongest_other = max(strongest_other, score)
                        continue
                    # Confirm the unwhitened signal at the very same offset.
                    value = abs(float(np.sum(raw * np.roll(batch[i][0], offset))))
                    b = right[start + i]
                    if value < .85:
                        strongest_other = max(strongest_other, score)
                        continue
                    pairs.append({
                        "left": a[0], "right": b[0], "pcm32Match": a[10] == b[10],
                        "lagSamples": offset - 32768 if offset > 16384 else offset,
                        "correlation": round(value, 5), "whitened": round(score, 5),
                    })
        print(title, compared, "comparisons,", len(pairs), "candidates", flush=True)
        return {
            "name": title, "leftFiles": len(left), "rightFiles": len(right),
            "internal": internal, "comparisons": compared,
            "strongestExcludedWhitened": round(strongest_other, 5), "pairs": pairs,
        }

    hand = select("hand/")
    world = select("vault/World Percussion/")
    stargate = select("vault/Stargate/")
    versilian = [a for a in world if "onga" in a[2] or "Claves/" in a[2]]
    orchestra = [a for a in stargate if "/sgossner/" in a[2]]
    grand = select("factory/steinway-grand/", "factory/kawai-grand/")
    stereo = [a for a in hand if "/Conga/" in a[2]]
    congas = [a for a in versilian if "onga" in a[2]]
    checks = [
        compare("Palm Room and World Percussion", hand, world),
        compare("Palm Room left channel and Vault congas", stereo, congas, 0),
        compare("Palm Room right channel and Vault congas", stereo, congas, 1),
        compare("Palm Room and Stargate", hand, stargate),
        compare("Palm Room internal", hand),
        compare("World Percussion internal", world),
        compare("World Percussion and Stargate Versilian", world, orchestra),
        compare("Factory VCSL and Vault Versilian", select("factory/"), versilian + orchestra),
        compare("Forge and Stargate", select("forge/"), stargate),
        compare("Nylon guitars", select("fret/nylon/"), select("vault/Spanish Classical/")),
        compare("Electric guitars", select("fret/clean/"), select("vault/Emilyguitar/")),
        compare("Bass guitars", select("fret/finger/", "fret/pick/"), select("vault/Growlybass/")),
        compare("Fingered and picked bass", select("fret/finger/"), select("fret/pick/")),
        compare("Clarinet", select("wind/clarinet/"), select("acoustic/clarinet-staccato/")),
        compare("Double bass", select("bow/bass/"), select("acoustic/contrabass-pizzicato/")),
        compare("Cello sections", select("bow/cello/"), select("afterglow/Cello Section/")),
        compare("Grand pianos", select("shogun/"), grand),
        compare("Upright and grand pianos", select("afterglow/Upright Piano/"), grand + select("shogun/")),
    ]
    return {
        "schema": "studio-attack-comparison/1",
        "fingerprintReport": HAND_EXPECTED,
        "scope": "Selected pre-edit family and shared-source comparisons. Matches are candidates, not additional exact PCM matches.",
        "method": (
            "Channel mean or selected channel at 44100 Hz. Take 14500 samples from 650 samples "
            "before the first crossing of 2 percent of absolute peak, clipped to file bounds. "
            "Zero-pad to 32768 and omit DC. Divide FFT by magnitude raised to 0.85 with magnitude "
            "floored at 0.001 of maximum. Find maximum absolute normalized correlation across lags. "
            "Require at least 0.70 after whitening and 0.85 before whitening at the same lag."),
        "comparisons": sum(s["comparisons"] for s in checks),
        "groups": checks,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--hand", action="store_true", help="Extend the Wind baseline with Palm Room")
    parser.add_argument("--related", action="store_true", help="Rerun the attack comparison with all sources")
    parser.add_argument("--source", action="append", default=[], metavar="NAME=DIR")
    parser.add_argument("--decode", action="store_true", help="Recompute shipped PCM fingerprints")
    parser.add_argument("--output", type=Path, help="Generate a new report from all original sources")
    args = parser.parse_args()
    needed = ROOTS | {"hand"} if args.hand else ROOTS
    roots = {}
    for value in args.source:
        name, sep, directory = value.partition("=")
        if name not in needed or not sep or not directory or name in roots or not Path(directory).is_dir():
            parser.error(f"Invalid source root {value}")
        roots[name] = Path(directory).resolve()
    if args.related and (not args.hand or roots.keys() != needed):
        parser.error("--related requires --hand and all nine source roots")
    only_hand = roots.keys() == {"hand"}
    if (roots or args.output) and roots.keys() != needed and not (only_hand and not args.output):
        parser.error("Missing source roots " + ", ".join(sorted(needed - roots.keys())))

    saved = None if args.output else read(HAND_REPORT if args.hand else REPORT)
    archived = {row[0]: row for row in saved["rows"]} if saved else {}
    if args.hand:
        base = read(REPORT)
        require(canonical_hash(base) == EXPECTED, "Unexpected Wind baseline fingerprint")
        if saved is not None:
            archived.update({row[0]: row for row in base["rows"]})
        rows = collect(roots, args.decode or bool(roots), archived, HAND_CATALOGS)
        result = hand_report(rows, base)
    else:
        result = report(collect(roots, args.decode or bool(roots), archived))
    if saved is not None:
        require(result == saved, "Archived report summary or inventory changed")
    pin = canonical_hash(result)
    print("Canonical report SHA-256", pin)
    expected = HAND_EXPECTED if args.hand else EXPECTED
    require(expected == pin, "Unexpected PCM fingerprint report")
    if args.hand:
        related = read(RELATED_REPORT)
        require(canonical_hash(related) == RELATED_EXPECTED and related["fingerprintReport"] == pin,
                "Unexpected attack comparison report")
        if args.related:
            require(related_report(roots, rows) == related, "Attack comparison changed")
        print(related["comparisons"], "attack comparisons", "recomputed" if args.related else "archived")
    if args.output:
        rows = result.pop("rows")
        with args.output.open("x", encoding="utf-8", newline="\n") as out:
            out.write(json.dumps(result, indent=2)[:-2] + ',\n  "rows": [\n    ')
            out.write(",\n    ".join(json.dumps(row, separators=(",", ":")) for row in rows))
            out.write("\n  ]\n}\n")
    mode = "all source and delivery PCM decoded" if roots else (
        "delivery PCM decoded, edited-source fingerprints archived" if args.decode
        else "shipped byte hashes verified, PCM fingerprints archived")
    if only_hand:
        mode = "Palm Room sources and all deliveries decoded, Wind source fingerprints archived"
    print(mode)
    print(result["files"], "files,", result["deliveredBytes"], "bytes,", result["distinct"])
    print(len(result["matchingSourcePairs"]), "pre-edit Cedar Nylon / Vault Spanish Classical PCM pairs")


if __name__ == "__main__":
    main()
