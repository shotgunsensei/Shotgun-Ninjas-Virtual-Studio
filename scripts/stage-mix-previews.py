"""Package excerpts from STUDIO_MIX_REPORT exports. No downloads or private audio."""
from pathlib import Path
import hashlib
import json
import sys

import numpy as np
import soundfile as sf

studio = Path(__file__).resolve().parents[1] / "artifacts/studio"
output = studio / "public/demos"
report = Path(sys.argv[1])
previews = {}
for family, title, source in [
    ("piano", "Glass Steps", "shogun"),
    ("drums", "Iron Gate", "forge"),
]:
    manifest = json.loads((studio / "public" / source / "manifest.json").read_bytes())
    pair = {}
    for sound in ["dry", "mixed"]:
        wav = report / f"{family}-{sound}.wav"
        samples, rate = sf.read(wav)
        assert len(samples) >= 6 * rate and samples.shape[1] == 2
        excerpt = samples[:6 * rate].copy()
        assert 0.02 < np.max(np.abs(excerpt)) < 1
        excerpt[-rate // 4:] *= np.linspace(1, 0, rate // 4)[:, None]
        target = output / f"{family}-{sound}.flac"
        credit = ("Lars Muldjord / Roberto / FreePats, MuldjordKit 2020-10-18, CC BY 4.0"
                  if family == "drums" else "Alexander Holm, Salamander Grand Piano v3, SFZ by kinwie, CC BY 3.0")
        url = manifest.get("url", manifest["license"])
        with sf.SoundFile(target, "w", samplerate=rate, channels=2, subtype="PCM_16") as out:
            out.title = f"{title} ({sound})"
            out.artist = "Shotgun Ninjas Virtual Studio"
            out.copyright = f"Source samples: {credit}. {url}"
            out.comment = ("Trimmed and remapped, arranged and rendered for this preview. "
                           f"https://shotgunninjas.studio/{source}/manifest.json")
            out.write(excerpt)
        with sf.SoundFile(target) as read:
            assert credit in read.copyright and url in read.copyright
            assert read.frames == len(excerpt)
        data = target.read_bytes()
        assert len(data) < 2_000_000
        peaks = [int(round(100 * np.max(np.abs(part)))) for part in np.array_split(excerpt, 80)]
        pair[sound] = dict(file=target.name, bytes=len(data), frames=len(excerpt), sampleRate=rate,
                           sha256=hashlib.sha256(data).hexdigest(), peaks=peaks)
    assert pair["dry"]["sha256"] != pair["mixed"]["sha256"]
    previews[family] = dict(title=title, source=source, mix=manifest["optionalMix"]["name"], **pair)
index = studio / "src/lib/creative/mixPreviews.json"
index.write_text(json.dumps(previews, indent=2) + "\n", encoding="utf-8", newline="\n")
print("Encoded bytes", sum(previews[f][s]["bytes"] for f in previews for s in ("dry", "mixed")))
