// Same-origin synthetic Share Target POST through the installed production worker.
import {createRequire} from "node:module";
import {demoPin,login} from "./cplus-fixtures.mjs";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import assert from "node:assert/strict";
const {chromium}=createRequire(import.meta.url)(process.env.BH_BROWSER_PLAYWRIGHT_MODULE);
const origin="http://127.0.0.1:43172";
const folder="data/evidence/";
mkdirSync(folder,{recursive:true});
await login("executive.manager");
const browser=await chromium.launch({executablePath:process.env.BH_BROWSER_EXECUTABLE,
  args:["--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
try{
 const ctx=await browser.newContext({locale:"ro-RO",viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"allow",reducedMotion:"reduce"});
 const setup=await ctx.newPage();
 await setup.goto(origin+"/login");
 await setup.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
 await setup.close();
 const p=await ctx.newPage();
 p.setDefaultTimeout(12500);
 const posts=[];
 p.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.includes("/attachments/"))posts.push("upload")});
 await p.goto(origin+"/login");
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await p.locator("form input").first().fill("executive.manager");
 await p.locator("input[type=password]").fill(demoPin("executive.manager"));
 await p.locator("form button[type=submit]").click();
 await p.locator(".rt-task").first().waitFor();
 const picture=readFileSync("apps/web/public/branding/report-track/cplus/reper-192.png").toString("base64");
 await p.evaluate(data=>{
   const form=document.createElement("form");
   form.action="/share-target";
   form.method="POST";
   form.enctype="multipart/form-data";
   form.addEventListener("formdata",event=>{
     event.formData.append("files",new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],"Probă locală.png",{type:"image/png"}));
   });
   document.body.append(form); form.submit(); form.remove();
 },picture);
 await p.getByRole("heading",{name:"Importă fișiere",exact:true}).waitFor();
 await p.locator(".share-file-name").first().waitFor();
 for(const mode of ["dark","light"]){
   if(mode==="light")await p.locator(".rt-header .rt-switch").click();
   await p.screenshot({path:folder+"share-"+mode+".png",animations:"disabled"});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
 }
 await p.getByRole("button",{name:"Anulează",exact:true}).click();
 await p.locator(".share-page").waitFor({state:"hidden"});
 assert.equal(posts.length,0);
 console.log("Share Target accepted locally and cancelled without upload");
 await p.goto(origin+"/new?kind=PROBLEM_REPORT");
 const input=p.locator(".ant-picker-input input").first();
 await input.waitFor();
 const widths=[];
 for(const width of [320,390,768,1440]){
   await p.setViewportSize({width,height:width===320?640:844});
   const sizes=await p.evaluate(()=>[...document.querySelectorAll('input:not([type=file]),select,textarea')].filter(e=>e.getBoundingClientRect().height>0).map(e=>parseFloat(getComputedStyle(e).fontSize)));
   console.log(width,"field sizes",sizes);
   assert.ok(sizes.length>0&&sizes.every(v=>v>=16));
   await input.click();
   const panel=p.locator(".assignment-deadline-popup:visible").first();
   await panel.waitFor();
   const rect=await panel.boundingBox();
   assert.ok(rect.x>=-1&&rect.x+rect.width<=width+1);
   await p.screenshot({path:folder+"date-"+width+".png",animations:"disabled"});
   await input.press("Escape");
   await panel.waitFor({state:"hidden"});
   widths.push({width,sizes});
 }
 writeFileSync(folder+"mobile.json",JSON.stringify({share:"intercepted and cancelled",widths},null,2));
}finally{await browser.close()}
