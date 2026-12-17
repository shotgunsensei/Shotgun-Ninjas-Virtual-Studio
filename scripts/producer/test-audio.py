"""Run with an optional, explicitly supplied model file. Uses only original test signals."""
import argparse
import hashlib
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

tool = Path(__file__).resolve().parents[2]/"artifacts/studio/public/producer-audio.py"
lab = runpy.run_path(str(tool))
parser = argparse.ArgumentParser()
parser.add_argument("--model", type=Path)
args = parser.parse_args()
sr = 44100
rng = np.random.default_rng(763)
# Exact parity with a single contiguous decode across split peaks, retriggers,
# sub-threshold fragments, a note ending on the seam and an open final note.
raw = np.zeros((265, 88))
raw[2:86, 1] = .75
raw[87:96, 1] = .6
raw[90:98, 2] = .98
raw[80:, 3] = .4
raw[172, 3] = .8
expected = [(p+21, a*256/22050, b*256/22050, v) for p,a,b,v in
            [(1, 2, 86, 82), (1, 87, 96, 66), (3, 80, 265, 88)]]
for width in (1, 17, 86, 128, 265):
    assert lab["decode_windows"](raw[i:i+width] for i in range(0,len(raw),width)) == expected
length = sr*6+431
t = np.arange(length)/sr
keys = .28*np.sin(2*np.pi*330*t)*(t >= .5)
clicks = np.zeros_like(keys)
for i in range(32768,length-1024,18432):
    clicks[i:i+1024] = rng.normal(0,.12,1024)*np.exp(-np.arange(1024)/500)
with tempfile.TemporaryDirectory() as scratch:
    root = Path(scratch)
    src = root/"original.wav"
    def run(*params):
        result = subprocess.check_output([sys.executable, str(tool), *params, "--out", str(root)], text=True)
        return Path(result.splitlines()[-1])
    sf.write(src, np.stack([keys+clicks, keys*.55+clicks], axis=1),sr,subtype="PCM_24")
    digest = hashlib.sha256(src.read_bytes()).digest()
    folder = run("separate",src)
    a = sf.read(folder/"harmonic.wav")[0]
    b = sf.read(folder/"percussive.wav")[0]
    x = sf.read(src)[0]
    assert x.shape == a.shape == b.shape and np.max(np.abs(a+b-x)) < 5e-7
    gain = 10*np.log10(np.sum((keys-x[:,0])**2)/np.sum((keys-a[:,0])**2))
    print("Harmonic gain dB",round(gain,2),"reconstruction error",np.max(np.abs(a+b-x)))
    assert gain>0 and hashlib.sha256(src.read_bytes()).digest()==digest
    hiss = root/"hiss.wav"
    sf.write(hiss, keys+rng.normal(0,.035,length),sr)
    clean = sf.read(run("denoise",hiss)/"denoised.wav")[0]
    gain = 10*np.log10(np.sum((keys-sf.read(hiss)[0])**2)/np.sum((keys-clean)**2))
    print("Hiss reduction dB",round(gain,2))
    assert gain>0
    bad = root/"bad.onnx"
    bad.write_bytes(bytes(230444))
    try:
        lab["session"](bad)
    except ValueError:
        pass
    else:
        raise AssertionError("Unpinned ONNX accepted")
    if args.model:
        # Three new synthetic voicings, with starts, sustains and ends across inference seams.
        truth = []
        y = np.zeros_like(t)
        for offset, pitches in [(.22,[47,51,58]), (2.03,[44,56,63,68]), (3.91,[52,59,64,71])]:
            for i,pitch in enumerate(pitches):
                start = offset + i*.035
                stop = start+1.63
                u = t-start
                envelope = np.clip(u/.013,0,1)*np.clip((stop-t)/.047,0,1)
                phase = 2*np.pi*440*2**((pitch-69)/12)*u
                y += .12*envelope*(np.sin(phase)+.17*np.sin(2*phase)+.09*np.sin(3*phase))
                truth.append((pitch,start,stop))
        sf.write(root/"music.wav",y,sr)
        with sf.SoundFile(root/"music.wav") as f:
            observed = lab["transcribe"](f,args.model)
        matched = sum(any(p==q and abs(a-b)<=.05 for q,b,*_ in observed) for p,a,_ in truth)
        print("Cross-window start matches",matched,"of",len(truth),"extras",len(observed)-matched)
        assert matched >= 8
        sf.write(root/"inverted.wav",np.column_stack((y,-y)),sr,subtype="FLOAT")
        with sf.SoundFile(root/"inverted.wav") as f:
            inverted = lab["transcribe"](f,args.model)
        assert sum(any(p==q and abs(a-b)<=.05 for q,b,*_ in inverted) for p,a,_ in truth) >= 8
        midi = run("transcribe",root/"music.wav","--model",args.model,"--bpm","113")/"notes.mid"
        data = midi.read_bytes()
        assert data[:4] == b"MThd" and int.from_bytes(data[18:22],"big") == len(data)-22
        assert data[-3:] == b"\xff\x2f\x00"
        print("MIDI",len(data),"bytes")
