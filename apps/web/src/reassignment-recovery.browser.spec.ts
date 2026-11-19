// Node runner drives real Chromium pages. No mocked IndexedDB implementation.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFileSync, existsSync, statSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";
const require=createRequire(import.meta.url);
const actorId="4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",taskId="0fe92e90-19c9-4117-a386-eaaae80ecad8";
const instance="http://127.0.0.1:39991/api/v1";
const c={instance,actorId};
const input=()=>({operationId:crypto.randomUUID(),assigneeId:actorId,dueAt:"2031-09-03T18:00:00.000Z"});
const protocols={reassignment:"reassign-v19-uuid-v1",reconciliation:"reassignment-terminal-v1"};
let server:ViteDevServer,browser:any,base:string;
let workerVersion=1;
beforeAll(async()=>{
  if(!process.env.BH_BROWSER_PLAYWRIGHT_MODULE || !process.env.BH_BROWSER_EXECUTABLE)throw new Error("Real-browser test requires explicit local Playwright module and browser executable; not a skipped test");
  server=await createServer({configFile:false,root:process.cwd(),optimizeDeps:{entries:[],include:["react","react-dom/client","react-router-dom","antd","dayjs","zod"]},resolve:{alias:{"@barrels/contracts":resolve(process.cwd(),"../../packages/contracts/src/index.ts")}},plugins:[react(),{name:"release-test-fixture",configureServer(server){server.middlewares.use((req,res,next)=>{const path=(req.url??"").split("?")[0]!;if(path==="/sw.js"){res.setHeader("Content-Type","application/javascript");res.setHeader("Cache-Control","no-store");res.end(readFileSync(resolve(process.cwd(),"dist/sw.js"),"utf8")+"\n// synthetic-update-"+workerVersion+"\nself.addEventListener('message', e => { if(e.data?.type === 'TEST_VERSION') e.ports[0].postMessage("+workerVersion+"); });");return;}const asset=resolve(process.cwd(),"dist","."+path);if(path!=="/"&&asset.startsWith(resolve(process.cwd(),"dist")+String.fromCharCode(92))&&existsSync(asset)&&statSync(asset).isFile()){res.setHeader("Cache-Control",path.startsWith("/assets/")?"public,max-age=31536000,immutable":"no-cache");res.end(readFileSync(asset));return;}next();});server.middlewares.use("/release-test",(_req,res)=>{res.setHeader("Content-Type","text/html");res.end('<html><head><script type="module">import RefreshRuntime from "/@react-refresh";RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script></head><body><div id="root"></div></body></html>');});},resolveId(id){if(id==="virtual:release-fixture")return id;},load(id){if(id==="virtual:release-fixture")return `import React from "react";import {createRoot} from "react-dom/client";import {MemoryRouter} from "react-router-dom";import {AuthProvider} from "/src/auth.tsx";import {TasksPage} from "/src/TasksPage.tsx";import {PwaUpdateNotice,ReleaseSafetyNotice} from "/src/pwa.tsx";export function mount(){window.root=createRoot(document.getElementById("root"));window.root.render(React.createElement(React.Fragment,null,React.createElement(PwaUpdateNotice),React.createElement(ReleaseSafetyNotice),React.createElement(MemoryRouter,null,React.createElement(AuthProvider,null,React.createElement(TasksPage)))));}`;}}],define:{"import.meta.env.VITE_API_URL":JSON.stringify(instance)},server:{host:"127.0.0.1",port:0,hmr:false}});

  await server.listen();base=`http://127.0.0.1:${(server.httpServer!.address() as {port:number}).port}`;
  browser=await require(process.env.BH_BROWSER_PLAYWRIGHT_MODULE).chromium.launch({executablePath:process.env.BH_BROWSER_EXECUTABLE,headless:true});
  console.log("REAL_BROWSER_VERSION",browser.version());
},30000);
afterAll(async()=>{await browser?.close();await server?.close();});
async function context(){
  const ctx=await browser.newContext();ctx.setDefaultTimeout(8000);
  // Block everything except this loopback Vite server and synthetic API.
  await ctx.route("**/*",async(route:any)=>{
    const url=route.request().url();
    if(url.startsWith(base))return route.continue();
    if(url.startsWith(instance))return route.fulfill({status:503,contentType:"application/json",body:"{}",headers:{"Access-Control-Allow-Origin":"*"}});
    return route.abort();
  });
  return ctx;
}
async function page(ctx:any){const p=await ctx.newPage();await p.goto(base+"/release-test");await p.evaluate(async()=>{(window as any).store=await new Function("return import('/src/reassignment-recovery-store.ts')")();});return p;}
async function until(p:any,predicate:any,arg?:any){await expect.poll(()=>p.evaluate(predicate,arg),{timeout:10000}).toBe(true);}
async function list(p:any,who=c){return p.evaluate(async(c:any)=>(window as any).store.listRecovery(c),who);}
async function reserve(p:any,op=input(),who=c,id=taskId){return p.evaluate(async({c,op,id}:any)=>(window as any).store.reserveRecovery(c,id,op),{c:who,op,id});}
describe("real browser durable cross-tab coordination",()=>{
  it("serializes concurrent reservations; preserves UNKNOWN across refresh, other tabs and account partitions",async()=>{
    const ctx=await context();try {
      const [a,b]=await Promise.all([page(ctx),page(ctx)]);
      for(const p of [a,b])await p.evaluate(()=>{Object.defineProperty(window,"BroadcastChannel",{value:undefined,configurable:true});});
      const outcomes=await Promise.allSettled([reserve(a),reserve(b)]);
      expect(outcomes.filter(x=>x.status==="fulfilled")).toHaveLength(1);
      const [op]=await list(b);expect(op.state).toBe("UNKNOWN");
      await a.reload();await a.evaluate(async()=>{(window as any).store=await new Function("return import('/src/reassignment-recovery-store.ts')")();});
      expect((await list(a))[0].operationId).toBe(op.operationId);
      expect(await list(b,{instance,actorId:"4b7574ee-13a4-44a8-8ec0-d5a1da3e4199"})).toEqual([]);
      await expect(reserve(b,input(),{instance,actorId:"4b7574ee-13a4-44a8-8ec0-d5a1da3e4199"})).rejects.toThrow();
      expect(await list(b,{instance:instance+"-other",actorId})).toEqual([]);
    }finally{await ctx.close();}
  });
  it("imports both conflicting legacy UUIDs; payload conflict never overwrites or silently loses the legacy copy",async()=>{
    const ctx=await context();try{
      const a=await page(ctx),b=await page(ctx),first=input(),second=input();
      await reserve(a,first);
      const importLegacy=async(op:any)=>b.evaluate(async({c,taskId,op}:any)=>{
        sessionStorage.setItem(`barrels:reassignment:${c.actorId}:${taskId}`,JSON.stringify(op));
        await (window as any).store.importLegacyRecovery(c);
      },{c,taskId,op});
      await importLegacy(second);expect((await list(a)).map((op:any)=>op.operationId).sort()).toEqual([first.operationId,second.operationId].sort());
      await expect(importLegacy({...first,dueAt:"2032-01-01T00:00:00.000Z"})).rejects.toThrow();
      expect(await b.evaluate(()=>sessionStorage.length)).toBe(1);expect(await list(a)).toHaveLength(2);
      await expect(reserve(a)).rejects.toThrow();
    }finally{await ctx.close();}
  });
  it("stores only allowed fields and cleans old released terminal records without deleting UNKNOWN",async()=>{
    const ctx=await context();try{
      const p=await page(ctx),old=await reserve(p,{...input(),password:"synthetic-must-not-persist",description:"synthetic-must-not-persist"} as any);
      expect(Object.keys(old)).not.toContain("password");expect(Object.keys(old)).not.toContain("description");
      await p.evaluate(async({c,old}:any)=>{await (window as any).store.terminalRecovery(c,old,"ABORTED");await (window as any).store.releaseRecovery(c,old);},{c,old});
      const unknown=await reserve(p);
      await p.evaluate(async()=>{
        const db=await new Promise<IDBDatabase>((resolve,reject)=>{const request=indexedDB.open("barrels-reassignment-recovery-v1",1);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
        await new Promise<void>((resolve,reject)=>{const tx=db.transaction("operations","readwrite"),store=tx.objectStore("operations"),get=store.openCursor();get.onsuccess=()=>{const cursor=get.result;if(!cursor)return;cursor.update({...cursor.value,createdAt:0,...(cursor.value.released?{terminalAt:1}:{})});cursor.continue();};tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});db.close();
      });
      const recent=await reserve(p,input(),c,"0fe92e90-19c9-4117-a386-eaaae80ecad9");
      await p.evaluate(async({c,recent}:any)=>{await (window as any).store.terminalRecovery(c,recent,"COMPLETED");await (window as any).store.releaseRecovery(c,recent);},{c,recent});
      expect((await list(p)).map((op:any)=>op.operationId)).toEqual([unknown.operationId]);
      const ids=await p.evaluate(async()=>{const db=await new Promise<IDBDatabase>(resolve=>{const req=indexedDB.open("barrels-reassignment-recovery-v1",1);req.onsuccess=()=>resolve(req.result);});const values=await new Promise<any[]>(resolve=>{const req=db.transaction("operations").objectStore("operations").getAll();req.onsuccess=()=>resolve(req.result);});db.close();return values.map(op=>op.operationId);});
      expect(ids).not.toContain(old.operationId);expect(ids).toContain(unknown.operationId);
    }finally{await ctx.close();}
  });
  it("keeps delayed A from releasing B and permits a new intentional same-assignee operation only after canonical release",async()=>{
    const ctx=await context();try{
      const p=await page(ctx),a=await reserve(p);
      await p.evaluate(async({c,a}:any)=>{await (window as any).store.terminalRecovery(c,a,"COMPLETED");await (window as any).store.releaseRecovery(c,a);},{c,a});
      const b=await reserve(p);
      await p.evaluate(async({c,a}:any)=>{await (window as any).store.releaseRecovery(c,a);},{c,a});
      expect((await list(p))[0].operationId).toBe(b.operationId);
      await expect(p.evaluate(async({c,a}:any)=>(window as any).store.terminalRecovery(c,a,"COMPLETED"),{c,a})).rejects.toThrow();
      expect((await list(p))[0].state).toBe("UNKNOWN");
    }finally{await ctx.close();}
  });
  it.each(["QuotaExceededError","SecurityError"])("fails closed on real storage API failure: %s",async error=>{
    const ctx=await context();try{
      const p=await page(ctx);
      await p.evaluate((error:string)=>{
        if(error==="QuotaExceededError") {
          const original=IDBObjectStore.prototype.add;
          (window as any).restore=()=>{IDBObjectStore.prototype.add=original;};
          IDBObjectStore.prototype.add=function(){throw new DOMException("Synthetic write quota failure",error);};
        } else {
          const original=indexedDB.open.bind(indexedDB);(window as any).restore=()=>{indexedDB.open=original;};indexedDB.open=()=>{throw new DOMException("Synthetic storage failure",error);};
        }
      },error);
      await expect(reserve(p)).rejects.toThrow();await p.evaluate(()=>(window as any).restore());expect(await list(p)).toEqual([]);
      await p.evaluate(()=>{Object.defineProperty(window,"indexedDB",{value:undefined,configurable:true});});
      await expect(reserve(p)).rejects.toThrow();
    }finally{await ctx.close();}
  });
  it("update gate refuses unresolved/legacy records and atomically blocks new intent during a safe update",async()=>{
    const ctx=await context();try{
      const a=await page(ctx),b=await page(ctx),op=await reserve(a);
      await expect(b.evaluate(async()=>(window as any).store.withSafePwaUpdate(async()=>{throw new Error("Update must not run");}))).rejects.toThrow("Pending recovery");
      await a.evaluate(async({c,op}:any)=>{await (window as any).store.terminalRecovery(c,op,"ABORTED");await (window as any).store.releaseRecovery(c,op);},{c,op});
      await b.evaluate(()=>{(window as any).updating=(window as any).store.withSafePwaUpdate(async()=>{(window as any).entered=true;await new Promise(resolve=>{(window as any).finish=resolve;});});});
      await until(b,()=>(window as any).entered);await expect(reserve(a)).rejects.toThrow("Update in progress");
      await b.evaluate(async()=>{(window as any).finish();await (window as any).updating;});
      expect((await reserve(a)).state).toBe("UNKNOWN");
    }finally{await ctx.close();}
  });
  it("an orphaned activation lease expires without releasing any UNKNOWN reservation",async()=>{
    const ctx=await context();try{
      const a=await page(ctx),b=await page(ctx);
      await a.evaluate(()=>{(window as any).store.withSafePwaUpdate(async()=>{(window as any).entered=true;await new Promise(()=>{});});});
      await until(a,()=>(window as any).entered===true);
      await expect(reserve(b)).rejects.toThrow("Update in progress");
      await a.close();
      await b.evaluate(()=>{const now=Date.now;Date.now=()=>now()+61000;});
      const op=await reserve(b);expect(op.state).toBe("UNKNOWN");
      await expect(reserve(b)).rejects.toThrow("Task has pending recovery");
      expect((await list(b))[0].operationId).toBe(op.operationId);
    }finally{await ctx.close();}
  });
  it("real built service worker can wait for an update without reloading or deleting UNKNOWN recovery",async()=>{
    const ctx=await context();try{
      const p=await page(ctx);
      await p.evaluate(async()=>{await navigator.serviceWorker.register("/sw.js");await navigator.serviceWorker.ready;});
      await p.reload();await p.evaluate(async()=>{(window as any).store=await new Function("return import('/src/reassignment-recovery-store.ts')")();});
      const op=await reserve(p);workerVersion++;
      await p.evaluate(async()=>{const registration=await navigator.serviceWorker.getRegistration();await registration!.update();});
      await until(p,async()=>Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
      await expect(p.evaluate(async()=>{await (window as any).store.withSafePwaUpdate(async()=>{(await navigator.serviceWorker.getRegistration())!.waiting!.postMessage({type:"SKIP_WAITING"});});})).rejects.toThrow("Pending recovery");
      expect((await list(p))[0].operationId).toBe(op.operationId);
      expect(await p.evaluate(async()=>Boolean((await navigator.serviceWorker.getRegistration())?.waiting))).toBe(true);
      await p.evaluate(async({c,op}:any)=>{await (window as any).store.terminalRecovery(c,op,"ABORTED");await (window as any).store.releaseRecovery(c,op);},{c,op});
      let navigations=0;p.on("framenavigated",()=>navigations++);
      const other=await page(ctx);
      await other.evaluate(()=>{ const input=document.createElement("textarea");input.value="Unsaved synthetic draft";document.body.append(input); });
      let otherNavigations=0;other.on("framenavigated",()=>otherNavigations++);
      await p.evaluate(async()=>{
        const safety=await new Function("return import('/src/pwa-update-safety.ts')")();
        const registration=(await navigator.serviceWorker.getRegistration())!;
        await (window as any).store.withSafePwaUpdate(()=>safety.preparePwaUpdate(async()=>{registration.waiting!.postMessage({type:"SKIP_WAITING"});},registration));
      });
      expect(await p.evaluate(async()=>!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(true);
      expect(navigations).toBe(0);expect(otherNavigations).toBe(0);
      expect(await other.locator('textarea').inputValue()).toBe("Unsaved synthetic draft");
      // Simulate saving/closing the other window before controlled reopening.
      await other.close();await p.reload();
      const served=await p.evaluate(()=>new Promise<number>(resolve=>{
        const channel=new MessageChannel();channel.port1.onmessage=e=>{resolve(e.data);channel.port1.close();};
        navigator.serviceWorker.controller!.postMessage({type:"TEST_VERSION"},[channel.port2]);
      }));
      expect(served).toBe(workerVersion);expect(navigations).toBe(1);
    }finally{await ctx.close();}
  },30000);
});

const principal={userId:actorId,displayName:"Synthetic manager",roles:["EXECUTIVE_MANAGER"],locationIds:["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"]};
const task={id:taskId,code:"BT-SYNTHETIC",title:"Canonical synthetic Task",description:"Synthetic only",status:"ASSIGNED",locationId:principal.locationIds[0],responsibleDivisionId:"20000000-0000-4000-8000-000000000001",assigneeId:actorId,assigneeName:"Synthetic executor",dueAt:"2031-09-03T18:00:00.000Z",createdAt:"2026-01-01T00:00:00.000Z",updatedAt:"2026-01-01T00:00:00.000Z",sourceRequestId:"84f652d3-12c0-4e31-8373-1a4785fb58ef",sourceRequestCode:"BR-SYNTHETIC",seenAt:"2026-01-01T00:00:00.000Z",blockedReviewAt:null};
async function fixture(ctx:any){
  const state={maintenance:false,incompatible:false,oldWrite:0,revoked:false,lost:false,result:"ABORTED",posts:[] as string[],reads:0,operations:new Map<string,string>(),task:{...task},principal:{...principal}};
  await ctx.route(instance+"/**",async(route:any)=>{
    const req=route.request(),path=new URL(req.url()).pathname.replace("/api/v1","");
    const respond=(body:any,status=200)=>route.fulfill({status,contentType:"application/json",headers:{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Cache-Control":"no-store"},body:JSON.stringify(body)});
    if(req.method()==="OPTIONS")return respond({});
    if(path==="/health/ready")return respond(state.incompatible?{status:"ready"}:{status:"ready",protocols},state.maintenance?503:200);
    if(path==="/me")return respond(state.principal);
    if(path==="/attention-overview")return respond({tasks:[],taskActions:[],entries:[],actionCount:0,unreadInformationCount:0});
    if(path==="/requests/tasks") {state.reads++;return respond(state.revoked?{message:"Forbidden"}:[state.task],state.revoked?403:200);}
    if(path.endsWith("/reassign-v19")){
      state.posts.push(path);if(state.oldWrite)return respond({message:"Unsupported"},state.oldWrite);
      const input=req.postDataJSON();state.operations.set(input.operationId,"COMPLETED");
      if(state.lost)return route.abort();return respond({...state.task,title:"Historical replay DTO"});
    }
    if(path.endsWith("/reconcile")){
      state.posts.push(path);if(state.revoked)return respond({message:"Forbidden"},403);
      const id=path.split("/").at(-2)!,result=state.operations.get(id)??state.result;state.operations.set(id,result);return respond({operationId:id,state:result});
    }
    if(path.endsWith("/unacknowledged-justifications"))return respond({assignmentCycleId:null,canCreate:false,requests:[]});
    if(path.endsWith("/resume-plan"))return respond({canDecide:false,state:"NONE"});
    if(path.endsWith("/unacknowledged-justifications"))return respond({assignmentCycleId:null,canCreate:false,requests:[]});
    if(path.endsWith("/conversation"))return respond({message:"Feature disabled in recovery fixture"},404);
    if(path==="/attention-overview")return respond({tasks:[],taskActions:[],entries:[],actionCount:0,unreadInformationCount:0});
    if(path==="/requests/assignment-options/assignees")return respond([{userId:actorId,displayName:"Synthetic eligible"}]);
    if(path==="/requests/task-filter-options")return respond({locations:[],divisions:[]});
    if(path.endsWith("/responsible-division-options"))return respond({taskId,locationId:task.locationId,currentResponsibleDivision:null,options:[]});
    return respond([]);
  });return state;
}
async function mount(p:any,account=principal){
  await p.evaluate(async({principal}:any)=>{
    localStorage.setItem("barrels.accessToken","synthetic-test-token");localStorage.setItem("barrels.principal",JSON.stringify(principal));
    const fixture=await new Function("return import('/@id/virtual:release-fixture')")();
    fixture.mount();
  },{principal:account});
  await p.getByText("Canonical synthetic Task",{exact:true}).first().waitFor();
  const overlay=await p.locator("vite-error-overlay").count();
  if(overlay)throw new Error(await p.locator("vite-error-overlay").evaluate((element:HTMLElement)=>element.shadowRoot?.textContent));
}
describe("real browser reassignment UI recovery",()=>{
  it.each([404,405])("readiness success then old API %s never falls back; incompatible resume preserves UNKNOWN",async status=>{
    const ctx=await context();try{
      const state=await fixture(ctx);state.oldWrite=status;
      const p=await page(ctx),op=await reserve(p);await mount(p);
      await p.getByRole("button",{name:"Reîncearcă aceeași reatribuire",exact:true}).click();
      await p.getByText("Reatribuirea nu poate fi verificată cu versiunea actuală.",{exact:false}).waitFor();
      expect(state.posts).toHaveLength(1);expect(state.posts[0]).toMatch(/reassign-v19$/);expect((await list(p))[0].operationId).toBe(op.operationId);
      state.incompatible=true;await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true})));
      await p.getByText("Aplicația și serverul trebuie actualizate.",{exact:false}).waitFor();
      await p.getByRole("button",{name:"Reîncearcă aceeași reatribuire",exact:true}).click();
      await p.getByText("Serviciul nu este disponibil. Reatribuirea este păstrată",{exact:false}).waitFor();
      expect(state.posts).toHaveLength(1);expect((await list(p))[0].state).toBe("UNKNOWN");
    }finally{await ctx.close();}
  },30000);
  it("account switch hides another account's recovery without deleting it",async()=>{
    const ctx=await context();try{
      const state=await fixture(ctx),a=await page(ctx);const op=await reserve(a);
      state.principal={...principal,userId:"4b7574ee-13a4-44a8-8ec0-d5a1da3e4199"};
      const b=await page(ctx);await mount(b,state.principal);
      expect(await b.locator(".task-reassignment-recovery").count()).toBe(0);
      expect(await b.locator("body").textContent()).not.toContain(op.operationId);expect((await list(a))[0].operationId).toBe(op.operationId);
    }finally{await ctx.close();}
  },30000);
  it.each(["COMPLETED","ABORTED"])("recovers UNKNOWN in a second tab/remount with %s and reloads canonical state",async result=>{
    const ctx=await context();try{
      const state=await fixture(ctx);state.result=result;state.task.status="RESOLVED";
      const a=await page(ctx),b=await page(ctx),op=await reserve(a);await mount(b);
      await b.getByRole("button",{name:"Verifică rezultatul / anulează dacă nu s-a executat",exact:true}).waitFor();
      await b.reload();await b.evaluate(async()=>{(window as any).store=await new Function("return import('/src/reassignment-recovery-store.ts')")();});await mount(b);
      const before=state.reads;
      state.task.title="Canonical after reconciliation";
      await b.getByRole("button",{name:"Verifică rezultatul / anulează dacă nu s-a executat",exact:true}).click();
      await until(b,async({c}:any)=>(await (window as any).store.listRecovery(c)).length===0,{c});
      await b.getByText("Canonical after reconciliation",{exact:true}).first().waitFor();
      expect(state.operations.get(op.operationId)).toBe(result);expect(state.reads).toBeGreaterThan(before);expect(state.posts).toHaveLength(1);
      expect(await b.locator(".task-reassignment-actions").count()).toBe(0);expect(await list(a)).toEqual([]);
    }finally{await ctx.close();}
  },30000);
  it("two live forms cannot create two assignments; lost response is recovered after navigation without a duplicate",async()=>{
    const ctx=await context();try{
      const state=await fixture(ctx);state.lost=true;
      const a=await page(ctx),b=await page(ctx);await Promise.all([mount(a),mount(b)]);
      for(const p of [a,b]){
        await p.getByRole("button",{name:"Deschide taskul",exact:true}).click();
        await p.locator(".task-reassignment-actions select").selectOption(actorId);
      }
      await Promise.all([a,b].map(p=>p.locator(".task-reassignment-actions button").filter({hasText:/^Reatribuie$/}).evaluate((button:HTMLButtonElement)=>button.click())));
      await until(a,async({c}:any)=>(await (window as any).store.listRecovery(c)).length===1,{c});
      await expect.poll(()=>state.posts.filter(x=>x.endsWith("/reassign-v19")).length).toBe(1);
      expect(state.posts.filter(x=>x.endsWith("/reassign-v19"))).toHaveLength(1);
      await b.goto(base+"/release-test?navigation=away");await b.evaluate(async()=>{(window as any).store=await new Function("return import('/src/reassignment-recovery-store.ts')")();});await mount(b);
      await b.getByRole("button",{name:"Verifică rezultatul / anulează dacă nu s-a executat",exact:true}).click();
      await until(b,async({c}:any)=>(await (window as any).store.listRecovery(c)).length===0,{c});
      await b.getByText("Reatribuirea este confirmată.",{exact:false}).waitFor();
      expect(state.operations.size).toBe(1);expect(state.posts).toHaveLength(2);
    }finally{await ctx.close();}
  },30000);
  it("resume during maintenance preserves UNKNOWN and PWA update cannot reload; revoked access exposes no result",async()=>{
    const ctx=await context();try{
      const state=await fixture(ctx),p=await page(ctx),op=await reserve(p);await mount(p);
      state.maintenance=true;
      await p.evaluate(async()=>{window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));const pwa=await new Function("return import('/src/pwa.tsx')")();pwa.setPwaUpdateAvailable(async()=>{(window as any).reloaded=true;});});
      await p.getByText("Serviciul este temporar indisponibil.",{exact:false}).waitFor();
      // The Task list has filter inputs, so the form-safety gate is reached before
      // the durable UNKNOWN gate (exercised independently by the real store/worker tests above).
      await until(p,async()=>{const safety=await new Function("return import('/src/pwa-update-safety.ts')")();return safety.pwaOperations.active===0;});
      expect(await p.locator("input,select,textarea").count()).toBeGreaterThan(0);
      await p.getByRole("button",{name:"Actualizează",exact:true}).click();
      await p.locator(".pwa-update-notice").getByRole("alert").filter({hasText:"Închide formularele după salvare și revino la Acasă pentru actualizare."}).waitFor();
      await p.getByRole("button",{name:"Verifică rezultatul / anulează dacă nu s-a executat",exact:true}).click();
      await p.getByText("Serviciul nu este disponibil. Reatribuirea este păstrată",{exact:false}).waitFor();
      expect(state.posts).toHaveLength(0);expect((await list(p))[0].operationId).toBe(op.operationId);expect(await p.evaluate(()=>(window as any).reloaded)).toBeUndefined();
      state.maintenance=false;state.revoked=true;
      await p.getByRole("button",{name:"Verifică rezultatul / anulează dacă nu s-a executat",exact:true}).click();
      await p.getByText("Rezultatul nu este confirmat. Datele sunt păstrate.",{exact:false}).waitFor();expect((await list(p))[0].state).toBe("UNKNOWN");
    }finally{await ctx.close();}
  },30000);
});
