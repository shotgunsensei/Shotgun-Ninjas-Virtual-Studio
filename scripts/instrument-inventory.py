"""Audit installed factory and catalog recordings, excluding demos and generated scores."""
import json
import re
import runpy
from collections import Counter
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "artifacts/studio/public"
# A delivery is a particular encoding. A sample zone is not a catalog item.
sources = [
    ("samples/factory/vcsl", "SOURCES.json", "samples", "wav"),
    ("vault", "catalog-v1.json", "recordings", "wav"),
    ("acoustic", "MANIFEST.json", "samples", "wav"),
    ("afterglow", "Processed.json", None, "wav"),
    ("shogun", "manifest.json", "assets", "flac"),
    ("forge", "manifest.json", "assets", "flac"),
    ("fret", "manifest.json", "assets", "flac"),
    ("bow", "manifest.json", "assets", "flac"),
    ("wind", "manifest.json", "assets", "flac"),
    ("hand", "manifest.json", "assets", "flac"),
    ("keys", "manifest.json", "assets", "flac"),
]
counts = {}
deliveries = {}
source_refs = Counter()


def require(condition, message):
    if not condition:
        raise ValueError(message)


for folder, index, field, fmt in sources:
    base = PUBLIC / folder
    raw = (base / index).read_bytes()
    manifest = json.loads(raw)
    rows = manifest[field] if field else manifest
    expected = set()
    total = 0
    for row in rows:
        digest = row["sha256"]
        source = row.get("sourceSha256", row.get("originalHash", digest))
        for value in (digest, source):
            require(re.fullmatch("[a-f0-9]{64}", value), folder)
        if folder.startswith("samples/"):
            file = base / row["file"]
        elif fmt == "wav":
            file = base / "audio" / (digest + ".wav")
        else:
            file = base / (digest + ".flac")
        require(file.resolve().is_relative_to(base.resolve()), str(file))
        require(file not in expected, "Repeated manifest entry " + str(file))
        expected.add(file)
        data = file.read_bytes()
        require(len(data) == row["bytes"] and sha256(data).hexdigest() == digest, str(file))
        require(digest not in deliveries, "Repeated delivery " + digest)
        deliveries[digest] = (folder, source, row)
        source_refs[source] += 1
        total += len(data)
    disk = {f for f in base.rglob("*") if f.suffix.lower() in {".wav", ".flac"}}
    require(disk == expected, "Unindexed assets in " + folder)
    counts[folder] = dict(deliveries=len(rows), bytes=total, indexLfSha256=sha256(raw.replace(b"\r\n", b"\n")).hexdigest())

# Check all keyboard references even on release hosts without audio libraries.
creative = PUBLIC.parent / "src/lib/creative"
keys = json.loads((PUBLIC / "keys/manifest.json").read_bytes())
lock = json.loads((ROOT / "scripts/keys/sources.json").read_bytes())
runtime = json.loads((creative / "keys.json").read_bytes())
mixes = json.loads((creative / "recordedMixes.json").read_bytes())
require(keys["version"] == 1 and keys["codec"] == "flac" and keys["sampleRate"] == 48000, "Keyboard format")
require(set(runtime) == set(keys["banks"]) == {"neon", "Reference"}, "Keyboard catalog")
for name, source, folder, count in (("Reference", "sal", "shogun", 64), ("neon", "vcsl", "keys", 48)):
    edition = lock[source]
    group = keys["banks"][name]
    require(group["source"] == edition["url"], name)
    require(group["optionalMix"] == mixes["shogun" if name == "Reference" else name], name)
    for filename in ("LICENSE", "README.md"):
        digest = sha256((PUBLIC / folder / filename).read_bytes()).hexdigest()
        require(digest == edition["files"][filename], "Source notice " + filename)
        if folder == "keys":
            require(keys["notices"][filename] == digest, "Keyboard notice " + filename)
    selected = [r for r in keys["assets"] if r["bank"] == name]
    require(len(selected) == len(runtime[name]) == count, "Keyboard layers")
    for row, play in zip(selected, runtime[name]):
        require(row["sourceSha256"] == edition["files"][row["source"]] and
                row["license"] == group["license"], "Keyboard original " + row["source"])
        require(play == {field: row[field] for field in ("key", "layer", "channels", "frames", "bytes", "sha256")},
                "Keyboard playback map")
require(keys["previews"] == json.loads((creative / "keysPreviews.json").read_bytes()), "Preview index")
for label in ("dry", "mixed"):
    item = keys["previews"]["neon"][label]
    for preview in (item, item["alternates"]["opus"], item["alternates"]["vorbis"]):
        require(re.fullmatch(r"keys-neon-" + label + r"(?:\.flac|-(?:opus|vorbis)\.ogg)", preview["file"]),
                "Unexpected preview path")
        data = (PUBLIC / "demos" / preview["file"]).read_bytes()
        require(len(data) == preview["bytes"] and sha256(data).hexdigest() == preview["sha256"],
                preview["file"])

# The full upstream takes were also decoded and compared across formats.
# Pin both sides to the exact files. Never infer a new take from a codec change.
known = json.loads((ROOT / "docs/evidence/fret/overlap.json").read_bytes())
pairs = set()
vault_refs = set()
for match in known["overlap"]:
    a, b = deliveries[match["adaptationSha256"]], deliveries[match["vaultSha256"]]
    require(a[0] == "fret" and a[1] == match["originalSha256"] and
            a[2]["bank"] == match["bank"] and b[0] == "vault" and
            b[2]["id"] == match["vaultId"], "Stale pitch overlap evidence")
    require(a[1] not in pairs and b[1] not in vault_refs, "Ambiguous overlap")
    pairs.add(a[1])
    vault_refs.add(b[1])
require(len(pairs) == known["overlapCount"], "Incomplete comparisons")

# Pin the exact report rows to the files just checked. File encodings, complete
# PCM matches and partial attack similarities answer different questions.
audit = runpy.run_path(str(ROOT / "scripts/check-studio-pcm.py"))
base = audit["read"](audit["REPORT"])
extension = audit["read"](audit["HAND_REPORT"])
related = audit["read"](audit["RELATED_REPORT"])
for doc, key in ((base, "EXPECTED"), (extension, "HAND_EXPECTED"), (related, "RELATED_EXPECTED")):
    require(audit["canonical_hash"](doc) == audit[key], "Unexpected PCM evidence " + key)
require(related["fingerprintReport"] == audit["HAND_EXPECTED"], "Stale attack comparison")

rows = base["rows"] + extension["rows"]
require(audit["hand_report"](rows, base) == extension, "Stale PCM comparison")
keyboard = audit["read"](ROOT / "docs/evidence/keys/pcm.json")
require(audit["canonical_hash"](keyboard) == "b7b3bf817522eb2670e6f9dd8a1507361568270958cc5ca93fe81ebb248d198d",
        "Unexpected keyboard source evidence")
rows += keyboard
for field in ("sourceSha256", "deliveredPcm32", "deliveredMono16"):
    require(len({r[audit["FIELDS"].index(field)] for r in rows}) == len(rows), "Repeated " + field)
assets = {row[0]: dict(zip(audit["FIELDS"], row)) for row in rows}
require(len(assets) == len(deliveries) and
        {a["deliveredSha256"] for a in assets.values()} == deliveries.keys(),
        "PCM evidence and shipped files differ")
for name, asset in assets.items():
    group = name.split("/")[0]
    folder, source, _ = deliveries[asset["deliveredSha256"]]
    require(folder == ("samples/factory/vcsl" if group == "factory" else group) and
            source == asset["sourceSha256"], "Stale PCM source " + name)
require({assets[a]["sourceSha256"] for a, _ in extension["matchingSourcePairs"]} == pairs and
        {assets[b]["sourceSha256"] for _, b in extension["matchingSourcePairs"]} == vault_refs,
        "Nylon comparison disagrees with source ledger")

# The left and right channels of the same VCSL take can appear as two mono
# Vault assets. Count those channel confirmations once per Palm Room source.

def matches(group):
    hits = next(g["pairs"] for g in related["groups"] if g["name"] == group)
    return {(p["left"], p["right"]) for p in hits}


mean = matches("Palm Room and World Percussion")
left = matches("Palm Room left channel and Vault congas")
right = matches("Palm Room right channel and Vault congas")
hand_sources = {a for a, _ in left}
mono_edits = {b for _, b in mean}
require(left | right == mean and left.isdisjoint(right) and
        hand_sources == {a for a, _ in right} and
        len(mean) == len(mono_edits) == 2 * len(hand_sources) and
        all(a in assets and b in assets for a, b in mean), "Incomplete channel comparison")

print(json.dumps(dict(
    scope="Indexed WAV and FLAC deliveries across eleven inventories. Includes sampled synthesizers and loops.",
    exclusions="Demos, previews, archive mirrors, kit aliases, patches, alternate mixes, MIDI and arrangements.",
    limits="A mapped file is not a distinct catalog item. Different PCM fingerprints can share a take. Attack comparisons cover selected families and cannot establish the number of independent performances.",
    inventories=counts,
    deliveredFiles=len(deliveries),
    deliveredBytes=sum(i["bytes"] for i in counts.values()),
    mappedFilesOutsideVault=len(deliveries) - counts["vault"]["deliveries"],
    vaultFilesByKind=Counter(row["kind"] for folder, _, row in deliveries.values() if folder == "vault"),
    deliveredFilesBySourceLicense=Counter(a["license"] for a in assets.values()),
    exactSourceReferences=len(source_refs),
    distinctSourcePcm32=len({a["sourcePcm32"] for a in assets.values()}),
    distinctNormalizedSourceMono16=len({a["sourceMono16"] for a in assets.values()}),
    keyboardPcmEvidence="docs/evidence/keys/pcm.json",
    exactNylonSourcePcmPairs=len(pairs),
    sourcePcmEvidence="docs/evidence/hand/pcm-fingerprints.json",
    likelySharedCongaTakes=dict(
        palmRoomStereoSources=len(hand_sources),
        vaultMonoEdits=len(mono_edits),
        evidence="docs/evidence/hand/pcm-related.json",
    ),
), indent=2))
