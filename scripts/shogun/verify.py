"""Verify emitted assets, backend limits, spectral response, and optional Studio audition exports."""
from pathlib import Path
import json, hashlib, sys
import numpy as np
import soundfile as sf

studio=Path(__file__).resolve().parents[2]/'artifacts/studio'
folder=studio/'public/shogun'
manifest=json.loads((folder/'manifest.json').read_text())
assert manifest["optionalMix"] == json.loads((studio / "src/lib/creative/recordedMixes.json").read_bytes())["shogun"]
index=json.loads((studio/'src/lib/creative/shogun.json').read_text())
sources=json.loads(Path(__file__).with_name('source.json').read_text())
assert manifest['license']==sources['license']=='CC-BY-3.0'
assert manifest['source']==sources['source']
for name in ('LICENSE','README.md'):
    assert hashlib.sha256((folder/name).read_bytes()).hexdigest()==sources['files'][name]
assets=manifest['assets']
assert len(assets)==len(index)==len(set(r['sha256'] for r in assets))==64
assert {f.stem for f in folder.glob('*.flac')}=={r['sha256'] for r in assets}
assert sum(r['frames']*2*4*2 for r in assets)<=96*1024**2
assert sum(r['frames']*2*2*2+512 for r in assets)<=48*1024**2
signals={}
for row,small in zip(assets,index):
    assert small=={key:row[key] for key in ('key','layer','bytes','frames','sha256')}
    assert sources['files'][row['source']]==row['sourceSha256']
    f=folder/(row['sha256']+'.flac')
    assert hashlib.sha256(f.read_bytes()).hexdigest()==row['sha256'] and f.stat().st_size==row['bytes']
    x,sr=sf.read(f)
    assert sr==48000 and x.shape==(row['frames'],2) and 0<np.max(abs(x))<=1
    signals[row['key'],row['layer']]=x
report={"totalBytes":sum(r['bytes'] for r in assets),"A3":[]}
assert all((key,layer) in signals for key in list(range(21,106,6))+[108] for layer in (0,4,9,15))
for layer in [4,9,15]:
    x=signals[57,layer][:48000,0]
    spectrum=abs(np.fft.rfft(np.hanning(x.size)*x,n=192000))
    hz=(np.argmax(spectrum[800:960])+800)/4
    assert abs(hz-220)<4
    report['A3'].append(dict(layer=layer,hz=hz,rms=float(np.sqrt(np.mean(x*x))),
      highBandFraction=float(np.sum(spectrum[8000:]**2)/np.sum(spectrum**2)),
      firstPercentMs=float(np.argmax(abs(x)>.01*np.max(abs(x)))/48)))
assert np.all(np.diff([m['rms'] for m in report['A3']])>0)
for name in sys.argv[1:]:
    x,sr=sf.read(name)
    assert x.shape[1]==2 and .01<np.max(abs(x))<1
    report[Path(name).stem]=dict(seconds=len(x)/sr,peak=float(np.max(abs(x))),rms=float(np.sqrt(np.mean(x*x))))
print(json.dumps(report,indent=2))
