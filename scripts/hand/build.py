"""Stage Palm Room from the external VCSL tree with upstream notices intact.

Run python scripts/hand/build.py PATH_TO_VCSL. The reviewed source paths and
hashes are in public/hand/manifest.json. The edition is shared with the factory.
"""
from pathlib import Path
from hashlib import sha1, sha256
from tempfile import TemporaryDirectory
import json
import sys

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

sys.dont_write_bytecode = True
from verify import check, fingerprints, index, mapping, measure, previous, root, sources


def original(path, blob, pin):
    data = path.read_bytes()
    check(sha1(f"blob {len(data)}\0".encode() + data).hexdigest() == blob and
          sha256(data).hexdigest() == pin, "Wrong VCSL source " + str(path))
    return data


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf8", newline="\n")


def build(source_dir, manifest):
    assets = sources(manifest)
    known = previous()
    notices = {}
    for source, name in [("LICENSE", "LICENSE.txt"), ("README.md", "README.txt")]:
        notices[name] = original(source_dir / source, manifest["noticeSources"][source],
                                  manifest["notices"][name])
    for item in assets:
        path = source_dir / item["source"]
        data = original(path, item["sourceBlobSha1"], item["sourceSha256"])
        check(len(data) == item["sourceBytes"], "Incorrect size")
        marks = [item["sourceSha256"], *fingerprints(path)]
        check(not known.intersection(marks), "Prior or duplicate recording " + item["source"])
        known.update(marks)

    with TemporaryDirectory() as tmp:
        out = Path(tmp)
        rms = []
        for item in assets:
            path = source_dir / item["source"]
            audio, rate = sf.read(path, always_2d=True)
            check(rate == 44100 and audio.shape[1] == 2 and sf.info(path).subtype == "PCM_16", path)
            stereo = resample_poly(audio, 160, 147, axis=0)
            # Place the first 5% transient just beyond the player's 2 ms
            # attack. Preserve the natural decay and the stereo image.
            power = np.max(np.abs(stereo), axis=1)
            offset = int(np.argmax(power >= .05 * power.max())) - 110
            end = int(np.flatnonzero(power)[-1]) + 1
            aligned = np.pad(stereo[max(offset, 0):end], ((max(0, -offset), 0), (0, 0)))
            aligned[:8] *= np.linspace(0, 1, 8)[:, None]
            aligned[-288:] *= np.linspace(1, 0, 288)[:, None]
            aligned *= 10 ** (6 / 20)
            check(len(aligned) >= 24000 and np.max(np.abs(aligned)) < .98, path)
            target = out / "hit.flac"
            sf.write(target, aligned, 48000, subtype="PCM_16")
            encoded = target.read_bytes()
            digest = sha256(encoded).hexdigest()
            check(digest not in known, "Repeated delivery")
            known.add(digest)
            item.update(offset48=offset, frames=len(aligned), bytes=len(encoded), sha256=digest)
            signal, _ = sf.read(target, frames=24000)
            rms.append(float(10 * np.log10(np.mean(signal ** 2))))
            target.rename(out / (digest + ".flac"))

        # The SFZ player already scales the velocity. Keep a 1 dB upward step
        # at each split and some natural difference between the two takes.
        for start in range(0, len(assets), 2):
            mean = (rms[start] + rms[start + 1]) / 2
            for n in (start, start + 1):
                relative = max(-.25, min(.25, rms[n] - mean))
                trim = round(-33 + assets[n]["layer"] + relative - rms[n], 2)
                check(-12 <= trim <= 20, ("Trim", trim, assets[n]["source"]))
                assets[n]["trimDb"] = trim
        measure(assets, out)
        rows = [{k: a[k] for k in mapping} for a in assets]
        total = sum(r["bytes"] for r in rows)
        pcm = sum(r["frames"] for r in rows) * 8
        check(total < 5 * 1024**2 and pcm + 1024 * len(rows) <= 48 * 1024**2, "Encoded or PCM limit")
        check(not {p.name for p in root.glob("*.flac")} - {p.name for p in out.glob("*.flac")},
              "Inspect unexpected or changed FLACs before replacing the installed bank")
        root.mkdir(exist_ok=True)
        for filename, data in notices.items():
            (root / filename).write_bytes(data)
        for file in out.glob("*.flac"):
            (root / file.name).write_bytes(file.read_bytes())
        manifest["assets"] = assets
        write_json(root / "manifest.json", manifest)
        write_json(index, rows)
        print(len(rows), "takes", total, "encoded bytes", pcm, "PCM bytes at 48 kHz")


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve(), json.loads((root / "manifest.json").read_bytes()))
