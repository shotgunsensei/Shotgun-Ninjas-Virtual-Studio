"""Opt-in release check for the Afterglow study. Uses the Python standard library."""
import base64
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
import wave
from zipfile import ZipFile
import zlib

root = Path(__file__).resolve().parents[2]
archive = root/"artifacts/studio/public/downloads/afterglow-1.zip"
assert archive.stat().st_size <= 48*1024**2
assert sha256(archive.read_bytes()).hexdigest() == "0992a8beead6e6252696cff829aaba7c1742013d2b57a760084fb91e4ae55a44"
upstream = "https://raw.githubusercontent.com/sgossner/VSCO-2-CE/440300901dfe9275fd84e0b7763af1f8443ae62e/"
with ZipFile(archive) as z:
    files = z.namelist()
    assert len(files) == len(set(files)) == 14
    assert sum(f.file_size for f in z.infolist()) < 64*1024**2
    assert all(f.endswith((".html", ".json", ".txt")) and ".." not in f and not f.startswith("/") for f in files)
    hashes = dict(line.split("  ", 1)[::-1] for line in z.read("SHA256SUMS.txt").decode().splitlines())
    assert set(hashes) == set(files)-{"SHA256SUMS.txt"}
    for name, digest in hashes.items():
        assert sha256(z.read(name)).hexdigest() == digest
    assert z.read("Afterglow.html").replace(b"\r\n", b"\n") == (Path(__file__).parent/"Afterglow.html").read_bytes().replace(b"\r\n", b"\n")
    originals = {r["source"]: r for r in json.loads(z.read("Notices/Sources.json"))}
    assert len(originals) == 43
    assert originals[upstream+"LICENSE"]["sha256"] == hashes["Notices/CC0-1.0.txt"]
    for name in ["Info", "MappingChart"]:
        assert originals[upstream+"Keys/Upright%20Piano/"+name+".txt"]["sha256"] == hashes[
            "Notices/" + ("Ivy Audio" if name == "Info" else name) + ".txt"]
    catalog = json.loads(z.read("Notices/Processed.json"))
    assert len(catalog) == len({r["sha256"] for r in catalog}) == len({r["originalHash"] for r in catalog}) == 40
    for item in catalog:
        url = item["source"]
        assert url.startswith((upstream+"Keys/Upright%20Piano/Player_", upstream+"Strings/Cello%20Section/spic/spic_"))
        assert item["license"] == "CC0-1.0" and originals[url]["sha256"] == item["originalHash"]
    for title, notes in [("Winter Lanterns", 104), ("Midnight Shuffle", 176)]:
        doc = json.loads(z.read("Scores/"+title+".compact.snproj.json"))
        p = doc["project"]
        assert doc["version"] == 3 and len(doc["sources"]) == len(p["samples"]) == 40
        assert len(p["tracks"]) == 2 and p["bars"] == 8
        assert sum(len(c["notes"]) for t in p["tracks"] for c in t["noteClips"]) == notes
        for s in p["samples"]:
            src = doc["sources"][s["mediaIndex"]]
            wav = base64.b64decode(src["base64"], validate=True)
            row = next(r for r in catalog if r["name"] == s["name"])
            assert sha256(wav).hexdigest() == row["sha256"]
            assert row["bytes"] == src["bytes"] == len(wav)
            assert src["checksum"] == "%08x"%zlib.adler32(("audio/wav"+src["base64"]).encode())
            with wave.open(BytesIO(wav)) as stream:
                assert stream.getsampwidth() == 2 and stream.getframerate() == 44100
                assert stream.getnchannels() == 2 and stream.getnframes() == row["frames"]
        for track, count in zip(p["tracks"], [14, 26]):
            instrument = track["sampleInstrument"]["definition"]
            zones = instrument["zones"]
            assert len(zones) == len(instrument["assets"]) == count
            for key in range(128):
                for velocity in (1, 80, 81, 127):
                    assert sum(z["lowKey"] <= key <= z["highKey"] and
                               z["lowVelocity"] <= velocity <= z["highVelocity"] for z in zones) == 1
    # Reuse the pinned portable score. Only the selected bank is fetched
    # during a Studio import, without downloading or unpacking the archive.
    public = archive.parent.parent / "afterglow"
    write = "--write-banks" in sys.argv
    def match(destination, data):
        if write and not destination.exists():
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(data)
        assert destination.read_bytes() == data, destination

    for name in ("CC0-1.0.txt", "Ivy Audio.txt", "MappingChart.txt", "Sources.json", "Processed.json"):
        match(public/name, z.read("Notices/"+name))
    rows = []
    for kind, track in zip(("upright", "spiccato"), p["tracks"]):
        for zone in track["sampleInstrument"]["definition"]["zones"]:
            sample = next(s for s in p["samples"] if s["name"] == zone["sampleId"])
            data = base64.b64decode(doc["sources"][sample["mediaIndex"]]["base64"], validate=True)
            digest = sha256(data).hexdigest()
            match(public/"audio"/(digest+".wav"), data)
            rows.append(dict(instrument=kind, rootMidi=zone["rootNote"], lowMidi=zone["lowKey"],
                             highMidi=zone["highKey"], lowVelocity=zone["lowVelocity"],
                             highVelocity=zone["highVelocity"], release=zone["envelope"]["release"],
                             bytes=len(data), sha256=digest))
    assert len({r["sha256"] for r in rows}) == len(list((public/"audio").glob("*.wav"))) == 40
    match(root/"artifacts/studio/src/lib/creative/afterglow.json",
          (json.dumps(rows, separators=(",", ":"))+"\n").encode())
print("Verified both scores, two standalone banks, 40 distinct recordings, credits and editable patch kit.")
