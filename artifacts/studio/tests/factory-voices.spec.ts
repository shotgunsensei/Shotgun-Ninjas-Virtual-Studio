import { test, expect } from "@playwright/test";

test("Synth Lab, kits and instruments survive save, undo and offline portable restore", async ({page})=>{
  test.setTimeout(90000);
  page.setDefaultTimeout(12000);
  await page.setViewportSize({width:1500,height:1000});
  await page.addInitScript(()=>{
    localStorage.setItem("studio.onboardingShown","1");
    localStorage.setItem("studio.settings.v1",JSON.stringify({uiMode:"expert",tutorEnabled:false,autosaveEnabled:false}));
  });
  await page.goto("/studio");
  await page.locator("header").waitFor();
  await page.evaluate(async()=>{
    const {getStore,resetStore}=await import("/src/store.ts");
    const p=getStore().state.project;
    resetStore({...p,samples:[],tracks:[{...p.tracks.find(t=>t.kind==="piano")!,volume:.8, muted:false, solo:false,noteClips:[],audioClips:[]}]});
  });
  await page.getByRole("button",{name:"Tap to Enable Audio",exact:true}).first().click();
  await page.getByRole("button",{name:"Synth Lab",exact:true}).click();
  await page.getByLabel("Synthesis",{exact:true}).selectOption("Granular");
  await page.getByLabel("LFO destination").selectOption("level");
  await page.getByRole("button",{name:"Save voice"}).click();
  await page.getByRole("button",{name:"Preview C4"}).click();
  await page.getByRole("button",{name:"Apply voice"}).click();
  await expect(page.getByRole("dialog",{name:"Synth Lab"})).toBeHidden();
  const undo = await page.evaluate(async()=>{
    const {getStore}=await import("/src/store.ts");
    const store=getStore();
    return [store.replayTrackHistory("undo"),store.state.project.samples?.length,store.replayTrackHistory("redo")];
  });
  expect(undo).toEqual([true,0,true]);
  await page.getByRole("button",{name:"Synth Lab",exact:true}).click();
  await expect(page.getByLabel("LFO destination")).toHaveValue("level");
  await page.keyboard.press("Escape");
  let requests=0;
  page.on("request",r=>{if(r.url().endsWith(".wav"))requests++;});
  await page.getByRole("button",{name:"Sound Vault",exact:true}).click();
  await page.getByRole("button",{name:"Browse Sound Vault catalog"}).click();
  await page.getByText("Arrangements, playable instruments and kits").click();
  await page.getByLabel("Studio pack").selectOption("8");
  expect(requests).toBe(0);
  await page.getByRole("button",{name:"Add pack to project"}).click();
  await expect(page.getByRole("dialog",{name:"Sound Vault catalog"})).toBeHidden({timeout:30000});
  expect(requests).toBe(24);
  const result=await page.evaluate(async()=>{
    const {getStore}=await import("/src/store.ts");
    const {audio}=await import("/src/lib/audio/engine.ts");
    const {loadPack}=await import("/src/lib/creative/factoryBanks.ts");
    const db=await import("/src/lib/storage/db.ts");
    const store=getStore();
    for (const index of [9,10,11,12,13,0]) await loadPack(index,new AbortController().signal);
    const project=store.state.project;
    const native = window.fetch;
    window.fetch = () => Promise.reject(Error("offline"));
    await db.saveProject(project);
    const saved=await db.loadProject(project.id);
    if(!saved) throw Error("Missing save");
    const restored=db.parseProjectJson(await db.projectToJson(saved,"project-compact"));
    window.fetch = native;
    const peaks=[];
    for (const [i,note] of ["C4","D4","C2"].entries()) {
      const track=project.tracks[i];
      audio.ensureTrack(track,{reason:"custom-instrument-selected"});
      audio.startNote(track.id,note);
      await audio.whenMappedInstrumentReady(track.id);
      audio.startNote(track.id,note);
      let peak=-Infinity;
      for(let step=0;step<25;step++) {
        await new Promise(r=>setTimeout(r,20));
        peak=Math.max(peak,audio.getTrackMeter(track.id)?.getValue()??-Infinity);
      }
      peaks.push(peak);
      audio.stop();
    }
    return {peaks,tracks:restored.tracks.length,voice:restored.tracks[0].sampleInstrument?.synthesis?.engine,
      sources:restored.samples?.filter(x=>x.blob?.size).length, pads:Object.keys(restored.tracks[3].padSamples??{}).length};
  });
  expect(result).toMatchObject({voice:"Granular",sources:72,pads:7,tracks:10});
  expect(result.peaks.every(n=>n > -65),JSON.stringify(result)).toBe(true);
});
