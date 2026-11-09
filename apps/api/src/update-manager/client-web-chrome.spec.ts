import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { chromium, type BrowserContext } from "playwright-core";
import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalStatusServer } from "./local-status-server";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";

const fixture = vi.hoisted(() => ({ railway: null as any, github: null as any }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (x: unknown) => x === fixture.railway }));
vi.mock("./github-candidate", () => ({ readVerifiedGitHubCandidate: async () => fixture.github, isTrustedGithubCandidate: (x: unknown) => x === fixture.github }));

describe("Client Web-only preparation in Chrome with synthetic providers", () => {
  it("keeps a local candidate unverified, API unchanged and release blocked", async () => {
    const root=resolve(process.cwd()), temp=mkdtempSync(join(root,'.client-web-chrome-'));
    if(!temp.startsWith(root+sep+'.client-web-chrome-')) throw Error('TEMP_INVALID');
    const file=join(temp,'journal.sqlite'), profile=join(temp,'profile'), pass='synthetic-password-for-browser-test';
    const baseline='155039f0f8dc0459cdfb87ae109901376e760b7f', candidate='2bdd69898676d6129fb0fd9cca08e9769fcc5f91', source='f2b73e6992f38c5693dbb401bc4f339f3b630551';
    const target=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='client-production')!, now=Date.now(), observedAt=new Date(now).toISOString(), expiresAt=new Date(now+30000).toISOString();
    fixture.github={instanceId:target.id,repository:'BogdanCruceru/barrels-hub',ref:'refs/heads/client/approval-safety-20261030',status:'VERIFIED_SOURCE',sha:baseline,observedAt,expiresAt,approvedForRelease:false,authorizedToDeploy:false};
    fixture.railway={instanceId:target.id,projectId:target.projectId,environmentId:target.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',observedAt,expiresAt,authorizedToDeploy:false,services:{api:{serviceId:target.apiServiceId,id:'11111111-1111-1111-1111-111111111111',sha:baseline,state:'SUCCESS'},web:{serviceId:target.webServiceId,id:'22222222-2222-2222-2222-222222222222',sha:baseline,state:'SUCCESS'}}};
    let connected=false;
    const oauth={begin:async()=>'',close:()=>{connected=false},state:()=>connected?'CONNECTED' as const:'DISCONNECTED' as const,read:async()=>fixture.railway};
    const html=readFileSync(resolve('../../tools/update-manager-browser/index.html'),'utf8');
    const server=createLocalStatusServer(pass,html,undefined,oauth,undefined,()=>new DevtestApprovalStore(file),()=>readDevtestPendingOperations(file));
    let browser:BrowserContext|undefined;
    try {
      await new Promise<void>(ok=>server.listen(0,'127.0.0.1',ok));const address=server.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');const origin=`http://127.0.0.1:${address.port}`;
      browser=await chromium.launchPersistentContext(profile,{executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true,chromiumSandbox:true,httpCredentials:{username:'operator',password:pass},timeout:15000});
      await browser.route('**/*',async route=>{if(new URL(route.request().url()).origin===origin)await route.continue();else await route.abort()});
      const page=browser.pages()[0]??await browser.newPage();expect((await page.goto(origin+'/'))?.status()).toBe(200);connected=true;
      expect(await page.evaluate(async()=> (await fetch('/live-status/client-production')).status)).toBe(200);
      await page.locator('#web-target').selectOption('client-production');
      await page.locator('#release-source').click();await expect.poll(async()=>await page.locator('#release-source-status').innerText()).toContain('VERIFIED_SOURCE');
      await page.locator('#web-source').fill(source);await page.locator('#web-candidate').fill(candidate);await page.locator('#web-preview').click();
      await expect.poll(async()=>await page.locator('#web-preview-result').innerText()).toContain('LOCAL_UNVERIFIED');
      const preview=await page.locator('#web-preview-result').innerText();
      for(const expected of [baseline,candidate,source,'UNCHANGED','PROPOSED_ONLY','BACKUP_UNVERIFIED','RESTORE_UNVERIFIED','SCHEMA_UNVERIFIED','WEB_CONFIGURATION_UNVERIFIED','authorizedToDeploy=false']) expect(preview).toContain(expected);
      page.once('dialog',dialog=>{expect(dialog.message()).toContain('API neschimbat');expect(dialog.message()).toContain(candidate);void dialog.accept()});
      await page.locator('#client-web-approve').click();await expect.poll(async()=>await page.locator('#client-web-approval-status').innerText()).toContain('Confirmare locală');
      await page.locator('#client-web-intent').click();await expect.poll(async()=>await page.locator('#client-web-approval-status').innerText()).toContain('PREPARED_NOT_EXECUTED');
      expect(await page.locator('#client-web-approval-status').innerText()).toContain('API UNCHANGED');
      page.once('dialog',dialog=>void dialog.accept());await page.locator('#client-web-approve').click();await page.locator('#client-web-intent').click();await expect.poll(async()=>await page.locator('#client-web-approval-status').innerText()).toContain('BLOCKED');
      expect(fixture.railway.services.api.sha).toBe(baseline);
    } finally { if(browser)await browser.close();server.closeAllConnections();if(server.listening)await new Promise<void>(ok=>server.close(()=>ok()));rmSync(temp,{recursive:true,force:true}); }
  },30000);
});
