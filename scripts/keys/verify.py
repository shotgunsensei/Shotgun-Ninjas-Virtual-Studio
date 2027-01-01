"""Qualify the additional deliveries without altering the historical PCM baselines."""
from pathlib import Path
import json, math, runpy, sys
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly, correlate

root = Path(__file__).resolve().parents[2]
audit = runpy.run_path(str(root / 'scripts/check-studio-pcm.py'))
read, digest, require = (audit[i] for i in ('read', 'digest', 'require'))
studio = root / 'artifacts/studio'
creative = studio / 'src/lib/creative'
dest = studio / 'public/keys'
bank = read(dest / 'manifest.json')
index = read(creative / 'keys.json')
mixes = read(creative / 'recordedMixes.json')
lock = read(Path(__file__).with_name('sources.json'))
sources = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if sources:
    for edition, source in lock.items():
        for path, sha in source['files'].items():
            require(digest(sources / edition / path) == sha, path)
for name in ('LICENSE', 'README.md'):
    require(digest(dest / name) == bank['notices'][name] == lock['vcsl']['files'][name], name)
    require(digest(dest.parent / 'shogun' / name) == lock['sal']['files'][name], name)
require(bank['version'] == 1 and bank['sampleRate'] == 48000 and bank['codec'] == 'flac', 'version')
require(len(bank['assets']) == 112 and set(index) == {'neon', 'Reference'}, 'inventory')
require({p.stem for p in dest.glob('*.flac')} == {r['sha256'] for r in bank['assets']}, 'unindexed FLAC')
rows = read(root / 'docs/evidence/keys/pcm.json')
catalogs = {'keys': ('keys/manifest.json', 'assets', 'keys')}
archived = {r[0]: r for r in rows}
roots = {name: sources / name for name in lock} if sources else {}
require(audit['collect'](roots, True, archived, catalogs) == rows, 'keyboard fingerprint evidence')
report = {'upstreamDecoded': bool(sources), 'banks': {}, 'previews': {}}
for name, edition, license_id, note, layers, keys in [
    ('Reference', 'sal', 'CC-BY-3.0', 57, [3, 7, 11, 16], list(range(21,106,6)) + [108]),
    ('neon', 'vcsl', 'CC0-1.0', 60, [1, 2, 3], list(range(24,85,4))),
]:
    details = bank['banks'][name]
    require(details['source'] == lock[edition]['url'] and details['license'] == license_id, name)
    require(details['optionalMix'] == mixes['shogun' if edition == 'sal' else name], 'insert mismatch')
    measured = []
    selected = [a for a in bank['assets'] if a['bank'] == name]
    require([(r['key'],r['layer']) for r in selected] == [(k,l) for k in keys for l in layers], 'coverage')
    require(len(index[name]) == len(selected), 'runtime length')
    for item, row in zip(index[name], selected):
        require(item == {k: row[k] for k in ('key','layer','channels','frames','bytes','sha256')}, 'mapping')
        require(row['sourceSha256'] == lock[edition]['files'][row['source']] and row['license'] == license_id,
                row['source'])
        x, rate = sf.read(dest / (item['sha256']+'.flac'), always_2d=True)
        require(rate == 48000 and x.shape == (item['frames'],item['channels']) and
                0 < abs(x).max() <= 1 and abs(x[-1]).max() <= 1/32768, 'PCM')
        if item['key'] == note:
            a = x[:rate, 0]
            power = abs(np.fft.rfft(a*np.hanning(len(a)), n=rate*8))**2
            target = 440 * 2**((note-69)/12)
            lo, hi = round(target*7.6), round(target*8.4)
            hz = (np.argmax(power[lo:hi])+lo)/8
            cents = 1200 * math.log2(hz/target)
            require(abs(cents) < 15, 'pitch')
            measured.append(dict(midi=note, layer=item['layer'], hz=float(hz), cents=cents,
                                 rms=float(np.sqrt(np.mean(a*a))),
                                 above2kHz=float(power[16000:].sum()/power.sum()),
                                 onsetMs=float(np.argmax(abs(a) > .01 * abs(a).max())/48)))
    releases = [r for r in read(creative/'shogun.json') if r['layer'] == 0] if name == 'Reference' else []
    files = selected + releases
    pcm = sum(r['frames'] * r.get('channels',2) * 4 for r in files)
    require(pcm < 96*1024**2 and pcm//2+len(files)*1024 <= 48*1024**2 and len(files)<=128, 'bank cap')
    require(max(r['bytes'] for r in files) < 256*1024, 'transfer slot')
    report['banks'][name] = dict(files=len(files), encoded=sum(r['bytes'] for r in files),
                                   pcm48=pcm, releases=len(releases), probes=measured)

require(bank['previews'] == read(creative/'keysPreviews.json'), 'preview map')
for label in ('dry', 'mixed'):
    primary = bank['previews']['neon'][label]
    for codec, item in [('flac',primary), *primary['alternates'].items()]:
        path = dest.parent/'demos'/item['file']
        require(digest(path) == item['sha256'] and path.stat().st_size == item['bytes'], str(path))
        x, rate = sf.read(path)
        require(x.shape == (6*rate,2) and rate == item['sampleRate'] and len(x)==item['frames'], 'length')
        if codec == 'flac':
            reference = x
            require(all(abs(pk-round(float(abs(p).max())*100))<=1 for pk,p in
                        zip(primary['peaks'],np.array_split(x,80),strict=True)), 'waveform')
        else:
            ref = resample_poly(reference,160,147,axis=0) if rate == 48000 else reference
            corr = float(np.corrcoef(x.ravel(),ref.ravel())[0,1])
            offset = int(np.argmax(correlate(x[:,0],ref[:,0],method='fft')) - len(ref) + 1)
            require(corr>.98 and abs(offset)<=1, 'codec drift')
            report['previews'][label+'-'+codec] = dict(frames=len(x), rate=rate, offset=offset, correlation=corr)
print(json.dumps(report,indent=2))
