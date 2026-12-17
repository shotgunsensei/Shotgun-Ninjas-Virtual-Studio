import { expect, test } from "@playwright/test";

test("Afterglow stays on demand and editable through offline restore", async ({page}) => {
  test.setTimeout(120000);
  await page.setViewportSize({width:1500,height:1000});
  const requests:string[] = [];
  page.on("request", r => { if (/afterglow\/audio|afterglow-1.zip/i.test(r.url())) requests.push(r.url()); });
  await page.addInitScript(()=>{
    localStorage.setItem("studio.onboardingShown","1");
    localStorage.setItem("studio.settings.v1",JSON.stringify({uiMode:"expert",tutorEnabled:false,autosaveEnabled:false}));
  });
  await page.goto("/studio");
  await page.locator("header").waitFor();
  await page.evaluate(async()=>{
    const {getStore,resetStore}=await import("/src/store.ts");
    const p=getStore().state.project;
    resetStore({...p,samples:[],tracks:[{...p.tracks.find(t=>t.kind==="piano")!,volume:.8, muted:false,solo:false,noteClips:[],audioClips:[]}]});
  });
  const btn = (name:string)=>page.getByRole("button",{name,exact:true});
  await btn("Tap to Enable Audio").first().click();
  await btn("Synth Lab").first().click();
  await page.getByLabel("Synthesis",{exact:true}).selectOption("study-2");
  await page.getByLabel("Oscillator B",{exact:true}).selectOption("0");
  await btn("Preview C4").click();
  await btn("Apply voice").click();
  await expect(page.getByRole("dialog",{name:"Synth Lab"})).toBeHidden();
  await btn("Synth Lab").first().click();
  await expect(page.getByLabel("Oscillator B",{exact:true})).toHaveValue("0");
  await page.keyboard.press("Escape");
  await btn("Sound Vault").click();
  await btn("Browse Sound Vault catalog").click();
  await page.getByText("Arrangements, playable instruments and kits").click();
  await page.getByLabel("Studio pack").selectOption("14");
  expect(requests).toEqual([]);
  await btn("Add pack to project").click();
  await expect(page.getByRole("dialog",{name:"Sound Vault catalog"})).toBeHidden({timeout:30000});
  expect(requests.length).toBe(14);
  const check = await page.evaluate(async()=>{
    const { getStore } = await import("/src/store.ts");
    const { loadPack } = await import("/src/lib/creative/factoryBanks.ts");
    const db = await import("/src/lib/storage/db.ts");
    const { audio } = await import("/src/lib/audio/engine.ts");
    const store=getStore();
    await loadPack(15,new AbortController().signal);
    const project=store.state.project;
    const native=window.fetch;
    window.fetch=(input,init)=>{
      const url = input instanceof Request ? input.url : String(input);
      if (/^(blob:|data:)/.test(url)) return native(input,init);
      return Promise.reject(Error("offline"));
    };
    try {
      await db.saveProject(project);
      const saved=await db.loadProject(project.id);
      const restored=db.parseProjectJson(await db.projectToJson(saved!,"project-compact"));
      audio.setProjectSampleLibrary(restored.samples);
      const peaks=[];
      for(const t of restored.tracks) {
        audio.ensureTrack(t,{reason:"custom-instrument-selected"});
        audio.startNote(t.id,"C4");
        await audio.whenMappedInstrumentReady(t.id);
        audio.startNote(t.id,"C4");
        let peak=-Infinity;
        for(let i=0;i<26;i++){
          await new Promise(r=>setTimeout(r,20));
          peak=Math.max(peak,Number(audio.getTrackMeter(t.id)?.getValue()??-Infinity));
        }
        peaks.push(peak);
        audio.stop();
      }
      return {peaks, recipe:restored.tracks[0].sampleInstrument?.synthesis,
        banks:restored.tracks.map(t=>t.sampleInstrument?.definition?.zones.length),
        samples:restored.samples?.filter(s=>s.blob?.size).length};
    } finally { window.fetch=native; }
  });
  expect(requests.length).toBe(40);
  expect(check.banks).toEqual([8,14,26]);
  expect(check.samples).toBe(48);
  expect(check.recipe?.engine).toBe("Afterglow");
  if(check.recipe?.engine==="Afterglow") expect(check.recipe.values[1]).toBe(0);
  expect(check.peaks.every(db=>db>-70),JSON.stringify(check)).toBe(true);
});
