"""Compare the reviewed external WAVs with prior inventory and sample audio."""
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np
import soundfile as sf

sys.dont_write_bytecode = True
from verify import LOCK, SIZES
from bow.verify import studio, check, sources


def audio_hash(file):
    samples, _ = sf.read(file, always_2d=True)
    mono = samples.mean(axis=1)
    indices = np.flatnonzero(mono)
    check(len(indices) > 0, file)
    clip = mono[indices[0]:indices[-1]+1]
    normalized = (clip / np.max(np.abs(clip)) * 32760).astype("<i2")
    return sha256(normalized.tobytes()).hexdigest()


def compare(folder):
    public = studio / "public"
    path = public / "wind/manifest.json"
    manifest = json.loads(path.read_bytes())
    sources(manifest, path.parent, LOCK, sum(n for n, _, _ in SIZES.values()))
    assets = manifest["assets"]
    comparisons = []
    for file in ["afterglow/Sources.json", "acoustic/MANIFEST.json", "vault/catalog-v1.json",
                 "fret/manifest.json", "forge/manifest.json", "shogun/manifest.json", "bow/manifest.json"]:
        raw = (public/file).read_bytes()
        # Normalize text line endings for an inventory digest portable across Git checkouts.
        text = raw.decode("utf-8").replace("\r\n", "\n")
        hits = [a["source"] for a in assets if
                any(a[k] in text for k in ("sourceSha256", "source", "sha256"))]
        comparisons.append(dict(file=file, textSha256=sha256(text.encode("utf-8")).hexdigest(), matches=hits))
        check(not hits, (file, hits))
    old = list((public / "acoustic").rglob("*.wav"))
    check(len(old) == 36, "Recheck previous acoustic inventory")
    previous = {audio_hash(f) for f in old}
    selected = set()
    for asset in assets:
        wave = folder / asset["source"]
        check(sha256(wave.read_bytes()).hexdigest() == asset["sourceSha256"], wave)
        pin = audio_hash(wave)
        check(pin not in selected and pin not in previous, wave)
        selected.add(pin)
    return dict(sourceCount=len(assets), manifestSha256=sha256(path.read_bytes()).hexdigest(),
                earlierInventories=comparisons, normalizedMonoPCM16=dict(
                    distinct=len(selected), acousticDistinct=len(previous), matches=sorted(selected & previous)))


if __name__ == "__main__":
    report = compare(Path(sys.argv[1]))
    print(json.dumps(report, indent=2))
