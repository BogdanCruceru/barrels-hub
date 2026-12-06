// Real local browser coverage. All API responses and sessions are synthetic.
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";

const actorId="11111111-1111-4111-8111-111111111111", taskId="22222222-2222-4222-8222-222222222222";
const locationId="33333333-3333-4333-8333-333333333333", requestId="44444444-4444-4444-8444-444444444444";
const stamp="2030-01-01T10:00:00.000Z";
const task={id:taskId,code:"BT-UX-001",title:"Verifică instalația de răcire și confirmă intervenția",description:"Instrucțiuni sintetice complete, păstrate în detalii.",
  assigneeId:actorId,assigneeName:"Executant sintetic",locationId,locationName:"Locație sintetică",sourceRequestId:requestId,sourceRequestCode:"BH-UX-001",
  status:"ASSIGNED",blockedReviewAt:null,seenAt:stamp,createdAt:stamp,updatedAt:stamp,dueAt:"2035-01-01T14:30:00.000Z"};
const request={id:requestId,code:"BH-UX-001",title:"Sesizare sintetică",description:"Descrierea completă a sesizării sintetice.",locationId,reporterId:actorId,
  kind:"PROBLEM_REPORT",status:"ASSIGNED",createdAt:stamp,updatedAt:stamp};
let server:ViteDevServer,browser:any,base:string;
const screenshots=mkdtempSync(join(tmpdir(),"barrels-ux-"));
beforeAll(async()=>{
  if(!process.env.BH_BROWSER_PLAYWRIGHT_MODULE || !process.env.BH_BROWSER_EXECUTABLE)throw new Error("Explicit local browser runtime required; never skip visual coverage");
  server=await createServer({configFile:false,root:process.cwd(),plugins:[react(),{
    name:"synthetic-workflow-ux",
    configureServer(s){s.middlewares.use('/ux',(_req,res)=>{
      res.setHeader('Content-Type','text/html');
      res.end(`<html lang="ro"><head><meta name="viewport" content="width=device-width, initial-scale=1"><script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script></head><body><div id="root"></div><script type="module" src="/@id/virtual:workflow-ux"></script></body></html>`);
    });},
    resolveId(id){if(id==='virtual:workflow-ux')return id;},
    load(id){if(id==='virtual:workflow-ux')return `import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter,Routes,Route}from'react-router-dom';
      import{AuthProvider}from'/src/auth.tsx';import{saveStoredAuthSession}from'/src/auth-session.ts';import{AppShell}from'/src/AppShell.tsx';
      import{HomePage}from'/src/HomePage.tsx';import{TasksPage}from'/src/TasksPage.tsx';import{RequestsPage}from'/src/RequestsPage.tsx';import{ManagerialWorkloadPage}from'/src/TaskAttention.tsx';import'/src/styles.css';
      import{LinkedApprovalInboxActions}from'/src/TaskApprovalsPanel.tsx';
      const role=new URLSearchParams(location.search).get('role')||'staff';
      saveStoredAuthSession(localStorage,{token:'synthetic-local-only',principal:{userId:'${actorId}',displayName:'Executant sintetic',roles:[role==='manager'?'EXECUTIVE_MANAGER':'STAFF'],locationIds:['${locationId}']}});
      const h=React.createElement;
      const approval={id:'${requestId}',sourceTaskId:'${taskId}',linkedApprovalWorkflow:'EXECUTIVE_FIRST',fulfillmentDivision:null,approvalDivision:null,status:'IN_REVIEW'};
      createRoot(document.getElementById('root')).render(role==='linked-comment'?h(LinkedApprovalInboxActions,{approval,token:'synthetic-local-only',onSaved:()=>{}}):h(MemoryRouter,{initialEntries:[location.pathname.replace('/ux','')||'/']},h(AuthProvider,{mode:'legacy'},h(Routes,null,h(Route,{element:h(AppShell)},h(Route,{path:'/',element:h(HomePage)}),h(Route,{path:'/tasks',element:h(TasksPage)}),h(Route,{path:'/requests',element:h(RequestsPage)}),h(Route,{path:'/inbox',element:h(RequestsPage,{inbox:true})}),h(Route,{path:'/workload',element:h(ManagerialWorkloadPage)}))))));`;
    },
  }],optimizeDeps:{entries:[],include:['react','react-dom/client','react-router-dom','antd','dayjs','zod']},
    resolve:{alias:{'@barrels/contracts':resolve(process.cwd(),'../../packages/contracts/src/index.ts')}},
    define:{'import.meta.env.VITE_API_URL':JSON.stringify('/api/v1')},server:{host:'127.0.0.1',port:0,hmr:false}});
  await server.listen();base=`http://127.0.0.1:${(server.httpServer!.address() as {port:number}).port}`;
  browser=await createRequire(import.meta.url)(process.env.BH_BROWSER_PLAYWRIGHT_MODULE).chromium.launch({executablePath:process.env.BH_BROWSER_EXECUTABLE,headless:true});
  console.log('UX_BROWSER',browser.version(),'UX_SCREENSHOTS',screenshots);
},30000);
afterAll(async()=>{await browser?.close();await server?.close();});

async function pageFor(path:string,width:number,role='staff',state='normal',count?:number){
  const examples=count===undefined?[task]:Array.from({length:count},(_,i)=>({...task,id:`22222222-2222-4222-8222-${String(i+1).padStart(12,'0')}`,code:`BT-UX-${String(i+1).padStart(3,'0')}`,title:`${task.title} ${i+1}`}));
  const context=await browser.newContext({viewport:{width,height:900}});context.setDefaultTimeout(12000);
  const external:string[]=[],writes:string[]=[],errors:string[]=[];
  await context.route('**/*',async(route:any)=>{
    const url=new URL(route.request().url());
    if(url.origin!==base){external.push(url.origin);return route.abort();}
    if(!url.pathname.startsWith('/api/v1'))return route.continue();
    const path=url.pathname.slice('/api/v1'.length);
    if(route.request().method()!=='GET'){writes.push(path);if(state==='approval')await new Promise(resolve=>setTimeout(resolve,300));return route.fulfill({status:409,json:{message:'Synthetic test rejects unexpected mutation'}});}
    const principal={userId:actorId,displayName:'Executant sintetic',roles:[role==='manager'?'EXECUTIVE_MANAGER':'STAFF'],locationIds:[locationId]};
    let data:unknown=[];
    if(path.endsWith('/conversation'))return route.fulfill({status:404,json:{message:'Feature disabled in workflow fixture'}});
    if(path==='/me')data=principal;
    else if(path==='/health/ready')data={status:'ok',protocols:{reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1'}};
    else if(path==='/requests/tasks')data=state==='empty'?[]:[task];
    else if(path==='/requests/task-filter-options')data={locations:[{id:locationId,name:'Locație sintetică'}],divisions:[]};
    else if(path==='/requests/task-summary')data={active:1,overdue:0};
    else if(path==='/requests/notification-summary')data={unread:0,blocked:0,resumed:0,resolved:0,adminClosed:0};
    else if(path==='/requests')data=['approval','ownapproval'].includes(state)?[{...request,reporterId:state==='ownapproval'?actorId:'55555555-5555-4555-8555-555555555555',kind:'APPROVAL_REQUEST',status:'IN_REVIEW',requestedDecision:'Decizie sintetică',canManageIndependent:true}]:[request];
    else if(path.endsWith('/decision-options'))data={divisions:[],assignees:[]};
    else if(path==='/requests/inbox')data=[];
    else if(path==='/attention-overview'){const state={task:role==='manager'?{...task,assigneeId:'another-synthetic-executor'}:task,priority:role==='manager'?1:2,reasons:[role==='manager'?'Solicită justificare':'De preluat'],actions:role==='manager'?['Solicită justificare']:[],managerial:role==='manager',workloadReasons:[],justificationActions:[]};const states=count===undefined?[state]:examples.map(example=>({...state,task:{...example,assigneeId:state.task.assigneeId}}));data={tasks:states,taskActions:states,entries:count===undefined?[]:examples.map(example=>({kind:'assignment',id:example.id,taskId:example.id,action:false,read:false})),actionCount:count??1,unreadInformationCount:count??0};}
    else if(path.endsWith('/resume-plan'))data={state:'NONE',canDecide:false};
    else if(path.endsWith('/responsible-division-options'))data={taskId,locationId,currentResponsibleDivision:null,options:[]};
    else if(path.endsWith('/unacknowledged-justifications'))data={assignmentCycleId:taskId,canCreate:role==='manager',requests:[]};
    else if(path==='/managerial-workload')data=state==='empty'?[]:[{task,reasons:['unacknowledged','overdue']}];
    else if(path==='/task-assignment-notifications')data=examples.map(example=>({id:example.id,task:{...example,status:'ACKNOWLEDGED',acknowledgedAt:stamp},type:'TASK_ASSIGNED',createdAt:stamp}));
    return route.fulfill({status:state==='error'&&path==='/managerial-workload'?503:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  const page=await context.newPage();page.on('pageerror',(e:Error)=>errors.push(e.message));
  await page.goto(`${base}/ux${path}?role=${role}`);
  return {page,context,external,writes,errors};
}

describe('workflow UX on real mobile and desktop viewports',()=>{
  it('own approval remains readable without decision controls on mobile',async()=>{
    const f=await pageFor('/requests',390,'manager','ownapproval');
    try { const {page}=f; await page.getByText('Nu poți aproba sau respinge propria cerere.').waitFor();
      expect(await page.getByRole('button',{name:'Aprobă',exact:true}).count()).toBe(0);
      expect(await page.getByRole('button',{name:'Respinge',exact:true}).count()).toBe(0);
      expect(f.writes).toHaveLength(0); expect(f.external).toHaveLength(0);
    } finally { await f.context.close(); }
  });
  it('linked approval comment fits above its controls on mobile and retains text after an error',async()=>{
    const f=await pageFor('/requests',390,'linked-comment','approval');
    try {
      const {page}=f;
      const field=page.getByLabel('Comentariu / Instrucțiuni pentru solicitant (opțional)');
      await field.fill('Instrucțiune sintetică');
      const input=await field.boundingBox(), approve=await page.getByRole('button',{name:'Aprobă',exact:true}).boundingBox();
      expect(input).not.toBeNull();expect(approve).not.toBeNull();
      expect(input!.y+input!.height).toBeLessThanOrEqual(approve!.y);
      expect(input!.x+input!.width).toBeLessThanOrEqual(390);
      await page.getByRole('button',{name:'Aprobă',exact:true}).click();
      expect(await field.inputValue()).toBe('Instrucțiune sintetică');
      await page.getByRole('button',{name:'Confirmă aprobarea',exact:true}).click();
      expect(await page.getByRole('button',{name:'Se salvează…',exact:true}).isDisabled()).toBe(true);
      await page.getByRole('alert').waitFor();
      expect(await field.inputValue()).toBe('Instrucțiune sintetică');
      expect(f.writes).toHaveLength(1);expect(f.external).toHaveLength(0);
    } finally { await f.context.close(); }
  });
  it('optional approval comment stays above the buttons on mobile and survives a decision error',async()=>{
    const f=await pageFor('/requests',390,'manager','approval');
    try {
      const {page}=f;
      await page.getByRole('button',{name:'Deschide',exact:true}).click();
      const field=page.getByLabel('Comentariu / Instrucțiuni pentru solicitant (opțional)');
      await field.fill('Instrucțiune sintetică');
      const input=await field.boundingBox(), approve=await page.getByRole('button',{name:'Aprobă',exact:true}).boundingBox();
      expect(input).not.toBeNull();expect(approve).not.toBeNull();
      expect(input!.y+input!.height).toBeLessThanOrEqual(approve!.y);
      expect(input!.x+input!.width).toBeLessThanOrEqual(390);
      await page.getByRole('button',{name:'Aprobă',exact:true}).click();
      expect(await page.getByRole('button',{name:'Aprobă',exact:true}).isDisabled()).toBe(true);
      expect(await page.getByRole('button',{name:'Respinge',exact:true}).isDisabled()).toBe(true);
      await page.getByText('Synthetic test rejects unexpected mutation').waitFor();
      expect(await field.inputValue()).toBe('Instrucțiune sintetică');
      expect(f.writes).toHaveLength(1);expect(f.external).toHaveLength(0);
    } finally { await f.context.close(); }
  });
  for(const width of [390,1280])for(const count of [0,1,3])it(`concise Inbox counts ${count} at ${width}px`,async()=>{
    const f=await pageFor('/inbox',width,'manager','normal',count);
    try{
      try { await f.page.getByText(`${count} de rezolvat`,{exact:true}).waitFor(); }
      catch(error) { console.log('UX_FAILURE',JSON.stringify({errors:f.errors,external:f.external,writes:f.writes,text:await f.page.locator('body').innerText()}));throw error; }
      expect(await f.page.getByText(`${count} ${count===1?'necitită':'necitite'}`,{exact:true}).count()).toBe(1);
      expect(await f.page.getByText('Indicatorul din meniu numără acțiuni distincte restante, nu mesaje necitite.',{exact:true}).count()).toBe(0);
      expect(await f.page.getByText(/Citirea nu rezolvă acțiunile/).count()).toBe(0);
      expect(await f.page.locator('.task-inbox-item').count()).toBe(count);
      expect(await f.page.getByText('Nu ai acțiuni restante.',{exact:true}).count()).toBe(0);
      const heading=await f.page.getByRole('heading',{name:'Acțiuni de făcut',exact:true}).boundingBox();
      const summary=await f.page.getByText(`${count} de rezolvat`,{exact:true}).boundingBox();
      expect(Math.abs(heading!.y-summary!.y)).toBeLessThan(12);
      const operationalHeading=await f.page.getByRole('heading',{name:'Informări',exact:true}).boundingBox();
      const unread=await f.page.locator('.information-read-toolbar .inbox-section-summary p').boundingBox();
      expect(Math.abs(operationalHeading!.y-unread!.y)).toBeLessThan(12);
      const filters=f.page.locator('.inbox-filter-details > summary');
      const filterValues=filters.locator('.inbox-filter-values');
      expect(await filterValues.isVisible()).toBe(true);
      expect(await filterValues.textContent()).toContain('Necitite · Toate');
      expect((await filters.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await filters.focus(); await f.page.keyboard.press('Enter');
      expect(await f.page.locator('.inbox-filter-details').getAttribute('open')).not.toBeNull();
      expect(await filterValues.isVisible()).toBe(false);
      await f.page.keyboard.press('Enter');
      expect(await filterValues.isVisible()).toBe(true);
      const bulk=f.page.getByRole('button',{name:'Marchează toate informările ca citite',exact:true});
      if(count===0)expect(await bulk.count()).toBe(0);else expect(await bulk.isEnabled()).toBe(true);
      expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await f.page.screenshot({path:join(screenshots,`inbox-concise-${count}-${width}.png`),fullPage:true});
      expect(f.writes).toEqual([]);expect(f.errors).toEqual([]);
    }finally{await f.context.close();}
  },30000);

  for(const width of [390,1280])it(`manager badge without notification has an actionable card at ${width}px`,async()=>{
    const f=await pageFor('/inbox',width,'manager');
    try {
      await f.page.locator('.task-inbox-item').waitFor();
      expect(await f.page.locator('.task-inbox-item').innerText()).toContain('Solicită justificare');
      expect(await f.page.locator('.task-inbox-item').count()).toBe(1);
      expect(await f.page.getByRole('link',{name:/Inbox 1/}).count()).toBeGreaterThan(0);
      expect(await f.page.locator('.notification-card').count()).toBe(0);
      const action=await f.page.locator('.task-inbox-item').boundingBox();
      const information=await f.page.getByRole('heading',{name:'Informări',exact:true}).boundingBox();
      expect(action!.y).toBeLessThan(information!.y);
      expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await f.page.screenshot({path:join(screenshots,`manager-action-no-notice-${width}.png`),fullPage:true});
      expect(f.writes).toEqual([]);expect(f.errors).toEqual([]);
    } finally {await f.context.close();}
  },30000);

  for(const width of [390,1280]){
    for(const route of ['/tasks','/requests','/inbox','/workload'])it(`${route} at ${width}px preserves content, navigation and layout`,async()=>{
      const f=await pageFor(route,width,route==='/workload'?'manager':'staff');
      try{
        const {page}=f;
        await page.getByRole('heading',{level:1}).waitFor();
        if(route==='/tasks'){
          await page.getByRole('heading',{name:task.title,exact:true}).waitFor();
          expect(await page.locator('.task-summary').innerText()).toContain('Executant sintetic');
          await page.getByRole('searchbox').fill('răcire');
          await page.getByRole('button',{name:'Deschide taskul',exact:true}).click();
          await page.getByRole('button',{name:'Confirmă preluarea',exact:true}).waitFor();
          const ack=await page.getByRole('button',{name:'Confirmă preluarea',exact:true}).boundingBox();
          const photos=await page.getByRole('button',{name:/^Fotografii(?: \(\d+\))?$/}).boundingBox();
          expect(ack!.y).toBeLessThan(photos!.y);expect(ack!.height).toBeGreaterThanOrEqual(44);
          expect(ack!.y).toBeGreaterThanOrEqual(0);
          const fold=width<720?(await page.locator('nav[aria-label="Navigație principală"]').boundingBox())!.y:900;
          expect(ack!.y+ack!.height).toBeLessThanOrEqual(fold);
          const description=await page.getByText(task.description,{exact:true}).boundingBox();
          expect(description!.y).toBeGreaterThanOrEqual(0);
          expect(description!.y+description!.height).toBeLessThanOrEqual(ack!.y);
          expect(await page.getByRole('searchbox').isVisible()).toBe(false);
          expect(await page.getByText(task.description,{exact:true}).isVisible()).toBe(true);
          expect(await page.getByRole('button',{name:'Reatribuie',exact:true}).count()).toBe(0);
          expect(await page.getByText('Istoric operațional',{exact:true}).count()).toBe(0);
          await page.screenshot({path:join(screenshots,`task-detail-${width}.png`),fullPage:true});
          await page.getByRole('button',{name:'Înapoi',exact:true}).click();
          expect(await page.getByRole('searchbox').evaluate((el:HTMLInputElement)=>el.value)).toBe('răcire');
          await page.getByRole('button',{name:'Deschide taskul',exact:true}).waitFor();
        }else if(route==='/requests'){
          await page.getByRole('button',{name:'Deschide',exact:true}).click();
          await page.getByText(request.description,{exact:true}).waitFor();
          await page.getByRole('button',{name:'Închide',exact:true}).click();
          await page.getByText(request.description,{exact:true}).waitFor({state:'hidden'});
        }else if(route==='/inbox'){
          await page.locator('article[aria-label^="Task atribuit"], article[aria-label^="Task nepreluat"]').waitFor();
          expect(await page.getByRole('heading',{name:'Informări',exact:true}).isVisible()).toBe(true);
          const action=await page.locator('.inbox-list > article').first().boundingBox();
          const information=await page.getByRole('heading',{name:'Informări',exact:true}).boundingBox();
          expect(action!.y).toBeLessThan(information!.y);
          expect(await page.locator('.inbox-empty').count()).toBe(0);
          await page.locator('.inbox-filter-details > summary').click();
          await page.getByRole('button',{name:'Necitite',exact:true}).click();
          expect(await page.locator('article[aria-label^="Task atribuit"], article[aria-label^="Task nepreluat"]').isVisible()).toBe(true);
        }else{
          await page.getByRole('heading',{name:task.title,exact:true}).waitFor();
          expect(await page.locator('.attention-reasons li').count()).toBe(2);
          await page.getByText('Filtre',{exact:true}).click();
          await page.getByRole('combobox',{name:'Categorie Workload',exact:true}).click();
          await page.getByText('Blocaj activ',{exact:true}).click();
          await page.getByText('Nu există situații care necesită intervenție pentru filtrele curente.',{exact:true}).waitFor();
          await page.getByRole('button',{name:'Resetează filtrele',exact:true}).click();
          await page.getByRole('heading',{name:task.title,exact:true}).waitFor();
          await page.keyboard.press('Escape');
        }
        // A fixed mobile navigation bar must not cover the end of a scrolled page.
        await page.locator('article').last().scrollIntoViewIfNeeded();
        await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
        const lastCard=await page.locator('article').last().boundingBox();
        const navigation=await page.locator('nav').last().boundingBox();
        if(width<720)expect(lastCard!.y+lastCard!.height).toBeLessThanOrEqual(navigation!.y);
        else expect(await page.locator('nav[aria-label="Navigație principală"]').evaluate((el:Element)=>getComputedStyle(el).position)).toBe('static');
        if(route==='/workload')expect(await page.getByRole('link',{name:'Workload',exact:true}).getAttribute('aria-current')).toBe('page');
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await page.screenshot({path:join(screenshots,`${route.slice(1)}-${width}.png`),fullPage:true});
        expect(f.external).toEqual([]);expect(f.writes).toEqual([]);expect(f.errors).toEqual([]);
      }finally{await f.context.close();}
    },30000);
  }
  it.each(['empty','error'])('workload %s state has no stale/private cards',async state=>{
    const f=await pageFor('/workload',390,'manager',state);
    try{
      const message=state==='empty'?'Nu există situații care necesită intervenție pentru filtrele curente.':'Datele nu pot fi verificate. Informațiile anterioare au fost ascunse.';
      await f.page.getByText(message,{exact:true}).waitFor();expect(await f.page.locator('article').count()).toBe(0);
    }finally{await f.context.close();}
  },30000);
});

describe('fixed mobile navigation clearance',()=>{
  for(const [width,height] of [[390,900],[360,640],[412,915],[1440,900]] as const){
    for(const route of ['/','/inbox'])it(`${route || 'home'} at ${width}x${height} keeps final content and controls reachable`,async()=>{
      const f=await pageFor(route,width,'manager');
      try{
        const {page}=f;await page.setViewportSize({width,height});
        const card=page.locator(route==='/'?'.action-card':'article').last();await card.waitFor();
        await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
        await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
        const nav=page.locator('.bottom-nav');
        if(width<720){
          expect(await nav.evaluate((el:Element)=>getComputedStyle(el).backgroundColor)).toBe('rgb(255, 253, 248)');
          expect((await card.boundingBox())!.y+(await card.boundingBox())!.height).toBeLessThanOrEqual((await nav.boundingBox())!.y);
          const previousHeight=(await nav.boundingBox())!.height;
          await page.addStyleTag({content:'html { --mobile-safe-area: 32px; }'});
          await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
          expect((await nav.boundingBox())!.height).toBeGreaterThan(previousHeight);
          expect((await card.boundingBox())!.y+(await card.boundingBox())!.height).toBeLessThanOrEqual((await nav.boundingBox())!.y);
          // Native focus/scroll must keep every rendered card action above the fixed bar.
          for(const control of await page.locator('main a, main button:not(:disabled)').all()){
            if(!await control.isVisible())continue;
            await control.evaluate((el:HTMLElement)=>{el.focus();el.scrollIntoView({block:'nearest'});});
            const rect=await control.boundingBox();if(rect)expect(rect.y+rect.height).toBeLessThanOrEqual((await nav.boundingBox())!.y);
          }
        }else expect(await nav.evaluate((el:Element)=>getComputedStyle(el).position)).toBe('static');
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        expect(f.external).toEqual([]);expect(f.writes).toEqual([]);expect(f.errors).toEqual([]);
      }finally{await f.context.close();}
    },30000);
  }
});
