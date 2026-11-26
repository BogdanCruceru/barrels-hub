// Run with five prebuilt production dist directories: Slice 0, v22, A, B, C.
// Requires the same local Playwright and Chromium as the Web browser tests.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.BH_BROWSER_PLAYWRIGHT_MODULE || "playwright");
const dirs = process.argv.slice(2).map(p => resolve(p));
assert.equal(dirs.length, 5, "Expected Slice0, v22, A, B, C");
const shells = await Promise.all(dirs.map(p => readFile(resolve(p,"index.html"),"utf8")));
const scripts = shells.map(s => s.match(/src="(\/assets\/index-[^"]+.js)"/)[1]);
assert.equal(new Set(scripts).size, 5);
const locationId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const user = {userId:"11111111-1111-4111-8111-111111111111",displayName:"Synthetic",roles:["STAFF"],locationIds:[locationId]};
const attachment = {id:"44444444-4444-4444-8444-444444444444",role:"REPORT",status:"AVAILABLE"};
let requestKey;
let finishUpload;
let uploaded=false;
let current = 0;
let failAsset = false;
const timeline = [];
function mark(event, details = {}) { const entry = { time: Date.now(), event, ...details }; timeline.push(entry); console.log(JSON.stringify(entry)); }
const server = createServer(async (req,res) => {
  try {
    const path = new URL(req.url,"http://localhost").pathname;
    if (path === "/qa-upload" && req.method === "PUT") {
      mark("upload-in-progress");
      await new Promise(done=>{finishUpload=done;req.resume();});
      uploaded=true;
      res.writeHead(200).end(); return;
    }
    if (path === "/qa-activation-failure") { mark("activation-refused"); res.writeHead(204).end(); return; }
    res.setHeader("Cache-Control","no-store");
    if (path.startsWith("/api/")) {
      res.setHeader("Content-Type","application/json");
      if (path === "/api/v1/locations") {res.end(JSON.stringify([{id:locationId,name:"Local",code:"QA"}]));return;}
      if (path === "/api/v1/requests" && req.method === "POST") {
        const key=req.headers["idempotency-key"];
        if (!requestKey) {requestKey=key;res.writeHead(503).end('{"message":"Synthetic unknown result"}');return;}
        assert.equal(key,requestKey);
        res.end('{"id":"22222222-2222-4222-8222-222222222222","code":"QA","kind":"PROBLEM_REPORT"}');return;
      }
      if (path.endsWith("/initiate")) {res.end(JSON.stringify({attachment:{...attachment,status:"INITIATED"},upload:{method:"PUT",url:origin+"/qa-upload"}}));return;}
      if (path.endsWith("/finalize")) {res.end(JSON.stringify(attachment));return;}
      if (path.includes("/attachments/requests/")) {res.end(JSON.stringify(uploaded?[attachment]:[]));return;}
      res.end(JSON.stringify(path.endsWith("/me") ? user : path.endsWith("/ready") ?
        {status:"ready",protocols:{reassignment:"reassign-v19-uuid-v1",reconciliation:"reassignment-terminal-v1",taskTimeline:"timeline-correction-v1",conversationPhotos:"photos-v22"}} :
        path.includes("attention-overview") ? {entries:[],tasks:[],taskActions:[]} : path.endsWith("summary") ? {} : []));
      return;
    }
    if (failAsset && path === scripts[current]) { res.writeHead(503).end(); mark("install-asset-refused"); return; }
    const filename = resolve(dirs[current],"." + (extname(path) ? path : "/index.html"));
    if (!filename.startsWith(dirs[current] + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(filename);
    res.setHeader("Content-Type", ({".js":"text/javascript",".html":"text/html",".css":"text/css",".webmanifest":"application/manifest+json",".png":"image/png",".svg":"image/svg+xml"})[extname(filename)] || "application/octet-stream");
    res.end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0,"127.0.0.1",r));
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
let recent;
try {
  browser = await chromium.launch({executablePath:process.env.BH_BROWSER_EXECUTABLE, args:["--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
  const ctx = await browser.newContext();
  await ctx.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await ctx.addInitScript(({user}) => {
    if (!localStorage.getItem("qa-seeded")) {
      localStorage.setItem("qa-seeded","1");
      localStorage.setItem("barrels.accessToken","synthetic-session");
      localStorage.setItem("barrels.principal",JSON.stringify(user));
    }
    let previous = "";
    const observer = new MutationObserver(() => {
      const value = document.querySelector(".pwa-update-notice")?.textContent || "";
      if (value === "Aplicația a fost actualizată." && previous !== value) console.log("QA:toast");
      previous = value;
    });
    observer.observe(document,{subtree:true,childList:true,characterData:true});
    navigator.serviceWorker.addEventListener("message",event => {
      if (sessionStorage.getItem("qa-silent") && event.data.action === "check") event.stopImmediatePropagation();
      if (sessionStorage.getItem("qa-race") && event.data.action === "hold") {
        const editor = document.createElement("textarea"); editor.id="qa-race-editor"; editor.value="unsubmitted"; document.body.append(editor);
        sessionStorage.removeItem("qa-race"); console.log("QA:late-edit");
      }
    },true);
    navigator.serviceWorker.addEventListener("controllerchange",()=>console.log("QA:controller"));
    navigator.serviceWorker.ready.then(reg=>reg.addEventListener("updatefound",()=>{
      console.log("QA:detected");
      const worker=reg.installing;
      worker?.addEventListener("statechange",()=>console.log("QA:"+worker.state));
    }));
    window.addEventListener("DOMContentLoaded",()=>console.log("QA:loaded:"+document.querySelector("script[type=module]")?.getAttribute("src")));
  },{user});
  async function open(label) {
    const page=await ctx.newPage();
    recent=page;
    page.on("console",m=>{if(m.text().startsWith("QA:")) mark(m.text().slice(3),{label});});
    page.on("pageerror",err=>mark("page-error",{message:err.message}));
    await page.goto(origin);
    return page;
  }
  const bundle = page => page.locator("script[type=module]").first().getAttribute("src");
  const update = page => page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;await r.update();});
  const online = page => page.evaluate(()=>window.dispatchEvent(new Event("online")));
  async function expectBundle(p,idx) { await p.waitForFunction(asset => document.querySelector("script[type=module]")?.getAttribute("src")===asset,scripts[idx],{timeout:90_000}); }
  async function waiting(p) { await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting,null,{timeout:15000}); }
  async function testDesktop() {
    let p=await open("legacy");
    await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    await p.close(); p=await open("installed-legacy");
    await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000});
    await expectBundle(p,0);
    current=1;
    await update(p);
    await waiting(p);
    await p.getByRole("button",{name:"Actualizează",exact:true}).click({timeout:10000});
    await p.getByText(/Actualizarea este pregătită/).waitFor({timeout:14000});
    assert.equal(await bundle(p),scripts[0]); mark("legacy-prepared-old-js");
    await p.close();
    p=await open("v22"); await expectBundle(p,1);
    current=2;
    await update(p); await waiting(p);
    assert.equal(await bundle(p),scripts[1]); await p.close();
    p=await open("first"); await expectBundle(p,2);
    await p.getByText("Aplicația a fost actualizată.",{exact:true}).waitFor();
    const priorToasts = timeline.filter(e=>e.event==="toast").length;
    assert.equal(priorToasts, 1);
    const cdp = await ctx.newCDPSession(p);
    let registrationId;
    cdp.on("ServiceWorker.workerRegistrationUpdated",({registrations})=>{
      for (const r of registrations) if (r.scopeURL === origin+"/" && !r.isDeleted) registrationId = r.registrationId;
    });
    await cdp.send("ServiceWorker.enable");
    await ctx.grantPermissions(["notifications"],{origin});
    for (let i=0;i<20 && !registrationId;i++) await delay(50);
    const originalRegistration=registrationId;
    assert(originalRegistration);
    const q=await open("second"); await expectBundle(q,2);
    await delay(500);
    const peerCDP = await ctx.newCDPSession(q);
    await q.evaluate(()=>{const t=document.createElement("textarea");t.id="qa-frozen-draft";t.value="draft in suspended window";document.body.append(t);});
    await peerCDP.send("Page.setWebLifecycleState",{state:"frozen"}); mark("peer-frozen");
    current=3; mark("B-published");
    await online(p); await waiting(p); await delay(2300);
    assert.equal(await bundle(p),scripts[2]);
    await peerCDP.send("Page.setWebLifecycleState",{state:"active"}); mark("peer-resumed");
    assert.equal(await q.locator("#qa-frozen-draft").inputValue(),"draft in suspended window");
    await q.evaluate(()=>{sessionStorage.setItem("qa-silent","1");document.querySelector("#qa-frozen-draft").remove();});
    await online(p); await delay(2200);
    assert.equal(await bundle(p),scripts[2]); assert.equal(await bundle(q),scripts[2]); mark("silent-veto");
    await q.getByRole("link",{name:/Raportează o problemă/}).click();
    await q.getByLabel("Titlu",{exact:true}).fill("Synthetic report");
    await q.getByLabel("Descriere",{exact:true}).fill("Unsubmitted draft");
    await q.getByLabel("Alege fotografii din galerie").setInputFiles({name:"synthetic.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2LsAAAAASUVORK5CYII=","base64")});
    await q.evaluate(()=>sessionStorage.removeItem("qa-silent"));
    await online(p); await delay(2200); assert.equal(await bundle(p),scripts[2]); mark("draft-photo-veto");
    const submit=q.getByRole("button",{name:"Trimite cererea"});
    await submit.click(); await q.getByText("Synthetic unknown result").waitFor();
    await online(p); await delay(1500); assert.equal(await bundle(p),scripts[2]); mark("uncertain-write-veto");
    await submit.click();
    for (let i=0;i<50 && !finishUpload;i++) await delay(100);
    assert(finishUpload,"Expected real upload PUT"); await online(p); await delay(1800);
    assert.equal(await bundle(q),scripts[2]); mark("upload-veto");
    await q.evaluate(()=>sessionStorage.setItem("qa-race","1"));
    finishUpload(); await q.waitForURL("**/requests?created=QA");
    await q.getByRole("link",{name:"Acasă",exact:true}).first().click();
    await online(p); await q.locator("#qa-race-editor").waitFor({timeout:25000});
    await delay(400); assert.equal(await bundle(p),scripts[2]); mark("late-edit-veto");
    // Inject one platform rejection in the running worker, without altering any build.
    for (const worker of ctx.serviceWorkers()) await worker.evaluate(() => {
      const activate = self.skipWaiting.bind(self);
      self.skipWaiting = async () => {
        self.skipWaiting = activate;
        await fetch("/qa-activation-failure");
        throw Error("Synthetic activation rejection");
      };
    });
    await q.evaluate(()=>document.querySelector("#qa-race-editor").remove());
    mark("safe-again");
    await Promise.all([expectBundle(p,3),expectBundle(q,3)]);
    assert(timeline.some(e=>e.event==="activation-refused"));
    assert.equal((await fetch(origin+scripts[2])).status,404,"The new distribution must not contain the old asset");
    assert.equal(await p.evaluate(path=>fetch(path).then(r=>r.status),scripts[2]),200);
    assert.equal(await p.evaluate(()=>localStorage.getItem("barrels.accessToken")),"synthetic-session");
    await delay(5500);
    assert.equal(timeline.filter(e=>e.event==="toast").length,priorToasts+1);
    assert.equal(await p.getByText("Aplicația a fost actualizată.").count()+await q.getByText("Aplicația a fost actualizată.").count(),0);
    await q.close(); current=4;
    await ctx.setOffline(true); await delay(300); assert.equal(await bundle(p),scripts[3]); mark("offline");
    failAsset=true; mark("C-published"); await ctx.setOffline(false); await online(p);
    await p.waitForTimeout(1200);
    assert(timeline.some(e=>e.event==="install-asset-refused")); assert.equal(await bundle(p),scripts[3]);
    failAsset=false;
    await expectBundle(p,4); await delay(600);
    assert.equal(timeline.filter(e=>e.event==="toast").length,priorToasts+2);
    const taskId="67838862-429b-4c0c-a4c2-f6767fc57b82", eventId="cb0a820a-1f83-4ef2-9749-fb1f6088e9ec";
    assert.equal(registrationId,originalRegistration);
    assert.equal(await p.evaluate(()=>Notification.permission),"granted");
    await cdp.send("ServiceWorker.deliverPushMessage",{origin,registrationId,data:JSON.stringify({
      v:1,type:"TASK_CONVERSATION_MESSAGE",taskId,eventId,url:"/tasks?taskId="+taskId+"&conversation=1"
    })});
    await p.waitForFunction(async tag=>(await (await navigator.serviceWorker.ready).getNotifications({tag})).length===1, "barrels-push-"+eventId);
    mark("local-push-delivered");
    current=2; mark("rollback-published"); await online(p); await expectBundle(p,2);
    await delay(1000);
    assert.equal(timeline.filter(e=>e.event==="toast").length,priorToasts+2);
    assert.equal(timeline.filter(e=>e.event==="page-error").length,0);
    assert.equal(await p.evaluate(()=>location.pathname),"/");
    assert.equal(await p.evaluate(()=>localStorage.getItem("barrels.accessToken")),"synthetic-session");
    current=1;
    mark("legacy-rollback-published"); await online(p); await waiting(p);
    await delay(2200);
    assert.equal(await bundle(p),scripts[2]);
    await p.close(); p=await open("rolled-back-v22"); await expectBundle(p,1);
    assert.equal(await p.evaluate(()=>localStorage.getItem("barrels.accessToken")),"synthetic-session");
    for (const [label, index] of [["first",3],["second",3],["first",4]]) {
      assert.equal(timeline.filter(e=>e.label===label && e.event==="loaded:"+scripts[index]).length,1);
    }
  }
  await testDesktop();
  await ctx.close();
  for (const profile of ["Pixel 7", "iPhone 13"]) {
    current=2;
    const mobile = await browser.newContext(devices[profile]);
    mobile.setDefaultTimeout(15000);
    try {
      await mobile.route("**/*",route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
      let phone = await mobile.newPage();
      recent=phone;
      phone.on("pageerror",e=>mark("mobile-page-error",{profile,message:e.message}));
      mark("mobile-open",{profile});
      await phone.goto(origin);
      await phone.waitForFunction(async()=> (await navigator.serviceWorker.getRegistration())?.active?.state === "activated",null,{timeout:15000});
      await phone.close();
      phone = await mobile.newPage(); recent=phone;
      await phone.goto(origin+"/login");
      mark("mobile-controlled",{profile,path:new URL(phone.url()).pathname});
      await expectBundle(phone,2);
      await phone.waitForURL("**/login");
      assert.equal(await phone.getByText("Aplicația a fost actualizată.",{exact:true}).count(),0);
      const pin=phone.locator("input").last();
      await pin.fill("1234");
      current=3;
      await online(phone); await waiting(phone); await delay(2500);
      mark("mobile-draft-deferred",{profile});
      assert.equal(await pin.inputValue(),"1234");
      assert.equal(await bundle(phone),scripts[2]);
      await pin.fill(""); await pin.blur();
      await phone.waitForFunction(asset=>document.querySelector("script[type=module]")?.getAttribute("src")===asset,scripts[3],{timeout:25000});
      await phone.getByText("Aplicația a fost actualizată.",{exact:true}).waitFor();
      mark("mobile-emulation-pass",{profile});
    } catch(error) {
      console.error("Mobile state",await recent.evaluate(async()=>({
        locks:await navigator.locks.query(),storage:Object.keys(sessionStorage),local:Object.keys(localStorage),
        controls:[...document.querySelectorAll("form,input,select,textarea")].map(el=>[el.tagName,el.hasAttribute("value"),!!el.value,!!el.closest("[data-pwa-clean-login]")]),
        url:location.href,controller:navigator.serviceWorker.controller?.state,scope:(await navigator.serviceWorker.getRegistration())?.scope,
        waiting:(await navigator.serviceWorker.getRegistration())?.waiting?.state,notice:document.querySelector(".pwa-update-notice")?.textContent
      })));
      throw error;
    } finally { await mobile.close(); }
  }
  mark("PASS");
} catch (error) {
  if (recent && !recent.isClosed()) {
    for (const worker of recent.context().serviceWorkers()) {
      console.error("Local window roster",JSON.stringify(await worker.evaluate(async()=>({
        locks:await navigator.locks.query(),clients:(await self.clients.matchAll({type:"window",includeUncontrolled:true})).map(c=>c.id)
      })).catch(()=>null)));
    }
    console.error("Local test state",await recent.evaluate(async()=>{
      const reg=await navigator.serviceWorker.getRegistration();
      return {path:location.pathname,controller:navigator.serviceWorker.controller?.state,
        active:reg?.active?.state,waiting:reg?.waiting?.state,installing:reg?.installing?.state,
        locks:await navigator.locks.query(),caches:await caches.keys(),notice:document.querySelector(".pwa-update-notice")?.textContent,
        controls:[...document.querySelectorAll("input,textarea,select")].map(el=>el.tagName),visibility:document.visibilityState};
    }).catch(()=>undefined));
  }
  throw error;
} finally { await browser?.close(); await new Promise(r=>server.close(r)); }
