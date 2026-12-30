"""Assemble original Studio renders and editable keyboards outside the release."""
import hashlib
import json
import shutil
import sys
import zipfile
from pathlib import Path

import numpy as np
import soundfile as sf

repo = Path(__file__).resolve().parents[2]
public = repo / "artifacts/studio/public"
work = Path(sys.argv[1]).resolve()
out = work / "Studio-Listening"
if out.is_relative_to(repo):
    raise ValueError("Choose a directory outside the checkout")
out.mkdir(exist_ok=True)
payload = []


def add(name, source=None, body=None):
    p = out / name
    p.parent.mkdir(exist_ok=True, parents=True)
    if source is not None:
        shutil.copyfile(source, p)
    else:
        p.write_text(body, encoding="utf8", newline="\n")
    payload.append(p)
    return p


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def rms(x):
    return float(np.sqrt(np.mean(x ** 2)))


def db(v):
    return float(20 * np.log10(max(v, 1e-12)))


metrics = {}
for name in ["Studio", "Reference", "neon", "Forge", "finger", "nylon", "violin", "ensemble", "strings",
             "neon-dry", "neon-mixed", "Reference-dry", "Reference-mixed"]:
    path = add(name + ".wav", work / ("prints" if "-" in name else "studies") / (name + ".wav"))
    wave, rate = sf.read(path, always_2d=True)
    peak = float(np.max(abs(wave)))
    assert wave.shape[1] == 2 and rate == (44100 if "-" in name else 48000)
    assert np.isfinite(wave).all() and .001 < peak < 1 and rms(wave) > 1e-4, (name, peak)
    row = dict(bytes=path.stat().st_size, sha256=sha(path), frames=len(wave), sampleRate=rate,
               peakDbfs=db(peak), rmsDbfs=db(rms(wave)))
    if name in ("Studio", "Reference"):
        row["lateRmsDbfs"] = db(rms(wave[round(8.6*rate):round(9.15*rate)]))
    if name == "strings":
        row["quietestHoldDbfs"] = db(min(rms(wave[i:i+4800]) for i in range(rate, 6*rate, 4800)))
        assert row["quietestHoldDbfs"] > -60
    if name == "Forge":
        # Compare the same 150 ms of each equal-velocity pair in the opening snare run.
        hits = [wave[round(i*rate*30/98):round(i*rate*30/98)+7200] for i in range(8)]
        row["pairedSnareCorrelation"] = [float(np.corrcoef(a.ravel(), b.ravel())[0,1])
                                          for a,b in zip(hits[::2], hits[1::2])]
        assert all(abs(v) < .999 for v in row["pairedSnareCorrelation"])
    metrics[name] = row
assert metrics["Reference"]["lateRmsDbfs"] > metrics["Studio"]["lateRmsDbfs"] + 10
for name in ("neon", "Reference"):
    for suffix in ("-dry", "-mixed"):
        assert metrics[name + suffix]["frames"] == metrics[name + "-dry"]["frames"]
    assert metrics[name + "-dry"]["sha256"] != metrics[name + "-mixed"]["sha256"]
    project = add(name + ".snproj.json", work / "studies" / (name + ".snproj.json"))
    assert project.stat().st_size > 10_000_000
    json.loads(project.read_bytes())

credits = """Shotgun Ninjas Virtual Studio  /  Listening edition

Extract the whole archive and open index.html locally. To play a keyboard,
save your current work, then use Studio's project import for one of the
.snproj.json files. These are separate editable songs with embedded samples.
Keep these credits with any redistributed excerpts and instruments.

Shogun Grand uses Salamander Grand Piano v3 by Alexander Holm with SFZ
remapping by kinwie, under https://creativecommons.org/licenses/by/3.0/
https://github.com/sfzinstruments/SalamanderGrandPiano/tree/3382bf9496bba2486f5ab0de55a264d1dfc38404
Selected velocities, shortened and faded recordings, PCM16 conversion,
new keyboard mapping and independent recorded hammer releases.

Forge Room uses Lars Muldjord's MuldjordKit as assembled by Roberto for
FreePats, 2020-10-18, under https://creativecommons.org/licenses/by/4.0/
https://github.com/freepats/muldjordkit/releases/tag/2020-10-18
Selected, trimmed, faded, converted and remapped stereo kit with rotating takes.

CC0 1.0 sources under https://creativecommons.org/publicdomain/zero/1.0/
Neon Keys uses VCSL TX81Z FM Piano by Versilian Studios. Solstice uses
VSCO 2 Community Edition by Versilian Studios. Hollow Five uses Karoryfer
Samples Black And Blue Basses v1.002. Cedar Nylon uses the FreePats
Spanish classical guitar by Roberto. The credits directory contains the
edition links, original notices, manifests and hashes. Instrument samples
have been edited and remapped. All studies were rendered through Studio.
"""
add("CREDITS.txt", body=credits)
for bank in ("shogun", "keys", "forge", "bow", "fret"):
    for f in sorted((public / bank).iterdir()):
        if f.is_file() and (f.name in ("LICENSE", "manifest.json") or f.suffix.lower() in (".md", ".txt")):
            add("credits/" + bank + "/" + f.name, f)
add("credits/sources.json", Path(__file__).with_name("sources.json"))
add("index.html", Path(__file__).with_name("listening.html"))
add("measurements.json", body=json.dumps(metrics, indent=2) + "\n")
add("SHA256SUMS.txt", body="".join(f"{sha(p)}  {p.relative_to(out).as_posix()}\n" for p in payload))

archive = out.with_suffix(".zip")
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=4) as z:
    for p in payload:
        z.write(p, p.relative_to(out).as_posix())
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    hashes = z.read("SHA256SUMS.txt").decode().splitlines()
    assert len(hashes) + 1 == len(z.namelist())
    for row in hashes:
        digest, name = row.split("  ", 1)
        assert hashlib.sha256(z.read(name)).hexdigest() == digest
print(json.dumps(dict(files=len(payload), bytes=archive.stat().st_size, sha256=sha(archive),
                      tailDbfs=[metrics[n]["lateRmsDbfs"] for n in ["Studio","Reference"]],
                      snare=metrics["Forge"]["pairedSnareCorrelation"]), indent=2))
