"""Build two Studio SFZ banks from the reviewed FreePats archive (Python 3.12+, bsdtar)."""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import wave

URL = "https://github.com/freepats/world-percussion/releases/download/2020-09-05/WorldPercussion-SFZ+WAV-20200905.7z"
SHA256 = "71a17639bd1884e9a1698de6f801770931e848e41b99a35aa6763f5a876663b2"
LICENSE = "https://creativecommons.org/publicdomain/zero/1.0/"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def stage(source, destination):
    credits = (source / "README.txt").read_text(encoding="utf-8")
    if LICENSE not in credits:
        raise ValueError("Missing CC0 notice")
    mapping = (source / "WorldPercussion 20200905.sfz").read_text(encoding="utf-8")
    banks = {"World-48-58": [], "World-59-71": []}
    files = {}
    pcm_hashes = set()
    for group in mapping.split("<group>")[1:]:
        header, *regions = group.split("<region>")
        settings = dict(re.findall(r"(\w+)=(\d+)", header))
        key = int(settings["key"])
        low, high = settings.get("lovel", "1"), settings.get("hivel", "127")
        bank = banks["World-48-58" if key <= 58 else "World-59-71"]
        for position, region in enumerate(regions, 1):
            sample = re.search(r"sample=(.+)", region)[1].strip()
            if not sample.startswith("samples/") or not sample.endswith(".wav") or ".." in sample:
                raise ValueError(sample)
            bank.append(f"<region> key={key} lovel={low} hivel={high} seq_length={len(regions)} "
                        f"seq_position={position} loop_mode=one_shot sample={sample}")
            if sample in files:
                continue
            data = (source / sample).read_bytes()
            with wave.open(str(source / sample)) as wav:
                frames = wav.getnframes()
                pcm = wav.readframes(frames)
                pcm_hash = digest(pcm)
                if (not any(pcm) or pcm_hash in pcm_hashes or wav.getnchannels() != 1
                        or len(pcm) != frames * wav.getsampwidth()):
                    raise ValueError(f"Invalid or repeated PCM in {sample}")
                pcm_hashes.add(pcm_hash)
                files[sample] = dict(bytes=len(data), sha256=digest(data), pcmSha256=pcm_hash,
                                     frames=frames, sampleRate=wav.getframerate(), bits=8 * wav.getsampwidth())
    if len(files) != 231 or [len(bank) for bank in banks.values()] != [123, 112]:
        raise ValueError("Unexpected instrument inventory")
    destination.mkdir(parents=True, exist_ok=False)
    for name in [*files, "LICENSE.txt", "README.txt"]:
        (destination / name).parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(source / name, destination / name)
    definitions = {}
    for name, bank in banks.items():
        data = ("\n".join(bank) + "\n").encode()
        (destination / f"{name}.sfz").write_bytes(data)
        definitions[name] = dict(zones=len(bank), sha256=digest(data))
    manifest = dict(source=URL, sha256=SHA256, license="CC0-1.0", definitions=definitions, files=files)
    (destination / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    (destination / "START-HERE.txt").write_text(
        "FreePats World percussion 2020-09-05 | CC0-1.0\n" + URL + "\n" + LICENSE + "\n\n"
        "Unzip first. In Advanced, select a piano track and choose Import SF2 or SFZ.\n"
        "Choose one SFZ file and the folder containing both SFZ files and samples.\n"
        "Use two tracks for the full set. See README.txt for MIDI keys and credits.\n"
        "48-58 covers cajon, bongo, shaker and tambourine. 59-71 covers clap, claves,\n"
        "castanets, congas, maracas and darbuka. Key 53 splits velocity at 55/56.\n\n"
        "Adapted mappings use one-shot playback and cycle takes in file order instead\n"
        "of random selection. 235 zones share 231 unmodified WAV files. The separately\n"
        "licensed photo mentioned in the upstream README is excluded.\n", encoding="utf-8", newline="\n")
    print(f"{len(files)} distinct recordings", definitions)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help=URL)
    parser.add_argument("output", type=Path, help="New directory outside the repository")
    args = parser.parse_args()
    if digest(args.archive.read_bytes()) != SHA256:
        raise SystemExit("Expected the reviewed FreePats WorldPercussion 20200905 archive")
    with TemporaryDirectory() as tmp:
        subprocess.run([shutil.which("bsdtar") or "tar", "-xf", str(args.archive.resolve()), "-C", tmp], check=True)
        stage(Path(tmp) / "WorldPercussion SFZ+WAV-20200905", args.output)
