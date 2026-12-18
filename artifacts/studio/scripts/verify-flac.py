"""Independent integer-domain comparison of generated Studio WAV and FLAC.

Needs python-soundfile (libsndfile) and numpy in the test environment only.
Pass the output folder from tests/flac.spec.ts.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import soundfile as sf


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def compare(folder, rate, bits):
    pair = f"mix-{rate}-{bits}"
    wave = folder / f"{pair}.wav"
    flac = folder / f"{pair}.flac"
    info = sf.info(flac)
    source = sf.info(wave)
    if info.format != "FLAC" or source.format != "WAV":
        raise ValueError(f"Incorrect format for {pair}")
    for file in [source, info]:
        if (file.samplerate, file.subtype, file.channels, file.frames) != (rate, f"PCM_{bits}", 2, rate * 3 // 5):
            raise ValueError(f"Incorrect PCM properties for {pair} {file}")
    reference, _ = sf.read(wave, dtype="int32", always_2d=True)
    decoded, _ = sf.read(flac, dtype="int32", always_2d=True)
    if not np.array_equal(reference, decoded):
        raise ValueError(f"{pair} has {np.count_nonzero(reference != decoded)} sample mismatches")
    if not np.any(reference >> (32 - bits) & 255) or np.array_equal(reference[:, 0], reference[:, 1]):
        raise ValueError(f"{pair} lacks distinct stereo or lower bits")
    return dict(
        name=pair, sampleRateHz=rate, bits=bits, channels=2,
        normalized=rate >= 88200, dither=rate in (48000, 96000),
        frames=info.frames, comparedSamples=int(reference.size), mismatches=0,
        wavBytes=wave.stat().st_size, flacBytes=flac.stat().st_size,
        wavSha256=digest(wave), flacSha256=digest(flac),
        decodedPcmS32LeSha256=hashlib.sha256(decoded.astype("<i4").tobytes()).hexdigest(),
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    rows = [compare(args.folder, hz, bits) for bits in (16, 24) for hz in (44100, 48000, 88200, 96000)]
    report = json.dumps({
        "decoder": f"libsndfile {sf.__libsndfile_version__} via python-soundfile {sf.__version__}",
        "source": "Studio tests/flac.spec.ts generated 440 Hz left and 660 Hz right. No recording.",
        "comparedSamples": sum(row["comparedSamples"] for row in rows),
        "mismatches": sum(row["mismatches"] for row in rows),
        "exports": rows,
    }, indent=2) + "\n"
    if args.report:
        with args.report.open("x", encoding="utf-8", newline="\n") as file:
            file.write(report)
    print(report, end="")


if __name__ == "__main__":
    main()
