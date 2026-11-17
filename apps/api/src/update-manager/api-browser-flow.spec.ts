import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium, type Browser, type Page } from 'playwright-core';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DevtestApprovalStore, readDevtestPendingOperations } from './devtest-approval-store';
import { readApiReleaseOperations } from './api-release-journal';
import { createLocalStatusServer } from './local-status-server';
import { createApiRuntimeSimulation } from './api-maintenance-runtime';
import { COMMERCIAL_API_BEGIN as p } from './api-release-profile';
import { approvedWebOnlyTarget,namedReleaseCandidates,approvedGitHubRef } from './approved-read-only-targets';

const chrome=join(process.env.ProgramFiles||'C:\\Program Files','Google/Chrome/Application/chrome.exe');
const resources:Array<{root:string;store:DevtestApprovalStore;server:Server;browser:Browser}>=[];
afterEach(async()=>{vi.useRealTimers();for(const r of resources.splice(0)){await r.browser.close();await new Promise<void>(ok=>r.server.close(()=>ok()));try{r.store.close()}catch{};
 if(!resolve(r.root).startsWith(resolve(tmpdir())+sep+'um-api-browser-'))throw Error('cleanup target');rmSync(r.root,{recursive:true,force:true})}});
async function setup(options:Parameters<typeof createApiRuntimeSimulation>[1]={},automatic=false){
 if(!existsSync(chrome))throw Error('LOCAL_CHROME_REQUIRED');
 const root=mkdtempSync(join(tmpdir(),'um-api-browser-')),file=join(root,'temporary.sqlite'),store=new DevtestApprovalStore(file,{newVersion:5});
 store.apiOnly().enable('ENABLE_API_JOURNAL_V1');
 const baseline={deploymentId:'11111111-1111-4111-8111-111111111111',instanceId:'22222222-2222-4222-8222-222222222222',apiSha:p.baseline,
  webDeploymentId:'33333333-3333-4333-8333-333333333333',webSha:p.web,configurationHash:'a'.repeat(64),image:'sha256:'+'b'.repeat(64),
  process:{pid:9,startTicks:'123',executable:'/opt/node/22/bin/node',cwd:'/app/apps/api',argv:['node','dist/main.js']}};
 const {process:_process,...common}=baseline;
 const simulation=createApiRuntimeSimulation(automatic?{...common,storageObjects:0,process:{kind:'RAILWAY_NATIVE_V1',instanceId:baseline.instanceId}}:baseline,options);
 const password=automatic?randomBytes(32).toString('base64url'):'synthetic-local-api-operator-password';
 const oauth={state:()=>'CONNECTED' as const,close:()=>{},begin:async()=>'',read:async()=>null};
 const pin=automatic?{strong:true as const,nativeApiDesktop:true as const,expiresAt:Date.now()+120000}:undefined;
 const server=createLocalStatusServer(password,readFileSync(resolve(__dirname,'../../../..','tools/update-manager-browser/index.html'),'utf8'),async()=>{throw Error('NO_PROVIDER_CALLS')},oauth,pin,()=>store,
  ()=>readDevtestPendingOperations(file),undefined,{enabled:false,apiRuntime:simulation.runtime,apiPendingReader:()=>readApiReleaseOperations(file)});
 await new Promise<void>(ok=>server.listen(0,'127.0.0.1',()=>ok()));const address=server.address() as {port:number},origin=`http://127.0.0.1:${address.port}`;
 const browser=await chromium.launch({executablePath:chrome,headless:true,chromiumSandbox:true}),context=await browser.newContext({httpCredentials:{username:'operator',password,origin}});
 await context.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin)return route.abort();return route.continue()});
 const page=await context.newPage();resources.push({root,store,server,browser});const opened=await page.goto(origin);
 await page.selectOption('#primary-target','commercial');await page.locator('#primary-update option[value="'+p.id+'"]').waitFor({state:'attached'});
 await page.selectOption('#primary-update',p.id);await page.waitForFunction(()=>!(document.getElementById('primary-oneclick') as HTMLButtonElement).disabled);
 return{page,simulation,file,store,origin,opened};
}
describe('API graphical flow — real local browser, simulated Railway, temporary journal',()=>{
 it('rechecks the same recovery after operator consent instead of submitting an expired proof',async()=>{
  const h=await setup(),id='f63ec923-6ac8-4047-b802-e3a8341ab87b';let reads=0,writes=0,recovered=false,consented=false;
  const common={scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false,mode:'SIMULATED'};
  await h.page.route('**/api-release/pending',route=>route.fulfill({json:{...common,status:'AVAILABLE',operations:recovered?[]:[{id,candidate:p.candidate,status:'STOPPED'}]}}));
  await h.page.route('**/api-release/supersede-review?*',route=>{reads++;return route.fulfill({json:{...common,id,state:'RECOVERY_REVIEW_REQUIRED',
   challenge:reads===1?'44444444-4444-4444-8444-444444444444':'66666666-6666-4666-8666-666666666666',reviewBinding:'a'.repeat(64),
   expiresAt:Date.now()+30000,nextBaseline:{deploymentId:'55555555-5555-4555-8555-555555555555'}}})});
  await h.page.route('**/api-release/supersede',route=>{
   writes++;expect(consented).toBe(true);
   if(reads!==2)return route.fulfill({status:409,json:{...common,state:'BLOCKED',reason:'API_SUPERSESSION_REVIEW_EXPIRED'}});
   expect(route.request().headers()['x-update-manager-review']).toBe('66666666-6666-4666-8666-666666666666');recovered=true;
   return route.fulfill({json:{...common,id,state:'UNKNOWN_SUPERSEDED',installation:'NOT_STARTED'}});
  });
  // Controlled expiry at the confirmation boundary; the real coordinator's clock boundary is tested separately.
  h.page.on('dialog',async d=>{consented=true;await d.accept()});
  await h.page.reload();await h.page.selectOption('#primary-target','commercial');
  await h.page.getByRole('button',{name:'Verifică recuperarea generației API',exact:true}).click();
  await expect.poll(()=>h.page.locator('#oneclick-result').innerText()).toContain('Recuperarea administrativă este înregistrată');
  expect(reads).toBe(2);expect(writes).toBe(1);expect(h.simulation.calls()).toEqual([]);
 });
 it.each([false,true])('keeps recovery in the existing UI with explicit consent and no hosted action; generationReady=%s',async ready=>{
  const h=await setup(),id='f63ec923-6ac8-4047-b802-e3a8341ab87b';let recovered=false,confirmations=0,writes=0;
  const common={scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false,mode:'SIMULATED'};
  await h.page.route('**/api-release/pending',route=>route.fulfill({json:{...common,status:'AVAILABLE',operations:recovered?[]:[{id,candidate:p.candidate,status:'STOPPED'}]}}));
  await h.page.route('**/api-release/supersede-review?*',route=>route.fulfill({json:{...common,id,state:ready?'RECOVERY_REVIEW_REQUIRED':'BLOCKED',reviewBinding:'a'.repeat(64),
    challenge:'44444444-4444-4444-8444-444444444444',expiresAt:Date.now()+30000,nextBaseline:{deploymentId:'55555555-5555-4555-8555-555555555555'}}}));
  await h.page.route('**/api-release/supersede',route=>{
    writes++;expect(route.request().headers()['x-update-manager-api-consent']).toBe('SUPERSEDE_UNKNOWN_WITH_VERIFIED_NATIVE_BASELINE');recovered=true;
    return route.fulfill({json:{...common,id,state:'UNKNOWN_SUPERSEDED',installation:'NOT_STARTED'}});
  });
  h.page.on('dialog',async d=>{confirmations++;expect(d.message()).toContain('SIGNAL=UNKNOWN');await d.accept()});
  await h.page.reload();await h.page.selectOption('#primary-target','commercial');
  await h.page.getByRole('button',{name:'Verifică recuperarea generației API',exact:true}).click();
  await expect.poll(()=>h.page.locator('#oneclick-result').innerText()).toMatch(ready?/Recuperarea administrativă este înregistrată/:/recuperarea cere o generație nouă/i);
  expect(confirmations).toBe(ready?1:0);expect(writes).toBe(ready?1:0);expect(h.simulation.calls()).toEqual([]);
  expect(readApiReleaseOperations(h.file).operations).toEqual([]); // UI transport mocked; journal writes are tested separately.
 });
 it.each(['binding','generation','blocked','cancel'])('never writes when recovery changes or consent is cancelled: %s',async issue=>{
  const h=await setup(),id='f63ec923-6ac8-4047-b802-e3a8341ab87b';let reads=0,writes=0;
  const common={scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false};
  await h.page.route('**/api-release/pending',route=>route.fulfill({json:{...common,status:'AVAILABLE',operations:[{id,candidate:p.candidate,status:'STOPPED'}]}}));
  await h.page.route('**/api-release/supersede-review?*',route=>{reads++;return route.fulfill({json:{...common,id,
   state:reads===2&&issue==='blocked'?'BLOCKED':'RECOVERY_REVIEW_REQUIRED',challenge:'44444444-4444-4444-8444-444444444444',
   reviewBinding:(reads===2&&issue==='binding'?'b':'a').repeat(64),expiresAt:Date.now()+30000,
   nextBaseline:{deploymentId:reads===2&&issue==='generation'?'66666666-6666-4666-8666-666666666666':'55555555-5555-4555-8555-555555555555'}}})});
  await h.page.route('**/api-release/supersede',route=>{writes++;return route.abort()});
  h.page.on('dialog',d=>issue==='cancel'?d.dismiss():d.accept());await h.page.reload();await h.page.selectOption('#primary-target','commercial');
  await h.page.getByRole('button',{name:'Verifică recuperarea generației API',exact:true}).click();
  if(issue!=='cancel')await expect.poll(()=>h.page.locator('#oneclick-result').innerText()).toContain('s-au schimbat după confirmare');
  else await expect.poll(()=>h.page.getByRole('button',{name:'Verifică recuperarea generației API',exact:true}).isEnabled()).toBe(true);
  expect(reads).toBe(issue==='cancel'?1:2);expect(writes).toBe(0);expect(h.simulation.calls()).toEqual([]);
 });
 it.each([
  ['API_SUPERSESSION_REVIEW_EXPIRED','Dovada recuperării a expirat'],
  ['SESSION_REQUIRED_OR_INVALID','Sesiunea locală a expirat'],
  ['API_SUPERSESSION_JOURNAL_BLOCKED','Înregistrarea recuperării în jurnal nu a putut fi confirmată'],
  ['UNTRUSTED_RAW_MESSAGE','Recuperarea administrativă nu a fost confirmată'],
 ])('shows only allowlisted recovery diagnostics: %s',async(reason,expected)=>{
  const h=await setup(),id='f63ec923-6ac8-4047-b802-e3a8341ab87b';let writes=0;
  const common={scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false};
  await h.page.route('**/api-release/pending',route=>route.fulfill({json:{...common,status:'AVAILABLE',operations:[{id,candidate:p.candidate,status:'STOPPED'}]}}));
  await h.page.route('**/api-release/supersede-review?*',route=>route.fulfill({json:{...common,id,state:'RECOVERY_REVIEW_REQUIRED',
   challenge:'44444444-4444-4444-8444-444444444444',reviewBinding:'a'.repeat(64),expiresAt:Date.now()+30000,
   nextBaseline:{deploymentId:'55555555-5555-4555-8555-555555555555'}}}));
  await h.page.route('**/api-release/supersede',route=>{writes++;return route.fulfill({status:409,json:{...common,reason,message:'PRIVATE_RAW_ERROR_DO_NOT_DISPLAY'}})});
  h.page.on('dialog',d=>d.accept());await h.page.reload();await h.page.selectOption('#primary-target','commercial');
  await h.page.getByRole('button',{name:'Verifică recuperarea generației API',exact:true}).click();
  await expect.poll(()=>h.page.locator('#oneclick-result').innerText()).toContain(expected);
  expect(await h.page.locator('#oneclick-result').innerText()).not.toMatch(/PRIVATE_RAW_ERROR|UNTRUSTED_RAW_MESSAGE/);
  expect(writes).toBe(1);expect(h.simulation.calls()).toEqual([]);
 });
 it('completes the native API flow after one confirmation without any Console command or maintenance scheduling request',async()=>{
  const h=await setup({},true);let dialogs=0;
  h.page.on('dialog',async d=>{dialogs++;expect(d.message()).not.toMatch(/consola Railway|utilizatorii sunt anunțați|fereastra de mentenanță|10 minute/i);
   vi.setSystemTime(Date.now()+31000);await d.accept()});
  await h.page.click('#primary-oneclick');
  await expect.poll(async()=>JSON.stringify({text:await h.page.locator('#oneclick-result').innerText(),calls:h.simulation.calls()}),{timeout:3000}).toContain('Actualizare API instalată și verificată');
  expect(dialogs).toBe(1);expect(h.simulation.calls()).not.toContain('SIGNAL');
  expect(h.simulation.calls().filter(c=>c==='REMOVE')).toHaveLength(1);expect(h.simulation.calls().filter(c=>c==='DISPATCH')).toHaveLength(1);
  expect(await h.page.getByRole('textbox',{name:'Comanda unică pentru consola API Commercial'}).count()).toBe(0);
  expect(readApiReleaseOperations(h.file).operations[0]?.status).toBe('VERIFIED_SUCCESS');
  expect(await h.page.locator('#operator-progress-state').innerText()).toBe('SUCCESS');
  expect(await h.page.locator('#operator-progress [data-step="stop"]').getAttribute('data-state')).toBe('done');
  expect(await h.page.locator('#operator-progress .progress-activity').isVisible()).toBe(false);
 });
 it('allows native admission late in a bounded Desktop session and rejects requests after expiry',async()=>{
  const h=await setup({},true),now=Date.now();
  expect((await h.opened!.headerValue('set-cookie'))).toMatch(/Max-Age=1500(?:;|$)/);
  vi.setSystemTime(now+24*60000);
  let displayed=false;
  h.page.on('dialog',async d=>{displayed=true;await d.dismiss()});
  await h.page.click('#primary-oneclick');
  await expect.poll(()=>h.page.locator('#oneclick-result').innerText()).toContain('a fost anulată');
  expect(displayed).toBe(true);
  expect(readApiReleaseOperations(h.file).operations).toEqual([]);
  expect(h.simulation.calls()).toEqual(['PREFLIGHT']);
  vi.setSystemTime(now+25*60000+1000);
  const status=await h.page.evaluate(async()=>(await fetch('/api-release/pending')).status);
  expect(status).toBe(401);
 });
 it('reports a known confirmation refusal before any install request',async()=>{
  const h=await setup({},true);let installations=0;
  await h.page.route('**/api-release/confirm',route=>route.fulfill({status:409,json:{
   scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false,state:'BLOCKED',
   reason:'API_CONFIRMATION_EVIDENCE_CHANGED',message:'RAW_DIAGNOSTIC_MUST_STAY_PRIVATE',
  }}));
  await h.page.route('**/api-release/install?*',route=>{installations++;return route.abort()});
  h.page.on('dialog',d=>d.accept());await h.page.click('#primary-oneclick');
  await expect.poll(()=>h.page.locator('#oneclick-result').innerText()).toContain('Verificarea de după OK');
  expect(await h.page.locator('#oneclick-result').innerText()).not.toMatch(/RECONCILIATION_REQUIRED|RAW_DIAGNOSTIC/);
  expect(await h.page.locator('#operator-progress-state').innerText()).toBe('BLOCKED');
  expect(installations).toBe(0);expect(readApiReleaseOperations(h.file).operations).toEqual([]);
 });
 it('shows a long observed API build after reconnect on mobile without another hosted action',async()=>{
  const h=await setup({},true);
  await h.page.setViewportSize({width:360,height:760});
  const id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const common={scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false};
  const steps=[{kind:'REMOVE',outcome:'CONFIRMED'},{kind:'DISPATCH',outcome:'CONFIRMED'}];
  let current='BUILDING',reads=0;
  const mutationRequests:string[]=[];
  h.page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname.startsWith('/api-release/'))mutationRequests.push(r.url());});
  await h.page.route('**/api-release/pending',route=>route.fulfill({json:{...common,status:'AVAILABLE',operations:[{id,candidate:p.candidate,status:'STOPPED',steps}]}}));
  await h.page.route('**/api-release/result?*',route=>route.fulfill({json:{...common,id,state:'RECONCILIATION_REQUIRED',operation:{steps}}}));
  await h.page.route('**/operation-progress/api?*',route=>{
   expect(route.request().method()).toBe('GET');reads++;
   return route.fulfill({json:{id,role:'api',authorizedToDeploy:false,state:current,observedAt:new Date().toISOString()}});
  });
  await h.page.reload();await h.page.selectOption('#primary-target','commercial');
  await expect.poll(()=>h.page.locator('#operator-progress-state').innerText()).toBe('Railway construiește versiunea nouă');
  expect(await h.page.locator('#operator-progress [data-step="stop"]').getAttribute('data-state')).toBe('done');
  expect(await h.page.locator('#operator-progress [data-step="result"]').getAttribute('data-state')).toBe('waiting');
  expect(await h.page.locator('#operator-progress .progress-activity').isVisible()).toBe(true);
  expect(await h.page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await expect.poll(()=>reads,{timeout:8500}).toBeGreaterThan(1);
  current='ACTIVE';
  await expect.poll(()=>h.page.locator('#operator-progress-state').innerText(),{timeout:8500}).toBe('UNKNOWN');
  expect(await h.page.locator('#operator-progress [data-step="install"]').getAttribute('data-state')).toBe('done');
  expect(await h.page.locator('#operator-progress [data-step="result"]').getAttribute('data-state')).toBe('attention');
  expect(await h.page.locator('#operator-progress .progress-activity').isVisible()).toBe(false);
  expect(mutationRequests).toEqual([]);expect(h.simulation.calls()).toEqual([]);
 },25000);
 it('does not install or invent an operation when confirmation is blocked by the session deadline',async()=>{
  const h=await setup();h.page.on('dialog',d=>d.accept());
  await h.page.route('**/api-release/confirm',route=>route.fulfill({json:{scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false,
    state:'BLOCKED',reason:'API_ASSISTED_SESSION_TOO_SHORT'}}));
  await h.page.click('#primary-oneclick');
  await expect.poll(()=>h.page.locator('#oneclick-result').innerText()).toMatch(/sesiunea locală nu mai permite/i);
  expect(readApiReleaseOperations(h.file).operations).toEqual([]);expect(h.simulation.calls()).toEqual(['PREFLIGHT']);
 });
 it('shows structured signal uncertainty after read-only reconciliation without claiming a no-effect result',async()=>{
  const h=await setup({signal:'UNKNOWN'});h.page.on('dialog',d=>d.accept());await h.page.click('#primary-oneclick');
  await h.page.waitForFunction(()=>document.getElementById('oneclick-recovery')!.textContent!.includes('Verifică rezultatul API'));
  await h.page.route('**/api-release/result?*',route=>route.fulfill({json:{scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false,
    state:'RECONCILIATION_REQUIRED',reason:'API_NO_CONFIRMED_DISPATCH_RECEIPT',mode:'SIMULATED',diagnostic:{readOnly:true,status:'SIGNAL_UNCONFIRMED',
      oldIdentity:true,oldStatus:'SUCCESS',oldProcess:'RUNNING',webUnchanged:true,signalMarkers:0,drain:'UNVERIFIED',processExit:'UNVERIFIED',commandExpired:true}}}));
  await h.page.getByRole('button',{name:'Verifică rezultatul API',exact:true}).click();
  await expect.poll(()=>h.page.locator('#oneclick-result').innerText()).toContain('Semnalul SIGTERM nu este confirmat');
  expect(await h.page.locator('#oneclick-result').innerText()).toContain('Nu există un deployment confirmat de verificat');
  expect(h.simulation.calls().filter(c=>c==='SIGNAL')).toHaveLength(1);expect(h.simulation.calls()).not.toContain('DISPATCH');
 });
 it('filters only confirmations on the selected instance and resets the previous API choice',async()=>{
  const h=await setup();
  await h.page.route('**/release-candidate-refs/*',async route=>{
   const id=new URL(route.request().url()).pathname.split('/').at(-1)!,candidates=namedReleaseCandidates(id,true);
   const data={instanceId:id,target:approvedWebOnlyTarget(id),authorizedToDeploy:false,candidates,
    refs:[{selection:'source',ref:approvedGitHubRef(id)},...candidates.map(c=>({selection:c.selection,ref:c.ref}))]};
   await route.fulfill({json:{...data,availabilityStatus:'VERIFIED',confirmedSelections:data.instanceId==='client-production'?data.candidates.map((c:any)=>c.selection):[]}});
  });
  await h.page.selectOption('#primary-target','client-production');
  await expect.poll(()=>h.page.locator('#primary-empty').textContent()).toContain('Toate actualizările sunt la zi');
  expect(await h.page.locator('#primary-update').inputValue()).toBe('');expect(await h.page.locator('#primary-update option').count()).toBe(1);
  await h.page.selectOption('#primary-target','commercial');
  await h.page.locator('#primary-update option[value="'+p.id+'"]').waitFor({state:'attached'});
  expect(await h.page.locator('#primary-update').inputValue()).toBe('');expect(h.simulation.calls()).toEqual([]);
 });
 it('removes a confirmed API offer without changing the retained journal or dispatching',async()=>{
  const h=await setup();
  await h.page.route('**/release-candidate-refs/*',async route=>{
   const id=new URL(route.request().url()).pathname.split('/').at(-1)!,candidates=namedReleaseCandidates(id,true);
   const data={instanceId:id,target:approvedWebOnlyTarget(id),authorizedToDeploy:false,candidates,
    refs:[{selection:'source',ref:approvedGitHubRef(id)},...candidates.map(c=>({selection:c.selection,ref:c.ref}))]};
   await route.fulfill({json:{...data,availabilityStatus:'VERIFIED',confirmedSelections:data.candidates.map((c:any)=>c.selection)}});
  });
  await h.page.selectOption('#primary-target','client-production');await h.page.selectOption('#primary-target','commercial');
  await expect.poll(()=>h.page.locator('#primary-empty').textContent()).toContain('Toate actualizările sunt la zi');
  expect(await h.page.locator('#primary-update option[value="'+p.id+'"]').count()).toBe(0);expect(h.simulation.calls()).toEqual([]);
  expect(readApiReleaseOperations(h.file).operations).toEqual([]);
 });
 it('renders a synthetic assisted packet without a success checkbox or exposing it after completion',async()=>{
  const h=await setup();let complete=false;
  const issuedAt=Date.now();
  const command=`node -e 'eval(Buffer.from("${Buffer.from("throw Error('SIMULATED_ONLY_NEVER_EXECUTE')").toString('base64')}","base64").toString())'`;
  await h.page.route('**/api-release/result?*',route=>{
   const id=new URL(route.request().url()).searchParams.get('id');return route.fulfill({json:{scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false,mode:'SIMULATED',
    state:complete?'VERIFIED_SUCCESS':'RUNNING',operation:{steps:[{kind:'SIGNAL'}]},...(complete?{}:{operatorStep:{kind:'OPERATOR_CONSOLE_V1',operationId:id,command,issuedAt,expiresAt:issuedAt+600000}})}});
  });
  h.page.on('dialog',d=>d.accept());await h.page.click('#primary-oneclick');
  const field=h.page.getByRole('textbox',{name:'Comanda unică pentru consola API Commercial'});await field.waitFor();
  expect(await field.inputValue()).toBe(command);expect(await field.getAttribute('readonly')).not.toBeNull();
  expect(await h.page.getByRole('timer').innerText()).toMatch(/Timp rămas: (10:00|09:5\d).*10 minute/);
  expect(await h.page.getByRole('button',{name:'Copiază comanda unică'}).isEnabled()).toBe(true);expect(await h.page.getByText('Nu o repeta la eroare sau deconectare.',{exact:false}).count()).toBe(1);
  complete=true;await h.page.waitForFunction(()=>document.getElementById('oneclick-result')!.textContent!.includes('Actualizare API instalată și verificată'));
  expect(await field.count()).toBe(0);expect(h.simulation.calls().filter(c=>c==='DISPATCH')).toHaveLength(1);
 });
 it('rejects a supplied operator packet bound to another operation',async()=>{
  const h=await setup();await h.page.route('**/api-release/result?*',route=>route.fulfill({json:{scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false,mode:'SIMULATED',state:'RUNNING',
    operatorStep:{kind:'OPERATOR_CONSOLE_V1',operationId:'99999999-9999-4999-8999-999999999999',command:`node -e 'eval(Buffer.from("eA==","base64").toString())'`,expiresAt:Date.now()+60000}}}));
  h.page.on('dialog',d=>d.accept());await h.page.click('#primary-oneclick');
  await expect.poll(()=>h.page.locator('#oneclick-result').innerText()).toMatch(/Rezultatul verificării sau operațiunii API este neconfirmat/i);
  expect(await h.page.getByRole('button',{name:'Copiază comanda unică'}).count()).toBe(0);
 });
 it('counts down the fixed expiry and disables copying without refreshing the command',async()=>{
  const h=await setup(),issuedAt=Date.now()-598000,expiresAt=issuedAt+600000;
  const command=`node -e 'eval(Buffer.from("eA==","base64").toString())'`;
  await h.page.route('**/api-release/result?*',route=>{const id=new URL(route.request().url()).searchParams.get('id');return route.fulfill({json:{scope:'API_ONLY',targetId:'commercial',candidate:p.candidate,authorizedToDeploy:false,
    mode:'SIMULATED',state:'RUNNING',operatorStep:{kind:'OPERATOR_CONSOLE_V1',operationId:id,command,issuedAt,expiresAt}}})});
  h.page.on('dialog',d=>d.accept());await h.page.click('#primary-oneclick');
  await h.page.getByRole('timer').waitFor();
  await expect.poll(()=>h.page.getByRole('button',{name:'Copiază comanda unică'}).isDisabled(),{timeout:5000}).toBe(true);
  expect(await h.page.getByRole('timer').innerText()).toContain('00:00');
  expect(h.simulation.calls().filter(c=>c==='SIGNAL')).toHaveLength(1);
 });
 it('requires explicit Commercial maintenance/recovery confirmation and displays simulated API-only success',async()=>{
  const h=await setup();let dialogs=0;h.page.on('dialog',async dialog=>{dialogs++;expect(dialog.message()).toContain(p.candidate);expect(dialog.message()).toContain('fereastra de mentenanță');await dialog.accept()});
  await h.page.click('#primary-oneclick');await h.page.waitForFunction(()=>document.getElementById('oneclick-result')!.textContent!.includes('Actualizare API instalată și verificată'));
  expect(await h.page.locator('#oneclick-result').innerText()).toMatch(/SIMULAT/i);expect(dialogs).toBe(1);
  expect(h.simulation.calls().filter(c=>c==='DISPATCH')).toHaveLength(1);expect(h.simulation.calls().filter(c=>c==='SIGNAL')).toHaveLength(1);
  expect(readApiReleaseOperations(h.file).operations[0]?.status).toBe('VERIFIED_SUCCESS');
 });
 it('blocks missing recovery before any maintenance dialog, signal or dispatch',async()=>{
  const h=await setup({missing:'recovery'});let dialogs=0;h.page.on('dialog',async d=>{dialogs++;await d.dismiss()});await h.page.click('#primary-oneclick');
  await h.page.waitForFunction(()=>document.getElementById('oneclick-result')!.textContent!.includes('necesită dovezi'));
  expect(dialogs).toBe(0);expect(h.simulation.calls()).toEqual(['PREFLIGHT']);expect(readApiReleaseOperations(h.file).operations).toHaveLength(0);
 });
 it('retains uncertain dispatch after page reload and offers read-only reconciliation without a second dispatch',async()=>{
  const h=await setup({dispatch:'UNKNOWN'});h.page.on('dialog',d=>d.accept());await h.page.click('#primary-oneclick');
  await h.page.waitForFunction(()=>document.getElementById('oneclick-recovery')!.textContent!.includes('Verifică rezultatul API'));
  await h.page.reload();await h.page.selectOption('#primary-target','commercial');
  await h.page.getByRole('button',{name:'Verifică rezultatul API',exact:true}).waitFor();await h.page.getByRole('button',{name:'Verifică rezultatul API',exact:true}).click();
  await h.page.waitForFunction(()=>document.getElementById('oneclick-result')!.textContent!.includes('oprită pentru verificare'));
  expect(h.simulation.calls().filter(c=>c==='DISPATCH')).toHaveLength(1);expect(h.simulation.calls()).toContain('DIAGNOSE');
 });
 it('keeps API mutations behind the existing session, method and CSRF gates',async()=>{
  const h=await setup();
  const statuses=await h.page.evaluate(async()=>{
    const a=await fetch('/api-release/enable-journal',{method:'POST'});
    const b=await fetch('/api-release/install?id=11111111-1111-4111-8111-111111111111');return[a.status,b.status];
  });expect(statuses).toEqual([403,405]);expect(h.simulation.calls()).toEqual([]);
 });
 it('blocks another Commercial installation when the API pending-journal read is unavailable',async()=>{
  const h=await setup();
  await h.page.route('**/api-release/pending',route=>route.fulfill({status:503,body:'UNKNOWN'}));
  await h.page.reload();await h.page.selectOption('#primary-target','commercial');
  await h.page.locator('#primary-update option[value="'+p.id+'"]').waitFor({state:'attached'});
  await h.page.selectOption('#primary-update',p.id);
  expect(await h.page.locator('#primary-oneclick').isDisabled()).toBe(true);
  expect(h.simulation.calls()).toEqual([]);
 });
});
