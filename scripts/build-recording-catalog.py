"""Build the static Sound Vault from Studio-CC0-Recordings.zip, offline.

Usage: python scripts/build-recording-catalog.py Studio-CC0-Recordings.zip staging
The two outputs belong under artifacts/studio. Put vault/ under public/ and
recordingManifest.ts under src/lib/creative/ together to match the pinned hash.

Python 3.11+. Use a new output directory. Supply the exact reviewed archive,
not a recompressed ZIP or the larger collection containing project backups.
"""

import argparse
import csv
import hashlib
import io
import json
import math
import re
import struct
import sys
import tempfile
import zipfile
from array import array
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import quote

ARCHIVE_SHA = "20c5ba1dcf8afc8fc6710de6e8c2519f976881407a18c21e31728d485b39787f"
SPANISH = "Spanish Classical"
ELECTRIC = "Growlybass and Emilyguitar"
WORLD = "World Percussion"
STAR = "Stargate"
COUNTS = {SPANISH: 38, "Growlybass": 36, "Emilyguitar": 52, WORLD: 231, STAR: 141}
LICENSE = "CC0-1.0"
NOTES = "C C# D D# E F F# G G# A A# B".split()


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def inspect_wav(wav):
    require(wav[:4] == b"RIFF" and wav[8:12] == b"WAVE", "Expected RIFF/WAVE")
    fmt = pcm = None
    pos = 12
    while pos + 8 <= len(wav):
        kind, size = struct.unpack_from("<4sI", wav, pos)
        pos += 8
        require(pos + size <= len(wav), "Incomplete WAV chunk")
        if kind == b"fmt ":
            fmt = struct.unpack_from("<HHIIHH", wav, pos)
        elif kind == b"data":
            require(pcm is None, "Multiple sample payloads")
            pcm = wav[pos:pos + size]
        pos += size + (size & 1)
    require(fmt and pcm, "Missing format or PCM")
    codec, channels, rate, _, stride, bits = fmt
    require(channels in (1, 2) and rate in (44100, 48000), "Unexpected format")
    require(stride == channels * bits // 8 and len(pcm) % stride == 0, "Bad alignment")
    frames = len(pcm) // stride
    require(frames >= 48, "Not enough audio for a waveform")
    pcm_hash = sha(pcm)
    if (codec, bits) == (1, 24):
        # Left-align signed 24-bit PCM in int32. The scale cancels on normalization.
        padded = bytearray(len(pcm) // 3 * 4)
        for i in range(3):
            padded[i + 1::4] = pcm[i::3]
        pcm = padded
    code = {(1, 16): "h", (1, 24): "i", (3, 32): "f"}[codec, bits]
    values = array(code, pcm)
    if sys.byteorder != "little":
        values.byteswap()
    if code == "f":
        require(all(map(math.isfinite, values)), "Non-finite float audio")
    peaks = []
    for i in range(48):
        block = values[(i * frames // 48) * channels:((i + 1) * frames // 48) * channels]
        peaks.append(max(abs(min(block)), abs(max(block))))
    peak = max(peaks)
    require(peak > 0, "Silent waveform")
    return pcm_hash, dict(channels=channels, sampleRate=rate,
                          durationSec=round(frames / rate, 8),
                          peaks=[round(x / peak, 3) for x in peaks])


def guitars(z, folder):
    manifest = json.loads(z.read(folder + "/MANIFEST.json"))
    licenses = {entry["id"]: entry for entry in manifest["licenses"]}
    for grant in licenses.values():
        require(grant["spdx"] == LICENSE and grant["review"] == "approved"
                and grant["sampleRedistribution"] and grant["adaptation"]
                and grant["commercialUse"], grant["id"])
        require(sha(z.read(folder + "/" + grant["evidenceFile"])) == grant["evidenceSha256"],
                grant["evidenceFile"])
    for sample in sorted(manifest["samples"], key=lambda s: (
            s["instrument"] == "emilyguitar", s["rootMidi"], s["lowVelocity"], s["roundRobin"])):
        grant = licenses[sample["licenseId"]]
        midi = sample["rootMidi"]
        pitch = NOTES[midi % 12] + str(midi // 12 - 1)
        if folder == SPANISH:
            collection, instrument, creator = SPANISH, "Classical guitar", "Roberto / FreePats"
            name = f"Spanish guitar {pitch}"
            tags = ["nylon", "acoustic", "plucked", "natural"]
        else:
            bass = sample["instrument"] == "growlybass"
            collection = "Growlybass" if bass else "Emilyguitar"
            instrument = "Electric bass" if bass else "Electric guitar"
            creator = grant["creator"]
            take = sample["roundRobin"]
            dynamic = sample["sourcePath"].split("_")[1]
            level = {"pp": "Very soft", "p": "Soft", "f": "Loud"}[dynamic]
            name = f"{collection} {pitch} · {level} {take}"
            tags = ["bass guitar" if bass else "guitar", "direct", "sustain", dynamic, f"take {take}"]
        if "#" in pitch:
            tags.append(NOTES[(midi + 1) % 12] + "b" + str(midi // 12 - 1))
        info = dict(collection=collection, instrument=instrument, creator=creator,
                    name=name, key=pitch, tags=tags)
        source = dict(sourcePath=sample["sourcePath"], sourceUrl=sample.get("downloadUrl", grant["evidenceUrl"]),
                      revision=manifest["source"]["revision"], rootMidi=midi,
                      velocity=[sample["lowVelocity"], sample["highVelocity"]], take=sample["roundRobin"],
                      notices=[grant["evidenceFile"], "ATTRIBUTION.txt"])
        yield sample["file"], sample, info, source


def world(z):
    manifest = json.loads(z.read(WORLD + "/manifest.json"))
    require(manifest["license"] == LICENSE, WORLD)
    mappings = defaultdict(list)
    for name, definition in manifest["definitions"].items():
        sfz = z.read(f"{WORLD}/{name}.sfz")
        require(sha(sfz) == definition["sha256"], name)
        for line in sfz.decode().splitlines():
            fields = dict(re.findall(r"(\w+)=(\S+)", line))
            mappings[fields["sample"]].append(dict(
                key=int(fields["key"]), take=int(fields["seq_position"]),
                velocity=[int(fields["lovel"]), int(fields["hivel"])]))
    # The upstream key chart and folder names disagree for keys 63 and 64.
    # Distinguish these by bank rather than asserting a pitch.
    articulations = [
        "Cajón flamenco 1", "Cajón flamenco 3", "Cajón flamenco 2",
        "Muted bongo", "High bongo", "Low bongo",
        "Slow egg shaker", "Fast egg shaker", "Soft egg shaker", "Tambourine", "Fast tambourine",
        "Hand clap", "Claves", "Castanets", "Conga", "Conga bank 63", "Conga bank 64",
        "Muted conga", "Muted low conga", "Maracas forward", "Maracas backward",
        "Darbuka doom", "Darbuka tak", "Darbuka pa",
    ]
    takes = Counter()
    for path, sample in manifest["files"].items():
        zones = mappings[path]
        key = zones[0]["key"]
        label = articulations[key - 48]
        instrument = next(s for s in ("Cajón", "Bongo", "Egg shaker", "Tambourine", "Clap",
                                      "Claves", "Castanets", "Conga", "Maracas", "Darbuka")
                          if s.lower() in label.lower())
        creator = "Xavimart, Gonzalo & Roberto / FreePats"
        if instrument == "Clap":
            creator = "Roberto / FreePats"
        if instrument in ("Claves", "Conga"):
            creator = "Versilian Studios / FreePats"
        takes[key] += 1
        tags = ["percussion", "acoustic", f"midi {key}"]
        if instrument == "Cajón":
            tags.append("cajon")
        if key == 53:
            tags.extend("soft" if row["velocity"][0] == 1 else "loud" for row in zones)
        info = dict(collection=WORLD, name=f"{label} · Take {takes[key]:02d}",
                    creator=creator, instrument=instrument, tags=tags)
        source = dict(sourcePath=path, sourceUrl=manifest["source"], archiveSha256=manifest["sha256"],
                      mappings=zones, notices=["LICENSE.txt", "README.txt"])
        yield path, sample, info, source


# Compact human labels for the pinned Stargate filenames. Preserve every
# original path separately, including dynamic, microphone and take identifiers.
KIT = {"distkit": "Dist", "sdbkit": "SDB", "synthkit": "Synth",
       "x0xproc1": "X0X 1", "x0xproc2": "X0X 2"}
DRUM = {"clap": "Clap", "crash": "Crash cymbal", "ride": "Ride cymbal", "cymbal": "Cymbal",
        "hatclsd": "Closed hi-hat", "hatopen": "Open hi-hat", "kick": "Kick", "sub-a": "Sub A",
        "claves": "Claves", "cowbell": "Cowbell", "zap": "Zap", "fmperc": "FM percussion",
        "8bit": "8-bit percussion", "rimshot": "Rimshot", "maracas": "Maracas", "snare": "Snare",
        "hitom": "High tom", "lotom": "Low tom", "midtom": "Mid tom"}
FX = {"bowlhit": "Bowl hit", "coinshake1": "Coin shake 1", "coinshake2": "Coin shake 2",
      "glass-hit": "Glass hit", "lid-swirl": "Lid swirl", "thunder": "Thunder",
      "a-dive1": "Guitar dive A 1", "a-dive2": "Guitar dive A 2", "a-harm": "Guitar harmonic A",
      "d-harm": "Guitar harmonic D", "e-harm": "Guitar harmonic E", "stringscrape": "String scrape",
      "cyborganic": "Cyborganic", "spookscape": "Spookscape", "whatsinthere": "What's in there"}
ORCHESTRA = {
    "BDrumNew_hit": "Bass drum", "Snare4_HitSN": "Modern snare hit", "Snare4_rimshot": "Snare rimshot",
    "Snare4_rollSN": "Snare roll", "Snare4_stick": "Snare stick", "Snare4_taps": "Snare taps",
    "Snare4_Xstick": "Snare cross-stick", "alien1_ff": "Alien · Very loud", "alien1_pp": "Alien · Very soft",
    "Anvil_Hit1": "Anvil", "bassdrum_rub1": "Bass drum rub 1", "bassdrum_rub2": "Bass drum rub 2",
    "BellTree_Stroke1": "Bell tree stroke 1", "BellTree_Stroke2": "Bell tree stroke 2",
    "Cowbell1_Hit": "Cowbell", "cymbal-crash1_pp": "Soft crash cymbal", "gongHit_f": "Gong · Loud",
    "gongHit_fff": "Gong · Fortississimo", "LogDrumHi_MedM": "High log drum",
    "Ratchet1-Crank": "Ratchet crank", "Ratchet1-Fast": "Fast ratchet", "Snare2-HitNS": "Orchestral snare",
    "susCymb1-bow-4": "Bowed suspended cymbal", "susCymb1-cresc-Long": "Long cymbal crescendo",
    "zap1": "Zap 1", "zap2": "Zap 2",
}


def stargate_label(sample):
    path = Path(sample["file"])
    stem = path.stem
    _, artist, group, *_ = path.parts
    if artist == "sgossner":
        base = re.split(r"_(?:v\d|rr\d|Sum|Mid)", stem)[0]
        name = ORCHESTRA[base]
        instrument = next((i for i in ("Snare", "Bass drum", "Cymbal", "Gong", "Log drum", "Cowbell")
                           if i.lower() in name.lower()), "Percussion")
        for field, value in re.findall(r"_(v|rr)(\d+)", stem):
            name += (" · Layer " if field == "v" else " · Take ") + value
        return name, instrument, ["acoustic", "orchestral", "percussion", "VCSL" if group == "VCSL" else "VSCO"]
    if artist == "stargate":
        if group == "noise":
            color, variant = stem.split("-")
            return f"{color.title()} noise · {variant.title()}", "Noise", ["synth", "fx"]
        if group == "hats":
            return f"Stargate hi-hat {stem[-1]}", "Hi-hat", ["synth", "drums", "hat"]
        return "Stargate kick " + stem[5:].replace("-", ""), "Kick", ["synth", "drums"]
    if group == "loops":
        title = {"crossed": "Crossed", "voxybeat": "Voxy beat", "metalworx": "Metalworx",
                 "resobeat": "Reso beat", "vocodiver": "Vocodiver"}[stem[4:]]
        return title, "Rhythm", ["loop", "beat", f"{sample['beats']} beats", stem[4:]]
    if group == "drums":
        kit, kind = stem.split("-", 1)
        family = {"claps": "Clap", "cymbals": "Cymbal", "hihats": "Hi-hat", "kicks": "Kick",
                  "percussion": "Percussion", "snares": "Snare", "toms": "Tom"}[path.parent.name]
        return f"{DRUM[kind]} · {KIT[kit]} kit", family, ["drums", "electronic", "synth", kit]
    family = {"found-sounds": "Found sound", "guitar-fx": "Guitar FX", "synth-fx": "Synth FX"}[group]
    return FX[stem], family, ["fx", "field recording" if group == "found-sounds" else "effect", stem]


def stargate(z):
    manifest = json.loads(z.read(STAR + "/MANIFEST.json"))
    for notice in manifest["notices"]:
        require(sha(z.read(STAR + "/" + notice["file"])) == notice["sha256"], notice["file"])
    for sample in manifest["assets"]:
        require(sample["license"] == LICENSE, sample["file"])
        name, instrument, tags = stargate_label(sample)
        info = dict(collection=STAR, name=name, creator=sample["creator"], instrument=instrument, tags=tags)
        if sample["type"] == "loop":
            info.update(kind="loop", bpm=sample["bpm"])
        source = dict(sourcePath=sample["sourcePath"], gitBlob=sample["gitBlob"],
                      revision=manifest["revision"], notices=sample["notices"],
                      sourceUrl=f"{manifest['source']}/blob/{manifest['revision']}/{quote(sample['sourcePath'])}")
        yield sample["file"], sample, info, source


CREDITS = """Shotgun Ninjas Virtual Studio
Sound Vault recording credits

This collection contains 498 unmodified WAV files published under CC0 1.0.
They include alternate takes, velocity layers and synthesized variants.
Read the dedication at https://creativecommons.org/publicdomain/zero/1.0/

Spanish Classical · 38
Roberto recorded and prepared the nylon-string guitar for FreePats.
https://freepats.zenvoid.org/Guitar/acoustic-guitar.html

Growlybass · 36 and Emilyguitar · 52
Karoryfer Lecolds produced both libraries. D. Smolken played Emilyguitar.
Karoryfer confirms CC0 applies to both libraries, including older editions.
https://shop.karoryfer.com/pages/free-samples

World Percussion · 231
Xavimart, Gonzalo and Roberto recorded the hand percussion for FreePats.
Roberto recorded the claps and processed the collection. The conga and
claves recordings come from Versilian Studios' VCSL. The separately
licensed photograph from the original archive is excluded.
https://freepats.zenvoid.org/Percussion/world-and-rare-percussion.html

Stargate · 141
Kevin B. of Fugue State Audio supplied 78 sounds including five loops.
The Stargate DAW team synthesized 11 sounds. The remaining 52 come from
Sam Gossner and Versilian Studios' VCSL and VSCO Community Edition.
https://github.com/stargatedaw/stargate-sample-pack/tree/dbfd6ec52d4ed53b60bdbea5fc6adf295127c027

For each WAV, provenance.json in this folder identifies the artist, original
path, source edition, applicable notices, WAV hash and audio payload hash.
"""


def build(z, output):
    audio = output / "audio"
    credits = output / "credits"
    audio.mkdir()
    credits.mkdir()
    index = list(csv.DictReader(io.StringIO(z.read("Recording-index.csv").decode())))
    remaining = {(r["Collection"], r["Relative path"]): r for r in index}
    require(len(remaining) == len(index) == 498, "Unexpected recording index")
    catalog, sources, notices = [], [], {}
    for folder, rows in [(SPANISH, guitars(z, SPANISH)), (ELECTRIC, guitars(z, ELECTRIC)),
                         (WORLD, world(z)), (STAR, stargate(z))]:
        for file, sample, info, source in rows:
            row = remaining.pop((folder, file))
            wav = z.read(f"{folder}/{file}")
            digest = sha(wav)
            require(digest == sample["sha256"] == row["SHA-256"], file)
            require(len(wav) == sample["bytes"] == int(row["Bytes"]), file)
            pcm_hash, stats = inspect_wav(wav)
            require(pcm_hash == row["PCM payload SHA-256"] and row["License"] == LICENSE, file)
            require(stats["sampleRate"] == sample["sampleRate"]
                    and stats["channels"] == sample.get("channels", 1), file)
            identifier = "rec-" + digest[:16]
            entry = dict(id=identifier, sha256=digest, bytes=len(wav), license=LICENSE, kind="sample")
            catalog.append({**entry, **info, **stats})
            source["notices"] = [f"{folder}/{item}" for item in source["notices"]]
            if folder == STAR:
                source["notices"].append("Stargate/notices/Stargate-README.md")
            for path in source["notices"]:
                if path not in notices:
                    data = z.read(path)
                    filename = re.sub(r"[^a-z0-9.-]+", "-", path.lower())
                    with (credits / filename).open("xb") as notice:
                        notice.write(data)
                    notices[path] = dict(file=filename, sha256=sha(data))
            sources.append(dict(id=identifier, sha256=digest, pcmSha256=pcm_hash,
                                collection=info["collection"], creator=info["creator"], license=LICENSE,
                                archivePath=f"{folder}/{file}", **source))
            with (audio / f"{digest}.wav").open("xb") as dest:
                dest.write(wav)

    require(not remaining and Counter(r["collection"] for r in catalog) == COUNTS, "Unexpected inventory")
    require(sum(r["bytes"] for r in catalog) == 218016153, "Unexpected audio size")
    require(sum(r["kind"] == "loop" for r in catalog) == 5, "Unexpected loop count")
    for entries, field in [(catalog, "id"), (catalog, "name"), (sources, "pcmSha256")]:
        require(len({r[field] for r in entries}) == len(entries), f"Duplicate {field}")
    provenance = dict(version=1, archive="Studio-CC0-Recordings.zip", archiveSha256=ARCHIVE_SHA,
                      processing="Original WAV bytes", notices=notices, recordings=sources)
    (credits / "index.txt").write_bytes(CREDITS.encode())
    (credits / "provenance.json").write_bytes((json.dumps(provenance, ensure_ascii=False, indent=2) + "\n").encode())
    payload = json.dumps(dict(version=1, recordings=catalog), ensure_ascii=False, separators=(",", ":"))
    (output / "catalog-v1.json").write_bytes((payload + "\n").encode())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path, help="New directory for vault/ and recordingManifest.ts")
    args = parser.parse_args()
    require(not args.output.exists(), "Choose a new output directory")
    with args.archive.open("rb") as handle:
        require(hashlib.file_digest(handle, "sha256").hexdigest() == ARCHIVE_SHA, "Unrecognized recording archive")
        with zipfile.ZipFile(handle) as archive, tempfile.TemporaryDirectory(dir=args.output.parent) as tmp:
            stage = Path(tmp) / "staging"
            vault = stage / "vault"
            vault.mkdir(parents=True)
            build(archive, vault)
            digest = sha((vault / "catalog-v1.json").read_bytes())
            pin = f'// Generated by scripts/build-recording-catalog.py\nexport const RECORDING_CATALOG_SHA256 = "{digest}";\n'
            (stage / "recordingManifest.ts").write_bytes(pin.encode())
            stage.rename(args.output)
    print(f"Verified and staged {sum(COUNTS.values())} recordings in {args.output}")
