"""Build dry SFZ editions from the exact two printed Studio projects, offline."""
from base64 import b64decode
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
import wave
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[2]
public = root / "artifacts/studio/public"
base = Path(sys.argv[1]).resolve()
if base.is_relative_to(root):
    raise ValueError("Select the external folder containing Studio-Listening")
bank = json.loads((public / "keys/manifest.json").read_bytes())
piano = json.loads((public / "shogun/manifest.json").read_bytes())
result = {}
for profile, count, edition in [("Reference", 80, "Shogun-Grand-Reference"), ("neon", 48, "Neon-Keys")]:
    data = json.loads((base / "Studio-Listening" / (profile + ".snproj.json")).read_bytes())
    song = data["project"]
    instrument = song["tracks"][0]["sampleInstrument"]["definition"]
    rows = [row for row in bank["assets"] if row["bank"] == profile]
    if profile == "Reference":
        rows += [row for row in piano["assets"] if row["layer"] == 0]
    assert len(data["sources"]) == len(instrument["zones"]) == len(rows) == count
    lock = {item["sha256"]: item for item in rows}
    indexes = {row["blobKey"]: row["mediaIndex"] for row in song["samples"]}
    by_id = {a["id"]: a for a in instrument["assets"]}
    target = base / edition
    target.mkdir(exist_ok=True)
    contents = []
    assets = []
    source = bank["banks"][profile]
    lines = ["// " + source["name"] + " / " + source["creator"],
             "// " + source["original"] + " / " + source["license"] + " / see CREDITS.txt",
             "<global> loop_mode=no_loop"]
    for zone in instrument["zones"]:
        asset = by_id[zone["sampleId"]]
        filename = asset["path"]
        if not re.fullmatch(r"[a-f0-9]{64}\.wav", filename):
            raise ValueError("Unexpected sample path")
        row = lock.pop(filename[:-4])
        entry = data["sources"][indexes[asset["blobKey"]]]
        wav = b64decode(entry["base64"], validate=True)
        assert len(wav) == entry["bytes"] == asset["bytes"]
        assert row["key"] == zone["rootNote"] and (row["layer"] == 0) == (zone["trigger"] == "release")
        assert zone["tuneCents"] == 0 and zone["envelope"] == {"release": .35}
        f = target / filename
        f.write_bytes(wav)
        with wave.open(str(f), "rb") as w:
            assert w.getnframes() == row["frames"] and w.getframerate() == 48000
            assert w.getnchannels() == row.get("channels", 2) and w.getsampwidth() == 2
        contents.append(f)
        assets.append({"file": filename, "sha256": sha256(wav).hexdigest(), "bytes": len(wav),
                       "original": row["source"], "sourceSha256": row["sourceSha256"],
                       "deliveryFlacSha256": row["sha256"], "layer": row["layer"], "zone": zone})
        lines.append(f'<region> sample={filename} lokey={zone["lowKey"]} hikey={zone["highKey"]} '
                     f'pitch_keycenter={zone["rootNote"]} lovel={zone["lowVelocity"]} hivel={zone["highVelocity"]} '
                     f'volume={zone["gainDb"]} trigger={zone["trigger"]} ampeg_release=0.35')
    assert not lock
    sfz = target / (edition + ".sfz")
    sfz.write_text("\n".join(lines)+"\n", encoding="utf8", newline="\n")
    contents.append(sfz)
    manifest = {k:source[k] for k in ("name", "creator", "original", "source", "license", "url")}
    manifest.update(version=1, sampleRate=48000, codec="PCM16 WAV", assets=assets,
                    sfzSha256=sha256(sfz.read_bytes()).hexdigest(), changes=bank["changes"]+" Decoded to PCM WAV.")
    credit = ("Shotgun Ninjas Virtual Studio / " + source["name"] + "\n\n"
              "Extract the complete folder. In Advanced choose a melodic track and open the multisample import. "
              "Choose the .sfz file, then its containing folder or the included WAV files. "
              "Importing replaces the selected track's instrument. Use a new track and keep your existing project backup. "
              "Use the separate Studio project for the original study.\n\n"
              + source["original"] + " by " + source["creator"] + "\n" + source["source"] + "\n"
              + source["license"] + "  " + source["url"] + "\n" + manifest["changes"] +
              "\nThe file stems identify the verified delivery FLACs. See manifest.json for the WAV digests. "
              "Keep the attribution and changes with the recordings.\n")
    folder = "shogun" if profile == "Reference" else "keys"
    for name, payload in {"CREDITS.txt": credit.encode(), "manifest.json": (json.dumps(manifest, indent=2)+"\n").encode(),
                          "LICENSE": (public / folder / "LICENSE").read_bytes(),
                          "Upstream.md": (public / folder / "README.md").read_bytes()}.items():
        path = target / name
        path.write_bytes(payload)
        contents.append(path)
    archive = base / (edition + ".zip")
    with ZipFile(archive, "w", ZIP_DEFLATED, compresslevel=4) as z:
        for f in contents:
            z.write(f, edition + "/" + f.name)
    with ZipFile(archive) as z:
        assert z.testzip() is None and len(z.namelist()) == len(contents)
        for f in contents:
            assert z.read(edition + "/" + f.name) == f.read_bytes()
    result[edition] = dict(wavs=count, bytes=archive.stat().st_size,
                           sha256=sha256(archive.read_bytes()).hexdigest(), sfzSha256=manifest["sfzSha256"])
print(json.dumps(result, indent=2))
