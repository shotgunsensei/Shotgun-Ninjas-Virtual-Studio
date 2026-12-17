"""Shotgun Ninjas local audio tools. No server, model downloader or project writes.
Use --help. Requires numpy, scipy and soundfile. Only transcription needs onnxruntime.
"""
import argparse
from contextlib import ExitStack
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import platform
import shutil
import struct
import sys
import tempfile

MODEL = "2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec"
MODEL_BYTES = 230444
RATE, FRAMES, HOP = 22050, 43844, 256


def check(path):
    if not path or not path.is_file() or path.stat().st_size != MODEL_BYTES:
        raise ValueError("Choose the 230,444 byte Basic Pitch ONNX file.")
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != MODEL:
        raise ValueError("Unrecognized model. Refusing to load.")
    return data


def session(path):
    data = check(path)
    import onnxruntime as ort
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = opt.inter_op_num_threads = 1
    return ort.InferenceSession(data, opt, providers=["CPUExecutionProvider"])


def decode_windows(windows):
    """Retain one open onset and peak per key across model boundaries."""
    import numpy as np
    pending = {}
    events = []
    offset = 0

    def finish(pitch, stop):
        start, peak = pending.pop(pitch)
        if stop-start >= 9 and peak >= .60:
            events.append((pitch+21, start*HOP/RATE, stop*HOP/RATE, round(110*min(peak, 1))))

    for raw in windows:
        if raw.ndim != 2 or raw.shape[1] != 88 or not np.isfinite(raw).all():
            raise ValueError("Unexpected note tensor")
        if not len(raw):
            continue
        active = raw >= .35
        for pitch in list(pending):
            if not active[0, pitch]:
                finish(pitch, offset)
        for pitch in np.flatnonzero(active.any(axis=0)).tolist():
            edges = np.flatnonzero(np.diff(np.r_[False, active[:, pitch], False]))
            for a, b in edges.reshape(-1, 2):
                start, peak = pending.get(pitch, (offset+int(a), 0))
                pending[pitch] = start, max(peak, float(raw[a:b, pitch].max()))
                if b < len(raw):
                    finish(pitch, offset+int(b))
        offset += len(raw)
    for pitch in list(pending):
        finish(pitch, offset)
    return sorted(events)


def decode(raw):
    return decode_windows([raw])


def transcription_signal(samples):
    """Avoid cancelling a phase-inverted stereo take during mono analysis."""
    import numpy as np
    mid = samples.mean(axis=1)
    if samples.shape[1] == 2:
        side = (samples[:, 0] - samples[:, 1]) * .5
        if np.sum(side*side) > 16*np.sum(mid*mid):
            return side
    return mid


def note_windows(source, runner):
    """Overlap by half a window and keep the center of each prediction."""
    import numpy as np
    from scipy.signal import resample_poly
    ratio = math.gcd(source.samplerate, RATE)
    hop = 86*HOP
    count = math.ceil(source.frames*RATE/source.samplerate/hop)
    for i in range(count):
        start = i*hop - hop//2
        first = round(start*source.samplerate/RATE)
        source.seek(max(0, first))
        need = math.ceil(FRAMES*source.samplerate/RATE)
        x = transcription_signal(source.read(need+min(0, first), dtype="float32", always_2d=True))
        x = np.pad(x, (max(0, -first), max(0, need+min(0, first)-len(x))))
        x = resample_poly(x, RATE//ratio, source.samplerate//ratio)[:FRAMES]
        raw = runner.run(["StatefulPartitionedCall:1"], {runner.get_inputs()[0].name:x[None,:,None]})[0]
        if raw.shape != (1,172,88):
            raise ValueError("Invalid Basic Pitch result")
        yield raw[0,43:129]


def transcribe(source, model):
    end = source.frames/source.samplerate
    events = decode_windows(note_windows(source, session(model)))
    return [(p,a,min(b,end),v) for p,a,b,v in events if a < end]


def variable(n):
    out = [n & 127]
    while n >= 128:
        n >>= 7
        out.insert(0, 128 | (n & 127))
    return bytes(out)


def midi(notes, bpm):
    # Preserve real time and allow the listener to match the Studio project grid.
    tempo = round(60_000_000 / bpm)
    body = bytearray(b"\x00\xff\x51\x03" + tempo.to_bytes(3, "big"))
    events = []
    for pitch, start, stop, velocity in notes:
        a = round(start*480_000_000/tempo)
        b = max(a+1, round(stop*480_000_000/tempo))
        events += [(a,144,pitch,velocity),(b,128,pitch,0)]
    last = 0
    for tick, status, note, vel in sorted(events):
        body.extend(variable(tick-last) + bytes([status,note,vel]))
        last = tick
    body.extend(b"\x00\xff\x2f\x00")
    return b"MThd"+struct.pack(">IHHH",6,0,1,480)+b"MTrk"+struct.pack(">I",len(body))+body


def separate(x, profile=None):
    """Stereo-linked soft masks on original phase. No learned parameters."""
    import numpy as np
    from scipy import signal, ndimage
    cfg = dict(nperseg=2048, noverlap=1536)
    bins = signal.stft(x.T, **cfg)[2]
    level = np.sqrt((np.abs(bins)**2).mean(axis=0))
    if profile is None:
        stable = ndimage.median_filter(level, size=(1,17))**2
        burst = ndimage.median_filter(level, size=(17,1))**2
        gain = stable / (stable+burst+1e-16)
    else:
        gain = np.clip(1-profile/(level**2+1e-16), .12, 1)
    return signal.istft(bins*gain, **cfg)[1].T[:len(x)]


def repair_clicks(x):
    """Interpolate isolated one-sample outliers. Never chain adjacent edits."""
    import numpy as np
    from scipy.ndimage import median_filter
    left = x[1:-1] - x[:-2]
    right = x[2:] - x[1:-1]
    # Both jumps must dwarf nearby slopes and point in opposite directions.
    # Protect transients with a sustained step, edge samples and other channels.
    local = median_filter(np.abs(np.diff(x, axis=0)), size=(15, 1))
    limit = np.maximum(.055, 14 * np.maximum(local[1:], local[:-1]))
    change = ((left * right < 0) & (np.minimum(np.abs(left), np.abs(right)) > limit)
              & (np.abs(left + right) < .18 * np.minimum(np.abs(left), np.abs(right))))
    adjacent = np.zeros_like(change)
    adjacent[1:] |= change[:-1]
    adjacent[:-1] |= change[1:]
    out = x.copy()
    out[1:-1] = np.where(change & ~adjacent, .5 * (x[:-2] + x[2:]), x[1:-1])
    return out


def process(source, folder, action):
    import numpy as np
    import soundfile as sf
    rate = source.samplerate
    names = {"separate": ["harmonic", "percussive"], "denoise": ["denoised"],
             "declick": ["declicked"]}[action]
    profile = None
    if action == "denoise":
        from scipy.signal import stft
        if source.frames < rate:
            raise ValueError("Need a half second of noise alone before the sound.")
        noise = source.read(rate//2, always_2d=True, dtype="float32")
        profile = (np.abs(stft(noise.T,nperseg=2048,noverlap=1536)[2])**2).mean(axis=(0,2))[:,None]
    with ExitStack() as stack:
        writers = [stack.enter_context(sf.SoundFile(folder/(name+".wav"), "x", rate,
                   source.channels, subtype="PCM_24")) for name in names]
        # Context covers the median filter support and the STFT window at both seams.
        edge = 8192
        step = 131072
        for first in range(0,source.frames,step):
            before = min(edge, first)
            source.seek(first-before)
            x = source.read(step+before+edge, always_2d=True, dtype="float32")
            count = min(step,source.frames-first)
            padded = np.pad(x, ((edge-before, max(0, count+before+edge-len(x))),(0,0)))
            processed = repair_clicks(padded) if action == "declick" else separate(padded, profile)
            stable = processed[edge:edge+count]
            if action == "declick":
                for boundary in (0, source.frames-1):
                    if first <= boundary < first+count:
                        stable[boundary-first] = x[before+boundary-first]
            for dest, block in zip(writers, [stable, x[before:before+count]-stable]):
                if not np.isfinite(block).all() or np.max(np.abs(block)) >= 1:
                    raise ValueError("Risk of output clipping. Reduce input level and retry.")
                dest.write(block)
    return names


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["status","transcribe","separate","denoise","declick"])
    parser.add_argument("wav", type=Path, nargs="?")
    parser.add_argument("--model", type=Path, help="Owner-supplied Basic Pitch ONNX, 230444 bytes")
    parser.add_argument("--bpm", type=int, default=120)
    parser.add_argument("--out", type=Path, default=Path.cwd())
    a = parser.parse_args()
    if a.action == "status":
        print(json.dumps(dict(cpu=platform.machine(), logical_cores=os.cpu_count(), bits=8*struct.calcsize("P"),
              free_bytes=shutil.disk_usage(a.out).free, model_bytes=MODEL_BYTES, sha256=MODEL,
              installed={k:importlib.util.find_spec(k) is not None for k in ["numpy","scipy","soundfile","onnxruntime"]},
              verified=bool(check(a.model)) if a.model else False),indent=2))
        return
    if not a.wav or not a.wav.is_file() or not 20 <= a.bpm <= 400:
        parser.error("Choose a local WAV and a tempo between 20 and 400 BPM.")
    if sys.maxsize <= 2**32:
        raise ValueError("Requires 64-bit Python.")
    import soundfile as sf
    with sf.SoundFile(a.wav) as source:
        if source.format not in ("WAV","WAVEX") or source.channels not in (1,2) or not 8000 <= source.samplerate <= 192000 or source.frames <= 0:
            raise ValueError("Choose a mono or stereo WAV from 8 to 192 kHz.")
        size = source.channels*source.frames*3
        if a.action != "transcribe" and size >= 4_294_960_000:
            raise ValueError("Split the input before writing a RIFF file over 4 GiB.")
        need = 2*size if a.action != "transcribe" else 1024*1024 + source.frames*512//source.samplerate
        if shutil.disk_usage(a.out).free < need:
            raise ValueError("Insufficient output disk space.")
        if a.action == "transcribe":
            notes = transcribe(source,a.model)
            if not notes:
                raise ValueError("No confident notes found.")
        folder = Path(tempfile.mkdtemp(prefix="Studio-",dir=a.out))
        try:
            if a.action == "transcribe":
                with (folder/"notes.mid").open("xb") as dest:
                    dest.write(midi(notes,a.bpm))
                print(len(notes),"estimated notes")
            else:
                process(source,folder,a.action)
        except Exception:
            # Remove only new outputs from this invocation.
            for name in ("harmonic.wav","percussive.wav","denoised.wav","declicked.wav","notes.mid"):
                (folder/name).unlink(missing_ok=True)
            folder.rmdir()
            raise
        print(folder)


if __name__ == "__main__":
    main()
