"""Build the reviewed compact Salamander v3 selection. Only reads pinned local masters."""
from pathlib import Path
import hashlib, json, sys
import numpy as np
import soundfile as sf

root = Path(__file__).resolve().parents[2]
source = Path(sys.argv[1])
dest = root / 'artifacts/studio/public/shogun'
dest.mkdir(exist_ok=True)
sha = lambda b: hashlib.sha256(b).hexdigest()
review = json.loads(Path(__file__).with_name("source.json").read_text())
for name, digest in review["files"].items():
    if sha((source / name).read_bytes()) != digest:
        raise ValueError(name)
for filename in ["LICENSE", "README.md"]:
    (dest / filename).write_bytes((source / filename).read_bytes())

rows = []
roots = list(range(21,106,6))+[108]
for key in roots:
    note = ("C","C#","D","D#","E","F","F#","G","G#","A","A#","B")[key%12]+str(key//12-1)
    for layer in (4,9,15,0):
        filename = "Samples/"+(note+"v"+str(layer) if layer else "rel"+str(key-20))+".flac"
        x, rate = sf.read(source / filename)
        assert rate == 48000 and x.shape[1] == 2 and np.isfinite(x).all()
        # Preserve the lead into each transient. Do not align to its peak.
        start = max(0, int(np.argmax(np.abs(x).max(axis=1)>0.01*np.max(np.abs(x))))-192) if layer else 0
        y = x[start:start+115200].copy()
        tail = 16800 if layer else 480
        y[-tail:] *= (.5+.5*np.cos(np.linspace(0,np.pi,tail)))[:,None]
        path = dest / 'render.flac'
        sf.write(path,y,rate,subtype='PCM_16')
        encoded = path.read_bytes()
        digest = sha(encoded)
        path.replace(dest / (digest+'.flac'))
        assert np.max(np.abs(sf.read(dest/(digest+'.flac'))[0]-y)) <= 1/32768
        rows.append(dict(key=key,layer=layer,source=filename,sourceSha256=review['files'][filename],
                         start=start,frames=len(y),bytes=len(encoded),sha256=digest))
assert len({r["sha256"] for r in rows}) == 64
manifest = dict(version=1, name="Shogun Grand", original="Salamander Grand Piano v3", creator="Alexander Holm",
                source=review['source'],license="CC-BY-3.0",url="https://creativecommons.org/licenses/by/3.0/",
                changes="Selected, trimmed, faded, converted to stereo PCM16 and remapped by Shotgun Ninjas. Original SFZ remap by kinwie.",
                sampleRate=48000,channels=2,assets=rows)
print(sum(r['bytes'] for r in rows),sum(r['frames'] for r in rows)*16)
manifest["optionalMix"] = json.loads(((root / 'artifacts/studio') / "src/lib/creative/recordedMixes.json").read_bytes())["shogun"]
(dest/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8',newline='\n')
index = root / 'artifacts/studio/src/lib/creative/shogun.json'
index.write_text(json.dumps([{k:r[k] for k in ('key','layer','frames','bytes','sha256')} for r in rows],indent=2)+'\n',encoding='utf-8',newline='\n')
