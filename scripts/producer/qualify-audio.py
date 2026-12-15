"""Local engineering test only. No downloads, user audio, microphones or browser changes."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

os.environ["OPENBLAS_NUM_THREADS"] = "1"
import numpy as np
import onnxruntime as ort
import scipy.signal as signal
import soundfile as sf

RATE = 48000
FILES = {
    "basic.onnx": "2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec",
    "df.tar.gz": "c94d91f70911001c946e0fabb4aa9adc37045f45a03b56008cb0c8244cb63616",
    "deepfilter.exe": "75e11fa16445f560cb6b021521ddb89e89270d13b83089705d98776f58fd7915",
}


def score(ref, observed):
    return round(float(10 * np.log10((ref @ ref) / max(1e-15, np.sum((ref - observed)**2)))), 2)


def notes(pitches, length, kind, sr=RATE):
    t = np.arange(length) / sr
    y = np.zeros(length)
    for midi in pitches:
        hz = 440 * 2**((midi - 69) / 12)
        phase = hz * t
        if kind == "vowel":
            phase += 0.06 * np.sin(2 * np.pi * 4.7 * t)
        for k in range(1, 15):
            gain = 1 / k**1.7
            if kind == "vowel":
                gain = sum(np.exp(-((k * hz - f) / bw)**2) for f, bw in [(730, 130), (1100, 210), (2450, 240)]) + 0.09 / k
            y += gain * np.sin(2 * np.pi * k * phase)
    y *= np.minimum(1, t / .012) * np.minimum(1, t[::-1] / .075)
    if kind != "vowel":
        y *= np.exp(-1.8 * t)
    return .28 * y / max(1e-9, np.max(abs(y)))


def spectrum(x):
    return signal.stft(x, fs=RATE, nperseg=2048, noverlap=1536)[2]


def separate(voice, keys):
    # Fixed spectral dictionaries from independent, isolated training pitches.
    templates = []
    for kind in ["vowel", "keys"]:
        for pitch in range(45, 78):
            profile = np.abs(spectrum(notes([pitch], RATE // 4, kind))).mean(axis=1)
            templates.append(profile / np.linalg.norm(profile))
    d = np.stack(templates).T
    s = spectrum(voice + keys)
    target = abs(s)
    h = np.full((d.shape[1], s.shape[1]), .001)
    numerator, gram = d.T @ target, d.T @ d
    for _ in range(40):
        h *= numerator / (gram @ h + 1e-10)
    a, b = np.hsplit(d, 2)
    x, y = np.vsplit(h, 2)
    u, v = (a @ x)**2, (b @ y)**2
    est = signal.istft(s * u / (u + v + 1e-15), fs=RATE, nperseg=2048, noverlap=1536)[1][:len(voice)]
    return {"voice_input_db": score(voice, voice + keys), "voice_db": score(voice, est),
            "keys_input_db": score(keys, voice + keys), "keys_db": score(keys, voice + keys - est)}


def restore(keys):
    # Known, short dropouts only. Bidirectional regularized linear prediction.
    def predict(samples, length, order=384):
        data = np.lib.stride_tricks.sliding_window_view(samples, order + 1)
        x, y = data[:, :-1], data[:, -1]
        beta = np.linalg.solve(x.T @ x + 1e-7 * np.eye(order), x.T @ y)
        out = np.r_[samples, np.zeros(length)]
        for i in range(len(samples), len(out)):
            out[i] = beta @ out[i-order:i]
        return out[-length:]
    results = []
    for i, length in [(RATE // 5, 48), (RATE // 5, 192), (RATE // 5, 960), (RATE - 96, 192)]:
        a = predict(keys[i-4000:i], length)
        b = predict(keys[i+length:i+length+4000][::-1], length)[::-1]
        mix = np.linspace(0, 1, length)
        fit = (1 - mix) * a + mix * b
        ref = keys[i:i+length]
        results.append({"start":i, "gap_ms": length / 48, "repair_db": score(ref, fit),
                        "linear_db": score(ref, np.linspace(keys[i-1], keys[i+length], length+2)[1:-1])})
    return results


def pitch(path):
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = 1
    model = ort.InferenceSession(str(path), opt, providers=["CPUExecutionProvider"])
    results = []
    for pitches in [[48, 55, 64], [61, 65, 68, 72], [52, 59, 63], []]:
        data = notes(pitches, 43844, "keys", 22050).astype("float32")
        # Inspect raw note activations, independent of onset and MIDI postprocessing.
        out = model.run(["StatefulPartitionedCall:1"], {model.get_inputs()[0].name: data[None,:,None]})[0]
        found = (np.flatnonzero(np.median(out[0, 9:55], axis=0) >= .35) + 21).tolist()
        results.append({"midi":pitches, "estimated":found})
    return results


def enhance(folder, voice):
    noise = np.random.default_rng(64).standard_normal(len(voice)) * .035
    noisy = voice + noise
    # Independent noise-only observation, not a copy of the corruption.
    room = np.random.default_rng(65).standard_normal(RATE) * .035
    power = np.mean(abs(spectrum(room))**2, axis=1, keepdims=True)
    mix = spectrum(noisy)
    gain = np.clip(1 - 1.7 * power / (abs(mix)**2 + 1e-15), .08, 1)
    local = signal.istft(mix * gain, fs=RATE, nperseg=2048, noverlap=1536)[1][:len(voice)]
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp)
        sf.write(p / "input.wav", noisy, RATE)
        run = subprocess.run([str(folder/"deepfilter.exe"), "-m", str(folder/"df.tar.gz"),
                              "-D", "-o", "out", "input.wav"], cwd=p, capture_output=True, timeout=60)
        if run.returncode:
            raise RuntimeError(run.stderr.decode(errors="replace")[-700:])
        audio, sr = sf.read(p / "out/input.wav")
        assert sr == RATE and np.all(np.isfinite(audio))
        n = min(len(voice),len(audio))
        return {"input_db":score(voice[:n], noisy[:n]), "deepfilter_db":score(voice[:n],audio[:n]),
                "spectral_db":score(voice[:n],local[:n]),
                "frames":len(audio), "input_frames":len(voice)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("models", type=Path, help="Prepared local files listed in the audio review")
    folder = parser.parse_args().models.resolve()
    for filename, expected in FILES.items():
        if hashlib.sha256((folder / filename).read_bytes()).hexdigest() != expected:
            raise ValueError(f"Unexpected file: {filename}")
    voice = np.concatenate([notes([n], RATE // 2, "vowel") for n in [55,57,60,62,59,57,55,52]])
    keys = np.concatenate([notes(chord, RATE, "keys") for chord in [[48,64,67],[50,65,69],[47,62,67],[45,60,64]]])
    tests = {"polyphonic":lambda: pitch(folder/"basic.onnx"), "noise":lambda: enhance(folder,voice),
             "restoration":lambda: restore(keys), "separation":lambda: separate(voice,keys)}
    results = {"fixtures":"Original synthetic tests only", "sha256":FILES}
    for name, fn in tests.items():
        t0 = time.perf_counter()
        results[name] = {"scores":fn(), "wall_ms":round(1000*(time.perf_counter()-t0),1)}
    print(json.dumps(results,indent=2,allow_nan=False))
