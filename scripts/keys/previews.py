"""Package the dry and treated original study rendered by recorded-keys.spec.ts."""
from pathlib import Path
import hashlib, sys, json
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

studio = Path(__file__).resolve().parents[2] / 'artifacts/studio'
manifest = studio / 'public/keys/manifest.json'
bank = json.loads(manifest.read_bytes())
pair = dict(title="Last Train", source="keys", mix=bank["banks"]["neon"]["optionalMix"]["name"])
for label in ("dry", "mixed"):
    audio, rate = sf.read(Path(sys.argv[1]) / f'neon-{label}.wav')
    clip = audio[:rate * 6].copy()
    assert clip.shape == (264600, 2) and .02 < abs(clip).max() < 1
    clip[-rate // 4:] *= np.linspace(1, 0, rate // 4)[:, None]
    path = studio / f'public/demos/keys-neon-{label}.flac'
    with sf.SoundFile(path, "w", samplerate=rate, channels=2, subtype="PCM_16") as out:
        out.title = f'Last Train ({label})'
        out.artist = 'Shotgun Ninjas Virtual Studio'
        out.comment = 'VCSL TX81Z FM Piano, Versilian Studios, CC0 1.0. Trimmed, remapped and arranged.'
        out.write(clip)
    data = path.read_bytes()
    pair[label] = dict(file=path.name, bytes=len(data), frames=len(clip), sampleRate=rate,
                       sha256=hashlib.sha256(data).hexdigest(),
                       peaks=[round(float(abs(p).max()) * 100) for p in np.array_split(clip, 80)])
    pair[label]['alternates'] = {}
    for codec in ['opus', 'vorbis']:
        src = resample_poly(clip, 160, 147, axis=0) if codec == 'opus' else clip
        hz = 48000 if codec == 'opus' else rate
        alt = path.with_name(f'keys-neon-{label}-{codec}.ogg')
        sf.write(alt, src, hz, format='OGG', subtype=codec.upper())
        decoded, actual = sf.read(alt)
        assert actual == hz and decoded.shape == src.shape
        assert np.corrcoef(decoded.ravel(), src.ravel())[0,1] > .98
        payload = alt.read_bytes()
        assert len(payload) < len(data)
        pair[label]['alternates'][codec] = dict(file=alt.name, bytes=len(payload), frames=len(src),
            sampleRate=hz, sha256=hashlib.sha256(payload).hexdigest())
bank['previews'] = {'neon': pair}
for target, value in [(manifest, bank), (studio / 'src/lib/creative/keysPreviews.json', bank['previews'])]:
    target.write_text(json.dumps(value, indent=2) + '\n', encoding='utf-8', newline='\n')
