"""Opt-in evaluation with local CC0 stems. No installer, downloads or private audio."""
import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly


public = Path(__file__).resolve().parents[2]/"artifacts/studio/public"
tool = runpy.run_path(str(public/"producer-audio.py"))
parser = argparse.ArgumentParser()
parser.add_argument("--model", type=Path)
args = parser.parse_args()
vault = public/"vault"
catalog = json.loads((vault/"catalog-v1.json").read_text(encoding="utf8"))["recordings"]
rate = 44100
length = 12*rate
keys = np.zeros((length, 2))
bass = np.zeros_like(keys)
drums = np.zeros_like(keys)
truth = []


def place(track, group, field, value, start, seconds, level, pan):
    entry = next(r for r in catalog if r["collection"] == group and r[field] == value)
    assert entry["license"] == "CC0-1.0"
    path = vault/"audio"/(entry["sha256"]+".wav")
    assert sha256(path.read_bytes()).hexdigest() == entry["sha256"]
    take, sr = sf.read(path, always_2d=True)
    take = take.mean(axis=1)
    if sr != rate:
        gcd = math.gcd(sr, rate)
        take = resample_poly(take, rate//gcd, sr//gcd)
    first = round(start*rate)
    take = take[:min(round(rate*seconds), length-first)].copy()
    ramp = min(len(take), 1102)
    take[-ramp:] *= np.linspace(1, 0, ramp)
    take *= level/np.max(np.abs(take))
    track[first:first+len(take)] += take[:, None]*np.array([1-pan, 1+pan])
    if field == "key":
        pitch = 12*(1+int(value[-1]))+"C C# D D# E F F# G G# A A# B".split().index(value[:-1])
        truth.append((pitch, start, start+len(take)/rate))


def gain(reference, raw, estimate):
    ratio = np.sum((reference-raw)**2)/np.sum((reference-estimate)**2)
    return round(float(10*np.log10(ratio)), 2)


def score(events):
    # One match per note, at the correct pitch within 50 ms of the placed onset.
    remaining = list(events)
    offsets = []
    for pitch, start, stop in truth:
        matches = [e for e in remaining if e[0] == pitch and abs(e[1]-start) <= .05]
        if matches:
            nearest = min(matches, key=lambda e: abs(e[1]-start))
            offsets.append(abs(stop-nearest[2]))
            remaining.remove(nearest)
    return dict(expected=len(truth), detected=len(events), matched=len(offsets),
                onset_f1=round(2*len(offsets)/(len(events)+len(truth)), 4),
                median_end_error_ms=round(float(np.median(offsets))*1000, 1) if offsets else None)


chords = [("A1", "A3", "C4", "E4"), ("C3", "G3", "C4", "E4"),
          ("F#1", "A3", "C#4", "E4"), ("A2", "G3", "B3", "D4")]
for i in range(8):
    beat = .75+1.35*i
    low, *chord = chords[i % 4]
    place(bass, "Growlybass", "key", low, beat, 1.1, .15, 0)
    for j, key in enumerate(chord):
        place(keys, "Spanish Classical", "key", key, beat+j*.075, .95, .12, (j-1)*.25)
    for j, piece in enumerate(["Kick", "Hi-hat", "Snare", "Hi-hat"]):
        place(drums, "Stargate", "instrument", piece, beat+j*.3375, .33, .17, j*.05)

music = keys+bass
mix = music+drums
assert np.max(np.abs(mix)) < .95
results = {}
with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    source = folder/"mix.wav"
    sf.write(source, mix, rate, subtype="FLOAT")
    digest = sha256(source.read_bytes()).digest()
    with sf.SoundFile(source) as f:
        tool["process"](f, folder, "separate")
    harmonic = sf.read(folder/"harmonic.wav")[0]
    percussive = sf.read(folder/"percussive.wav")[0]
    results["max_reconstruction_error"] = float(np.max(np.abs(harmonic+percussive-mix)))
    results["harmonic_gain_db"] = gain(music, mix, harmonic)
    results["percussion_gain_db"] = gain(drums, mix, percussive)
    assert results["max_reconstruction_error"] < 5e-7
    assert sha256(source.read_bytes()).digest() == digest
    noisy = mix+np.random.default_rng(182).normal(0, .008, mix.shape)
    sf.write(folder/"hiss.wav", noisy, rate, subtype="FLOAT")
    with sf.SoundFile(folder/"hiss.wav") as f:
        tool["process"](f, folder, "denoise")
    restored = sf.read(folder/"denoised.wav")[0]
    results["hiss_gain_db"] = gain(mix, noisy, restored)
    assert results["hiss_gain_db"] > 0
    if args.model:
        for name, data in [("pitched", music), ("with_drums", mix), ("harmonic", harmonic)]:
            path = folder/(name+"-input.wav")
            sf.write(path, data, rate, subtype="FLOAT")
            with sf.SoundFile(path) as f:
                results[name] = score(tool["transcribe"](f, args.model))
        # A polarity reversal previously cancelled every note on downmix.
        mid = music.mean(axis=1)
        for name, data in [("mono", mid), ("opposite", np.column_stack((mid, -mid)))]:
            sf.write(folder/(name+".wav"), data, rate, subtype="FLOAT")
            with sf.SoundFile(folder/(name+".wav")) as f:
                results[name] = score(tool["transcribe"](f, args.model))
        assert results["opposite"] == results["mono"] and results["mono"]["matched"] > 0
    # Independent pitch and velocity fixtures from the optional Afterglow
    # banks. Always start with noise-only lead-in for the hiss profile.
    library = json.loads((public.parent/"src/lib/creative/afterglow.json").read_text())
    truth.clear()
    chamber = np.zeros_like(music)
    for i in range(8):
        for j, (bank, pitch) in enumerate((("upright", [49, 61, 73][i % 3]),
                                        ("spiccato", [48, 55, 60][i % 3]))):
            pool = [r for r in library if r["instrument"] == bank and
                    r["lowVelocity"] <= (64 if i % 2 else 110) <= r["highVelocity"]]
            row = min(pool, key=lambda r: abs(r["rootMidi"]-pitch))
            path = public/"afterglow/audio"/(row["sha256"]+".wav")
            assert sha256(path.read_bytes()).hexdigest() == row["sha256"]
            take, sr = sf.read(path, always_2d=True)
            assert sr == rate
            take = take[:rate].copy()
            take[-512:] *= np.linspace(1, 0, 512)[:, None]
            take *= .16/np.max(np.abs(take))
            onset = .75 + i*1.35 + .16*j
            first = round(onset*rate)
            chamber[first:first+len(take)] += take
            truth.append((row["rootMidi"], onset, onset+len(take)/rate))
    composite = chamber + drums
    src = folder/"chamber.wav"
    sf.write(src, composite, rate, subtype="FLOAT")
    output = folder/"chamber"
    output.mkdir()
    with sf.SoundFile(src) as f:
        tool["process"](f, output, "separate")
    sustained = sf.read(output/"harmonic.wav")[0]
    hits = sf.read(output/"percussive.wav")[0]
    results["chamber_harmonic_gain_db"] = gain(chamber, composite, sustained)
    results["chamber_percussion_gain_db"] = gain(drums, composite, hits)
    assert np.max(np.abs(sustained + hits - composite)) < 5e-7
    noisy = composite + np.random.default_rng(601).normal(0, .004, composite.shape)
    sf.write(folder/"chamber-noise.wav", noisy, rate, subtype="FLOAT")
    with sf.SoundFile(folder/"chamber-noise.wav") as f:
        tool["process"](f, output, "denoise")
    results["chamber_hiss_gain_db"] = gain(composite, noisy, sf.read(output/"denoised.wav")[0])
    assert results["chamber_hiss_gain_db"] > 0

    damaged = composite.copy()
    # Include first and last samples on either side of processing boundaries.
    indices = np.array([4321, 131071, 190000, 262144, 310008, 393215, 420007, 524288])
    damaged[indices, 0] += .47
    sf.write(folder/"clicks.wav", damaged, rate, subtype="FLOAT")
    with sf.SoundFile(folder/"clicks.wav") as f:
        tool["process"](f, output, "declick")
    fixed = sf.read(output/"declicked.wav")[0]
    assert fixed.shape == damaged.shape
    delta = np.abs(damaged-fixed) > 1e-6
    results["clicks_repaired"] = int(delta[indices, 0].sum())
    results["unchanged_samples_modified"] = int(delta.sum() - delta[indices, 0].sum())
    results["declick_gain_db"] = gain(composite, damaged, fixed)
    assert results["clicks_repaired"] == len(indices) and results["declick_gain_db"] > 10
    assert results["unchanged_samples_modified"] == 0
    if args.model:
        for name, data in [("chamber", chamber), ("chamber_drums", composite),
                           ("chamber_harmonic", sustained)]:
            sf.write(folder/"input.wav", data, rate, subtype="FLOAT")
            with sf.SoundFile(folder/"input.wav") as f:
                results[name] = score(tool["transcribe"](f, args.model))
print(json.dumps(results, indent=2))
