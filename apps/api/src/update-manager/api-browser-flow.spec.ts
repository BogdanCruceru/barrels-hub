import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium, type Browser, type Page } from 'playwright-core';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { DevtestApprovalStore, readDevtestPendingOperations } from './devtest-approval-store';
import { readApiReleaseOperations } from './api-release-journal';
import { createLocalStatusServer } from './local-status-server';
import { createApiRuntimeSimulation } from './api-maintenance-runtime';
import { COMMERCIAL_API_BEGIN as p } from './api-release-profile';

const chrome=join(process.env.ProgramFiles||'C:\\Program Files','Google/Chrome/Application/chrome.exe');
const resources:Array<{root:string;store:DevtestApprovalStore;server:Server;browser:Browser}>=[];
afterEach(async()=>{for(const r of resources.splice(0)){await r.browser.close();await new Promise<void>(ok=>r.server.close(()=>ok()));try{r.store.close()}catch{};
 if(!resolve(r.root).startsWith(resolve(tmpdir())+sep+'um-api-browser-'))throw Error('cleanup target');rmSync(r.root,{recursive:true,force:true})}});
async function setup(options:Parameters<typeof createApiRuntimeSimulation>[1]={}){
 if(!existsSync(chrome))throw Error('LOCAL_CHROME_REQUIRED');
 const root=mkdtempSync(join(tmpdir(),'um-api-browser-')),file=join(root,'temporary.sqlite'),store=new DevtestApprovalStore(file,{newVersion:5});
 store.apiOnly().enable('ENABLE_API_JOURNAL_V1');
 const baseline={deploymentId:'11111111-1111-4111-8111-111111111111',instanceId:'22222222-2222-4222-8222-222222222222',apiSha:p.baseline,
  webDeploymentId:'33333333-3333-4333-8333-333333333333',webSha:p.web,configurationHash:'a'.repeat(64),image:'sha256:'+'b'.repeat(64),
  process:{pid:9,startTicks:'123',executable:'/opt/node/22/bin/node',cwd:'/app/apps/api',argv:['node','dist/main.js']}};
 const simulation=createApiRuntimeSimulation(baseline,options),password='synthetic-local-api-operator-password';
 const oauth={state:()=>'CONNECTED' as const,close:()=>{},begin:async()=>'',read:async()=>null};
 const server=createLocalStatusServer(password,readFileSync(resolve(__dirname,'../../../..','tools/update-manager-browser/index.html'),'utf8'),async()=>{throw Error('NO_PROVIDER_CALLS')},oauth,undefined,()=>store,
  ()=>readDevtestPendingOperations(file),undefined,{enabled:false,apiRuntime:simulation.runtime,apiPendingReader:()=>readApiReleaseOperations(file)});
 await new Promise<void>(ok=>server.listen(0,'127.0.0.1',()=>ok()));const address=server.address() as {port:number},origin=`http://127.0.0.1:${address.port}`;
 const browser=await chromium.launch({executablePath:chrome,headless:true,chromiumSandbox:true}),context=await browser.newContext({httpCredentials:{username:'operator',password,origin}});
 await context.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin)return route.abort();return route.continue()});
 const page=await context.newPage();resources.push({root,store,server,browser});await page.goto(origin);
 await page.selectOption('#primary-target','commercial');await page.locator('#primary-update option[value="'+p.id+'"]').waitFor({state:'attached'});
 await page.selectOption('#primary-update',p.id);await page.waitForFunction(()=>!(document.getElementById('primary-oneclick') as HTMLButtonElement).disabled);
 return{page,simulation,file,store,origin};
}
describe('API graphical flow — real local browser, simulated Railway, temporary journal',()=>{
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
