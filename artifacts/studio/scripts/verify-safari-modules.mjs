// Run after desktop Safari's existing app checks. No project data, recording
// or user-supplied executable is read here. Use the actual built worker.
import { directSignal } from "./direct-signal.mjs";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { bank } from "../../../scripts/shogun/soundfont-fixture.mjs";
import { waveHeader } from "../src/lib/export/wav.ts";

export async function verifySafariModules(executeAsync, root) {
  const files = (await readdir(join(root, "assets"))).filter((f) =>
    /^instrumentRenderer-[\w-]+\.js$/.test(f),
  );
  assert.equal(files.length, 1);
  const direct = (await readdir(join(root, "assets"))).filter((f) =>
    /^directSynthWorker-[\w-]+\.js$/.test(f),
  );
  assert.equal(direct.length, 1);
  const wav = Buffer.alloc(96000);
  for (let i = 0; i < 48000; i++)
    wav.writeInt16LE(
      Math.round(14000 * Math.sin((2 * Math.PI * 440 * i) / 48000)),
      i * 2,
    );
  const bytes = Buffer.concat([
    Buffer.from(waveHeader(48000, 1, 48000, 16)),
    wav,
  ]);
  const checks = [];
  for (const engine of ["fluidsynth", "sfizz"]) {
    const response = await executeAsync(
      `
      const [file,engine,base64,done]=arguments;
      const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
      const worker=new Worker(file,{type:"module"});
      const finish=result=>{worker.terminate();done(result)};
      worker.onerror=e=>finish({error:e.message});
      worker.onmessage=async({data})=>{
        if(data.progress)return;
        if(data.error)return finish({error:data.error});
        try{
          const {samples,instrument}=data.result;
          const ctx=new OfflineAudioContext(2,12000,48000);
          const source=ctx.createBufferSource();
          source.buffer=await ctx.decodeAudioData(await samples[0].blob.arrayBuffer());
          source.connect(ctx.destination);
          source.start(1317/48000);
          const rendered=await ctx.startRendering();
          const pcm=rendered.getChannelData(0);
          finish({engine,name:instrument.definition.name,count:samples.length,
            onset:pcm.findIndex(v=>Math.abs(v)>1e-6),peak:pcm.reduce((p,x)=>Math.max(p,Math.abs(x)),0)});
        } catch(e){finish({error:String(e)})}
      };
      worker.postMessage(engine==="fluidsynth" ? {engine,file:new File([bytes],"A.sf2"),
        preset:{name:"Test",bank:0,program:0},first:69,last:69,layers:2,seconds:1} :
        {engine,file:new File(["<region> key=69 sample=A.wav cutoff=2100"],"A.sfz"),folder:[new File([bytes],"A.wav")]});
    `,
      "/assets/" + files[0],
      engine,
      (engine === "fluidsynth" ? Buffer.from(bank) : bytes).toString("base64"),
    );
    console.log("Desktop WASM check", JSON.stringify(response));
    assert(!response.error, response.error);
    assert.equal(response.engine, engine);
    assert.equal(response.count, engine === "sfizz" ? 1 : 2);
    assert(
      response.peak > 0.001 && response.onset >= 1317 && response.onset < 1350,
    );
    checks.push(response);
    const run = (probe, args) =>
      executeAsync(
        `const [input,done]=arguments; (${probe.toString()})(input).then(done,e=>done({error:String(e)}));`,
        args,
      );
    checks.push(
      await directSignal(
        run,
        "/assets/" + direct[0],
        engine,
        (engine === "fluidsynth" ? Buffer.from(bank) : bytes).toString(
          "base64",
        ),
      ),
    );
  }
  return checks;
}
