"""Offline independent validation. Use only locally generated test fixtures."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import scipy
from scipy import signal
import soundfile as sf


def db(value):
    return float(20 * np.log10(value))


def dense_peak(src, factor):
    """Single-stage Kaiser interpolation, with halo on each bounded chunk."""
    radius = 96
    taps = signal.firwin(2 * radius * factor + 1, 1 / factor, window=("kaiser", 10))
    maximum = 0
    for channel in np.atleast_2d(src):
        padded = np.pad(channel.astype(np.float64), 2 * radius)
        for i in range(radius, channel.size + 3 * radius, 8192):
            stop = min(i + 8192, channel.size + 3 * radius)
            block = padded[i - radius:stop + radius]
            dense = signal.resample_poly(block, factor, 1, window=taps)
            middle = dense[radius * factor:(stop - i + radius) * factor]
            maximum = max(maximum, np.abs(middle).max())
    return db(maximum)


def check_pair(root, stem, frames, rate, bits, limit):
    wav, flac = (root / (stem + ext) for ext in (".wav", ".flac"))
    expected, wav_rate = sf.read(wav, dtype="int32")
    decoded, flac_rate = sf.read(flac, dtype="int32")
    assert expected.shape == (frames, 2)
    assert wav_rate == flac_rate == rate
    assert sf.info(wav).subtype == sf.info(flac).subtype == f"PCM_{bits}"
    assert np.array_equal(expected, decoded), f"{stem} decoded samples differ"
    measured = dense_peak(expected.T / 2**31, 32)
    assert limit - 0.6 < measured <= limit, (stem, limit, measured)
    return dict(name=stem, rate=rate, bits=bits, frames=frames, matchedWords=int(decoded.size),
                ceilingDbtp=limit, measuredDbtp=measured,
                sha256={file.name: hashlib.sha256(file.read_bytes()).hexdigest() for file in (wav, flac)})


def verify(root):
    rows = json.loads((root / "phase.json").read_text())
    assert len(rows) == 20
    for case in rows:
        source, limited = np.fromfile(root / (case["name"] + ".f32"), dtype="<f4").reshape(2, case["frames"])
        reference = dense_peak(source, 64)
        output = dense_peak(limited, 64)
        assert abs(reference - db(1.15)) < 0.01
        assert abs(reference - case["inputDbtp"]) < 0.20
        assert case["ceilingDbtp"] - 0.5 < output <= case["ceilingDbtp"], case["name"]
        case.update(measuredInputDbtp=reference, measuredOutputDbtp=output)
    browser = json.loads((root / "browser.json").read_text())
    assert len(browser["measurements"]) == 8
    pairs = []
    for mix in browser["measurements"]:
        rate, bits = mix["sampleRate"], mix["bitDepth"]
        assert mix["progress"] and mix["unchanged"] and mix["same"]
        pairs.append(check_pair(root, f"mix-{rate}-{bits}", rate // 2, rate, bits, -6))
    pairs.append(check_pair(root, "intersample", 48000, 48000, 16, -1))
    pairs.append(check_pair(root, "night-signal-limited", 192000, 48000, 24, -6))
    bypass = root / "night-signal-dry.wav"
    dry, rate = sf.read(bypass)
    assert dry.shape == (192000, 2) and rate == 48000
    dry_peak = dense_peak(dry.T, 32)
    assert dry_peak > -4
    result = dict(browser=browser, scipy=scipy.__version__, libsndfile=sf.__libsndfile_version__,
                  toneFactor=64, renderFactor=32, phases=rows, pairs=pairs,
                  envelope=json.loads((root / "envelope.json").read_text()),
                  intersample=json.loads((root / "intersample.json").read_text()),
                  bypass=dict(measuredDbtp=dry_peak, sha256=hashlib.sha256(bypass.read_bytes()).hexdigest()))
    print(f"Maximum phase-case detector error {max(abs(c['inputDbtp'] - c['measuredInputDbtp']) for c in rows):.4f} dB")
    print(f"Highest phase-case output {max(c['measuredOutputDbtp'] for c in rows):.4f} dBTP")
    print(f"Identical signed sample words {sum(m['matchedWords'] for m in pairs)}")
    print(f"Phase burst {pairs[-2]['measuredDbtp']:.4f} dBTP")
    print(f"Night Signal {dry_peak:.4f} to {pairs[-1]['measuredDbtp']:.4f} dBTP")
    return result


parser = argparse.ArgumentParser()
parser.add_argument("folder", type=Path)
parser.add_argument("--report", type=Path, required=True)
args = parser.parse_args()
out = verify(args.folder)
args.report.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
