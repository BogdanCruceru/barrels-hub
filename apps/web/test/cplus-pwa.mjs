// Actual production service workers, fresh local browser and ephemeral origin.
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {readFileSync,writeFileSync,existsSync,mkdirSync} from "node:fs";
import {resolve,extname,sep} from "node:path";
import assert from "node:assert/strict";
const {chromium}=createRequire(import.meta.url)(process.env.BH_BROWSER_PLAYWRIGHT_MODULE);
const versions=["data/build-A","apps/web/dist"].map(folder=>{
  const dir=resolve(folder);
  const html=readFileSync(resolve(dir,"index.html"),"utf8");
  const manifest=JSON.parse(readFileSync(resolve(dir,"manifest.webmanifest")));
  const sw=readFileSync(resolve(dir,"sw.js"),"utf8");
  for(const field of ["scope","start_url","id"])assert.equal(manifest[field],"/");
  assert.equal(manifest.share_target.action,"/share-target");
  assert.equal(manifest.icons.filter(i=>i.purpose==="maskable").length,2);
  for(const icon of manifest.icons){
    const bytes=readFileSync(dir+icon.src);
    assert.equal(bytes.readUInt32BE(16)+"x"+bytes.readUInt32BE(20),icon.sizes);
    assert.ok(sw.includes(icon.src.slice(1)));
  }
  assert.ok(!sw.includes("design-lab"));
  return {dir,build:html.match(/<meta name="pwa-build" content="([^"]+)"/)[1],manifest};
});
assert.deepEqual(versions[0].manifest,versions[1].manifest);
assert.notEqual(versions[0].build,versions[1].build);
const types={".js":"application/javascript",".css":"text/css",".html":"text/html",".svg":"image/svg+xml",".png":"image/png",".webmanifest":"application/manifest+json"};
let live=0;
const server=createServer((req,res)=>{
  const path=new URL(req.url,"http://127.0.0.1").pathname;
  const dir=versions[live].dir;
  const file=resolve(dir,"."+(extname(path)?path:"/index.html"));
  res.setHeader("Cache-Control","no-store");
  if(path.startsWith("/api/")){res.writeHead(200,{"Content-Type":"application/json"});return res.end('{"status":"ready"}');}
  if(!file.startsWith(dir+sep)||!existsSync(file)){res.writeHead(404);return res.end();}
  res.writeHead(200,{"Content-Type":types[extname(file)]||"application/octet-stream"});
  res.end(readFileSync(file));
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({executablePath:process.env.BH_BROWSER_EXECUTABLE,args:["--disable-background-networking"]});
const results=[];
const pass=text=>{results.push(text);console.log(text)};
try{
 const before=await browser.newPage({serviceWorkers:"block"});
 await before.route("**/assets/*.js",r=>r.abort());
 await before.addInitScript(()=>localStorage.setItem("report-track.theme.v1","light"));
 await before.goto(origin+"/login");
 assert.equal(await before.locator("html").getAttribute("data-rt-theme"),"light");
 assert.equal(await before.locator("meta[name=theme-color]").getAttribute("content"),"#eaf1f1");
 assert.equal(await before.locator("#root").innerHTML(),"");
 await before.close();
 pass("Saved theme before React");
 const ctx=await browser.newContext({serviceWorkers:"allow"});
 const installer=await ctx.newPage();
 await installer.goto(origin+"/login");
 await installer.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
 await installer.waitForTimeout(1000);
 await installer.close();
 const page=await ctx.newPage();
 page.setDefaultTimeout(112000);
 const current=()=>page.locator("meta[name=pwa-build]").getAttribute("content");
 const controlled=async()=>{
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await page.locator("input[type=password]").waitFor();
 };
 const change=async n=>{
  live=n;
  await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;await r.update()});
 };
 const confirm=async n=>{
  await page.waitForFunction(id=>document.querySelector("meta[name=pwa-build]")?.content===id,versions[n].build);
  await controlled();
  await page.waitForTimeout(650);
  assert.equal(await current(),versions[n].build);
 };
 await page.goto(origin+"/login");
 await controlled();
 pass("Installed and controlling A");
 assert.equal(await page.locator("html").getAttribute("data-rt-theme"),"dark");
 const username=page.locator("form input").first();
 await username.fill("draft-local");
 await change(1);
 await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting);
 await page.waitForTimeout(1300);
 assert.equal(await current(),versions[0].build);
 assert.equal(await username.inputValue(),"draft-local");
 pass("Waiting B preserved draft on A");
 await username.fill("");
 await username.blur();
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await confirm(1);
 pass("Coordinated reload to B");
 await page.context().setOffline(true);
 await page.reload();
 await confirm(1);
 pass("Offline login shell B");
 await page.context().setOffline(false);
 await change(0);
 await confirm(0);
 pass("Automatic return to A");
 mkdirSync("data/evidence",{recursive:true});
 writeFileSync("data/evidence/pwa.json",JSON.stringify({builds:versions.map(v=>v.build),results},null,2));
}finally{await browser.close();server.close()}
