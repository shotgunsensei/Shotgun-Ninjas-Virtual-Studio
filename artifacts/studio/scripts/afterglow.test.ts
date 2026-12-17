import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { studies, renderStudy } from "../src/lib/audio/afterglow";
import { readRecipe, studyLimits } from "../src/lib/audio/synthRecipe";
import { roots } from "../src/lib/audio/synthLab";
import { readFileSync } from "node:fs";
import rows from "../src/lib/creative/afterglow.json";

const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("all Afterglow zones are distinct, editable and bounded", () => {
  // SHA-256 over the eight original companion WAVs, in ascending root order.
  const originals = [
    "09d405532beafd8d0961e46e39fb877595ebe137f11bc1363912fbed789d3734",
    "1c91e67385aca31fa27adc42fbd22700e89ca0a26d2a383c19efb65077721f63",
    "fe176507efa7d06ee9d6d3e44489191ddbc0499a265fbb9ef6cfa379243c54df",
    "cc94e2c952b6ca6de3bac59faf6ac4beca39a7f5629525eb1a9d6278cea9bdd3",
  ];
  const hashes = new Set<string>();
  for (const [i, data] of studies.entries()) {
    const patch = { engine:"Afterglow" as const, preset:i, values:data.values };
    assert.deepEqual(readRecipe(patch),patch);
    for(const [j, [,max]] of studyLimits.entries()) {
      const values = [...patch.values];
      values[j] = max+1;
      assert.equal(readRecipe({...patch,values}),undefined);
    }
    assert.equal(readRecipe({...patch,values:new Array(16)}),undefined);
    assert.equal(readRecipe({...patch,preset:-1}),undefined);
    const whole = createHash("sha256");
    for(const key of roots) {
      const wav = renderStudy(patch,key);
      assert.ok(wav.byteLength <= 44 + 44100 * 2 * 10);
      const samples = new Int16Array(wav,44);
      assert.ok(samples.some(x=>Math.abs(x)>256));
      assert.ok(samples.every(x=>Math.abs(x)<32767));
      whole.update(new Uint8Array(wav));
      hashes.add(hash(new Uint8Array(wav)));
    }
    assert.equal(whole.digest("hex"),originals[i]);
    const changed = [...patch.values];
    changed[5] = 150;
    assert.notDeepEqual(renderStudy(patch,60),renderStudy({...patch,values:changed},60));
  }
  assert.equal(hashes.size,32);
});

test("both independent Afterglow banks match the archive manifest and cover every velocity once", () => {
  const folder = new URL("../public/afterglow/", import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL("Processed.json",folder),"utf8"));
  assert.equal(new Set(rows.map(r=>r.sha256)).size,40);
  for (const row of rows) {
    const wav = readFileSync(new URL("audio/"+row.sha256+".wav",folder));
    assert.equal(wav.length,row.bytes);
    assert.equal(hash(wav),row.sha256);
    assert.ok(manifest.some((item: {sha256:string;license:string}) =>
      item.sha256===row.sha256 && item.license==="CC0-1.0"));
  }
  for(const instrument of ["upright","spiccato"]) {
    const bank = rows.filter(row=>row.instrument===instrument);
    for(let key=0;key<128;key++) for(let v=1;v<=127;v++) {
      assert.equal(bank.filter(r=>r.lowMidi<=key && key<=r.highMidi && r.lowVelocity<=v && v<=r.highVelocity).length,1);
    }
  }
});
