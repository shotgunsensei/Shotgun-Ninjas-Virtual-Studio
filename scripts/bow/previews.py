"""Prepare original excerpts from Chromium's STUDIO_BOW_REPORT directory."""
from pathlib import Path
import json
import hashlib
import sys

import numpy as np
import soundfile as sf

studio = Path(__file__).resolve().parents[2] / "artifacts/studio"


def prepare(family, names):
    report = Path(sys.argv[1])
    manifest = studio / f"public/{family}/manifest.json"
    data = json.loads(manifest.read_bytes())
    mixes = json.loads((studio / "src/lib/creative/recordedMixes.json").read_bytes())
    previews = {}
    for name in names:
        facts = json.loads((report / (name + ".json")).read_bytes())
        pair = dict(title=facts["study"], source=name, mix=mixes[name]["name"])
        credit = data["edition"]
        for sound in ["dry", "mixed"]:
            waves, rate = sf.read(report / f"{name}-{sound}.wav")
            excerpt = waves[:6 * rate].copy()
            if excerpt.shape != (6 * rate, 2) or not .02 < np.max(np.abs(excerpt)) < 1:
                raise ValueError("Invalid listening excerpt")
            excerpt[-rate // 4:] *= np.linspace(1, 0, rate // 4)[:, None]
            target = studio / "public/demos" / f"{family}-{name}-{sound}.flac"
            with sf.SoundFile(target, "w", samplerate=rate, channels=2, subtype="PCM_16") as out:
                out.title = f"{facts['study']} ({sound})"
                out.artist = "Shotgun Ninjas Virtual Studio"
                out.copyright = "CC0 source recordings · " + credit
                out.comment = f"Selected and remapped · https://shotgunninjas.studio/{family}/manifest.json"
                out.write(excerpt)
            encoded = target.read_bytes()
            peaks = [int(round(100 * np.max(np.abs(part)))) for part in np.array_split(excerpt, 80)]
            pair[sound] = dict(file=target.name, bytes=len(encoded), frames=len(excerpt), sampleRate=rate,
                               sha256=hashlib.sha256(encoded).hexdigest(), peaks=peaks)
        previews[name] = pair
    data["previews"] = previews
    data["optionalMixes"] = {k: mixes[k] for k in names}
    for path, item in [(manifest, data), (studio/f"src/lib/creative/{family}Previews.json", previews)]:
        path.write_text(json.dumps(item, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    prepare("bow", ["violin", "viola", "cello", "bass"])
