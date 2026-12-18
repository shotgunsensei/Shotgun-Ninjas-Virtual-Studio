"""Audit installed factory and catalog recordings, excluding demos and generated scores."""
import json
import re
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
]
counts = {}
deliveries = {}
performance_refs = Counter()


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
        performance_refs[source] += 1
        total += len(data)
    require(set(base.rglob("*." + fmt)) == expected, "Unindexed assets in " + folder)
    counts[folder] = dict(deliveries=len(rows), bytes=total, indexLfSha256=sha256(raw.replace(b"\r\n", b"\n")).hexdigest())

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
print(json.dumps(dict(
    scope="Indexed WAV and FLAC deliveries only. Excludes demos, patches, MIDI and arrangements.",
    limits="Source hashes when known, delivery hashes otherwise. Other edits may share a performance. This is not a count of unique sounds or catalog items.",
    inventories=counts,
    deliveredFiles=len(deliveries),
    deliveredBytes=sum(i["bytes"] for i in counts.values()),
    exactSourceReferences=len(performance_refs),
    documentedReusedPerformances=len(pairs),
    upperBoundAfterKnownOverlap=len(performance_refs) - len(pairs - vault_refs),
), indent=2))
