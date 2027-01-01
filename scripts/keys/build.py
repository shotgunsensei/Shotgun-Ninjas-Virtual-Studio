"""Rebuild from the two pinned local trees. Never fetch or overwrite other banks."""
from pathlib import Path
import json, sys, runpy
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

root = Path(__file__).resolve().parents[2]
audit = runpy.run_path(str(root / 'scripts/check-studio-pcm.py'))
read, digest, fingerprint = (audit[i] for i in ('read', 'digest', 'fingerprints'))
studio = root / 'artifacts/studio'
creative = studio / 'src/lib/creative'
dest = studio / 'public/keys'
dest.mkdir(exist_ok=True)
lock = read(Path(__file__).with_name('sources.json'))
base = Path(sys.argv[1])
mix = read(creative / 'recordedMixes.json')


def write(path, obj):
    path.write_text(json.dumps(obj, indent=2) + '\n', encoding='utf-8', newline='\n')


for edition, source in lock.items():
    for path, sha in source['files'].items():
        if digest(base / edition / path) != sha:
            raise ValueError(path)
notices = {}
for name in ('LICENSE', 'README.md'):
    (dest / name).write_bytes((base / 'vcsl' / name).read_bytes())
    notices[name] = digest(dest / name)
    assert digest(dest.parent / 'shogun' / name) == lock['sal']['files'][name]

assets, evidence = [], []
small = {}
for bank, edition, layers, duration, license_id in [
    ('Reference', 'sal', (3, 7, 11, 16), 3.75, 'CC-BY-3.0'),
    ('neon', 'vcsl', (1, 2, 3), 4, 'CC0-1.0'),
]:
    piano = edition == 'sal'
    roots = list(range(21, 106, 6)) + [108] if piano else list(range(24, 85, 4))
    small[bank] = []
    for key in roots:
        note = 'C C# D D# E F F# G G# A A# B'.split()[key % 12] + str(key // 12 - 1)
        for layer in layers:
            path = (f'Samples/{note}v{layer}.flac' if piano else
                    f'Electrophones/TX81Z/FM Piano/FMPiano_{note}_vl{layer}.wav')
            src = base / edition / path
            source_sha = lock[edition]['files'][path]
            data, rate = sf.read(src, always_2d=True)
            channels = 2 if piano else 1
            assert (rate, data.shape[1]) == ((48000, 2) if piano else (44100, 1))
            start = max(0, int(np.argmax(abs(data).max(axis=1) > .01 * abs(data).max())) - round(rate * .004))
            x = data[start:start + round(rate * duration)].copy()
            if not piano:
                x = resample_poly(x, 160, 147, axis=0)
            fade = min(len(x), 19200)
            x[-fade:] *= (.5 + .5 * np.cos(np.linspace(0, np.pi, fade)))[:, None]
            assert np.isfinite(x).all() and 0 < np.max(abs(x)) <= 1
            tmp = dest / 'render.flac'
            sf.write(tmp, x, 48000, subtype='PCM_16')
            sha = digest(tmp)
            out = dest / (sha + '.flac')
            tmp.replace(out)
            assert np.max(abs(sf.read(out, always_2d=True)[0] - x)) <= 1 / 32768
            size = out.stat().st_size
            row = dict(key=key, layer=layer, channels=channels, frames=len(x), bytes=size, sha256=sha)
            small[bank].append(row)
            evidence.append([f'keys/{bank}/{len(assets):03d}', edition, path, license_id, size, sha, source_sha,
                             *fingerprint(src), *fingerprint(out)[-2:]])
            assets.append(dict(**row, source=path, sourceSha256=source_sha, bank=bank, edition=edition,
                               sourceStartFrame=start, license=license_id))
    print(bank, sum(r['bytes'] for r in small[bank]), max(r['bytes'] for r in small[bank]),
          sum(r['frames'] * r['channels'] * 4 for r in small[bank]))
write(creative / 'keys.json', small)
write(root / 'docs/evidence/keys/pcm.json', evidence)
write(dest / 'manifest.json', dict(
    version=1, sampleRate=48000, codec='flac', notices=notices,
    changes='Selected, trimmed, faded, converted to 48 kHz PCM16 FLAC and mapped by Shotgun Ninjas.',
    banks={
        'Reference': dict(name='Shogun Grand Reference', creator='Alexander Holm, mapping by kinwie',
                          original='Salamander Grand Piano v3', source=lock['sal']['url'],
                          license='CC-BY-3.0', url='https://creativecommons.org/licenses/by/3.0/',
                          releaseManifest='../shogun/manifest.json', releaseLayer=0,
                          optionalMix=mix['shogun']),
        'neon': dict(name='Neon Keys', creator='Versilian Studios', original='VCSL TX81Z FM Piano',
                     source=lock['vcsl']['url'], license='CC0-1.0',
                     url='https://creativecommons.org/publicdomain/zero/1.0/', optionalMix=mix['neon']),
    }, assets=assets, previews=read(creative / 'keysPreviews.json') if (creative / 'keysPreviews.json').exists() else {}))
