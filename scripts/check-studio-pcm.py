"""Verify the Wind release's PCM fingerprints against the nine on-disk catalogs.

python scripts/check-studio-pcm.py               # standard library, archived PCM
python scripts/check-studio-pcm.py --decode      # also decode shipped WAV and FLAC
python scripts/check-studio-pcm.py --source afterglow=... --source shogun=... ...

Decode modes use numpy and soundfile. A complete independent rerun needs all
eight --source NAME=DIR roots. Afterglow expects the flat set of original WAV
files named by Processed.json. Shogun, Forge, bass, clean, nylon, bow and wind
expect extracted trees containing the manifest's relative source paths. Bass,
clean and nylon correspond to the three Fret editions. Bow and wind may use
the same VSCO 2 CE checkout. This script never downloads source recordings.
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


def inventory():
    originals = {a["sha256"]: a["path"] for a in read(PUBLIC / "afterglow/Sources.json")}
    for group, (manifest, key, directory) in CATALOGS.items():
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


def collect(roots, decode, archived):
    rows = []
    for metadata, path, relative in inventory():
        row_id, root = metadata[:2]
        # The three unedited WAV catalogs already carry the original bytes.
        same = root in {"factory", "acoustic", "vault"}
        old = archived.get(row_id, [])
        delivery = fingerprints(path) if decode else None
        if same:
            require(metadata[5] == metadata[6], f"Unexpected source edit at {row_id}")
            raw = delivery or old[7:12]
        elif roots:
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


def report(rows):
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
        require(unique[key] == 1589 == len(rows), f"Unexpected distinct {key} count")

    def pairs(name):
        return sorted(sorted(ids) for ids in by_hash[name].values() if len(ids) > 1)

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
        "catalogs": {g: {"manifest": CATALOGS[g][0], "files": counts[g], "bytes": sizes[g]}
                     for g in CATALOGS},
        "distinct": unique,
        "matchingSourcePairs": overlap,
        "columns": FIELDS,
        "rows": rows,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", action="append", default=[], metavar="NAME=DIR")
    parser.add_argument("--decode", action="store_true", help="Recompute shipped PCM fingerprints")
    parser.add_argument("--output", type=Path, help="Generate a new report from all original sources")
    args = parser.parse_args()
    roots = {}
    for value in args.source:
        name, sep, directory = value.partition("=")
        if name not in ROOTS or not sep or not directory or name in roots or not Path(directory).is_dir():
            parser.error(f"Invalid source root {value}")
        roots[name] = Path(directory).resolve()
    if (roots or args.output) and roots.keys() != ROOTS:
        parser.error("Missing source roots " + ", ".join(sorted(ROOTS - roots.keys())))

    saved = None if args.output else read(REPORT)
    archived = {row[0]: row for row in saved["rows"]} if saved else {}
    result = report(collect(roots, args.decode or bool(roots), archived))
    if saved is not None:
        require(result == saved, "Archived report summary or inventory changed")
    pin = sha256(json.dumps(result, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    print("Canonical report SHA-256", pin)
    require(EXPECTED == pin, "Unexpected Wind baseline fingerprint")
    if args.output:
        rows = result.pop("rows")
        with args.output.open("x", encoding="utf-8", newline="\n") as out:
            out.write(json.dumps(result, indent=2)[:-2] + ',\n  "rows": [\n    ')
            out.write(",\n    ".join(json.dumps(row, separators=(",", ":")) for row in rows))
            out.write("\n  ]\n}\n")
    mode = "all source and delivery PCM decoded" if roots else (
        "delivery PCM decoded, edited-source fingerprints archived" if args.decode
        else "shipped byte hashes verified, PCM fingerprints archived")
    print(mode)
    print(result["files"], "files,", result["deliveredBytes"], "bytes,", result["distinct"])
    print(len(result["matchingSourcePairs"]), "pre-edit Cedar Nylon / Vault Spanish Classical PCM pairs")


if __name__ == "__main__":
    main()
