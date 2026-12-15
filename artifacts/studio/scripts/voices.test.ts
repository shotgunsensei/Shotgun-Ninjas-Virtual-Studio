import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { engines, readRecipe } from "../src/lib/audio/synthRecipe";
import { renderVoice, roots, preset, mapping } from "../src/lib/audio/synthLab";
import { parseSfz } from "../src/lib/audio/sfz";
import { groups, ensemble } from "../src/lib/creative/ensembles";
import acoustic from "../src/lib/creative/acoustic.json";

test("all five voices are deterministic, bounded, responsive to modulation and playable", () => {
  const hashes = new Set<string>();
  const digest = (x: Float32Array) => createHash("sha256").update(x).digest("hex");
  for (const engine of engines) {
    const p = preset(engine);
    assert.deepEqual(readRecipe(p),p);
    assert.equal(readRecipe({...p, rate:Infinity}),undefined);
    assert.equal(readRecipe({...p, target:"code"}),undefined);
    for (const root of roots) {
      const wave = renderVoice(p,root);
      assert.ok(wave.every(v=>Number.isFinite(v) && Math.abs(v)<1));
      assert.ok(wave.some(v=>Math.abs(v)>.02));
      hashes.add(digest(wave));
    }
    const a = digest(renderVoice(p,60));
    assert.equal(a,digest(renderVoice(p,60)));
    for (const target of ["color","shape","level"] as const) {
      assert.notEqual(a,digest(renderVoice({...p,depth:.72,target},60)));
    }
  }
  assert.equal(hashes.size,40);
  const zones = parseSfz(mapping());
  for(let i=0;i<128;i++) assert.equal(zones.filter(z=>z.lowKey<=i && z.highKey>=i).length,1);
});

test("arrangements have unique IDs and bounded notes", () => {
  let next = 0;
  for (const group of groups) {
    const parts = ensemble(group,()=>String(++next));
    assert.equal(parts.length,3);
    const clips = parts.flatMap(part=>part.clips);
    assert.equal(Math.max(...clips.map(c=>c.start+c.length)),64);
    for(const clip of clips) {
      assert.equal(clip.length,8);
      assert.ok(clip.notes.length && clip.notes.every(n=>n.time>=0 && n.time+n.duration<=8.00001 && n.velocity<=1));
    }
    assert.equal(new Set(clips.map(c=>c.id)).size,clips.length);
  }
});

test("every acoustic zone matches its reviewed source bytes and license", () => {
  const root = new URL("../public/acoustic/",import.meta.url);
  const read = (path:string)=>readFileSync(new URL(path,root));
  const manifest = JSON.parse(read("MANIFEST.json").toString());
  const sha = (path:string)=>createHash("sha256").update(read(path)).digest("hex");
  assert.equal(manifest.source.revision,"440300901dfe9275fd84e0b7763af1f8443ae62e");
  assert.equal(manifest.licenses[0].spdx,"CC0-1.0");
  assert.equal(sha(manifest.licenses[0].evidenceFile),manifest.licenses[0].evidenceSha256);
  assert.equal(new Set(acoustic.map(x=>x.sha256)).size,36);
  assert.equal(acoustic.reduce((v,s)=>v+s.bytes,0),8418808);
  for (const row of acoustic) {
    const sample = manifest.samples.find((x:typeof row)=>x.sha256===row.sha256);
    assert.equal(sample.licenseId,manifest.licenses[0].id);
    for(const [k,v] of Object.entries(row)) assert.equal(sample[k],v);
    assert.equal(sha("audio/"+row.sha256+".wav"),row.sha256);
  }
});
