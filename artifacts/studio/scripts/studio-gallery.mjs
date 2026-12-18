// Exercise the actual static build in isolated, disposable browser contexts.
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { createStaticReleaseServer, readDeployment } from "./static-release-server.mjs";

const root = resolve(import.meta.dirname, "../../..");
const directory = resolve(process.argv[2] || "studio-gallery");
await mkdir(directory, { recursive: true });
const server = createStaticReleaseServer(readDeployment(await readFile(join(root,".replit"),"utf8"),root));
server.listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, chromiumSandbox:true});
const results = [];
try {
  for (const [width,height] of [[1920,1080],[2560,1440],[1366,768],[1480,940],[1024,768],[390,844],[320,568]]) {
    const page = await browser.newPage({viewport:{width,height},hasTouch:width<=1024,isMobile:width<700,serviceWorkers:"block",reducedMotion:"reduce"});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>{
      localStorage.setItem("studio.onboardingShown","1");
      localStorage.setItem("studio.settings.v1",JSON.stringify({uiMode:"expert",tutorEnabled:false,autosaveEnabled:false,restoreLastProjectOnLaunch:false}));
    });
    const origin=process.argv[3]==="live"?"https://shotgunninjas.studio":"http://127.0.0.1:"+server.address().port;
    await page.goto(origin+"/studio",{waitUntil:"domcontentloaded"});
    await page.getByRole("navigation",{name:width<700?"Phone workspaces":"Studio workspaces"}).waitFor();
    const readyMs = await page.evaluate(()=>Math.round(performance.now()));
    await page.waitForLoadState("networkidle");
    await page.evaluate(()=>document.fonts.ready);
    const mod = page.locator("#workspace-inspector").getByRole("button",{name:"MOD",exact:true});
    const box=await mod.boundingBox({timeout:500}).catch(()=>null);
    const file=width+"x"+height+".png";
    await page.screenshot({path:join(directory,file),animations:"disabled"});
    const data=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,heap:performance.memory?.usedJSHeapSize,entry:document.querySelector("script[type=module][src]")?.getAttribute("src")}));
    results.push({file,readyMs,...data,mod:box,errors});
    console.log(results.at(-1));
    await page.close();
  }
  await writeFile(join(directory,"metrics.json"),JSON.stringify({browser:browser.version(),results},null,2)+"\n");
} finally { await browser.close();server.close(); }
