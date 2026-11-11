import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { resolve, join, sep } from "node:path";
import { createServer } from "node:http";
import { chromium, type BrowserContext } from "playwright-core";
import { describe, expect, it, vi } from "vitest";
import { createLocalStatusServer } from "./local-status-server";
import { createBrowserOAuth } from "./browser-oauth";
import { createLocalOAuthSession } from "./railway-oauth-local";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";

// The real local server is exercised; only the GitHub collector is replaced.
const githubFixture = vi.hoisted(() => ({ mode: "valid", calls: 0, trusted: null as unknown }));
vi.mock("./github-candidate", () => ({ readVerifiedGitHubCandidate: async (instanceId?: string) => {
  githubFixture.calls++; const now = Date.now(), start = githubFixture.mode === "stale" ? now - 60_000 : now;
  const result = { instanceId: instanceId ?? 'development-test', status: githubFixture.mode === "valid" || githubFixture.mode === "stale" ? "VERIFIED_SOURCE" : "UNKNOWN", repository: "BogdanCruceru/barrels-hub", ref: instanceId === 'commercial' ? 'refs/heads/commercial/v20-tls-release-20261105' : instanceId === 'client-production' ? 'refs/heads/client/approval-safety-20261030' : "refs/heads/codex/approval-no-self-20261030", sha: githubFixture.mode === "valid" || githubFixture.mode === "stale" ? "a".repeat(40) : null, observedAt: new Date(start).toISOString(), expiresAt: new Date(start+30_000).toISOString(), approvedForRelease: false, authorizedToDeploy: false };
  if (instanceId === 'development-test' || instanceId === 'commercial' || instanceId === 'client-production') githubFixture.trusted = result;
  return result;
}, isTrustedGithubCandidate: (value: unknown) => value === githubFixture.trusted }));

describe("isolated Chrome dashboard acceptance", () => {
  it.each([['development-test','DISPATCH_RECORDED'],['development-test','RECONCILIATION_REQUIRED'],['client-production','DISPATCH_RECORDED']] as const)("shows a %s shared %s after restart without replay",async (targetId,expectedState)=>{
    const root=resolve(process.cwd()),temp=mkdtempSync(join(root,'.chrome-shared-restart-'));
    if(!temp.startsWith(root+sep+'.chrome-shared-restart-'))throw Error('TEMP_INVALID');
    const file=join(temp,'journal.sqlite'),profile=join(temp,'profile'),pass='synthetic-shared-restart-password',now=Date.now(),sha='a'.repeat(40),hash='b'.repeat(64),deploymentId='33333333-3333-3333-3333-333333333333';
    const baseline={apiSha:'c'.repeat(40),apiDeploymentId:'11111111-1111-1111-1111-111111111111',webSha:'d'.repeat(40),webDeploymentId:'22222222-2222-2222-2222-222222222222'};
    const journal=new DevtestApprovalStore(file,{newVersion:5}),operation=journal.recordWebOnlyOperation(targetId,sha,now+60000,hash,baseline,now);journal.claimWebOnlyIntent(targetId,operation.intentId,operation.approvalId,sha,hash,now+60000,now);journal.recordWebOnlyReceipt(targetId,operation.intentId,operation.approvalId,sha,hash,deploymentId);if(expectedState==='RECONCILIATION_REQUIRED')journal.markWebOnlyUncertain(targetId,operation.intentId);journal.close();
    const html=readFileSync(resolve('../../tools/update-manager-browser/index.html'),'utf8');let server:ReturnType<typeof createLocalStatusServer>|undefined,browser:BrowserContext|undefined;const requests:{method:string;url:string}[]=[];
    const start=async()=>{server=createLocalStatusServer(pass,html,undefined,undefined,undefined,undefined,()=>readDevtestPendingOperations(file));server.on('request',req=>requests.push({method:req.method??'',url:req.url??''}));await new Promise<void>(ok=>server!.listen(0,'127.0.0.1',ok));const address=server.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');return `http://127.0.0.1:${address.port}`};
    try{
      let origin=await start();browser=await chromium.launchPersistentContext(profile,{executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true,chromiumSandbox:true,httpCredentials:{username:'operator',password:pass},timeout:15000});
      await browser.route('**/*',async route=>{if(new URL(route.request().url()).origin===origin)await route.continue();else await route.abort()});
      let page=browser.pages()[0]??await browser.newPage();expect((await page.goto(origin+'/'))?.status()).toBe(200);await expect.poll(async()=>await page.locator('#oneclick-recovery').innerText()).toContain(expectedState);expect(await page.locator('#oneclick-recovery').innerText()).toContain(operation.intentId);expect(await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).count()).toBe(1);await page.locator('#advanced > summary').click();await expect.poll(async()=>await page.locator('#pending-operations').innerText()).toContain(expectedState);
      expect(await page.locator('#pending-operations').innerText()).toContain(targetId);expect(await page.locator('#pending-operations').innerText()).toContain('Nu confirmă un deployment');
      await page.close();await new Promise<void>(ok=>server!.close(()=>ok()));server=undefined;origin=await start();page=await browser.newPage();expect((await page.goto(origin+'/'))?.status()).toBe(200);await expect.poll(async()=>await page.locator('#oneclick-recovery').innerText()).toContain(operation.intentId);expect(await page.locator('#oneclick-recovery').innerText()).toContain(expectedState);expect(await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).count()).toBe(1);expect(requests.some(r=>r.url.startsWith('/web-only-result')||r.url.startsWith('/web-only-reconcile'))).toBe(false);
      await page.locator('#primary-target').selectOption(targetId);const selection=targetId==='development-test'?'devtest-web-readiness-b11f5ff':'client-web-ios-2bdd6989';await expect.poll(async()=>await page.locator(`#primary-update option[value="${selection}"]`).count()).toBe(1);await page.locator('#primary-update').selectOption(selection);await expect.poll(async()=>await page.locator('#oneclick-recovery').innerText()).toContain(operation.intentId);expect(await page.getByRole('button',{name:'Verifică și instalează'}).isDisabled()).toBe(true);
      await page.route('**/oauth/status',async route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state:'CONNECTED',authorizedToDeploy:false})}));await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).click();await expect.poll(()=>requests.some(r=>r.method==='GET'&&r.url==='/web-only-result?id='+operation.intentId)).toBe(true);expect(requests.some(r=>r.method==='POST'&&['/web-only-oneclick','/web-only-install'].includes(r.url))).toBe(false);
      await page.locator('#advanced > summary').click();await expect.poll(async()=>await page.locator('#pending-operations').innerText()).toContain(operation.intentId);
      expect(await page.locator('#pending-operations').innerText()).toContain(deploymentId);expect(await page.evaluate(async()=> (await fetch('/web-only-install',{method:'POST',headers:{'X-Update-Manager-Request':'1'}})).status)).toBe(403);
      const reopened=new DevtestApprovalStore(file);try{expect(reopened.inspectIntent(operation.intentId)?.state).toBe(expectedState);expect(()=>reopened.recordWebOnlyOperation(targetId,sha,Date.now()+30000,hash,baseline)).toThrow('INTENT_BLOCKED')}finally{reopened.close()}
    }finally{if(browser)await browser.close();if(server)await new Promise<void>(ok=>server!.close(()=>ok()));rmSync(temp,{recursive:true,force:true})}
  },30000);
  it("shows an unverified Web-only receipt after restart without resuming it", async () => {
    const root=resolve(process.cwd()), temp=mkdtempSync(join(root,'.chrome-web-receipt-'));
    if(!temp.startsWith(root+sep+'.chrome-web-receipt-'))throw Error('TEMP_INVALID');
    const file=join(temp,'journal.sqlite'),profile=join(temp,'profile'),pass='synthetic-receipt-password-12345',now=Date.now(),sha='a'.repeat(40),hash='b'.repeat(64),deploymentId='33333333-3333-3333-3333-333333333333';
    const journal=new DevtestApprovalStore(file),approval=journal.recordDevtestWebApproval(sha,now+60000,hash,now),intent=journal.recordDevtestWebIntent(approval.id,sha,hash,now+60000,now);
    journal.claimDevtestWebIntent(intent.id,approval.id,sha,hash,now+60000,now);journal.recordDevtestWebReceipt(intent.id,approval.id,sha,hash,deploymentId);journal.close();
    const html=readFileSync(resolve('../../tools/update-manager-browser/index.html'),'utf8');
    let server:ReturnType<typeof createLocalStatusServer>|undefined,browser:BrowserContext|undefined;
    const start=async()=>{server=createLocalStatusServer(pass,html,undefined,undefined,undefined,undefined,()=>readDevtestPendingOperations(file));await new Promise<void>(ok=>server!.listen(0,'127.0.0.1',ok));const a=server.address();if(!a||typeof a==='string')throw Error('BIND_INVALID');return `http://127.0.0.1:${a.port}`};
    try {
      let origin=await start();browser=await chromium.launchPersistentContext(profile,{executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true,chromiumSandbox:true,httpCredentials:{username:'operator',password:pass},timeout:15000});
      await browser.route('**/*',async route=>{if(new URL(route.request().url()).origin===origin)await route.continue();else await route.abort()});
      let page=browser.pages()[0]??await browser.newPage();await page.goto(origin+'/');await page.locator('#advanced > summary').click();await expect.poll(async()=>await page.locator('#pending-operations').innerText()).toContain(deploymentId);
      expect(await page.locator('#pending-operations').innerText()).toContain('Nu confirmă un deployment');
      await page.close();await new Promise<void>(ok=>server!.close(()=>ok()));server=undefined;
      origin=await start();page=await browser.newPage();await page.goto(origin+'/');await page.locator('#advanced > summary').click();await expect.poll(async()=>await page.locator('#pending-operations').innerText()).toContain('RECONCILIATION_REQUIRED');
      expect(await page.locator('#pending-operations').innerText()).toContain(deploymentId);
      expect(await page.evaluate(async()=> (await fetch('/devtest-web-execute',{method:'POST',headers:{'X-Update-Manager-Request':'1'}})).status)).toBe(405);
    } finally {if(browser)await browser.close();if(server)await new Promise<void>(ok=>server!.close(()=>ok()));rmSync(temp,{recursive:true,force:true});}
  },30000);
  it("displays the same synthetic unfinished operation after server restart without resuming it", async () => {
    const root=resolve(process.cwd()), temp=mkdtempSync(join(root,'.chrome-restart-'));
    if(!temp.startsWith(root+sep+'.chrome-restart-'))throw Error('TEMP_INVALID');
    const file=join(temp,'journal.sqlite'), profile=join(temp,'profile'), pass='synthetic-restart-password-12345', now=Date.now(), sha='a'.repeat(40), hash='b'.repeat(64);
    const journal=new DevtestApprovalStore(file), approval=journal.recordApproval(sha,now+60000,hash,now), intent=journal.recordIntent(approval.id,sha,hash,now+60000,now);journal.close();
    const html=readFileSync(resolve('../../tools/update-manager-browser/index.html'),'utf8');
    let server: ReturnType<typeof createLocalStatusServer> | undefined, browser: BrowserContext | undefined;
    const start=async()=>{server=createLocalStatusServer(pass,html,undefined,undefined,undefined,undefined,()=>readDevtestPendingOperations(file));await new Promise<void>(ok=>server!.listen(0,'127.0.0.1',ok));const address=server.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');return `http://127.0.0.1:${address.port}`};
    try {
      let origin=await start();browser=await chromium.launchPersistentContext(profile,{executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true,chromiumSandbox:true,httpCredentials:{username:'operator',password:pass},timeout:15000});
      await browser.route('**/*',async route=>{if(new URL(route.request().url()).origin===origin)await route.continue();else await route.abort()});
      let page=browser.pages()[0]??await browser.newPage();expect((await page.goto(origin+'/'))?.status()).toBe(200);await page.locator('#advanced > summary').click();await expect.poll(async()=>await page.locator('#pending-operations').innerText()).toContain(intent.id);expect(await page.locator('#pending-operations').innerText()).toContain('PREPARED_NOT_EXECUTED');expect(await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).count()).toBe(0);
      await page.close();await new Promise<void>(ok=>server!.close(()=>ok()));server=undefined;
      const check=new DevtestApprovalStore(file);expect(()=>check.recordIntent(approval.id,sha,hash,now+60000,now)).toThrow('INTENT_BLOCKED');check.close();
      origin=await start();page=await browser.newPage();expect((await page.goto(origin+'/'))?.status()).toBe(200);await page.locator('#advanced > summary').click();await expect.poll(async()=>await page.locator('#pending-operations').innerText()).toContain(intent.id);expect(await page.locator('#pending-operations').innerText()).toContain('REVIZUIRE NECESARĂ');
      const status=await page.evaluate(async ({sha,id})=>(await fetch('/devtest-intent?candidate='+sha+'&approval='+id,{method:'POST',headers:{'X-Update-Manager-Request':'1'}})).status,{sha,id:approval.id});expect(status).toBe(403);
    } finally { if(browser)await browser.close();if(server)await new Promise<void>(ok=>server!.close(()=>ok()));rmSync(temp,{recursive:true,force:true}); }
  },30000);
  it("accepts one synthetic PIN and reloads using the session", async () => {
    const tempRoot = resolve(process.cwd()), profile = mkdtempSync(join(tempRoot, ".chrome-pin-"));
    if (!profile.startsWith(tempRoot + sep + ".chrome-pin-")) throw Error("PROFILE_INVALID");
    const server = createLocalStatusServer("0123", "<html>synthetic PIN dashboard</html>", undefined, undefined, { expiresAt: Date.now() + 120000 });
    let browser: BrowserContext | undefined;
    try {
      await new Promise<void>(ok => server.listen(0, "127.0.0.1", ok));
      const address = server.address(); if (!address || typeof address === "string") throw Error("BIND_INVALID");
      const origin = `http://127.0.0.1:${address.port}`;
      browser = await chromium.launchPersistentContext(profile, { executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true, chromiumSandbox: true, httpCredentials: { username: "operator", password: "0123" }, timeout: 15000 });
      await browser.route("**/*", async route => { if (new URL(route.request().url()).origin === origin) await route.continue(); else await route.abort(); });
      const page = browser.pages()[0] ?? await browser.newPage();
      expect((await page.goto(origin + "/"))?.status()).toBe(200);
      expect((await page.reload())?.status()).toBe(200);
      expect(await page.locator("body").innerText()).toContain("synthetic PIN dashboard");
    } finally { if (browser) await browser.close(); await new Promise<void>(ok => server.close(() => ok())); rmSync(profile, { recursive: true, force: true }); }
  });
  it("uses the real browser with a simulated OAuth provider and no external network", async () => {
    const tempRoot = resolve(process.cwd());
    const profile = mkdtempSync(join(tempRoot, ".chrome-acceptance-"));
    if (!profile.startsWith(tempRoot + sep + ".chrome-acceptance-")) throw new Error("PROFILE_INVALID");
    const pass = "synthetic-operator-password-123456";
    const exchange = vi.fn(async () => ({ access_token: "synthetic-private-access", token_type: "Bearer", scope: "openid project:viewer", expires_in: 60 }));
    let oauthSession: ReturnType<typeof createLocalOAuthSession> | undefined;
    const mockedReader = vi.fn(async () => ({ status: "UNKNOWN" as const, provenance: "UNVERIFIED" as const, authorizedToDeploy: false as const, observedAt: new Date().toISOString(), diagnostics: [], services: { api: null, web: null } }));
    const oauth = createBrowserOAuth(valid => oauthSession = createLocalOAuthSession("rlwy_oaci_synthetic", exchange, Date.now, mockedReader, valid));
    const reader = vi.fn(async () => ({ instanceId: "development-test", status: "UNKNOWN" as const, authorizedToDeploy: false as const, source: "SIMULATED_UNVERIFIED" as const, observedAt: new Date().toISOString(), reasons: [], services: { api: { serviceId: "synthetic-api", active: null, latest: null }, web: { serviceId: "synthetic-web", active: null, latest: null } } }));
    const html = readFileSync(resolve("../../tools/update-manager-browser/index.html"), "utf8");
    const server = createLocalStatusServer(pass, html, reader, oauth, undefined, undefined, () => ({status:'AVAILABLE',operations:[{id:'55555555-5555-5555-5555-555555555555',state:'RECONCILIATION_REQUIRED',sha:'a'.repeat(40),createdAt:'2026-11-09T00:00:00.000Z',approvalExpiresAt:'2026-11-09T00:01:00.000Z'}],authorizedToDeploy:false}));
    const attacker = createServer((_req, res) => { res.writeHead(200, { "Content-Type": "text/html" }); res.end("<html>synthetic origin</html>"); });
    let browser: BrowserContext | undefined;
    let stage = "SERVER_START", approvalDialog = false, approvalHttp = 0, approvalUi = "UNSEEN";
    try {
      await new Promise<void>((ok, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", () => ok()); });
      const a = server.address(); if (!a || typeof a === "string" || a.address !== "127.0.0.1") throw new Error("BIND_INVALID");
      const origin = `http://127.0.0.1:${a.port}`;
      await new Promise<void>((ok, fail) => { attacker.once("error", fail); attacker.listen(0, "127.0.0.1", () => ok()); });
      const other = attacker.address(); if (!other || typeof other === "string") throw new Error("BIND_INVALID");
      const attackerOrigin = `http://127.0.0.1:${other.port}`;
      stage = "CHROME_START";
      browser = await chromium.launchPersistentContext(profile, { executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true, chromiumSandbox: true, httpCredentials: { username: "operator", password: pass }, timeout: 15_000 });
      browser.setDefaultTimeout(5000);
      await browser.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin === "https://backboard.railway.com" && url.pathname === "/oauth/auth") {
          const state = url.searchParams.get("state"); if (!state) { await route.abort(); return; }
          const callback = new URL("http://127.0.0.1:43187/oauth/callback");
          callback.searchParams.set("code", "synthetic"); callback.searchParams.set("state", state); callback.searchParams.set("iss", "https://backboard.railway.com");
          await route.fulfill({ status: 302, headers: { location: callback.href } }); return;
        }
        if (url.origin === origin || url.origin === attackerOrigin || url.origin === "http://127.0.0.1:43187") await route.continue(); else await route.abort();
      });
      stage = "DASHBOARD_NAVIGATION"; const page = browser.pages()[0] ?? await browser.newPage();
      const response = await page.goto(origin + "/"); expect(response?.status()).toBe(200); await page.locator('#advanced > summary').click();
      await expect.poll(async()=>await page.locator('#pending-operations').innerText()).toContain('RECONCILIATION_REQUIRED'); expect(await page.locator('#pending-operations').innerText()).toContain('REVIZUIRE NECESARĂ');
      expect(await page.locator("body").innerText()).toContain("SIMULARE: date sintetice");
      await page.locator('#web-target').selectOption('client-production'); await page.locator('#web-source').fill('a'.repeat(40)); await page.locator('#web-candidate').fill('b'.repeat(40)); await page.locator('#web-preview').click();
      await expect.poll(async()=>await page.locator('#web-preview-result').innerText()).toContain('UNCHANGED');
      expect(await page.locator('#web-preview-result').innerText()).toContain('TARGET_SPECIFIC_CANDIDATE_UNVERIFIED');
      expect(await page.locator('#web-preview-result').innerText()).toContain('authorizedToDeploy=false');
      await page.locator('#web-candidate').fill('c'.repeat(40)); expect(await page.locator('#web-preview-result').innerText()).toContain('BLOCKED');
      await page.locator('#web-target').selectOption('development-test'); await page.locator('#release-source').click();
      await expect.poll(async()=>await page.locator('#release-candidate-result').innerText()).toContain('VERIFIED_SOURCE');
      expect(await page.locator('#release-candidate-result').innerText()).toContain('API: UNCHANGED');
      expect(await page.locator('#release-candidate-result').innerText()).toContain('WEB: PROPOSED_ONLY');
      expect(await page.locator('#release-candidate-result').innerText()).toContain('APPROVED_FOR_RELEASE: false');
      await page.locator('#release-scope').selectOption('API_ONLY'); await page.locator('#release-candidate-view').click();
      await expect.poll(async()=>await page.locator('#release-candidate-result').innerText()).toContain('WEB: UNCHANGED');
      await page.locator('#release-scope').selectOption('API_AND_WEB'); await page.locator('#release-candidate-view').click();
      await expect.poll(async()=>await page.locator('#release-candidate-result').innerText()).toContain('API: PROPOSED_ONLY');
      expect(await page.locator('#release-candidate-result').innerText()).toContain('WEB: PROPOSED_ONLY');
      const expiry=vi.spyOn(Date,'now').mockReturnValue(Date.now()+30001);
      try { await page.locator('#release-candidate-view').click(); await expect.poll(async()=>await page.locator('#release-candidate-result').innerText()).toContain('LOCAL_UNVERIFIED'); } finally { expiry.mockRestore(); }
      await page.locator('#web-target').selectOption('client-production'); await page.locator('#release-source').click();
      await expect.poll(async()=>await page.locator('#release-source-status').innerText()).toContain('VERIFIED_SOURCE');
      expect(await page.locator('#release-source-status').innerText()).toContain('refs/heads/client/approval-safety-20261030'); await page.locator('#web-candidate').fill('c'.repeat(40));
      await page.locator('#release-candidate-view').click(); await expect.poll(async()=>await page.locator('#release-candidate-result').innerText()).toContain('LOCAL_UNVERIFIED');
      await page.locator('#web-target').selectOption('commercial'); await page.locator('#release-source').click();
      await expect.poll(async()=>await page.locator('#release-source-status').innerText()).toContain('VERIFIED_SOURCE');
      expect(await page.locator('#release-source-status').innerText()).toContain('refs/heads/commercial/v20-tls-release-20261105');
      await expect.poll(async()=>await page.locator('#release-candidate-result').innerText()).toContain('Stare versiune: UNKNOWN');
      expect(await page.locator('#release-candidate-result').innerText()).toContain('APPROVED_FOR_RELEASE: false');
      await page.locator('#release-scope').selectOption('WEB_ONLY');
      const commercialView=await page.evaluate(async()=>await(await fetch('/release-candidate-view?target=commercial&scope=WEB_ONLY&candidate='+'a'.repeat(40))).json());
      commercialView.updateStatus='NO_UPDATE_NECESSARY'; commercialView.railway={provenance:'VERIFIED',observedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+25000).toISOString()};
      commercialView.services.api={...commercialView.services.api,currentSha:'b'.repeat(40),comparison:'DIFFERENT_ORDER_UNKNOWN'}; commercialView.services.web={...commercialView.services.web,currentSha:'a'.repeat(40),comparison:'SAME'};
      await page.route('**/release-candidate-view?*',async route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(commercialView)}));
      await page.locator('#release-candidate-view').click(); await expect.poll(async()=>await page.locator('#release-candidate-result').innerText()).toContain('NO_UPDATE_NECESSARY');
      expect(await page.locator('#release-candidate-result').innerText()).toContain('API: UNCHANGED'); await page.unroute('**/release-candidate-view?*');
      await page.locator("#refresh").click(); await expect.poll(async () => await page.locator("#instances").innerText()).toContain("SIMULARE NEAUTENTIFICATĂ");
      stage = "RELEASE_SAFETY"; await page.locator("#release-check").click(); await expect.poll(async () => await page.locator("#release-results").innerText()).toContain("VERDICT: BLOCKED");
      expect(await page.locator("#release-results").innerText()).toContain("Candidat: UNKNOWN");
      stage = "GITHUB_CANDIDATE_UI";
      githubFixture.mode = "valid"; githubFixture.calls = 0;
      await page.locator("#github-candidate").click(); await expect.poll(async () => await page.locator("#github-status").innerText()).toContain("VERIFIED_SOURCE"); expect(await page.locator("#candidate").inputValue()).toBe("a".repeat(40)); expect(await page.locator("#github-status").innerText()).toContain("APPROVED_FOR_RELEASE: false");
      expect(githubFixture.calls).toBe(1); await page.locator("#release-check").click(); await expect.poll(async () => await page.locator("#release-results").innerText()).toContain("Candidat MANUAL_UNAPPROVED: " + "a".repeat(40)); expect(await page.locator("#release-results").innerText()).toContain("VERDICT: BLOCKED");
      stage = 'APPROVAL_REJECT'; let rejected = false, details = false, approvalCalls = 0;
      page.on('response', response => { if (new URL(response.url()).pathname === '/devtest-approval') { approvalCalls++; approvalHttp = response.status(); } });
      page.once('dialog', dialog => { const text = dialog.message(); details = text.includes('BogdanCruceru/barrels-hub') && text.includes('a'.repeat(40)) && text.includes('c1bb2912-88df-49d1-9d47-d8de2338050c') && text.includes('424378c4-f2a9-48b1-a95c-620871339aa8') && text.includes('DEPLOY_EXACT_SHA') && text.includes('STOP'); rejected = true; void dialog.dismiss(); });
      await page.locator('#record-approval').click(); await expect.poll(() => rejected).toBe(true); expect(details).toBe(true); expect(approvalCalls).toBe(0);
      stage = 'APPROVAL_CLICK'; page.once('dialog', dialog => { approvalDialog = true; void dialog.accept(); }); await page.locator('#record-approval').click(); stage = 'APPROVAL_RESPONSE'; await expect.poll(async()=>{const value=await page.locator('#approval-status').innerText();approvalUi=value.includes('BLOCKED')?'BLOCKED':value.includes('Nicio aprobare')?'EMPTY':'OTHER';return approvalUi}, { timeout: 3000 }).toBe('BLOCKED');
      stage = 'WORKFLOW_AFTER_APPROVAL'; await page.locator('#devtest-dry-run').click(); await expect.poll(async()=>await page.locator('#devtest-dry-results').innerText()).toContain('Reconciliere: SIMULATED_COMPLETE'); const workflow=await page.locator('#devtest-dry-results').innerText(); stage = 'WORKFLOW_SOURCE'; expect(workflow).toContain('1. Candidat: VERIFIED_SOURCE'); stage = 'WORKFLOW_TARGET'; expect(workflow).toContain('2. Verificare țintă: UNKNOWN'); stage = 'WORKFLOW_APPROVAL'; expect(workflow).toContain('4. Aprobare: ABSENT'); stage = 'WORKFLOW_NETWORK'; expect(workflow).toContain('NETWORK NOT SENT'); expect(workflow).toContain('authorizedToDeploy=false');
      for (const mode of ["missing", "stale", "changed-ref"]) { stage = `GITHUB_${mode}_CLICK`; githubFixture.mode = mode; const before = githubFixture.calls; const response = page.waitForResponse(r => r.url() === origin + "/github-candidate"); await page.locator("#github-candidate").click(); stage = `GITHUB_${mode}_RESPONSE`; await response; stage = `GITHUB_${mode}_CALLS`; expect(githubFixture.calls).toBe(before + 1); stage = `GITHUB_${mode}_DISPLAY`; await expect.poll(async () => await page.locator("#github-status").innerText()).toContain("UNKNOWN"); }
      await page.locator("#candidate").fill("invalid"); expect(await page.locator("#github-status").innerText()).toContain("UNKNOWN");
      await page.locator("#candidate").fill("invalid"); await page.locator("#release-check").click(); expect(await page.locator("#release-results").innerText()).toContain("SHA candidat invalid");
      await page.locator("#candidate").fill("");
      stage = "DEVTEST_DRY_RUN";
      await page.locator("#devtest-dry-run").click(); expect(await page.locator("#devtest-dry-results").innerText()).toContain("Candidat: UNKNOWN");
      expect(await page.locator("#devtest-dry-results").innerText()).toContain("NO DEPLOYMENT EXECUTED");
      await page.locator("#candidate").fill("a".repeat(40));
      let dryMode = "valid";
      await page.route("**/live-status/development-test", async route => {
        if (dryMode === "timeout") { await route.abort(); return; }
        const now=Date.now(), start=dryMode === "stale" ? now-60000 : now-1000;
        const dep=(serviceId:string,id:string) => ({serviceId,id,state:"SUCCESS",sha:"b".repeat(40)});
        const report={ instanceId:"development-test", projectId:dryMode === "wrong-target" ? "wrong" : "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941", environmentId:"d1e67287-4880-47c7-aae5-f98f48141298", source:"RAILWAY_OAUTH", provenance:"VERIFIED", authorizedToDeploy:false, observedAt:new Date(start).toISOString(),expiresAt:new Date(start+30000).toISOString(),services:{api:dep("c1bb2912-88df-49d1-9d47-d8de2338050c","11111111-1111-1111-1111-111111111111"),web:dryMode === "partial" ? null : dep("424378c4-f2a9-48b1-a95c-620871339aa8","22222222-2222-2222-2222-222222222222")} };
        await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(report)});
      });
      for (dryMode of ["valid", "partial", "stale", "wrong-target", "timeout"]) {
        const settled=page.waitForResponse(r=>r.url().endsWith('/live-status/commercial')); await page.locator('#live-refresh').click(); await settled; await expect.poll(async()=>await page.locator('#live-results').innerText()).toContain('Commercial');
        await page.locator('#devtest-dry-run').click(); const text=await page.locator('#devtest-dry-results').innerText();
        expect(text).toContain('SIMULARE LOCALĂ'); expect(text).toContain('authorizedToDeploy=false'); expect(text).toContain('codex/approval-no-self-20261030');
        if (dryMode === 'valid') expect(text).toContain('activ: '+ 'b'.repeat(40));
        else if (dryMode === 'partial') expect(text).toContain('424378c4-f2a9-48b1-a95c-620871339aa8 — activ: UNKNOWN');
        else expect(text).not.toContain('activ: '+ 'b'.repeat(40));
      }
      stage = 'DEVTEST_VERSION_STATUS'; githubFixture.mode = 'valid'; await page.locator('#github-candidate').click(); await expect.poll(async()=>await page.locator('#github-status').innerText()).toContain('VERIFIED_SOURCE');
      await page.route('**/devtest-version-comparison?*', async route => route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'NO_UPDATE_NECESSARY',candidateSha:'a'.repeat(40),authorizedToDeploy:false})}));
      dryMode = 'valid'; const versionSettled=page.waitForResponse(r=>r.url().endsWith('/live-status/commercial')); await page.locator('#live-refresh').click(); await versionSettled;
      await expect.poll(async()=>await page.locator('#devtest-version-status').innerText()).toContain('NO UPDATE NECESSARY');
      await page.locator('#candidate').fill('b'.repeat(40)); expect(await page.locator('#devtest-version-status').innerText()).toContain('UNKNOWN');
      await page.unroute('**/devtest-version-comparison?*'); await page.locator('#candidate').fill('a'.repeat(40));
      for (const [scenario,expected] of [['success','SIMULATED_SUCCESS; Web SIMULATED_SUCCESS'],['web-fails','SIMULATED_SUCCESS; Web SIMULATED_FAILURE'],['api-fails','SIMULATED_FAILURE; Web NOT_STARTED'],['timeout','SIMULATED_UNKNOWN; Web NOT_STARTED'],['contradictory','SIMULATED_UNKNOWN; Web NOT_STARTED']]) { await page.locator('#devtest-scenario').selectOption(scenario!); await page.locator('#devtest-dry-run').click(); await expect.poll(async()=>await page.locator('#devtest-dry-results').innerText()).toContain(expected); const result=await page.locator('#devtest-dry-results').innerText(); expect(result).toContain('NO DEPLOYMENT EXECUTED'); expect(result).toContain('BLOCKED'); }
      const recovery = await page.locator('#devtest-dry-results').innerText(); for (const id of ['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback','health_verification']) expect(recovery).toContain('STOP '+id+': UNKNOWN'); expect(recovery).toContain('Observații GitHub/Railway pentru candidat: UNKNOWN'); expect(recovery).toContain('Coordonator: BLOCKED — GitHub UNKNOWN; Railway UNKNOWN');
      stage = 'COORDINATOR_MOCKED_VERIFIED';
      const workflowResponse=page.waitForResponse(r=>r.url().includes('/devtest-workflow?')&&r.status()===200); await page.locator('#devtest-dry-run').click(); const syntheticWorkflow=await (await workflowResponse).json(); syntheticWorkflow.coordinator.evidence={github:'VERIFIED',railway:'VERIFIED'};
      await page.route('**/devtest-workflow?*', async route => { await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(syntheticWorkflow)}); });
      await page.locator('#devtest-dry-run').click(); await expect.poll(async()=>await page.locator('#devtest-dry-results').innerText()).toContain('Coordonator: BLOCKED — GitHub VERIFIED; Railway VERIFIED'); expect(await page.locator('#devtest-dry-results').innerText()).toContain('NO DEPLOYMENT EXECUTED');
      await page.unroute('**/devtest-workflow?*');
      await page.locator('#devtest-intent').check(); await page.locator('#devtest-dry-run').click(); await expect.poll(async()=>await page.locator('#devtest-dry-results').innerText()).toContain('DECLARED_SIMULATED_INTENT'); expect(await page.locator('#devtest-dry-results').innerText()).toContain('NU este aprobare autentificată');
      await page.route('**/devtest-workflow?*', async route => route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({targetId:'wrong',candidateSha:'a'.repeat(40),provenance:'VERIFIED',authorizedToDeploy:true,verdict:'BLOCKED',checks:[]})}));
      await page.locator('#devtest-dry-run').click(); await expect.poll(async()=>await page.locator('#devtest-dry-results').innerText()).toContain('Recuperare și schemă: UNKNOWN');
      await page.unroute('**/devtest-workflow?*');
      await page.unroute('**/live-status/development-test'); await page.locator('#candidate').fill('');
      let mode = "stale";
      await page.route("**/release-safety", async route => {
        if (mode === "failure") { await route.fulfill({ status: 503, body: "unavailable" }); return; }
        const now = Date.now(), start = mode === "stale" ? now - 60_000 : now - 1000;
        const observation = { instanceId: mode === "contradictory" ? "commercial" : "development-test", provenance: "VERIFIED", source: "RAILWAY_OAUTH", observedAt: new Date(start).toISOString(), expiresAt: new Date(start+30_000).toISOString(), api: "a".repeat(40), web: "b".repeat(40) };
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ verdict: "BLOCKED", authorizedToDeploy: false, candidate: null, observations: [observation], safety: { authorizedToDeploy: false, checks: [], historicalGit: {} }, plan: { authorizedToDeploy: false, steps: [], components: {} } }) });
      });
      for (mode of ["stale", "contradictory"]) { await page.locator("#release-check").click(); await expect.poll(async () => await page.locator("#release-results").innerText()).toContain((mode === "stale" ? "development-test" : "commercial") + " — UNKNOWN"); expect(await page.locator("#release-results").innerText()).not.toContain(" — VERIFIED"); }
      mode = "failure"; const failedRelease = page.waitForResponse(r => r.url() === origin + "/release-safety" && r.status() === 503); await page.locator("#release-check").click(); await failedRelease; await expect.poll(async () => await page.locator("#release-results").innerText()).toContain("BLOCKED — analiza lipsește sau a expirat");
      await page.unroute("**/release-safety");
      stage = "CROSS_ORIGIN"; const hostile = await browser.newPage(); await hostile.goto(attackerOrigin);
      const cross = await hostile.evaluate(async target => { try { await fetch(target + "/oauth/start", { method: "POST", credentials: "include", headers: { "X-Update-Manager-Request": "1" } }); return "ALLOWED"; } catch { return "BLOCKED"; } }, origin);
      expect(cross).toBe("BLOCKED"); await hostile.close();
      stage = "OAUTH_CALLBACK"; const popupPromise = page.waitForEvent("popup"); await page.locator("#connect").click(); const popup = await popupPromise;
      await expect.poll(() => oauthSession?.isAuthenticated() === true).toBe(true);
      await page.locator("#check-oauth").click(); await expect.poll(async () => await page.locator("#oauth-status").innerText()).toContain("CONNECTED");
      expect(exchange).toHaveBeenCalledOnce(); expect(await popup.locator("body").innerText()).not.toContain("synthetic-private-access");
      stage = "MOCKED_LIVE_STATUS"; await page.locator("#live-refresh").click(); await expect.poll(() => mockedReader.mock.calls.length).toBe(3);
      expect(await page.locator("#live-results").innerText()).toContain("UNKNOWN"); expect(await page.locator("#live-results").innerText()).not.toContain("VERIFIED —");
      stage = "LOGOUT_AUTH"; await page.locator("#logout").click(); await expect.poll(() => oauthSession?.isAuthenticated() === false).toBe(true);
      stage = "LOGOUT_UI"; await expect.poll(async () => await page.locator("#oauth-status").innerText()).toContain("închisă");
      stage = "LOGOUT_DENIAL"; expect(await page.evaluate(async () => (await fetch('/status/development-test')).status)).toBe(401);
      expect(await page.evaluate(async () => (await fetch('/github-candidate')).status)).toBe(401);
      expect(await page.evaluate(() => document.body.innerText)).not.toContain("synthetic-private-access");
      stage = "SESSION_EXPIRY"; const fresh = await browser.newPage(); expect((await fresh.goto(origin + "/"))?.status()).toBe(200);
      const realNow = Date.now(); const clock = vi.spyOn(Date, "now").mockReturnValue(realNow + 900001);
      try { expect(await fresh.evaluate(async () => (await fetch('/status/development-test')).status)).toBe(401); } finally { clock.mockRestore(); }
    } catch { throw new Error(`CHROME_ACCEPTANCE_FAILED_${stage}_DIALOG_${approvalDialog}_HTTP_${approvalHttp}_UI_${approvalUi}`); }
    finally {
      try { if (browser) await browser.close(); }
      finally {
        try { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); }
        finally {
          try { attacker.closeAllConnections(); if (attacker.listening) await new Promise<void>(done => attacker.close(() => done())); }
          finally { rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
        }
      }
    }
  }, 30_000);
});
