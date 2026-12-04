import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { createLocalStatusServer } from "./local-status-server";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";
import { createExactShaHttpTestDouble } from "./railway-exact-sha-http";

const fixture = vi.hoisted(() => ({
  connected: false, configConnected: false, githubMode: "valid", railwayMode: "valid", ttl: 25000, staticMarker: true, staticIconMode: "none", behaviorMode: false, apiSourceParity: "UNKNOWN",
  githubCalls: 0, journalCalls: 0, journalPath: '', journalUnavailable: false, requests: [] as string[],
  githubProofs: new WeakSet<object>(), railwayProofs: new WeakSet<object>(), settingsProofs: new WeakSet<object>(), savedConfigurationProofs: new WeakSet<object>(), historyProofs: new WeakSet<object>(), diffProofs: new WeakSet<object>(),
  recovery: null as any, nativeRecovery: false, localBackup: null as any, settingsMode: "none", deploymentEvidenceMode: "none", historyMode: "none", smokeMode: "none", appSessionMode: "valid", projectCredentialMode: "valid", projectPromptReads: 0, projectChecks: 0, projectActions: [] as string[], projectPromptWait: null as Promise<void> | null, projectCheckWait: null as Promise<void> | null, devtestRefEnabled: false, liveFake: null as any, liveCalls: [] as any[], credentialReads: 0, appSessionReads: 0, appSmokeReads: 0, smokeProofs: new WeakSet<object>(), authProofs: new WeakSet<object>(),
  wait: null as Promise<void> | null, release: null as (() => void) | null, autoDeploy: false, delayedDeploy: false, exactDevtest: false, dispatchMode: 'accepted',
}));
const candidate = "2bdd69898676d6129fb0fd9cca08e9769fcc5f91";
const baseline = "155039f0f8dc0459cdfb87ae109901376e760b7f";
const selection = "client-web-ios-2bdd6989";
const devSource = "e".repeat(40), devApi = "f".repeat(40);
const readinessSha = 'b11f5ff60486771beafc87734e4f55bef94d020d', readinessWeb = 'f2b73e6992f38c5693dbb401bc4f339f3b630551', readinessApi = 'ef323e859a961782b859a0b871447852e2a8b648';
vi.mock("./approved-read-only-targets", async importOriginal => {
  const actual=await importOriginal<typeof import("./approved-read-only-targets")>();
  const ref="refs/heads/candidate/synthetic-devtest-web";
  return { ...actual, get APPROVED_GITHUB_CANDIDATE_REFS() { return fixture.devtestRefEnabled ? { ...actual.APPROVED_GITHUB_CANDIDATE_REFS, "development-test": { "test-web-candidate": ref } } : actual.APPROVED_GITHUB_CANDIDATE_REFS; }, approvedGitHubRef:(id:string, key="source")=>fixture.devtestRefEnabled && id==="development-test" && key==="test-web-candidate" ? ref : actual.approvedGitHubRef(id,key) };
});
vi.mock("./github-candidate", () => ({
  readVerifiedGitHubCandidate: async (id?: string, selected?: string) => {
    fixture.githubCalls++; if (fixture.wait) await fixture.wait;
    if (fixture.githubMode === "network") throw Error("SYNTHETIC_NETWORK_FAILURE");
    const now=Date.now(), start=fixture.githubMode === "stale" ? now-60000 : now;
    const instanceId=id??"development-test",ref=instanceId==="development-test"?(selected==="test-web-candidate"?"refs/heads/candidate/synthetic-devtest-web":selected==='devtest-web-readiness-b11f5ff'?'refs/heads/candidate/devtest-web-readiness-b11f5ff':"refs/heads/codex/approval-no-self-20261030"):"refs/heads/candidate/client-web-ios-2bdd6989";
    const proof={instanceId,repository:"BogdanCruceru/barrels-hub",ref,status:fixture.githubMode === "missing" ? "NOT_PUBLISHED" : "VERIFIED_SOURCE",sha:fixture.githubMode === "missing" ? null : fixture.githubMode === "mismatch" ? "b".repeat(40) : instanceId==="development-test"?(selected==='devtest-web-readiness-b11f5ff'?'b11f5ff60486771beafc87734e4f55bef94d020d':devSource):candidate,observedAt:new Date(start).toISOString(),expiresAt:new Date(start+fixture.ttl).toISOString(),approvedForRelease:false,authorizedToDeploy:false};
    fixture.githubProofs.add(proof); return proof;
  },
  isTrustedGithubCandidate: (value: unknown) => !!value && typeof value === "object" && fixture.githubProofs.has(value),
  readVerifiedWebOnlyDiff: async (id: string, gh: any, rail: any) => {
    const fixed=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===id)!;
    const staticIcons=fixture.staticIconMode==='verified'?{status:'VERIFIED',reason:'VERIFIED_PNG_ICONS'}:fixture.staticIconMode==='invalid'?{status:'NOT_STATIC',reason:'INVALID_PNG'}:fixture.staticIconMode==='unsupported'?{status:'NOT_STATIC',reason:'UNSUPPORTED_CHANGE'}:undefined;
    const value={targetId:id,projectId:fixed.projectId,environmentId:fixed.environmentId,apiServiceId:fixed.apiServiceId,webServiceId:fixed.webServiceId,baseSha:rail.services.web.sha,candidateSha:gh.sha,ref:gh.ref,status:'WEB_FILES_ONLY',staticReadinessMarkerOnly:fixture.staticMarker,staticIcons,webBehavior:fixture.behaviorMode?{status:'BEHAVIOR',reason:'COMPATIBILITY_TESTS_REQUIRED',categories:['REACT_UI'],authorizedToDeploy:false}:undefined,reviewedBuildInputs:fixture.nativeRecovery||fixture.staticIconMode!=='none'?'MATCH':'UNKNOWN',apiSourceParity:fixture.apiSourceParity,apiSourceSha:rail.services.api.sha,apiSourceDeploymentId:rail.services.api.id,source:'GITHUB_API',observedAt:gh.observedAt,expiresAt:gh.expiresAt,authorizedToDeploy:false};fixture.diffProofs.add(value);return value;
  },
  readVerifiedDevtestWebDiff: async (gh: any, rail: any) => {
    const fixed=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!;
    const staticIcons=fixture.staticIconMode==='verified'?{status:'VERIFIED',reason:'VERIFIED_PNG_ICONS'}:fixture.staticIconMode==='invalid'?{status:'NOT_STATIC',reason:'INVALID_PNG'}:fixture.staticIconMode==='unsupported'?{status:'NOT_STATIC',reason:'UNSUPPORTED_CHANGE'}:undefined;
    const value={targetId:fixed.id,projectId:fixed.projectId,environmentId:fixed.environmentId,apiServiceId:fixed.apiServiceId,webServiceId:fixed.webServiceId,baseSha:rail.services.web.sha,candidateSha:gh.sha,ref:gh.ref,status:'WEB_FILES_ONLY',staticReadinessMarkerOnly:fixture.staticMarker,staticIcons,webBehavior:fixture.behaviorMode?{status:'BEHAVIOR',reason:'COMPATIBILITY_TESTS_REQUIRED',categories:['REACT_UI'],authorizedToDeploy:false}:undefined,reviewedBuildInputs:fixture.nativeRecovery||fixture.staticIconMode!=='none'?'MATCH':'UNKNOWN',apiSourceParity:fixture.apiSourceParity,apiSourceSha:rail.services.api.sha,apiSourceDeploymentId:rail.services.api.id,source:'GITHUB_API',observedAt:gh.observedAt,expiresAt:gh.expiresAt,authorizedToDeploy:false};fixture.diffProofs.add(value);return value;
  },
  isTrustedWebOnlyDiff: (value: unknown) => !!value && typeof value === "object" && fixture.diffProofs.has(value),
  isTrustedDevtestWebDiff: (value: unknown) => !!value && typeof value === "object" && fixture.diffProofs.has(value),
}));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (value: unknown) => !!value && typeof value === "object" && fixture.railwayProofs.has(value), isTrustedBrowserSavedConfiguration: (value: unknown) => !!value && typeof value === "object" && fixture.savedConfigurationProofs.has(value), isTrustedBrowserWebSettings: (value: unknown) => !!value && typeof value === "object" && fixture.settingsProofs.has(value), isTrustedBrowserWebHistory: (value: unknown) => !!value && typeof value === "object" && fixture.historyProofs.has(value) }));
vi.mock("./https-health-collector",()=>({collectHttpsHealth:async()=>({status:'UNKNOWN',reason:'SYNTHETIC',provenance:'UNVERIFIED',source:'HTTPS_COLLECTION',authorizedToDeploy:false}),collectDevtestWebSmoke:async()=>null,collectWebOnlySmoke:async(id:string)=>{if(fixture.smokeMode!=='valid')return null;const now=Date.now(),proof={targetId:id,source:'FIXED_HTTPS_TLS',status:'PUBLIC_WEB_SMOKE_OK',observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),authorizedToDeploy:false};fixture.smokeProofs.add(proof);return proof},collectAuthenticatedWebSmoke:async(id:string,credential:{token:string;userId:string})=>{fixture.appSmokeReads++;if(id!=='development-test'||credential.token!=='synthetic-app-token')throw Error('INVALID_SYNTHETIC_SESSION');const now=Date.now(),proof={targetId:id,source:'FIXED_HTTPS_APP_SESSION',status:'AUTHENTICATED_SMOKE_OK',observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),authorizedToDeploy:false};fixture.authProofs.add(proof);return proof},isTrustedDevtestWebSmoke:(value:unknown)=>!!value&&typeof value==='object'&&fixture.smokeProofs.has(value),isTrustedAuthenticatedWebSmoke:(value:unknown)=>!!value&&typeof value==='object'&&fixture.authProofs.has(value)}));
vi.mock("./devtest-recovery-plan", async importOriginal => {
  const actual=await importOriginal<typeof import("./devtest-recovery-plan")>();
  return {...actual,createDevtestRecoveryPlan:(...args:Parameters<typeof actual.createDevtestRecoveryPlan>)=>{if(fixture.recovery)return fixture.recovery;const plan=actual.createDevtestRecoveryPlan(...args);return fixture.localBackup?{...plan,localBackup:fixture.localBackup}:plan;},isTrustedDevtestRecovery:(value:unknown)=>fixture.recovery?value===fixture.recovery:actual.isTrustedDevtestRecovery(value),createWebOnlyRecoveryPlan:(...args:Parameters<typeof actual.createWebOnlyRecoveryPlan>)=>fixture.recovery??actual.createWebOnlyRecoveryPlan(...args),isTrustedWebOnlyRecovery:(value:unknown)=>fixture.recovery?value===fixture.recovery:actual.isTrustedWebOnlyRecovery(value)};
});
// Exercise the live coordinator branch without permitting any network mutation.
vi.mock("./railway-exact-sha-http", async importOriginal => {
  const actual=await importOriginal<typeof import("./railway-exact-sha-http")>();
  return { ...actual, dispatchWebOnlyExactSha: async (input:any, credentials:()=>Promise<string>, revalidate:()=>Promise<boolean>) => {
    fixture.credentialReads++; const credential=await credentials();
    if (credential!=="synthetic-project-token" || !await revalidate()) throw Error("SYNTHETIC_DISPATCH_REJECTED");
    fixture.liveCalls.push(input);
    if(fixture.dispatchMode==='timeout')return {outcome:'UNKNOWN' as const,reason:'TIMEOUT_UNKNOWN',deploymentId:null,authorizedToDeploy:false as const,retry:false as const};
    if(fixture.delayedDeploy){fixture.railwayMode='different';fixture.historyMode='building';fixture.smokeMode='valid';}
    else if(fixture.autoDeploy){fixture.railwayMode='deployed';fixture.historyMode='deployed';fixture.smokeMode='valid';}
    return {outcome:"UNKNOWN" as const,reason:"SYNTHETIC_ACCEPTED",deploymentId:"33333333-3333-3333-3333-333333333333",authorizedToDeploy:false as const,retry:false as const};
  }};
});

async function exercise(viewport: { width: number; height: number }, test: (page: Page) => Promise<void>, allowSyntheticJournal = false, allowFakeLive = false, sharedTarget?: 'development-test' | 'client-production', allowConfiguredLive = false, allowProjectControl = false) {
  const root=resolve(process.cwd()), temp=mkdtempSync(join(root,".simplified-chrome-"));
  if(!temp.startsWith(root+sep+".simplified-chrome-"))throw Error("TEMP_INVALID");
  const pass="synthetic-dashboard-password-123456", html=readFileSync(resolve("../../tools/update-manager-browser/index.html"),"utf8");
  fixture.connected=false;fixture.configConnected=false;fixture.githubMode="valid";fixture.railwayMode="valid";fixture.ttl=25000;fixture.staticMarker=true;fixture.staticIconMode='none';fixture.behaviorMode=false;fixture.apiSourceParity='UNKNOWN';fixture.githubCalls=0;fixture.journalCalls=0;fixture.journalUnavailable=false;fixture.requests=[];fixture.wait=null;fixture.release=null;fixture.recovery=null;fixture.nativeRecovery=false;fixture.localBackup=null;fixture.settingsMode="none";fixture.deploymentEvidenceMode='none';fixture.historyMode="none";fixture.smokeMode="none";fixture.appSessionMode="valid";fixture.projectCredentialMode='valid';fixture.projectPromptReads=0;fixture.projectChecks=0;fixture.projectActions=[];fixture.projectPromptWait=null;fixture.projectCheckWait=null;fixture.devtestRefEnabled=false;fixture.liveCalls=[];fixture.credentialReads=0;fixture.appSessionReads=0;fixture.appSmokeReads=0;fixture.autoDeploy=false;fixture.delayedDeploy=false;fixture.exactDevtest=false;fixture.dispatchMode='accepted';fixture.githubProofs=new WeakSet();fixture.railwayProofs=new WeakSet();fixture.settingsProofs=new WeakSet();fixture.savedConfigurationProofs=new WeakSet();fixture.historyProofs=new WeakSet();fixture.smokeProofs=new WeakSet();fixture.authProofs=new WeakSet();
  const oauth={begin:async()=>"",beginDevtestConfig:async()=>{fixture.configConnected=true;return 'https://backboard.railway.com/oauth/auth?scope=openid%20project%3Amember&prompt=consent&code_challenge_method=S256&redirect_uri=http%3A%2F%2F127.0.0.1%3A43187%2Foauth%2Fcallback'},devtestConfigState:()=>fixture.configConnected?'CONNECTED' as const:'DISCONNECTED' as const,close:()=>{fixture.connected=false;fixture.configConnected=false},state:()=>fixture.connected?"CONNECTED" as const:"DISCONNECTED" as const,read:async(id:string)=>{
    if(!fixture.connected)return {instanceId:id,provenance:"UNVERIFIED",status:"UNKNOWN",authorizedToDeploy:false};
    if(fixture.railwayMode==="network")throw Error("SYNTHETIC_NETWORK_FAILURE");
    const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===id)!, now=Date.now(), start=fixture.railwayMode==="stale"?now-60000:now;
    const proof={instanceId:id,projectId:fixture.railwayMode==="wrong-target"?"wrong":t.projectId,environmentId:t.environmentId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt:new Date(start).toISOString(),expiresAt:new Date(start+fixture.ttl).toISOString(),services:{api:{serviceId:t.apiServiceId,id:"11111111-1111-1111-1111-111111111111",sha:id==="development-test"?(fixture.exactDevtest?readinessApi:devApi):baseline,state:"SUCCESS"},web:{serviceId:t.webServiceId,id:fixture.railwayMode==="contradictory"?"11111111-1111-1111-1111-111111111111":fixture.railwayMode==="deployed"?"33333333-3333-3333-3333-333333333333":"22222222-2222-2222-2222-222222222222",sha:id==="development-test"?(fixture.exactDevtest?(fixture.railwayMode==='deployed'?readinessSha:readinessWeb):fixture.railwayMode==="different"?"d".repeat(40):fixture.railwayMode==="different-again"?"9".repeat(40):devSource):baseline,state:"SUCCESS"}}};
    fixture.railwayProofs.add(proof);return proof;
  },get readSavedDevtestConfiguration(){
    if(!fixture.nativeRecovery)return undefined;
    return async()=>{
      if(!fixture.connected)return null;
      const proof={...syntheticSavedConfiguration(Date.now(),fixture.ttl),
        webDeploymentId:"22222222-2222-2222-2222-222222222222",
        apiDeploymentId:"11111111-1111-1111-1111-111111111111",
        webSha:fixture.railwayMode==="different"?"d".repeat(40):devSource,apiSha:devApi};
      fixture.savedConfigurationProofs.add(proof);return proof;
    };
  },readWebSettings:async()=>{
    if(!fixture.connected || fixture.settingsMode==='none')return null;
    const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now(),start=['stale','override-stale'].includes(fixture.settingsMode)?now-60000:now;
    const override=fixture.settingsMode.startsWith('override-');
    const mode=fixture.deploymentEvidenceMode, fieldNames=['builder','dockerfilePath','buildCommand','rootDirectory','startCommand','preDeployCommand','healthcheckPath','healthcheckTimeout','restartPolicyType','restartPolicyMaxRetries'];
    const deploymentEvidence=mode==='none'?null:{status:mode==='unreadable'?'UNKNOWN':'OBSERVED',provenance:'UNVERIFIED',readStatus:mode==='unreadable'?'ACCESS_DENIED':'OBSERVED',metadata:'SOURCE_SHA_BOUND',metadataPresence:mode==='unreadable'?'UNREADABLE':'PRESENT',manifestPresence:mode==='missing'?'NOT_PROVIDED':mode==='unreadable'?'UNREADABLE':'PRESENT',manifestFields:Object.fromEntries(fieldNames.map(key=>[key,mode==='missing'?'NOT_PROVIDED':mode==='unreadable'?'UNREADABLE':'PRESENT'])),fileEvidence:mode==='missing'?'NOT_PROVIDED':mode==='unreadable'?'UNREADABLE':'BOUND',fileManifestPresence:'HAS_ENTRIES',sufficiency:mode==='missing'?'INCOMPLETE':mode==='unreadable'?'UNREADABLE':'UNVERIFIED',deploymentId:mode==='wrong'?'33333333-3333-3333-3333-333333333333':'22222222-2222-2222-2222-222222222222',deploymentSha:devSource,configFile:'ACTIVE_LEGACY_FILE',snapshot:'IDENTIFIER_ONLY',stagedChanges:'NONE',effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false,syntheticExtra:'synthetic-private-value'};
    if(mode==='tainted'&&deploymentEvidence){deploymentEvidence.metadataPresence='synthetic-private-metadata';deploymentEvidence.deploymentSha='synthetic-private-sha';deploymentEvidence.manifestFields.builder='synthetic-private-field';}
    const proof={targetId:t.id,projectId:['wrong-target','override-wrong-target'].includes(fixture.settingsMode)?'wrong':t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',scope:override?'SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE':'SERVICE_SETTINGS_ONLY',provenance:'VERIFIED',observedAt:new Date(start).toISOString(),expiresAt:new Date(start+25000).toISOString(),reviewExpiresAt:new Date(start+(fixture.settingsMode==='override-overlong-review'?300001:300000)).toISOString(),build:'EXPECTED_WEB_BUILD',start:'DEV_SERVER_SETTING',preDeploy:fixture.settingsMode==='override-predeploy'?'PRESENT':'NONE',root:'ROOT',builder:'RAILPACK',dockerfile:'UNSET',dockerfileOverride:override?'VERIFIED_EXPECTED':'PRESENT',overrideDeploymentId:fixture.settingsMode==='override-wrong-deployment'?'33333333-3333-3333-3333-333333333333':'22222222-2222-2222-2222-222222222222',overrideDeploymentSha:devSource,configFile:fixture.nativeRecovery?'UNSET':'EXPECTED_SERVICE_FILE',deploymentEvidence,effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false};
    if(fixture.settingsMode==='static-good'){proof.dockerfile='EXPECTED_SERVICE_PATH';proof.dockerfileOverride='ABSENT';}
    if(fixture.settingsMode!=='forged')fixture.settingsProofs.add(proof);return proof;
  },readWebHistory:async()=>{
    if(!fixture.connected || fixture.historyMode==='none')return null;
    const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now(),start=fixture.historyMode==='stale'?now-60000:now;
    const deployed=fixture.historyMode==='deployed',building=fixture.historyMode==='building',proof={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',observedAt:new Date(start).toISOString(),expiresAt:new Date(start+25000).toISOString(),current:{id:deployed?'33333333-3333-3333-3333-333333333333':'22222222-2222-2222-2222-222222222222',sha:fixture.exactDevtest?(deployed?readinessSha:readinessWeb):building||fixture.historyMode==='static-baseline'?'d'.repeat(40):fixture.historyMode==='wrong-current'?'c'.repeat(40):devSource,canRollback:true},previous:{id:fixture.historyMode==='different-previous'?'44444444-4444-4444-4444-444444444444':'33333333-3333-3333-3333-333333333333',sha:'a'.repeat(40),createdAt:new Date(start-10000).toISOString()},recent:deployed||building?[{id:'33333333-3333-3333-3333-333333333333',sha:fixture.exactDevtest?readinessSha:devSource,status:deployed?'SUCCESS':'BUILDING',createdAt:new Date(start).toISOString()}]:[],rollback:'PROVIDER_AVAILABILITY_ONLY',authorizedToDeploy:false};
    if(fixture.historyMode!=='forged')fixture.historyProofs.add(proof);return proof;
  }};
  const journal=join(temp,"synthetic-journal.sqlite");
  fixture.journalPath=journal;
  const fakeTarget=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===(sharedTarget??'development-test'))!;
  fixture.liveFake=createExactShaHttpTestDouble({kind:"response",status:200,body:JSON.stringify({data:{serviceInstanceDeployV2:"33333333-3333-3333-3333-333333333333"}})},{kind:'response',status:200,body:JSON.stringify({data:{projectToken:{projectId:fakeTarget.projectId,environmentId:fakeTarget.environmentId}}})});
  const projectProvider=async()=>{fixture.projectPromptReads++;if(fixture.projectPromptWait)await fixture.projectPromptWait;if(fixture.projectCredentialMode==='fail')throw Error('synthetic-private-error');if(fixture.projectCredentialMode==='terminal')throw Error('TERMINAL_UNAVAILABLE');if(fixture.projectCredentialMode==='invalid')throw Error('CREDENTIAL_WRONG_TARGET');return 'synthetic-project-token'};
  const projectCheck=async()=>{fixture.projectChecks++;if(fixture.projectCheckWait)await fixture.projectCheckWait;if(fixture.projectCredentialMode==='revoked')throw Error('CREDENTIAL_REJECTED');};
  const projectCredentials=allowProjectControl?{acquire:projectProvider,acquireExisting:projectProvider,replace:async()=>{fixture.projectActions.push('replace')},remove:async()=>{fixture.projectActions.push('remove')}}:undefined;
  const server=createLocalStatusServer(pass,html,undefined,oauth,undefined,()=>{fixture.journalCalls++;if(!allowSyntheticJournal||fixture.journalUnavailable)throw Error("SYNTHETIC_PRIVATE_JOURNAL_ERROR");return new DevtestApprovalStore(journal,sharedTarget?{newVersion:5}:undefined)},()=>readDevtestPendingOperations(journal),allowConfiguredLive||allowFakeLive&&!sharedTarget?projectProvider:undefined,allowConfiguredLive?{enabled:true,projectCredentialCheck:projectCheck,projectCredentials,appSession:async()=>{fixture.appSessionReads++;if(fixture.appSessionMode==='fail')throw Error('synthetic-private-error');return {token:'synthetic-app-token',userId:'11111111-1111-1111-1111-111111111111'}}}:allowFakeLive?{enabled:true,fake:fixture.liveFake}:undefined);
  server.on("request",(req,res)=>{
    const path=req.url??"";fixture.requests.push(path);
    if(fixture.delayedDeploy&&fixture.historyMode==="building"&&path.startsWith("/web-only-result?")){
      res.once("finish",()=>{fixture.historyMode="deployed";fixture.railwayMode="deployed";});
    }
  });
  let browser:BrowserContext|undefined;
  try {
    await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));const address=server.address();if(!address||typeof address==="string"||address.address!=="127.0.0.1")throw Error("BIND_INVALID");
    const origin=`http://127.0.0.1:${address.port}`;
    browser=await chromium.launchPersistentContext(join(temp,"profile"),{executablePath:"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",headless:true,chromiumSandbox:true,viewport,httpCredentials:{username:"operator",password:pass,origin},timeout:15000});
    await browser.route("**/*",async route=>{if(new URL(route.request().url()).origin===origin)await route.continue();else await route.abort()});
    const page=browser.pages()[0]??await browser.newPage();expect((await page.goto(origin+"/"))?.status()).toBe(200);fixture.connected=true;
    await test(page);
    expect(fixture.journalCalls).toBe(allowSyntheticJournal?1:0);
    expect(fixture.requests.some(path=>/^\/(?:client-web-approval|client-web-intent|devtest-approval|devtest-intent)/.test(path))).toBe(false);
  } finally {
    (fixture.release as (() => void) | null)?.();if(browser)await browser.close();server.closeAllConnections();if(server.listening)await new Promise<void>(done=>server.close(()=>done()));rmSync(temp,{recursive:true,force:true});
  }
}
async function selectClient(page: Page) {
  await page.locator("#primary-target").selectOption("client-production");
  await expect.poll(async()=>await page.locator(`#primary-update option[value="${selection}"]`).count()).toBe(1);
  await page.locator("#primary-update").selectOption(selection);
  await expect.poll(async()=>await page.locator("#primary-verify").isEnabled()).toBe(true);
}
async function verify(page: Page) {
  await openAdvanced(page);
  await page.locator("#primary-verify").click();
  await expect.poll(async()=>await page.locator("#primary-verify").isEnabled(),{timeout:10000}).toBe(true);
}
async function openAdvanced(page: Page) {
  if(await page.locator('#advanced').getAttribute('open')===null)await page.locator('#advanced > summary').click();
  if(await page.locator('#workflow-details').getAttribute('open')===null)await page.locator('#workflow-details > summary').click();
}
async function technicalClick(page: Page,id: string) {
  await openAdvanced(page);await page.locator('#'+id).click();
}
function syntheticSavedConfiguration(now: number,freshFor=25000,reviewFor=300000) {
  const target=APPROVED_READ_ONLY_TARGETS.find(item=>item.id==='development-test')!;
  return {status:'MATCH',source:'RAILWAY_OAUTH',targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,authorizedToDeploy:false,effectiveDeploymentConfiguration:'UNKNOWN',staged:'EMPTY',reasons:[],observedAt:new Date(now).toISOString(),expiresAt:new Date(now+freshFor).toISOString(),reviewExpiresAt:new Date(now+reviewFor).toISOString(),webDeploymentId:'22222222-2222-4222-8222-222222222222',apiDeploymentId:'11111111-1111-4111-8111-111111111111',webSha:devSource,apiSha:baseline};
}

describe("simplified dashboard in Chrome with synthetic providers", () => {
  it("shows a verified empty catalog separately from a catalog access failure", async () => {
    await exercise({ width: 1200, height: 900 }, async page => {
      await page.evaluate(() => { document.documentElement.dataset.operationalCatalog = "true"; });
      await page.route(/\/release-catalog-operational(?:\?|$)/, route => {
        const target = new URL(route.request().url()).searchParams.get("target");
        return target === "commercial"
          ? route.fulfill({ json: { instanceId: target, authorizedToDeploy: false, offers: [] } })
          : route.fulfill({ status: 503, body: "EVIDENCE_UNAVAILABLE" });
      });
      await page.selectOption("#primary-target", "commercial");
      await page.locator("#primary-empty").filter({ hasText: "Nu există actualizări disponibile" }).waitFor();
      await page.selectOption("#primary-target", "client-production");
      await page.locator("#primary-empty").filter({ hasText: "Catalogul nu a putut fi verificat" }).waitFor();
    });
  });
  it.each([false,true])('uses the shared Commercial boundary, blocks missing proofs and cancels before dispatch (ready=%s)',async ready=>{
    await exercise({width:900,height:700},async page=>{
      const c=COMMERCIAL_IPHONE,t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='commercial')!;let dialogs=0,commits=0,cancels=0;
      page.on('dialog',dialog=>{dialogs++;expect(dialog.message()).toContain(c.candidate);expect(dialog.message()).toContain(c.baseline);expect(dialog.message()).toContain('Țintă: commercial');void dialog.dismiss()});
      await page.route('**/web-only-oneclick?*',route=>route.fulfill({json:{target:t,candidateSha:c.candidate,currentWebSha:c.baseline,currentApiSha:c.baseline,api:'UNCHANGED',authorizedToDeploy:false,ready,reviewId:'a'.repeat(64),executionMode:'LIVE_COMMERCIAL_IPHONE_CONFIGURED',credentialMode:'WINDOWS_PROTECTED',stops:ready?[]:['INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED','WEB_CONFIGURATION_UNVERIFIED'],recovery:{profile:'COMMERCIAL_IPHONE_WEB_ONLY',restorePolicy:'COMMERCIAL_IPHONE_WEB_ROLLBACK_V1',source:'PASS',files:'PASS',configuration:ready?'PASS':'UNKNOWN',configurationReasons:['COMMERCIAL_API_ROUTE_UNVERIFIED'],configurationChecks:[{field:'ROOT_DIRECTORY',status:'PASS',source:'SERVICE_SETTINGS'},{field:'HEALTHCHECK_TIMEOUT',status:'MISSING_EVIDENCE',source:null},{field:'START_COMMAND',status:'CONTRADICTORY_EVIDENCE',source:null},{field:'RESTART_POLICY',status:'MISMATCH',source:null},{field:'SYNTHETIC_PRIVATE_CONFIGURATION',status:'PASS',source:null}],rollback:'PROVIDER_AVAILABLE'}}}));
      await page.route('**/web-only-oneclick/credential',route=>route.fulfill({json:{state:'CREDENTIAL_COLLECTED',target:t,candidateSha:c.candidate,currentWebSha:c.baseline,currentApiSha:c.baseline,api:'UNCHANGED',authorizedToDeploy:false}}));
      await page.route('**/web-only-oneclick/cancel',route=>{cancels++;return route.fulfill({json:{state:'CANCELLED',authorizedToDeploy:false}})});
      await page.route('**/web-only-oneclick',route=>{commits++;return route.fulfill({status:403,body:'NOT_AUTHORIZED'})});
      await page.locator('#primary-target').selectOption(t.id);await expect.poll(()=>page.locator('#primary-update option[value="'+c.selection+'"]').count()).toBe(1);await page.locator('#primary-update').selectOption(c.selection);await expect.poll(()=>page.locator('#primary-oneclick').isEnabled()).toBe(true);expect(await page.locator('#primary-oneclick').innerText()).toBe('Verifică și instalează');await page.locator('#primary-oneclick').click();
      await expect.poll(()=>page.locator('#oneclick-result').innerText()).toContain(ready?'Operație anulată':'Ruta către API-ul Commercial');expect(await page.locator('#advanced').getAttribute('open')).toBeNull();expect(dialogs).toBe(ready?1:0);expect(cancels).toBe(ready?1:0);expect(commits).toBe(0);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.journalCalls).toBe(0);
      if(!ready){const diagnostic=await page.locator('#result-diagnostics').textContent();expect(diagnostic).toContain('COMMERCIAL_API_ROUTE_UNVERIFIED');for(const text of ['directorul rădăcină: confirmat','timeoutul healthcheck: dovezi insuficiente','pornirea Caddy: sursele se contrazic','politica de restart: valoarea confirmată diferă'])expect(diagnostic).toContain(text);expect(diagnostic).not.toContain('SYNTHETIC_PRIVATE_CONFIGURATION');expect(await page.locator('#oneclick-result').innerText()).not.toContain('restore PostgreSQL');}
    });
  },30000);
  it.each([{width:1366,height:768},{width:900,height:620},{width:390,height:700}])('keeps the operator layout ordered and all technical tools collapsed at $width px',async viewport=>{
    await exercise(viewport,async page=>{
      expect(await page.locator('#advanced').getAttribute('open')).toBeNull();expect(await page.locator('#workflow-details').getAttribute('open')).toBeNull();
      expect(await page.locator('#advanced details[open]').count()).toBe(0);expect(await page.locator('#operator-progress').isHidden()).toBe(true);
      expect(await page.getByRole('heading',{name:'Update Manager',exact:true}).count()).toBe(1);expect(await page.getByLabel('Alege instanța',{exact:true}).isVisible()).toBe(true);expect(await page.getByLabel('Alege actualizarea',{exact:true}).isVisible()).toBe(true);
      const boxes=await Promise.all(['#primary-target','#primary-update','#operator-status','#primary-oneclick'].map(id=>page.locator(id).boundingBox()));expect(boxes.every(Boolean)).toBe(true);for(let i=1;i<boxes.length;i++)expect(boxes[i]!.y).toBeGreaterThan(boxes[i-1]!.y);
      expect(boxes.at(-1)!.y+boxes.at(-1)!.height).toBeLessThan(viewport.height);expect(await page.locator('button.primary').count()).toBe(1);
      const main=await page.locator('#primary-dashboard').innerText();for(const text of ['GitHub','OAuth','SHA','deployment','Token','NOT_TESTED'])expect(main).not.toContain(text);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
      for(const id of ['connect','connect-devtest-config','check-devtest-config','logout','primary-verify','primary-devtest-check','migration-review','devtest-project-credential-replace','refresh-pending','devtest-dry-run','web-preview'])expect(await page.locator('#'+id).evaluate(el=>!!el.closest('#advanced'))).toBe(true);
      await page.locator('#primary-target').selectOption('client-production');await expect.poll(async()=>await page.locator('#primary-update option[value="'+selection+'"]').count()).toBe(1);await page.locator('#primary-update').selectOption(selection);await expect.poll(async()=>await page.locator('#primary-oneclick').isEnabled()).toBe(true);
      expect(await page.locator('#operator-status').innerText()).toContain('Vei confirma separat');expect(await page.locator('#advanced').getAttribute('open')).toBeNull();
      await openAdvanced(page);expect(await page.locator('#primary-verify').isVisible()).toBe(true);expect(await page.locator('#refresh-pending').isVisible()).toBe(true);expect(await page.locator('#migration-review').isVisible()).toBe(false);
      if(process.env.UM_TEST_VISUAL_DIR){await page.locator('#advanced > summary').click();await page.screenshot({path:join(process.env.UM_TEST_VISUAL_DIR,'operator-'+viewport.width+'.png'),fullPage:true});}
    });
  },30000);
  it('exposes only the required connection action without changing its existing request',async()=>{
    await exercise({width:1280,height:800},async page=>{
      let starts=0;fixture.connected=false;await page.route('**/oauth/start',async route=>{starts++;await route.fulfill({status:403,body:'OAUTH_UNAVAILABLE'})});
      await page.evaluate(()=>document.getElementById('check-oauth')!.click());await expect.poll(async()=>await page.locator('#operator-connect').isVisible()).toBe(true);
      expect(await page.locator('#advanced').getAttribute('open')).toBeNull();await page.locator('#operator-connect').click();await expect.poll(()=>starts).toBe(1);expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it('recovers a recorded operation after restart and serializes result checks without dispatching',async()=>{
    await exercise({width:900,height:620},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now(),digest='d'.repeat(64),snapshot={apiSha:'b'.repeat(40),apiDeploymentId:'11111111-1111-4111-8111-111111111111',webSha:'c'.repeat(40),webDeploymentId:'22222222-2222-4222-8222-222222222222'};
      const store=new DevtestApprovalStore(fixture.journalPath,{newVersion:5});const operation=store.recordWebOnlyOperation(t.id,'a'.repeat(40),now+30000,digest,snapshot,now-3000);store.claimWebOnlyIntent(t.id,operation.intentId,operation.approvalId,'a'.repeat(40),digest,now+30000,now-2000);store.recordWebOnlyReceipt(t.id,operation.intentId,operation.approvalId,'a'.repeat(40),digest,'33333333-3333-4333-8333-333333333333');store.close();const journalBefore=readFileSync(fixture.journalPath);
      let checks=0,audits=0,release=()=>{};const wait=new Promise<void>(done=>{release=done});fixture.release=release;
      await page.route('**/web-only-result?*',async route=>{checks++;await wait;await route.fulfill({json:{targetId:t.id,authorizedToDeploy:false,providerDisposition:'ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED',web:'OBSERVED_MATCH_NOT_POST_VERIFIED',api:'MATCHES_DECLARED_BASELINE_UNVERIFIED',baselineProvenance:'PROVIDER_CORROBORATED',health:'UNKNOWN',deploymentLinkedSmoke:'PUBLIC_SHELL_ASSET_MATCH_LOCAL_RECEIPT_UNVERIFIED',authenticatedSmoke:'UNKNOWN',appSessionDiagnostic:'SESSION_DIALOG_TIMEOUT'}})});
      await page.route('**/web-only-reconcile?*',async route=>{audits++;await route.abort()});
      await page.reload();fixture.connected=true;await expect.poll(()=>page.locator('#operator-progress-context').innerText()).toContain('operație recuperată din jurnal');await page.locator('#primary-target').selectOption(t.id);
      await expect.poll(()=>page.locator('#operation-diagnostics').textContent()).toContain(operation.intentId);
      expect(checks).toBe(0);expect(await page.locator('#primary-oneclick').isDisabled()).toBe(true);expect(await page.locator('#advanced details[open]').count()).toBe(0);expect(await page.locator('#operator-progress [data-state="done"]').count()).toBe(0);expect(await page.locator('#operator-progress [data-step="install"]').getAttribute('data-state')).toBe('recorded');
      await page.locator('#oneclick-recovery button').evaluate(button=>{button.dispatchEvent(new MouseEvent('click',{bubbles:true}));button.dispatchEvent(new MouseEvent('click',{bubbles:true}))});
      await expect.poll(()=>checks).toBe(1);expect(await page.locator('#oneclick-recovery button:not(:disabled)').count()).toBe(0);expect(await page.locator('#primary-target').isDisabled()).toBe(true);expect(await page.locator('#operator-progress [data-step="result"]').getAttribute('data-state')).toBe('active');release();
      await expect.poll(()=>page.locator('#oneclick-result').innerText()).toContain('două minute');expect(await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).isVisible()).toBe(true);expect(await page.locator('#operator-progress [data-step="result"]').getAttribute('data-state')).toBe('attention');expect(await page.locator('#operator-progress').getAttribute('aria-busy')).toBe('false');expect(await page.locator('#primary-oneclick').isDisabled()).toBe(true);
      expect(checks).toBe(1);expect(audits).toBe(0);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.requests.some(path=>path.startsWith('/web-only-oneclick')||path==='/web-only-install')).toBe(false);expect(readFileSync(fixture.journalPath).equals(journalBefore)).toBe(true);expect(readDevtestPendingOperations(fixture.journalPath).operations[0]?.state).toBe('DISPATCH_RECORDED');
      if(process.env.UM_TEST_VISUAL_DIR)await page.screenshot({path:join(process.env.UM_TEST_VISUAL_DIR,'progress-reconciliation.png'),fullPage:true});
    });
  },30000);
  it('stops progress on a read error without showing unknown states or claiming installation',async()=>{
    await exercise({width:390,height:700},async page=>{
      let reads=0;await page.route('**/web-only-oneclick?*',async route=>{reads++;await route.fulfill({status:403,body:'RAILWAY_SESSION_REQUIRED'})});await selectClient(page);await page.locator('#primary-oneclick').click();
      await expect.poll(()=>page.locator('#oneclick-result').innerText()).toContain('Conectează Railway');expect(await page.locator('#operator-progress [data-step="check"]').getAttribute('data-state')).toBe('attention');for(const name of ['confirmation','install','result'])expect(await page.locator('#operator-progress [data-step="'+name+'"]').getAttribute('data-state')).toBe('waiting');expect(await page.locator('#primary-dashboard').innerText()).not.toContain('UNKNOWN');expect(await page.locator('#operator-progress').getAttribute('aria-busy')).toBe('false');expect(reads).toBe(1);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.journalCalls).toBe(0);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);if(process.env.UM_TEST_VISUAL_DIR)await page.screenshot({path:join(process.env.UM_TEST_VISUAL_DIR,'progress-error-mobile.png'),fullPage:true});
    });
  },30000);
  it.each([
    ['probe',{phase:'REFRESH_PROBE',httpStatus:503,code:'HTTP_ERROR'},'Aplicația a răspuns cu o eroare HTTP.'],
    ['login',{phase:'LOGIN',httpStatus:401,code:'HTTP_AUTH_REJECTED'},'Aplicația a refuzat cererea de autentificare.'],
    ['refresh',{phase:'REFRESH',httpStatus:null,code:'NETWORK_ERROR'},'Detaliul rețelei nu este disponibil.'],
    ['response',{phase:'RESPONSE_VALIDATION',httpStatus:200,code:'LOGIN_TOKEN_INVALID'},'nu respectă contractul cerut'],
    ['unsafe',{phase:'LOGIN',httpStatus:401,code:'HTTP_AUTH_REJECTED',raw:'SYNTHETIC_PRIVATE_BODY'},'Diagnosticul detaliat al autentificării Client nu este disponibil.'],
    ['unknown',{phase:'LOGIN',httpStatus:401,code:'SYNTHETIC_PRIVATE_CODE'},'Diagnosticul detaliat al autentificării Client nu este disponibil.'],
    ['invalid-code',{phase:'LOGIN',httpStatus:401,code:{toString:'SYNTHETIC_PRIVATE_CODE'}},'Diagnosticul detaliat al autentificării Client nu este disponibil.'],
  ])('shows the sanitized Client auth %s cause in the main and technical result without another operation',async(_mode,detail,message)=>{
    await exercise({width:1280,height:800},async page=>{
      const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now=Date.now();let checks=0,audits=0;
      await page.route('**/devtest-pending',async route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'AVAILABLE',authorizedToDeploy:false,operations:[{id,targetId:'client-production',state:'DISPATCH_RECORDED',sha:candidate,createdAt:new Date(now-2000).toISOString(),dispatchAt:new Date(now-1000).toISOString(),baseline:{apiSha:baseline,apiDeploymentId:'11111111-1111-4111-8111-111111111111',webSha:baseline,webDeploymentId:'22222222-2222-4222-8222-222222222222'}}]})}));
      await page.route('**/web-only-result?*',async route=>{checks++;await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({targetId:'client-production',authorizedToDeploy:false,state:'RECONCILIATION_REQUIRED',providerDisposition:'ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED',baselineProvenance:'PROVIDER_CORROBORATED',web:'OBSERVED_MATCH_NOT_POST_VERIFIED',api:'MATCHES_DECLARED_BASELINE_UNVERIFIED',deploymentLinkedSmoke:'PUBLIC_SHELL_ASSET_MATCH_LOCAL_RECEIPT_UNVERIFIED',health:'UNKNOWN',authenticatedSmoke:'UNKNOWN',appSessionDiagnostic:'SESSION_AUTH_UNAVAILABLE',appAuthDiagnostic:detail})})});
      await page.route('**/web-only-reconcile?*',async route=>{audits++;await route.abort()});
      await selectClient(page);await expect.poll(async()=>await page.locator('#operation-diagnostics').evaluate(el=>el.textContent??'')).toContain(id);
      await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul',exact:true}).click({timeout:5000});
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain(message);
      const main=await page.locator('#oneclick-result').innerText(),technical=await page.locator('#result-diagnostics').textContent();
      expect(main).toContain(message);expect(technical).toContain(message);expect(main).not.toContain('SYNTHETIC_PRIVATE');expect(technical).not.toContain('SYNTHETIC_PRIVATE');
      if(!['unsafe','unknown','invalid-code'].includes(_mode as string)){for(const value of [detail.phase,detail.code,'HTTP '+(detail.httpStatus??'indisponibil')]){expect(main).not.toContain(value);expect(technical).toContain(value);}}
      expect(await page.locator('#advanced').getAttribute('open')).toBeNull();expect(await page.locator('#primary-oneclick').isDisabled()).toBe(true);expect(await page.locator('#operator-explain').isVisible()).toBe(true);
      expect(checks).toBe(1);expect(audits).toBe(0);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.requests.some(path=>path==='/web-only-oneclick'||path==='/web-only-install')).toBe(false);
    });
  },30000);
  it.each(['success','timeout','failed','api-changed','inconclusive'])('bounds existing Client result waiting for DEPLOYING: %s, without installation',async mode=>{
    await exercise({width:1280,height:800},async page=>{
      const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now=Date.now();let checks=0,audits=0,complete=false;
      await page.route('**/devtest-pending',async route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'AVAILABLE',authorizedToDeploy:false,operations:complete?[]:[{id,targetId:'client-production',state:'DISPATCH_RECORDED',sha:candidate,createdAt:new Date(now-2000).toISOString(),dispatchAt:new Date(now-1000).toISOString(),baseline:{apiSha:baseline,apiDeploymentId:'11111111-1111-4111-8111-111111111111',webSha:baseline,webDeploymentId:'22222222-2222-4222-8222-222222222222'}}]})}));
      await page.route('**/web-only-result?*',async route=>{
        checks++;const done=mode==='success'&&checks>1,progress=mode==='timeout'||mode==='success'&&!done;
        await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({targetId:'client-production',authorizedToDeploy:false,state:'RECONCILIATION_REQUIRED',providerDisposition:done?'ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED':progress?'IN_PROGRESS_LOCAL_RECEIPT_UNVERIFIED':mode==='failed'?'PROVIDER_FAILED_LOCAL_RECEIPT_UNVERIFIED':'UNKNOWN',baselineProvenance:'PROVIDER_CORROBORATED',web:done?'OBSERVED_MATCH_NOT_POST_VERIFIED':'UNKNOWN',api:mode==='api-changed'?'UNKNOWN':'MATCHES_DECLARED_BASELINE_UNVERIFIED',health:done?'SCOPED_CHECKS_VERIFIED':'UNKNOWN',authenticatedSmoke:done?'VERIFIED':'UNKNOWN',appSessionDiagnostic:'SESSION_NOT_ATTEMPTED'})});
      });
      await page.route('**/web-only-reconcile?*',async route=>{audits++;complete=true;await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state:'VERIFIED_SUCCESS',authorizedToDeploy:false})})});
      // Accelerate only the existing 5-second result delay. Preserve its count
      // and all application/network behavior, without waiting five real minutes.
      await page.evaluate(()=>{const original=window.setTimeout.bind(window);(window as any).resultDelays=[];window.setTimeout=((handler:any,ms?:number,...args:any[])=>{if(ms===5000)(window as any).resultDelays.push(ms);return original(handler,ms===5000?0:ms,...args)}) as typeof window.setTimeout;});
      await selectClient(page);await expect.poll(async()=>await page.locator('#operation-diagnostics').evaluate(el=>el.textContent??'')).toContain(id);
      await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul',exact:true}).click();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??''),{timeout:15000}).toContain(mode==='success'?'Web verificat':mode==='timeout'?'a depășit timpul disponibil':'RECONCILIATION_REQUIRED');
      expect(checks).toBe(mode==='timeout'?60:mode==='success'?2:1);expect(audits).toBe(mode==='success'?1:0);
      expect(await page.locator('#operator-progress [data-step="result"]').getAttribute('data-state')).toBe(mode==='success'?'done':'attention');
      if(mode==='success'){expect(await page.locator('#oneclick-result').innerText()).toBe('Actualizare instalată și verificată');expect(await page.locator('#operator-progress-context').innerText()).toContain('operația existentă a fost verificată');}
      expect(await page.evaluate(()=>(window as any).resultDelays.length)).toBe(mode==='timeout'?60:mode==='success'?1:0);
      expect(fixture.liveCalls).toHaveLength(0);expect(fixture.credentialReads).toBe(0);expect(fixture.requests.some(path=>path==='/web-only-oneclick'||path==='/web-only-install')).toBe(false);
      expect(await page.locator('#primary-oneclick').isDisabled()).toBe(true);
    });
  },30000);
  it("explains the missing behavior test producer in one-click flow without confirmation or journal",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.staticMarker=false;fixture.staticIconMode='unsupported';fixture.behaviorMode=true;fixture.apiSourceParity='MATCH';fixture.settingsMode='static-good';fixture.historyMode='static-baseline';
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      let dialogs=0;page.on('dialog',async dialog=>{dialogs++;await dialog.dismiss()});await page.getByRole('button',{name:'Verifică și instalează'}).click();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??''),{timeout:10000}).toContain('Lipsește un raport GitHub Actions valid');
      expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Nu este impus automat un restore PostgreSQL nou');expect(dialogs).toBe(0);expect(fixture.credentialReads).toBe(0);expect(fixture.liveFake.calls()).toHaveLength(0);
      expect(fixture.requests.some(path=>path.includes('/migration/'))).toBe(false);
    },false,true,'development-test');
  },30000);
  it("verifies, confirms once, dispatches and checks the simulated DevTest result automatically",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.autoDeploy=true;
      await page.evaluate(()=>document.getElementById('check-oauth')!.click());await expect.poll(()=>page.locator('#operator-connection').innerText()).toBe('Railway conectat');
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#workflow-details').evaluate(element=>{(element as HTMLDetailsElement).open=false});
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      const button=page.getByRole('button',{name:'Verifică și instalează'});await expect.poll(async()=>await button.isEnabled()).toBe(true);
      let releaseReview=()=>{},releaseDispatch=()=>{},releaseResult=()=>{},releaseAudit=()=>{},dispatches=0,resultReads=0,audits=0;
      const reviewWait=new Promise<void>(done=>{releaseReview=done}),dispatchWait=new Promise<void>(done=>{releaseDispatch=done}),resultWait=new Promise<void>(done=>{releaseResult=done}),auditWait=new Promise<void>(done=>{releaseAudit=done});fixture.release=()=>{releaseReview();releaseDispatch();releaseResult();releaseAudit()};
      await page.route('**/web-only-oneclick?*',async route=>{await reviewWait;await route.continue()});
      await page.route('**/web-only-oneclick',async route=>{dispatches++;await dispatchWait;await route.continue()});
      await page.route('**/web-only-result?*',async route=>{resultReads++;await resultWait;await route.continue()});
      await page.route('**/web-only-reconcile?*',async route=>{audits++;await auditWait;await route.continue()});
      await page.evaluate(()=>{(window as any).operatorProgressTrace=[];new MutationObserver(()=>{(window as any).operatorProgressTrace.push(Array.from(document.querySelectorAll('#operator-progress [data-step]'),item=>item.getAttribute('data-state')))}).observe(document.getElementById('operator-progress')!,{attributes:true,subtree:true})});
      let dialogs=0,summary='';page.on('dialog',async dialog=>{dialogs++;summary=dialog.message();expect(fixture.projectPromptReads).toBe(1);await dialog.accept()});await button.click();
      const step=(name:string)=>page.locator('#operator-progress [data-step="'+name+'"]');
      expect(await step('check').getAttribute('data-state')).toBe('active');for(const name of ['confirmation','install','result'])expect(await step(name).getAttribute('data-state')).toBe('waiting');expect(dispatches).toBe(0);releaseReview();
      await expect.poll(()=>dispatches).toBe(1);expect(await step('confirmation').getAttribute('data-state')).toBe('done');expect(await step('install').getAttribute('data-state')).toBe('active');expect(resultReads).toBe(0);releaseDispatch();
      await expect.poll(()=>resultReads).toBe(1);
      await expect.poll(()=>step('install').getAttribute('data-state')).toBe('done'); // Exact Railway receipt already active.
      expect(await step('result').getAttribute('data-state')).toBe('active');
      expect(await page.locator('#operator-progress .progress-activity').isVisible()).toBe(true);
      expect(await page.locator('#operator-progress-checked').innerText()).toContain('Ultima verificare la');
      expect(await page.locator('#primary-dashboard').innerText()).not.toContain('Actualizare instalată și verificată');if(process.env.UM_TEST_VISUAL_DIR)await page.screenshot({path:join(process.env.UM_TEST_VISUAL_DIR,'progress-checking-result.png'),fullPage:true});releaseResult();
      await expect.poll(()=>audits).toBe(1);expect(await step('install').getAttribute('data-state')).toBe('done');expect(await step('result').getAttribute('data-state')).toBe('active');expect(readDevtestPendingOperations(fixture.journalPath).operations[0]?.state).toBe('DISPATCH_RECORDED');releaseAudit();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??''),{timeout:10000}).toContain('Web verificat');
      expect(dialogs).toBe(1);for(const value of [t.projectId,t.environmentId,t.webServiceId,t.apiServiceId,devSource,'Recuperare','NOT_TESTED'])expect(summary).toContain(value);
      expect(fixture.liveCalls).toHaveLength(1);expect(fixture.liveCalls[0]).toMatchObject({targetId:'development-test',projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,sha:devSource});expect(fixture.liveCalls[0].serviceId).not.toBe(t.apiServiceId);
      expect(fixture.appSessionReads).toBe(1);expect(fixture.appSmokeReads).toBe(1);expect(readDevtestPendingOperations(fixture.journalPath).operations).toHaveLength(0);expect(await button.isDisabled()).toBe(true);
      expect(fixture.requests.some(path=>path==='/oauth/start'||path==='/oauth/devtest-config/start')).toBe(false);
      expect(await page.locator('#oneclick-result').innerText()).toBe('Actualizare instalată și verificată');expect(await page.locator('#advanced').getAttribute('open')).toBeNull();
      expect(await page.locator('#operator-progress-state').innerText()).toBe('SUCCESS');
      expect(await page.locator('#operator-progress .progress-activity').isVisible()).toBe(false);
      expect(await page.locator('#operator-progress [data-step="stop"]').count()).toBe(0);
      expect(await page.evaluate(()=>(window as any).operatorProgressTrace)).toContainEqual(['done','active','waiting','waiting']);for(const name of ['check','confirmation','install','result'])expect(await step(name).getAttribute('data-state')).toBe('done');expect(await page.locator('#operator-progress').innerText()).not.toContain('%');expect(dispatches).toBe(1);expect(resultReads).toBe(1);expect(audits).toBe(1);
      const journal=new DatabaseSync(fixture.journalPath,{readOnly:true});try{expect(journal.prepare('SELECT count(*) AS count FROM web_dispatches').get()?.count).toBe(1);expect(journal.prepare('SELECT count(*) AS count FROM web_reconciliation_events').get()?.count).toBe(1)}finally{journal.close()}
      if(process.env.UM_TEST_VISUAL_DIR)await page.screenshot({path:join(process.env.UM_TEST_VISUAL_DIR,'progress-success.png'),fullPage:true});
      expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).not.toContain('synthetic-app-token');
    },true,false,'development-test',true);
  },30000);
  it("cancels the one-click confirmation without opening a journal or dispatching",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Operație anulată');
      expect(fixture.liveFake.calls()).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
      expect(await page.locator('#oneclick-result').innerText()).toContain('Operație anulată');expect(await page.locator('#advanced').getAttribute('open')).toBeNull();expect(fixture.journalCalls).toBe(0);
      expect(await page.locator('#operator-progress [data-step="confirmation"]').innerText()).toContain('Anulată de operator');expect(await page.locator('#operator-progress [data-step="install"]').getAttribute('data-state')).toBe('waiting');expect(await page.locator('#operator-progress [data-step="result"]').getAttribute('data-state')).toBe('waiting');expect(await page.locator('#operator-progress').getAttribute('aria-busy')).toBe('false');
      const attack=await page.request.post(new URL('/web-only-oneclick',page.url()).href,{headers:{Origin:'https://unauthorized.invalid','X-Update-Manager-Request':'1'},data:''});expect(attack.status()).toBe(403);
    },false,true,'development-test');
  },30000);
  it("shows the static icon exception in the one-click confirmation without claiming a data backup",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.nativeRecovery=true;fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.staticMarker=false;fixture.staticIconMode='verified';fixture.apiSourceParity='MATCH';fixture.settingsMode='static-good';fixture.historyMode='static-baseline';
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      let summary='';page.once('dialog',async dialog=>{summary=dialog.message();await dialog.dismiss()});await page.getByRole('button',{name:'Verifică și instalează'}).click();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??''),{timeout:10000}).toContain('Operație anulată');
      expect(summary).toContain('Candidat eligibil: doar pictograme PNG statice verificate');expect(summary).toContain('backupul și datele Storage nu sunt certificate');expect(summary).not.toContain('obiectele de test excluse');
      expect(fixture.liveFake.calls()).toHaveLength(0);
    },false,true,'development-test');
  },30000);
  it("blocks a changed candidate after one-click confirmation before journal or transport",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      page.once('dialog',async dialog=>{fixture.githubMode='mismatch';await dialog.accept()});await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('BLOCKED');expect(fixture.liveFake.calls()).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
    },false,true,'development-test');
  },30000);
  it("reuses an already prepared DevTest operation from the same session without creating a duplicate",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.autoDeploy=true;
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);page.once('dialog',dialog=>dialog.accept());await prepare.click();await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      const old=readDevtestPendingOperations(fixture.journalPath).operations[0]!;await page.locator('#workflow-details').evaluate(element=>{(element as HTMLDetailsElement).open=false});
      page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Web verificat');
      const db=new DatabaseSync(fixture.journalPath,{readOnly:true});try{expect(db.prepare('SELECT id,state FROM attempts').all()).toEqual([{id:old.id,state:'VERIFIED_SUCCESS'}]);expect(db.prepare('SELECT count(*) AS count FROM approvals').get()?.count).toBe(1)}finally{db.close()}expect(fixture.liveCalls).toHaveLength(1);
    },true,false,'development-test',true);
  },30000);
  it("refreshes an expired preparation after a slow terminal prompt without duplicating the operation",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.autoDeploy=true;
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);page.once('dialog',dialog=>dialog.accept());await prepare.click();await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      const old=readDevtestPendingOperations(fixture.journalPath).operations[0]!;let release!:()=>void;fixture.projectPromptWait=new Promise<void>(done=>{release=done});page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(()=>fixture.projectPromptReads).toBe(2);
      vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(Date.parse(old.approvalExpiresAt)+1000));try{release();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??''),{timeout:10000}).toContain('Web verificat')}finally{vi.useRealTimers()}
      const db=new DatabaseSync(fixture.journalPath,{readOnly:true});try{expect(db.prepare('SELECT id,state FROM attempts').all()).toEqual([{id:old.id,state:'VERIFIED_SUCCESS'}]);expect(db.prepare('SELECT count(*) AS count FROM approvals').get()?.count).toBe(2)}finally{db.close()}expect(fixture.liveCalls).toHaveLength(1);
    },true,false,'development-test',true);
  },30000);
  it("reuses the exact published DevTest candidate and baselines with synthetic provider responses",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.exactDevtest=true;fixture.railwayMode='different';fixture.autoDeploy=true;
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:readinessSha,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="devtest-web-readiness-b11f5ff"]').count()).toBe(1);await page.locator('#primary-update').selectOption('devtest-web-readiness-b11f5ff');
      await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);page.once('dialog',dialog=>dialog.accept());await prepare.click();await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      const old=readDevtestPendingOperations(fixture.journalPath).operations[0]!;expect(old).toMatchObject({sha:readinessSha,baseline:{webSha:readinessWeb,apiSha:readinessApi}});let summary='';page.once('dialog',async dialog=>{summary=dialog.message();await dialog.accept()});await page.getByRole('button',{name:'Verifică și instalează'}).click();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Web verificat');for(const value of [readinessSha,readinessWeb,readinessApi,t.projectId,t.environmentId,t.webServiceId,t.apiServiceId])expect(summary).toContain(value);expect(fixture.liveCalls).toHaveLength(1);expect(fixture.liveCalls[0].serviceId).toBe(t.webServiceId);
      const db=new DatabaseSync(fixture.journalPath,{readOnly:true});try{expect(db.prepare('SELECT id,state FROM attempts').all()).toEqual([{id:old.id,state:'VERIFIED_SUCCESS'}])}finally{db.close()}
    },true,false,'development-test',true);
  },30000);
  it("stops an uncertain one-click dispatch and offers only reconciliation",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.dispatchMode='timeout';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Verifică și instalează'}).click();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('RECONCILIATION_REQUIRED');expect(await page.getByRole('button',{name:'Verifică și instalează'}).isDisabled()).toBe(true);expect(await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).count()).toBe(1);
      expect(fixture.liveCalls).toHaveLength(1);expect(readDevtestPendingOperations(fixture.journalPath).operations[0]).toMatchObject({state:'RECONCILIATION_REQUIRED'});
      fixture.connected=false;await page.locator('#primary-target').selectOption('client-production');await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      await expect.poll(async()=>await page.locator('#operation-diagnostics').evaluate(el=>el.textContent??'')).toContain('RECONCILIATION_REQUIRED');expect(await page.getByRole('button',{name:'Verifică și instalează'}).isDisabled()).toBe(true);await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Conectează Railway');expect(fixture.liveCalls).toHaveLength(1);
    },true,false,'development-test',true);
  },30000);
  it("does not fence a dispatch when the local project credential is unavailable",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.autoDeploy=true;fixture.projectCredentialMode='fail';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');let dialogs=0;page.on('dialog',async dialog=>{dialogs++;await dialog.accept()});await page.getByRole('button',{name:'Verifică și instalează'}).click();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('nu a fost furnizată');expect(dialogs).toBe(0);expect(fixture.projectPromptReads).toBe(1);expect(readDevtestPendingOperations(fixture.journalPath).operations).toHaveLength(0);expect(fixture.liveCalls).toHaveLength(0);
      fixture.projectCredentialMode='valid';await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Web verificat');expect(dialogs).toBe(1);expect(fixture.liveCalls).toHaveLength(1);const db=new DatabaseSync(fixture.journalPath,{readOnly:true});try{expect(db.prepare('SELECT id FROM attempts').all()).toHaveLength(1)}finally{db.close()}
    },true,false,'development-test',true);
  },30000);
  it("requests the credential before the final confirmation and discards it on cancellation",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      let body='',dialogs=0;page.on('response',async response=>{if(response.url().endsWith('/web-only-oneclick/credential'))body=await response.text()});page.once('dialog',async dialog=>{dialogs++;expect(fixture.projectPromptReads).toBe(1);expect(dialog.message()).toContain(t.webServiceId);expect(dialog.message()).toContain(devSource);await dialog.dismiss()});
      await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Operație anulată');await expect.poll(()=>body).not.toBe('');
      expect(dialogs).toBe(1);expect(body).not.toContain('synthetic-project-token');expect(await page.locator('body').innerText()).not.toContain('synthetic-project-token');expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
      const bypass=await page.evaluate(async()=>{const r=await(await fetch('/web-only-oneclick?target=development-test&selection=test-web-candidate')).json();return (await fetch('/web-only-oneclick',{method:'POST',headers:{'X-Update-Manager-Request':'1','X-Update-Manager-Review':r.reviewId}})).status});expect(bypass).toBe(403);expect(fixture.liveCalls).toHaveLength(0);
    },false,false,'development-test',true);
  },30000);
  it("reports an unavailable terminal before confirmation and never opens the journal",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.projectCredentialMode='terminal';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');let dialogs=0;page.on('dialog',async dialog=>{dialogs++;await dialog.dismiss()});
      await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Terminalul interactiv');expect(dialogs).toBe(0);expect(fixture.projectPromptReads).toBe(1);expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    },false,false,'development-test',true);
  },30000);
  it("binds a temporary credential to one local review and clears it on expiry, cancellation and logout",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      const begin=async()=>page.evaluate(async()=>await(await fetch('/web-only-oneclick?target=development-test&selection=test-web-candidate')).json());
      const post=async(path:string,id?:string)=>page.evaluate(async({path,id})=>{const r=await fetch(path,{method:'POST',headers:{'X-Update-Manager-Request':'1',...(id?{'X-Update-Manager-Review':id}:{})}});return {status:r.status,body:await r.text()}},{path,id});
      const first=await begin();expect(first.ready).toBe(true);expect((await post('/web-only-oneclick/credential')).status).toBe(403);const collected=await post('/web-only-oneclick/credential',first.reviewId);expect(collected.status).toBe(200);expect(collected.body).not.toContain('synthetic-project-token');expect((await post('/web-only-oneclick/credential',first.reviewId)).status).toBe(409);expect((await post('/web-only-oneclick/cancel',first.reviewId)).status).toBe(200);expect((await post('/web-only-oneclick',first.reviewId)).status).toBe(403);
      const second=await begin();expect((await post('/web-only-oneclick/credential',second.reviewId)).status).toBe(200);const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+120001);try{expect((await post('/web-only-oneclick',second.reviewId)).status).toBe(403)}finally{clock.mockRestore()}
      const third=await begin();expect((await post('/web-only-oneclick/credential',third.reviewId)).status).toBe(200);expect((await post('/logout')).status).toBe(200);expect((await post('/web-only-oneclick',third.reviewId)).status).toBe(401);expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    },false,false,'development-test',true);
  },30000);
  it("rejects invalid or revoked credentials before journal creation and invalidates review on local changes",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      const begin=async()=>page.evaluate(async()=>await(await fetch('/web-only-oneclick?target=development-test&selection=test-web-candidate')).json());
      const post=async(path:string,id?:string)=>page.evaluate(async({path,id})=>{const r=await fetch(path,{method:'POST',headers:{'X-Update-Manager-Request':'1',...(id?{'X-Update-Manager-Review':id}:{})}});return {status:r.status,body:await r.text()}},{path,id});
      await expect.poll(async()=>await page.locator('#devtest-project-credential-controls').evaluate(element=>(element as HTMLElement).hidden)).toBe(false);
      fixture.projectCredentialMode='invalid';const invalid=await begin();expect(invalid.credentialMode).toBe('WINDOWS_PROTECTED');expect((await post('/web-only-oneclick/credential',invalid.reviewId)).status).toBe(403);
      const advanced=await begin();expect(advanced.ready).toBe(true);expect((await post('/web-only-approval')).status).toBe(403);
      fixture.projectCredentialMode='valid';const revoked=await begin();expect((await post('/web-only-oneclick/credential',revoked.reviewId)).status).toBe(200);fixture.projectCredentialMode='revoked';const blocked=await post('/web-only-oneclick',revoked.reviewId);expect(blocked.status).toBe(403);expect(blocked.body).toBe('CREDENTIAL_REJECTED');
      fixture.projectCredentialMode='valid';for(const action of ['replace','remove']){const review=await begin();expect((await post('/web-only-oneclick/credential',review.reviewId)).status).toBe(200);const changed=await post('/devtest-project-credential/'+action);expect(changed.status).toBe(200);expect((await post('/web-only-oneclick',review.reviewId)).status).toBe(403);}
      const crossOrigin=await page.request.post(new URL('/devtest-project-credential/remove',page.url()).href,{headers:{Origin:'https://unauthorized.invalid','X-Update-Manager-Request':'1'},data:''});expect(crossOrigin.status()).toBe(403);
      await openAdvanced(page);await technicalClick(page,'devtest-project-credential-replace');await expect.poll(async()=>await page.locator('#devtest-project-credential-status').innerText()).toContain('salvat protejat');
      await technicalClick(page,'devtest-project-credential-remove');await expect.poll(async()=>await page.locator('#devtest-project-credential-status').innerText()).toContain('nu a fost revocat în Railway');
      expect(fixture.projectActions).toEqual(['replace','remove','replace','remove']);expect(fixture.projectChecks).toBeGreaterThan(0);expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    },false,false,'development-test',true,true);
  },30000);
  it("refuses an expired confirmation while the last credential check is pending",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      const review=await page.evaluate(async()=>await(await fetch('/web-only-oneclick?target=development-test&selection=test-web-candidate')).json());
      const post=async(path:string)=>page.evaluate(async({path,id})=>{const r=await fetch(path,{method:'POST',headers:{'X-Update-Manager-Request':'1','X-Update-Manager-Review':id}});return r.status},{path,id:review.reviewId});
      expect((await post('/web-only-oneclick/credential'))).toBe(200);let release!:()=>void;fixture.projectCheckWait=new Promise<void>(done=>{release=done});const pending=post('/web-only-oneclick');
      await expect.poll(()=>fixture.projectChecks).toBe(1);const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+120001);
      try{release();expect(await pending).toBe(409);}finally{clock.mockRestore();}
      expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    },false,false,'development-test',true,true);
  },30000);
  it("revalidates evidence after the terminal prompt before showing confirmation",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      let release!:()=>void;fixture.projectPromptWait=new Promise<void>(done=>{release=done});await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');let dialogs=0;page.on('dialog',async dialog=>{dialogs++;await dialog.dismiss()});
      await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(()=>fixture.projectPromptReads).toBe(1);expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('terminalul lansatorului');fixture.githubMode='mismatch';release();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('BLOCKED');expect(dialogs).toBe(0);expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    },false,false,'development-test',true);
  },30000);
  it("polls a running synthetic deployment without retrying the mutation",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.delayedDeploy=true;
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Verifică și instalează'}).click();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??''),{timeout:12000}).toContain('Web verificat');expect(fixture.liveCalls).toHaveLength(1);expect(fixture.requests.filter(path=>path.startsWith('/web-only-result?')).length).toBeGreaterThan(1);
    },true,false,'development-test',true);
  },30000);
  it("keeps success unverified if the authenticated smoke is unavailable and reconciles without redispatch",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.autoDeploy=true;fixture.appSessionMode='fail';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Verifică și instalează'}).click();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Autentificarea DevTest nu a putut fi confirmată');expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).not.toContain('synthetic-private-error');expect(fixture.liveCalls).toHaveLength(1);expect(readDevtestPendingOperations(fixture.journalPath).operations[0]).toMatchObject({state:'DISPATCH_RECORDED'});
      fixture.appSessionMode='valid';await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Web verificat');expect(fixture.liveCalls).toHaveLength(1);
    },true,false,'development-test',true);
  },30000);
  it('explains the missing result evidence, session failures and simultaneous checks without exposing provider data',async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now(),hash='d'.repeat(64),baseline={apiSha:'b'.repeat(40),apiDeploymentId:'11111111-1111-1111-1111-111111111111',webSha:'c'.repeat(40),webDeploymentId:'22222222-2222-2222-2222-222222222222'};
      const store=new DevtestApprovalStore(fixture.journalPath,{newVersion:5});const operation=store.recordWebOnlyOperation(t.id,'a'.repeat(40),now+30000,hash,baseline,now-3000);store.claimWebOnlyIntent(t.id,operation.intentId,operation.approvalId,'a'.repeat(40),hash,now+30000,now-2000);store.recordWebOnlyReceipt(t.id,operation.intentId,operation.approvalId,'a'.repeat(40),hash,'33333333-3333-3333-3333-333333333333');store.close();
      const base={targetId:'development-test',authorizedToDeploy:false,providerDisposition:'ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED',web:'OBSERVED_MATCH_NOT_POST_VERIFIED',api:'MATCHES_DECLARED_BASELINE_UNVERIFIED',baselineProvenance:'PROVIDER_CORROBORATED',health:'UNKNOWN',deploymentLinkedSmoke:'PUBLIC_SHELL_ASSET_MATCH_LOCAL_RECEIPT_UNVERIFIED',authenticatedSmoke:'UNKNOWN',appSessionDiagnostic:'SESSION_NOT_ATTEMPTED'};
      let report:Record<string,unknown>={...base,providerDisposition:'UNKNOWN',web:'UNKNOWN',api:'UNKNOWN',baselineProvenance:'LOCAL_UNVERIFIED',deploymentLinkedSmoke:'UNKNOWN'},error='';let auditCalls=0;
      await page.route('**/web-only-result?*',async route=>error?route.fulfill({status:error==='SESSION_DIALOG_START_FAILED'?503:409,contentType:'text/plain',body:error}):route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(report)}));
      await page.route('**/web-only-reconcile?*',async route=>{auditCalls++;await route.fulfill({status:500,body:'SYNTHETIC_PRIVATE_FAILURE'})});
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#operation-diagnostics').evaluate(el=>el.textContent??'')).toContain(operation.intentId);
      await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).click();
      await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Autentificarea aplicației nu a fost încercată');
      const first=await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'');for(const part of ['istoricul Railway','API-ul nu a putut fi confirmat','Referința Web anterioară','Verificarea publică Web'])expect(first).toContain(part);
      await openAdvanced(page);expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Autentificarea aplicației nu a fost încercată');
      await page.locator('#primary-diagnostics').evaluate(element=>{element.textContent='SYNTHETIC_OLD_PREFLIGHT'});expect(await page.locator('#primary-diagnostics').isHidden()).toBe(true);expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Autentificarea aplicației nu a fost încercată');
      for(const [code,message] of [['SESSION_VAULT_UNAVAILABLE','Seiful Windows al sesiunii DevTest nu este disponibil'],['SESSION_DIALOG_UNAVAILABLE','Fereastra de conectare DevTest nu a putut fi folosită'],['SESSION_DIALOG_START_FAILED','Fereastra de conectare DevTest nu a putut porni'],['SESSION_DIALOG_PROCESS_FAILED','Procesul ferestrei de conectare DevTest s-a încheiat cu eroare'],['SESSION_DIALOG_CANCELLED','Fereastra de conectare DevTest a fost închisă fără confirmare'],['SESSION_DIALOG_TIMEOUT','Fereastra de conectare DevTest nu a primit un răspuns în două minute'],['SESSION_DIALOG_INVALID_RESPONSE','Răspunsul ferestrei de conectare DevTest nu a putut fi validat'],['SESSION_AUTH_UNAVAILABLE','Autentificarea DevTest nu a putut fi confirmată'],['SYNTHETIC_PRIVATE_FAILURE','Verificarea autentificată nu a putut fi confirmată']] as const){
        report={...base,appSessionDiagnostic:code};await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain(message);expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain(message);expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).not.toContain('SYNTHETIC_PRIVATE_FAILURE');expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).not.toContain('SYNTHETIC_PRIVATE_FAILURE');
      }
      for(const code of ['RESULT_CHECK_IN_PROGRESS','APPLICATION_SMOKE_IN_PROGRESS']){error=code;await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('deja în curs');}
      error='SESSION_DIALOG_START_FAILED';await page.locator('#oneclick-recovery').getByRole('button',{name:'Verifică rezultatul'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Fereastra de conectare DevTest nu a putut porni');expect(await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Fereastra de conectare DevTest nu a putut porni');
      expect(auditCalls).toBe(0);expect(readDevtestPendingOperations(fixture.journalPath).operations[0]).toMatchObject({id:operation.intentId,state:'DISPATCH_RECORDED'});
    });
  },30000);
  it("keeps Client Production installation unavailable under the DevTest live opt-in",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='client-production')!,now=Date.now();fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:candidate,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'CLIENT_WEB_ONLY_STRICT',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await selectClient(page);await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('Instalarea reală este dezactivată');expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
      const wrong=await page.evaluate(async()=>(await fetch('/web-only-oneclick?target=commercial&selection=source')).status);expect(wrong).toBe(403);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.journalCalls).toBe(0);
    },false,false,'client-production',true);
  },30000);
  it("waits automatically for an earlier session approval to expire and reuses its prepared operation",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.autoDeploy=true;
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      const choose=async()=>{await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate')};
      await choose();await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);page.once('dialog',dialog=>dialog.accept());await prepare.click();await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      // Include the journal-backed choices read and browser reload before observing the waiting state.
      const old=readDevtestPendingOperations(fixture.journalPath).operations[0]!;const db=new DatabaseSync(fixture.journalPath);try{const start=new Date(Date.now()-10000).toISOString(),end=new Date(Date.now()+5000).toISOString();db.prepare('UPDATE approvals SET created_at=?, expires_at=? WHERE id=(SELECT approval_id FROM attempts WHERE id=?)').run(start,end,old.id);db.prepare('UPDATE attempts SET created_at=? WHERE id=?').run(start,old.id)}finally{db.close()}
      const invalidated=await page.evaluate(async()=>(await fetch('/devtest-web-approval/invalidate',{method:'POST',headers:{'X-Update-Manager-Request':'1'}})).status);expect(invalidated).toBe(200);await page.reload();fixture.connected=true;await choose();
      let dialogs=0;page.on('dialog',async dialog=>{dialogs++;await dialog.accept()});await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('așteaptă expirarea aprobării');await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??''),{timeout:12000}).toContain('Web verificat');
      expect(dialogs).toBe(1);expect(fixture.liveCalls).toHaveLength(1);const audit=new DatabaseSync(fixture.journalPath,{readOnly:true});try{expect(audit.prepare('SELECT id,state FROM attempts').all()).toEqual([{id:old.id,state:'VERIFIED_SUCCESS'}]);expect(audit.prepare('SELECT count(*) AS count FROM approvals').get()?.count).toBe(2)}finally{audit.close()}
    },true,false,'development-test',true);
  },30000);
  it("refreshes short-lived evidence after the operator reviews the final one-click confirmation",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.autoDeploy=true;fixture.ttl=1200;
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      page.once('dialog',async dialog=>{await new Promise(done=>setTimeout(done,1500));await dialog.accept()});await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??''),{timeout:10000}).toContain('Web verificat');expect(fixture.liveCalls).toHaveLength(1);
    },true,false,'development-test',true);
  },30000);
  it("rejects replaced, missing and replayed review capabilities and fences concurrent dispatch",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      const statuses=await page.evaluate(async()=>{
        const url='/web-only-oneclick?target=development-test&selection=test-web-candidate';
        const post=async(id?:string,path='/web-only-oneclick')=>(await fetch(path,{method:'POST',headers:{'X-Update-Manager-Request':'1',...(id?{'X-Update-Manager-Review':id}:{})}})).status;
        const cancelled=await(await fetch(url)).json(),cancel=await post(cancelled.reviewId,'/web-only-oneclick/cancel'),afterCancel=await post(cancelled.reviewId),first=await(await fetch(url)).json(),second=await(await fetch(url)).json();
        const missing=await post(),replaced=await post(first.reviewId),concurrent=await Promise.all([post(second.reviewId),post(second.reviewId)]),replay=await post(second.reviewId);
        return {cancel,afterCancel,missing,replaced,concurrent,replay};
      });
      expect(statuses.cancel).toBe(200);expect(statuses.afterCancel).toBe(403);expect(statuses.missing).toBe(403);expect(statuses.replaced).toBe(403);expect(statuses.concurrent.filter(value=>value===202)).toHaveLength(1);expect(statuses.concurrent.filter(value=>[403,409].includes(value))).toHaveLength(1);expect(statuses.replay).toBe(403);expect(fixture.liveFake.calls()).toHaveLength(1);
      expect(readDevtestPendingOperations(fixture.journalPath).operations[0]).toMatchObject({state:'DISPATCH_RECORDED'});
    },true,true,'development-test');
  },30000);
  it("does not present a final confirmation for stale GitHub evidence or an unapproved ref",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';fixture.githubMode='stale';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      const wrong=await page.evaluate(async()=>(await fetch('/web-only-oneclick?target=development-test&selection=unapproved')).status);expect(wrong).toBe(404);
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);await page.locator('#primary-update').selectOption('test-web-candidate');
      let dialogs=0;page.on('dialog',async dialog=>{dialogs++;await dialog.dismiss()});await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(async()=>await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('BLOCKED');expect(dialogs).toBe(0);expect(fixture.liveFake.calls()).toHaveLength(0);
    },false,true,'development-test');
  },30000);
  it("blocks DevTest authorization without a viewer, reuses a grant and disables both controls on local expiry",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.connected=false;
      await openAdvanced(page);
      const authorize=page.locator("#connect-devtest-config"),check=page.locator("#check-devtest-config");
      expect(await authorize.isDisabled()).toBe(true);expect(await check.isDisabled()).toBe(true);
      fixture.connected=true;fixture.configConnected=true;fixture.settingsMode="override-valid";
      await technicalClick(page,"check-oauth");
      await expect.poll(()=>check.isEnabled()).toBe(true);expect(await authorize.isDisabled()).toBe(true);
      expect(fixture.requests).not.toContain("/oauth/devtest-config/start");
      await page.route("**/oauth/status",route=>route.fulfill({status:401,body:"SESSION_REQUIRED_OR_INVALID"}));
      await technicalClick(page,"check-oauth");
      await expect.poll(()=>page.locator("#devtest-config-status").innerText()).toContain("Sesiunea locală s-a închis");
      expect(await authorize.isDisabled()).toBe(true);expect(await check.isDisabled()).toBe(true);
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("checks the DevTest configuration through a separate consent action without enabling deployment",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.settingsMode='override-valid';fixture.deploymentEvidenceMode='bound';
      await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      const checked=page.waitForResponse(response=>new URL(response.url()).pathname==='/oauth/devtest-config/check');await technicalClick(page,'connect-devtest-config');
      await expect.poll(async()=>await page.locator('#devtest-config-status').innerText(),{timeout:5000}).toContain('Selecția Dockerfile este confirmată');
      const summary=await (await checked).json();expect(Date.parse(summary.reviewExpiresAt)-Date.parse(summary.observedAt)).toBe(300000);expect(Date.parse(summary.expiresAt)-Date.parse(summary.observedAt)).toBe(25000);
      expect(summary.diagnostic).toMatchObject({source:'RAILWAY_OAUTH',targetId:'development-test',deploymentBound:true,metadataPresence:'PRESENT',manifestPresence:'PRESENT',fileEvidence:'BOUND',fileManifestPresence:'HAS_ENTRIES',sufficiency:'UNVERIFIED',effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false});
      expect(JSON.stringify(summary)).not.toContain('synthetic-private');
      const detail=await page.locator('#devtest-config-evidence').innerText();expect(detail).toContain('Railway OAuth');expect(detail).toContain('22222222-2222-2222-2222-222222222222');expect(detail).toContain(devSource);expect(detail).toContain('deployment.meta este prezent');expect(detail).toContain('serviceManifest este prezent');expect(detail).toContain('resolvedFileConfig este asociat');expect(detail).toContain('manifestul fișierului conține intrări');expect(detail).toContain('Configurația efectivă rămâne neverificată');expect(detail).not.toContain('synthetic-private');
      expect(fixture.requests).toContain('/oauth/devtest-config/start');expect(fixture.requests).toContain('/oauth/devtest-config/check');expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
      expect(await page.locator('#devtest-config-status').innerText()).toContain('configurația salvată completă nu a fost verificată');expect(summary.authorizedToDeploy).toBe(false);
    });
  },30000);
  it('distinguishes evidence not supplied by Railway from an unreadable response',async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.settingsMode='valid';fixture.deploymentEvidenceMode='missing';
      await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      await technicalClick(page,'connect-devtest-config');
      await expect.poll(async()=>await page.locator('#devtest-config-evidence').innerText()).toContain('serviceManifest nu a fost inclus de Railway în acest răspuns');
      let detail=await page.locator('#devtest-config-evidence').innerText();expect(detail).toContain('resolvedFileConfig nu a fost inclus de Railway în acest răspuns');expect(detail).toContain('Câmpurile recunoscute sunt incomplete');expect(await page.locator('#devtest-config-status').innerText()).toContain('UNKNOWN');
      fixture.deploymentEvidenceMode='unreadable';await technicalClick(page,'check-devtest-config');
      await expect.poll(async()=>await page.locator('#devtest-config-evidence').innerText()).toContain('Railway a refuzat citirea metadatelor');
      detail=await page.locator('#devtest-config-evidence').innerText();expect(detail).toContain('Configurația efectivă rămâne neverificată');expect(detail).not.toContain('nu a fost inclus');expect(detail).not.toContain('synthetic-private');
      fixture.deploymentEvidenceMode='tainted';const sanitized=await page.evaluate(async()=>await (await fetch('/oauth/devtest-config/check',{credentials:'same-origin',cache:'no-store'})).json());expect(sanitized.diagnostic).toMatchObject({deploymentBound:false,deploymentSha:null,metadataPresence:'UNREADABLE',fileEvidence:'UNREADABLE',manifestFields:{builder:'UNREADABLE'},effectiveDeploymentConfiguration:'UNKNOWN'});expect(JSON.stringify(sanitized)).not.toContain('synthetic-private');
      fixture.settingsMode='forged';const forged=await page.evaluate(async()=>await (await fetch('/oauth/devtest-config/check',{credentials:'same-origin',cache:'no-store'})).json());expect(forged.diagnostic).toBeNull();
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.requests).not.toContain('/devtest-web-install');
    });
  },30000);
  it('shows sanitized timeout, HTTP, size and JSON read failures separately',async()=>{
    await exercise({width:1280,height:800},async page=>{
      let readStatus='TIMEOUT',httpStatus:number|null=null;
      await page.route('**/oauth/devtest-config/check',route=>{const now=Date.now();return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'UNKNOWN',authorizedToDeploy:false,diagnostic:{source:'RAILWAY_OAUTH',targetId:'development-test',observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString(),reviewExpiresAt:new Date(now+60000).toISOString(),readStatus,httpStatus,effectiveDeploymentConfiguration:'UNKNOWN',authorizedToDeploy:false}})})});
      await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      let checkControl='connect-devtest-config';
      for(const [code,http,message] of [['TIMEOUT',null,'a depășit limita de timp'],['HTTP_ERROR',503,'Cod HTTP: 503'],['RESPONSE_TOO_LARGE',null,'a depășit limita de dimensiune'],['INVALID_JSON',null,'nu este JSON valid']] as const){
        readStatus=code;httpStatus=http;await technicalClick(page,checkControl);checkControl='check-devtest-config';
        await expect.poll(async()=>await page.locator('#devtest-config-evidence').innerText()).toContain(message);
        const detail=await page.locator('#devtest-config-evidence').innerText();expect(detail).toContain('Configurația efectivă rămâne neverificată');expect(detail).not.toContain('synthetic-private');
      }
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.requests).not.toContain('/devtest-web-install');
    });
  },30000);
  it("shows satisfied DevTest static-Web recovery with authenticated synthetic evidence and separate approval",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.nativeRecovery=true;fixture.settingsMode='override-valid';fixture.historyMode='valid';
      await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      await technicalClick(page,'connect-devtest-config');
      await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain('Staged: 0');
      await page.locator('#primary-target').selectOption('development-test');
      await expect.poll(async()=>await page.locator('#primary-update option[value="devtest-web-readiness-b11f5ff"]').count()).toBe(1);
      await page.locator('#primary-update').selectOption('devtest-web-readiness-b11f5ff');
      await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      let text=await page.locator('#primary-result').innerText();
      expect(text).toContain('Valoarea Dockerfile: MATCH');expect(text).toContain('configurație PASS');expect(text).toContain('Politică de recuperare DevTest WEB_ONLY: ÎNDEPLINITĂ');expect(text).toContain('restore NOT_TESTED');expect(text).toContain('verificări post-deployment UNKNOWN (PENDING până după instalare)');expect(text).toContain('Dump istoric DevTest: verificare checksum UNKNOWN');
      expect(await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(0);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('Politica de recuperare DevTest Web-only: ÎNDEPLINITĂ');
      text=await page.locator('#primary-result').innerText();expect(text).not.toContain('WEB_CONFIGURATION_UNVERIFIED');expect(text).not.toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');expect(text).toContain('OPERATOR_APPROVAL_REQUIRED');
      for(const stop of ['WEB_ONLY_SOURCE_UNVERIFIED','WEB_ONLY_CHANGE_SCOPE_UNVERIFIED','WEB_ROLLBACK_UNVERIFIED'])expect(text).not.toContain(stop);
      expect(await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      fixture.settingsMode='override-predeploy';await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      text=await page.locator('#primary-result').innerText();expect(text).toContain('Valoarea Dockerfile: MATCH');expect(text).toContain('configurație UNKNOWN');expect(text).toContain('Politică de recuperare DevTest WEB_ONLY: BLOCATĂ');expect(text).toContain('Comanda pre-deploy este prezentă sau neverificată.');
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.requests).not.toContain('/devtest-web-install');
    });
  },30000);
  it("expires the displayed shared recovery status when its evidence expires",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.nativeRecovery=true;fixture.settingsMode='override-valid';fixture.historyMode='valid';
      await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      await technicalClick(page,'connect-devtest-config');await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain('Staged: 0');
      await page.locator('#primary-target').selectOption('development-test');await page.locator('#primary-update').selectOption('devtest-web-readiness-b11f5ff');
      await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.evaluate(()=>{const original=window.fetch.bind(window);window.fetch=async(input,init)=>{const response=await original(input,init),url=typeof input==='string'?input:input instanceof Request?input.url:input.toString();if(!url.startsWith('/web-only-preflight?')||!response.ok)return response;const body=await response.json();body.recoveryEvidenceExpiresAt=new Date(Date.now()+1500).toISOString();return new Response(JSON.stringify(body),{status:response.status,headers:{'Content-Type':'application/json'}});};});
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('Politica de recuperare DevTest Web-only: ÎNDEPLINITĂ');
      await expect.poll(async()=>await page.locator('#primary-result').innerText(),{timeout:5000}).toContain('Politica de recuperare DevTest Web-only: BLOCATĂ sau dovezi expirate');
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("expires the saved configuration indicator without inferring release compatibility",async()=>{
    await exercise({width:1280,height:800},async page=>{
      await page.route('**/oauth/devtest-config/check',route=>route.fulfill({json:{authorizedToDeploy:false,savedConfiguration:syntheticSavedConfiguration(Date.now(),600,1800)}}));
      await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      await technicalClick(page,'connect-devtest-config');
      await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain('Staged: 0');
      await expect.poll(async()=>await page.locator('#devtest-config-status').innerText(),{timeout:5000}).toContain('dovada proaspătă a expirat');
      expect(await page.locator('#devtest-config-evidence').innerText()).toContain('nu autorizează instalarea');
      await expect.poll(async()=>await page.locator('#devtest-config-status').innerText(),{timeout:5000}).toContain('Verificarea configurației salvate a expirat');
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("keeps the historical review for five minutes but expires live freshness after thirty seconds",async()=>{
    await exercise({width:1280,height:800},async page=>{
      await page.clock.install();fixture.settingsMode='override-valid';fixture.deploymentEvidenceMode='bound';await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      await page.route('**/oauth/devtest-config/check',route=>route.fulfill({json:{authorizedToDeploy:false,savedConfiguration:syntheticSavedConfiguration(Date.now())}}));
      await technicalClick(page,'connect-devtest-config');await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain('Staged: 0');
      await page.clock.fastForward(31000);let text=await page.locator('#devtest-config-status').innerText();expect(text).toContain('dovada proaspătă a expirat');expect(await page.locator('#devtest-config-evidence').innerText()).toContain('nu autorizează instalarea');
      await page.clock.fastForward(268000);text=await page.locator('#devtest-config-status').innerText();expect(text).toContain('Ultima verificare');expect(text).toContain('dovada proaspătă a expirat');
      await page.clock.fastForward(2000);expect(await page.locator('#devtest-config-status').innerText()).toContain('Verificarea configurației salvate a expirat');expect(await page.locator('#devtest-config-evidence').innerText()).toBe('');
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("never promotes a displayed review after the target or deployment changes",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.settingsMode='override-valid';await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      await technicalClick(page,'connect-devtest-config');await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain('Selecția Dockerfile este confirmată');
      await page.locator('#primary-target').selectOption('development-test');
      await expect.poll(async()=>await page.locator('#primary-update option[value="devtest-web-readiness-b11f5ff"]').count()).toBe(1);await page.locator('#primary-update').selectOption('devtest-web-readiness-b11f5ff');
      for(const [mode,reason] of [['override-wrong-deployment','Dovada Dockerfile nu corespunde deploymentului Web activ.'],['wrong-target','Setările Railway pentru ținta Web sunt absente, expirate sau neverificate.']] as const){
        fixture.settingsMode=mode;await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
        const text=await page.locator('#primary-result').innerText();expect(text).toContain(reason);expect(text).not.toContain('configurație PASS');expect(text).toContain('Release BLOCKED');
      }
      expect(await page.locator('#devtest-config-status').innerText()).toContain('configurația salvată completă nu a fost verificată');expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("does not issue a review for stale, wrong-target or overlong evidence",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.settingsMode='override-valid';await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      await technicalClick(page,'connect-devtest-config');await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain('Selecția Dockerfile este confirmată');
      for(const mode of ['override-stale','override-wrong-target','override-overlong-review']){
        fixture.settingsMode=mode;const result=await page.evaluate(async()=>{const r=await fetch('/oauth/devtest-config/check',{credentials:'same-origin',cache:'no-store'});return r.json()});
        expect(result).toEqual({status:'UNKNOWN',observedAt:null,expiresAt:null,reviewExpiresAt:null,diagnostic:null,authorizedToDeploy:false});
      }
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("clears the review display on local logout",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.settingsMode='override-valid';fixture.deploymentEvidenceMode='bound';await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      await technicalClick(page,'connect-devtest-config');await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain('Selecția Dockerfile este confirmată');
      await technicalClick(page,'logout');await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain('Sesiunea locală s-a închis');
      expect(await page.locator('#devtest-config-evidence').innerText()).toBe('');
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("shows the DevTest check and sanitized grant failures",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.settingsMode='override-valid';let state='DISCONNECTED',diagnostic:string|null=null;
      await page.route('**/oauth/devtest-config/status',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state,diagnostic,authorizedToDeploy:false})}));
      await page.evaluate(()=>{(window as any).open=()=>({opener:null,location:{replace:()=>{}},close:()=>{}})});
      const authorization=page.waitForRequest(request=>new URL(request.url()).pathname==='/oauth/devtest-config/start');
      await technicalClick(page,'connect-devtest-config');await authorization;
      state='CONNECTED';diagnostic='DEVTEST_GRANTED';
      await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain('Selecția Dockerfile este confirmată');
      for(const [reason,text] of [['DEVTEST_NOT_GRANTED','Development/Test nu apare'],['INSUFFICIENT_PERMISSION','a refuzat citirea'],['API_ERROR','nu a putut confirma grantul']] as const){
        state='FAILED';diagnostic=reason;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
        await expect.poll(async()=>await page.locator('#devtest-config-status').innerText()).toContain(text);
      }
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it('displays corroborated restart evidence and preserves the explicit review result',async()=>{
    await exercise({width:1280,height:800},async page=>{
      const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now=Date.now();let complete=false,provenance='FORGED';
      await page.route('**/devtest-pending',async route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'AVAILABLE',authorizedToDeploy:false,operations:complete?[]:[{id,targetId:'development-test',state:'RECONCILIATION_REQUIRED',sha:'a'.repeat(40),createdAt:new Date(now-2000).toISOString(),approvalExpiresAt:new Date(now+20000).toISOString(),dispatchAt:new Date(now-1000).toISOString(),dispatchProvenance:'LOCAL_UNVERIFIED',providerDeploymentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}]})}));
      await page.route('**/web-only-result?*',async route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state:'RECONCILIATION_REQUIRED',baselineProvenance:provenance,authorizedToDeploy:false,web:'OBSERVED_MATCH_NOT_POST_VERIFIED',api:'MATCHES_DECLARED_BASELINE_UNVERIFIED',health:'SCOPED_CHECKS_VERIFIED',deploymentLinkedSmoke:'PUBLIC_SHELL_ASSET_MATCH_LOCAL_RECEIPT_UNVERIFIED',authenticatedSmoke:'VERIFIED'})}));
      await page.route('**/web-only-reconcile?*',async route=>{complete=true;await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state:'VERIFIED_SUCCESS',provenance:'LOCAL_AUDIT_ONLY',authorizedToDeploy:false})})});
      await openAdvanced(page);await page.locator('#refresh-pending').click();await expect.poll(async()=>await page.locator('#pending-operations').innerText()).toContain(id);await page.locator('#pending-id').fill(id);
      const first=page.waitForResponse(r=>r.url().includes('/web-only-result?id='));await page.locator('#pending-check').click();await first;await expect.poll(async()=>await page.locator('#pending-review').innerText()).toContain('UNKNOWN — sunt necesare sesiune Railway');
      provenance='PROVIDER_CORROBORATED';await page.locator('#pending-check').click();await expect.poll(async()=>await page.locator('#pending-review').innerText()).toContain('coroborată cu istoricul Railway');
      page.once('dialog',dialog=>void dialog.accept());await page.locator('#pending-audit').click();await expect.poll(async()=>await page.locator('#pending-review').innerText()).toContain('Revizuire locală: VERIFIED_SUCCESS');
      await expect.poll(async()=>await page.locator('#pending-operations').innerText()).toContain('Nu există operații nereconciliate');
    });
  },30000);
  it('shows the fixed DevTest candidate as not published without treating it as verified or approved',async()=>{
    await exercise({width:1440,height:900},async page=>{
      fixture.githubMode='missing';await page.locator('#primary-target').selectOption('development-test');
      await expect.poll(async()=>await page.locator('#primary-update option[value="devtest-web-readiness-b11f5ff"]').count()).toBe(1);
      await page.locator('#primary-update').selectOption('devtest-web-readiness-b11f5ff');await technicalClick(page,'primary-devtest-check');
      await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled(),{timeout:10000}).toBe(true);
      const result=await page.locator('#primary-result').innerText();expect(result).toContain('NOT_PUBLISHED');expect(result).not.toContain('(verificată, neaprobată)');expect(await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(0);
    });
  },30000);
  it("binds an approved synthetic DevTest candidate ref through Web-only preparation and dispatch",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback','health_verification'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);
      await page.locator('#primary-update').selectOption('test-web-candidate');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();
      const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);
      let text='';const confirmed=new Promise<void>(resolve=>page.once('dialog',async dialog=>{text=dialog.message();await dialog.accept();resolve()}));await prepare.click();await confirmed;expect(text).toContain('refs/heads/candidate/synthetic-devtest-web');
      const install=page.getByRole('button',{name:'Instalează Web — SIMULAT'});await expect.poll(async()=>await install.count()).toBe(1);page.once('dialog',dialog=>dialog.accept());await install.click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('SIMULAT — NU S-A EXECUTAT DEPLOYMENT');
      expect(fixture.liveFake.calls()).toHaveLength(1);expect(JSON.parse(fixture.liveFake.calls()[0].body).variables.serviceId).toBe(t.webServiceId);
      expect(fixture.requests.some(path=>path.includes('selection=test-web-candidate'))).toBe(true);
    },true,true,'development-test');
  },30000);
  it("requires separate confirmation before the configured DevTest live path calls its mocked transport",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback','health_verification'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await page.locator('#primary-update').selectOption('test-web-candidate');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();
      const withoutApproval=await page.evaluate(async()=>{const r=await fetch('/web-only-install',{method:'POST',headers:{'X-Update-Manager-Request':'1'}});return r.status});expect(withoutApproval).toBe(403);
      const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);page.once('dialog',dialog=>dialog.accept());await prepare.click();
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
      const install=page.getByRole('button',{name:'Instalează Web DevTest — REAL'});await expect.poll(async()=>await install.count()).toBe(1);page.once('dialog',dialog=>dialog.dismiss());await install.click();
      expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
      page.once('dialog',dialog=>dialog.accept());await install.click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('Rezultat real neconfirmat');
      expect(fixture.credentialReads).toBe(1);expect(fixture.liveCalls).toHaveLength(1);
      expect(fixture.liveCalls[0]).toMatchObject({targetId:'development-test',projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,sha:devSource});expect(fixture.liveCalls[0].serviceId).not.toBe(t.apiServiceId);
      const duplicate=await page.evaluate(async()=>{const r=await fetch('/web-only-install',{method:'POST',headers:{'X-Update-Manager-Request':'1'}});return r.status});expect(duplicate).toBe(403);expect(fixture.liveCalls).toHaveLength(1);
      const text=await page.locator('#primary-result').innerText(), id=text.match(/Operație ([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})/)?.[1];expect(id).toBeTruthy();
      const unknown=await page.evaluate(async id=>{const r=await fetch('/web-only-result?id='+id);return r.json()},id);expect(unknown.providerDisposition).toBe('UNKNOWN');expect(fixture.appSessionReads).toBe(0);
      fixture.railwayMode='deployed';fixture.historyMode='deployed';fixture.smokeMode='valid';
      fixture.appSessionMode='fail';page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Verifică rezultatul comun'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('smoke autentificat UNKNOWN');expect(fixture.appSmokeReads).toBe(0);expect(await page.locator('#primary-result').innerText()).not.toContain('synthetic-private-error');
      fixture.appSessionMode='valid';
      page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Verifică rezultatul comun'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('smoke autentificat VERIFIED');
      expect(fixture.appSessionReads).toBe(2);expect(fixture.appSmokeReads).toBe(1);expect(await page.locator('#primary-result').innerText()).not.toContain('synthetic-app-token');
      page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Înregistrează revizuirea comună'}).last().click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('VERIFIED_SUCCESS');expect(fixture.liveCalls).toHaveLength(1);
      expect(fixture.liveFake.calls()).toHaveLength(0);
    },true,false,'development-test',true);
  },30000);
  it("keeps Client Production live installation disabled even when DevTest live mode is configured",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='client-production')!,now=Date.now();
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:candidate,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'CLIENT_WEB_ONLY_STRICT',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await selectClient(page);await verify(page);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();
      const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);page.once('dialog',dialog=>dialog.accept());await prepare.click();
      const disabled=page.getByRole('button',{name:'Instalează Web — dezactivat'});await expect.poll(async()=>await disabled.count()).toBe(1);expect(await disabled.isDisabled()).toBe(true);
      const status=await page.evaluate(async()=>{const r=await fetch('/web-only-confirm',{method:'POST',headers:{'X-Update-Manager-Request':'1'}});return r.status});
      expect(status).toBe(403);expect(fixture.credentialReads).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
    },true,false,'client-production',true);
  },30000);
  it("rejects a moved approved candidate ref before requesting a credential or dispatching",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.devtestRefEnabled=true;fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback','health_verification'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-update option[value="test-web-candidate"]').count()).toBe(1);
      await page.locator('#primary-update').selectOption('test-web-candidate');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();
      const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);page.once('dialog',dialog=>dialog.accept());await prepare.click();
      const install=page.getByRole('button',{name:'Instalează Web — SIMULAT'});await expect.poll(async()=>await install.count()).toBe(1);fixture.githubMode='mismatch';page.once('dialog',dialog=>dialog.accept());await install.click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('BLOCKED — confirmarea sau execuția simulată a eșuat');expect(fixture.liveFake.calls()).toHaveLength(0);
    },true,true,'development-test');
  },30000);
  it("shows partial local checksum and service settings without clearing release STOPs",async()=>{
    await exercise({width:1440,height:900},async page=>{
      fixture.localBackup={status:'MATCH',source:'LOCAL_FILE_BYTES_ONLY',observedAt:new Date().toISOString(),authorizedToDeploy:false};fixture.settingsMode='valid';fixture.historyMode='valid';
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      let text=await page.locator('#primary-result').innerText();
      for(const value of ['Dump istoric DevTest: checksum identic','Nu este dovadă de backup curent sau restaurare','Setări Railway Web observate','Configurația efectivă a viitorului deployment rămâne UNKNOWN','Railway raportează rollback disponibil','recuperarea nu a fost testată','Execuția reală este dezactivată'])expect(text).toContain(value);
      expect(await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(0);
      for(const mode of ['forged','wrong-target','stale']){fixture.settingsMode=mode;await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);text=await page.locator('#primary-result').innerText();expect(text).toContain('Setări Railway Web: UNKNOWN');expect(text).not.toContain('Setări Railway Web observate');}
      for(const mode of ['forged','wrong-current','stale']){fixture.historyMode=mode;await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);text=await page.locator('#primary-result').innerText();expect(text).toContain('Rollback Web anterior: UNKNOWN');}
      expect(fixture.requests.some(path=>path==='/devtest-web-install')).toBe(false);
    });
  },30000);
  it("displays only deployment-bound metadata and keeps effective configuration unverified",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.settingsMode='valid';fixture.deploymentEvidenceMode='bound';
      await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      let text=await page.locator('#primary-result').innerText();expect(text).toContain('Metadatele Railway confirmă SHA-ul deploymentului Web');expect(text).toContain('Configurația efectivă completă rămâne neverificată');
      fixture.deploymentEvidenceMode='wrong';await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      text=await page.locator('#primary-result').innerText();expect(text).toContain('Metadatele deploymentului Web nu au putut fi asociate în siguranță');expect(text).not.toContain('Metadatele Railway confirmă SHA-ul deploymentului Web');expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("shows verified override configuration only for the matching current Web deployment",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.settingsMode='override-valid';
      fixture.recovery={provenance:'VERIFIED_DEVTEST_WEB_POLICY',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+20000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',recoveryStatus:'SATISFIED',source:'PASS',files:'PASS',sourceConfiguration:'UNCHANGED_AUTHENTICATED_DIFF',rollback:'PROVIDER_AVAILABLE',storage:'EXCLUDED_DEVTEST_ACCEPTED',restore:'NOT_TESTED',restorePolicy:'DEVTEST_WEB_ONLY_EXCEPTION',schema:'UNCHANGED_STATIC_MARKER',configuration:'PASS',healthMechanism:'UNKNOWN',postChecks:'UNKNOWN',verdict:'BLOCKED',authorizedToDeploy:false},checks:[]};
      await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      let text=await page.locator('#primary-result').innerText();expect(text).toContain('configurație PASS');expect(text).toContain('verificări post-deployment UNKNOWN');expect(text).toContain('Release BLOCKED');
      fixture.settingsMode='override-wrong-deployment';await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      text=await page.locator('#primary-result').innerText();expect(text).not.toContain('configurație PASS');expect(text).toContain('Setări Railway Web: UNKNOWN');
    });
  },30000);
  it("requires separate preparation and one-shot live confirmation before the sealed fake transport",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback','health_verification'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();
      const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);page.once('dialog',dialog=>dialog.accept());await prepare.click();
      const install=page.getByRole('button',{name:'Instalează Web — SIMULAT'});await expect.poll(async()=>await install.count()).toBe(1);expect(fixture.liveFake.calls()).toHaveLength(0);
      let prompt='';page.once('dialog',async dialog=>{prompt=dialog.message();await dialog.accept()});await install.click();await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('SIMULAT — NU S-A EXECUTAT DEPLOYMENT');
      for(const value of [devSource,t.projectId,t.environmentId,t.webServiceId,t.apiServiceId,'Recuperare','NOT_TESTED'])expect(prompt).toContain(value);
      expect(fixture.liveFake.calls()).toHaveLength(1);expect(JSON.parse(fixture.liveFake.calls()[0].body).variables.serviceId).toBe(t.webServiceId);expect(await page.locator('#primary-result').innerText()).not.toContain('synthetic-project-token');
      await page.getByRole('button',{name:'Verifică rezultatul comun'}).click();
      const audit=page.locator('#primary-result').getByRole('button',{name:'Înregistrează revizuirea comună'});await expect.poll(async()=>await audit.count()).toBe(1);
      page.once('dialog',dialog=>dialog.accept());await audit.click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('Revizuire locală: RECONCILIATION_REQUIRED; fără retry automat.');
      expect(fixture.liveFake.calls()).toHaveLength(1);
    },true,true,'development-test');
  },30000);
  it("renews an expired synthetic DevTest preparation without changing its operation or dispatching automatically",async()=>{
    await exercise({width:1440,height:900},async page=>{
      page.setDefaultTimeout(5000);
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      const prepare=async()=>{
        await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
        const check=page.getByRole('button',{name:'Verifică pregătirea comună Web-only'});if(!await check.isEnabled())throw Error('SYNTHETIC_REVIEW_UNAVAILABLE '+await page.locator('#primary-result').innerText());await check.click();const button=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await button.count()).toBe(1);
      };
      await prepare();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      const old=readDevtestPendingOperations(fixture.journalPath).operations[0]!;
      const db=new DatabaseSync(fixture.journalPath);try{const start=new Date(Date.now()-120000).toISOString(),end=new Date(Date.now()-1000).toISOString();db.prepare('UPDATE approvals SET created_at=?, expires_at=? WHERE id=(SELECT approval_id FROM attempts WHERE id=?)').run(start,end,old.id);db.prepare('UPDATE attempts SET created_at=? WHERE id=?').run(start,old.id)}finally{db.close()}
      const invalidate=await page.evaluate(async()=>(await fetch('/devtest-web-approval/invalidate',{method:'POST',headers:{'X-Update-Manager-Request':'1'}})).status);expect(invalidate).toBe(200);
      await page.reload();await page.locator('#workflow-details').evaluate(element=>{(element as HTMLDetailsElement).open=true});fixture.connected=true;await prepare();expect(await page.locator('#primary-result').innerText()).toContain('pregătire locală anterioară');
      const withoutNewApproval=await page.evaluate(async()=>(await fetch('/web-only-confirm',{method:'POST',headers:{'X-Update-Manager-Request':'1'}})).status);expect(withoutNewApproval).toBe(403);expect(fixture.liveFake.calls()).toHaveLength(0);
      page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      expect(readDevtestPendingOperations(fixture.journalPath).operations[0]!.id).toBe(old.id);
      const audit=new DatabaseSync(fixture.journalPath,{readOnly:true});try{expect(audit.prepare('SELECT action FROM approvals ORDER BY created_at').all().map(row=>row.action)).toEqual(['EXECUTE_WEB_ONLY','REAUTHORIZE_WEB_ONLY:'+old.id])}finally{audit.close()}
      const install=page.getByRole('button',{name:'Instalează Web — SIMULAT'});await expect.poll(async()=>await install.count()).toBe(1);expect(fixture.liveFake.calls()).toHaveLength(0);
      page.once('dialog',dialog=>dialog.dismiss());await install.click();expect(fixture.liveFake.calls()).toHaveLength(0);
      page.once('dialog',dialog=>dialog.accept());await install.click();await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('SIMULAT — NU S-A EXECUTAT DEPLOYMENT');expect(fixture.liveFake.calls()).toHaveLength(1);
    },true,true,'development-test');
  },30000);
  it("records a durable DevTest Web preparation with synthetic safety evidence",async()=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback','health_verification'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();const button=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await button.count()).toBe(1);
      const cancelled=new Promise<void>(resolve=>page.once('dialog',async dialog=>{await dialog.dismiss();resolve()}));await button.click();await cancelled;expect(fixture.requests.some(path=>path==='/web-only-approval')).toBe(false);
      let confirmation='';page.once('dialog',async dialog=>{confirmation=dialog.message();await dialog.accept()});await button.click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      for(const value of [devSource,t.projectId,t.environmentId,t.apiServiceId,t.webServiceId,'11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','refs/heads/codex/approval-no-self-20261030','WEB_ONLY'])expect(confirmation).toContain(value);
      expect(await page.locator('#primary-result').innerText()).toContain('Nu autorizează deployment');
      expect(await page.getByRole('button',{name:'Instalează Web — dezactivat'}).isDisabled()).toBe(true);
      const pending=await page.evaluate(async()=>await (await fetch('/devtest-pending')).json());expect(pending.operations).toHaveLength(1);expect(pending.operations[0]).toMatchObject({targetId:'development-test',state:'PREPARED_NOT_EXECUTED'});
      await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      expect(fixture.requests.some(path=>path.startsWith('/devtest-web-execute'))).toBe(false);
    },true,false,'development-test');
  },30000);
  it("refreshes expired DevTest evidence before confirming and recording preparation",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';fixture.ttl=1500;
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      const cross=await page.request.get(new URL('/web-only-preflight?target=development-test&selection=source&candidate='+devSource+'&review=1',page.url()).href,{headers:{Origin:'https://unauthorized.invalid'}});expect(cross.status()).toBe(403);expect(await cross.text()).toBe('ORIGIN_INVALID');
      await page.waitForTimeout(1800);fixture.ttl=25000;
      let confirmations=0;page.once('dialog',async dialog=>{confirmations++;await dialog.accept()});await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText(),{timeout:6000}).toContain('PREPARED_NOT_EXECUTED');
      expect(confirmations).toBe(1);expect(fixture.requests.some(path=>path.endsWith('&review=1'))).toBe(true);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
    },true,false,'development-test');
  },30000);
  it("refreshes expired evidence through the actual DevTest recovery evaluator",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.nativeRecovery=true;fixture.settingsMode='override-valid';fixture.historyMode='valid';fixture.ttl=1500;
      await page.locator('#primary-target').selectOption('development-test');await page.locator('#primary-update').selectOption('devtest-web-readiness-b11f5ff');
      await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      await page.waitForTimeout(1800);fixture.ttl=25000;
      page.once('dialog',dialog=>dialog.accept());await page.evaluate(()=>{const button=Array.from(document.querySelectorAll('button')).find(value=>value.textContent==='Aprobă pregătirea comună Web-only') as HTMLButtonElement;button.click();button.click();});
      await expect.poll(async()=>await page.locator('#primary-result').innerText(),{timeout:6000}).toContain('PREPARED_NOT_EXECUTED');
      expect(fixture.requests.filter(path=>path.endsWith('&review=1'))).toHaveLength(1);expect(fixture.requests.filter(path=>path==='/web-only-approval')).toHaveLength(1);expect(fixture.liveCalls).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
    },true,false,'development-test');
  },30000);
  it("refreshes again when the confirmation dialog outlives the reviewed evidence",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      fixture.ttl=1500;page.once('dialog',async dialog=>{await new Promise(resolve=>setTimeout(resolve,1800));fixture.ttl=25000;await dialog.accept()});await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText(),{timeout:6000}).toContain('PREPARED_NOT_EXECUTED');expect(fixture.liveCalls).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
    },true,false,'development-test');
  },30000);
  it("requires a new review if the DevTest baseline changes before confirmation",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      fixture.railwayMode='different-again';let dialogs=0;page.on('dialog',async dialog=>{dialogs++;await dialog.dismiss()});await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARATION_REVIEW_REQUIRED');
      expect(dialogs).toBe(0);expect(fixture.requests).not.toContain('/web-only-approval');expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("requires a new review when authenticated rollback identity changes",async()=>{
    await exercise({width:1280,height:800},async page=>{
      fixture.nativeRecovery=true;fixture.settingsMode='override-valid';fixture.historyMode='valid';
      await page.locator('#primary-target').selectOption('development-test');await page.locator('#primary-update').selectOption('devtest-web-readiness-b11f5ff');
      await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      fixture.historyMode='different-previous';let dialogs=0;page.on('dialog',async dialog=>{dialogs++;await dialog.dismiss()});await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARATION_REVIEW_REQUIRED');expect(dialogs).toBe(0);expect(fixture.requests).not.toContain('/web-only-approval');expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("rejects a changed recovery snapshot after confirmation before opening the journal",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      page.once('dialog',async dialog=>{fixture.recovery.evidenceDigest='b'.repeat(64);await dialog.accept()});await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARATION_REVIEW_REQUIRED');expect(fixture.liveCalls).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
    });
  },30000);
  it("reports an incompatible synthetic journal without migrating it",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('JOURNAL_UPGRADE_REQUIRED');expect(fixture.liveCalls).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
      const db=new DatabaseSync(fixture.journalPath,{readOnly:true});try{expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(4);expect(db.prepare('SELECT COUNT(*) AS count FROM attempts').get()?.count).toBe(0);}finally{db.close();}
    },true);
  },30000);
  it("reports an unavailable journal without exposing its error",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';fixture.journalUnavailable=true;
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('JOURNAL_UNAVAILABLE');expect(await page.locator('#primary-result').innerText()).not.toContain('SYNTHETIC_PRIVATE_JOURNAL_ERROR');expect(fixture.liveCalls).toHaveLength(0);
    },true,false,'development-test');
  },30000);
  it("stops before the journal if a provider becomes unavailable after confirmation",async()=>{
    await exercise({width:1280,height:800},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now();fixture.railwayMode='different';
      fixture.recovery={provenance:'VERIFIED',targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:devSource,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:'DEVTEST_WEB_ONLY',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(id=>({id,status:'PASS'}))};
      await page.locator('#primary-target').selectOption('development-test');await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();await expect.poll(async()=>await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(1);
      page.once('dialog',async dialog=>{fixture.githubMode='network';await dialog.accept()});await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('EVIDENCE_UNAVAILABLE');expect(fixture.liveCalls).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
    });
  },30000);
  it("checks DevTest Web readiness without approving or executing a deployment",async()=>{
    await exercise({width:1440,height:900},async page=>{
      await page.locator("#primary-target").selectOption("development-test");await expect.poll(async()=>await page.locator("#primary-devtest-check").isEnabled()).toBe(true);
      expect(await page.locator("#primary-verify").isHidden()).toBe(true);await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator("#primary-devtest-check").isEnabled(),{timeout:10000}).toBe(true);
      const text=await page.locator("#primary-result").innerText();for(const value of ["Development/Test",devSource.slice(0,8),devApi.slice(0,8),"Nu există o actualizare nouă","API nu este inclus","Execuția reală este dezactivată","Backupul actual","Restaurarea"])expect(text).toContain(value);
      expect(await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(0);
      if(process.env.UM_TEST_VISUAL_DIR)await page.screenshot({path:join(process.env.UM_TEST_VISUAL_DIR,"devtest-simulated.png"),fullPage:true});
      await openAdvanced(page);expect(await page.locator("#primary-diagnostics").innerText()).toContain("CANDIDATE_ALREADY_ACTIVE");
      fixture.railwayMode="different";await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator("#primary-devtest-check").isEnabled()).toBe(true);expect(await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(0);expect(await page.locator("#primary-result").innerText()).toContain("Backupul actual");
      fixture.railwayMode="wrong-target";await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator("#primary-devtest-check").isEnabled()).toBe(true);expect(await page.locator("#primary-result").innerText()).not.toContain("Nu există o actualizare nouă");
    });
  },30000);
  it("explains why a new Web-only candidate remains blocked without compatibility and recovery evidence",async()=>{
    await exercise({width:1440,height:900},async page=>{
      fixture.staticMarker=false;fixture.railwayMode='different';
      await page.locator('#primary-target').selectOption('development-test');
      await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await technicalClick(page,'primary-devtest-check');
      await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled(),{timeout:10000}).toBe(true);
      const text=await page.locator('#primary-result').innerText();
      expect(text).toContain('Compatibilitatea acestei actualizări cu API-ul și datele DevTest nu este verificată');
      expect(text).toContain('Lipsesc dovezi independente de recuperare');
      expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("explains verified static icons and rejects invalid or behavioral changes",async()=>{
    await exercise({width:1440,height:900},async page=>{
      fixture.staticMarker=false;fixture.railwayMode='different';fixture.apiSourceParity='MATCH';fixture.staticIconMode='verified';
      await page.locator('#primary-target').selectOption('development-test');
      await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      const check=async()=>{await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled(),{timeout:10000}).toBe(true);return page.locator('#primary-result').innerText();};
      let text=await check();expect(text).toContain('Candidat static: pictograme PNG DevTest verificate');expect(text).toContain('Configurația Web nu este verificată');expect(text).toContain('nu este necesar un backup sau restore PostgreSQL nou');expect(text).not.toContain('Backupul actual nu este verificat');expect(text).not.toContain('Restaurarea nu este verificată');
      fixture.staticIconMode='invalid';text=await check();expect(text).toContain('O pictogramă PNG are conținut sau dimensiuni neacceptate');
      fixture.staticIconMode='unsupported';text=await check();expect(text).toContain('Candidatul nu conține exclusiv modificări ale pictogramelor PNG DevTest permise');
      expect(fixture.liveCalls).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
    });
  },30000);
  it("shows source parity and a readable catalog without treating either as compatibility or restore",async()=>{
    await exercise({width:1440,height:900},async page=>{
      fixture.staticMarker=false;fixture.railwayMode='different';fixture.apiSourceParity='MATCH';
      fixture.localBackup={status:'MATCH',catalog:'READABLE',source:'LOCAL_FILE_BYTES_ONLY',observedAt:new Date().toISOString(),authorizedToDeploy:false};
      await page.locator('#primary-target').selectOption('development-test');
      await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);
      await technicalClick(page,'primary-devtest-check');
      await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled(),{timeout:10000}).toBe(true);
      const text=await page.locator('#primary-result').innerText();
      expect(text).toContain('Sursele API și contractele din candidat coincid');
      expect(text).toContain('Compatibilitatea aplicației și a datelor rămâne neverificată');
      expect(text).toContain('Catalogul dumpului istoric poate fi citit. Restaurarea izolată rămâne netestată.');
      expect(text).toContain('Lipsesc dovezi independente de recuperare');
      expect(fixture.liveCalls).toHaveLength(0);
    });
  },30000);
  it("verifies the fixed Client Web candidate and preserves advanced controls", async () => {
    await exercise({width:1440,height:900},async page=>{
      expect(await page.locator("#advanced").getAttribute("open")).toBeNull();
      expect(await page.locator('#primary-target option[value="commercial"]').getAttribute("hidden")).toBeNull();
      await page.locator("#primary-target").selectOption("development-test");
      await expect.poll(async()=>await page.locator('#primary-update option[value="devtest-web-readiness-b11f5ff"]').count()).toBe(1);
      expect(await page.locator("#primary-verify").isDisabled()).toBe(true);
      await selectClient(page);await verify(page);
      const text=await page.locator("#primary-result").innerText();
      for(const value of ["Client Production","Corecție zoom iPhone","155039f0","2bdd6989","API: nu este inclus","sursa candidatului a fost verificată","versiunile serviciilor au fost verificate","Release blocat","Backupul actual","Restaurarea"])expect(text).toContain(value);
      if(process.env.UM_TEST_VISUAL_DIR)await page.screenshot({path:join(process.env.UM_TEST_VISUAL_DIR,"desktop-simulated.png"),fullPage:true});
      expect(await page.locator("#primary-railway-connection").innerText()).toContain("conectat");
      expect(await page.locator("#oauth-status").innerText()).toContain("CONNECTED");
      const contradictory=await page.evaluate(async({candidate,selection})=>await(await fetch('/web-only-preview?target=client-production&source=f2b73e6992f38c5693dbb401bc4f339f3b630551&candidate='+candidate+'&selection='+selection)).json(),{candidate,selection});
      contradictory.services.api.action='PROPOSED_ONLY';await page.route('**/web-only-preview?*',async route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(contradictory)}));
      await verify(page);expect(await page.locator("#primary-result").innerText()).not.toContain("versiunile serviciilor au fost verificate");
      await page.unroute('**/web-only-preview?*');await verify(page);
      await openAdvanced(page);
      const diagnostics=await page.locator("#primary-diagnostics").innerText();
      for(const value of [candidate,baseline,"VERIFIED_SOURCE","Railway: VERIFIED","PATCH_INCLUSION: UNKNOWN","BACKUP_UNVERIFIED","authorizedToDeploy=false"])expect(diagnostics).toContain(value);
      expect(await page.locator("#web-target").inputValue()).toBe("client-production");expect(await page.locator("#web-candidate").inputValue()).toBe(candidate);expect(await page.locator("#release-ref").inputValue()).toBe(selection);expect(await page.locator("#release-scope").inputValue()).toBe("WEB_ONLY");
      await page.locator("#web-target").selectOption("commercial");
      await expect.poll(async()=>await page.locator("#primary-target").inputValue()).toBe("commercial");
      await expect.poll(()=>page.locator('#primary-update option[value="'+COMMERCIAL_IPHONE.selection+'"]').count()).toBe(1);expect(await page.locator('#primary-oneclick').isDisabled()).toBe(true);expect(await page.locator('#primary-oneclick').innerText()).toBe('Verifică și instalează');
      expect(await page.locator("#primary-result").innerText()).not.toContain(candidate.slice(0,8));
    });
  },45000);
  it("handles disconnected, wrong-target, contradictory, stale, moved and failed evidence without approving anything", async () => {
    await exercise({width:1440,height:900},async page=>{
      await selectClient(page);fixture.connected=false;await verify(page);
      let text=await page.locator("#primary-result").innerText();expect(text).toContain("sursa candidatului a fost verificată");expect(text).toContain("Conectează Railway");expect(text).toContain("Web curent: necunoscută");
      fixture.connected=true;fixture.railwayMode="wrong-target";await verify(page);text=await page.locator("#primary-result").innerText();expect(text).toContain("sursa candidatului a fost verificată");expect(text).not.toContain("versiunile serviciilor au fost verificate");
      fixture.railwayMode="contradictory";await verify(page);expect(await page.locator("#primary-result").innerText()).not.toContain("versiunile serviciilor au fost verificate");
      fixture.railwayMode="stale";await verify(page);expect(await page.locator("#primary-result").innerText()).not.toContain("versiunile serviciilor au fost verificate");
      fixture.railwayMode="network";await verify(page);expect(await page.locator("#primary-result").innerText()).toContain("sursa candidatului a fost verificată");
      fixture.railwayMode="valid";fixture.githubMode="mismatch";await verify(page);expect(await page.locator("#primary-result").innerText()).toContain("Ref-ul indică alt candidat");
      fixture.githubMode="missing";await verify(page);expect(await page.locator("#primary-result").innerText()).toContain("nu este publicat");
      fixture.githubMode="stale";await verify(page);expect(await page.locator("#primary-result").innerText()).not.toContain("sursa candidatului a fost verificată");
      fixture.githubMode="network";await verify(page);expect(await page.locator("#primary-result").innerText()).not.toContain("sursa candidatului a fost verificată");
      fixture.githubMode="valid";await verify(page);expect(await page.locator("#primary-result").innerText()).toContain("sursa candidatului a fost verificată");
      fixture.ttl=1200;await verify(page);await expect.poll(async()=>await page.locator("#primary-result").innerText(),{timeout:5000}).toContain("dovada lipsește sau a expirat");
      await page.evaluate(()=>{const channel=new BroadcastChannel('update-manager-local-logout');channel.postMessage('logout');channel.close()});await expect.poll(async()=>await page.locator("#primary-result").innerText()).toContain("Sesiunea locală s-a închis");
      await technicalClick(page,'logout');expect(await page.locator("#primary-result").innerText()).toContain("Sesiunea locală s-a închis");expect(await page.locator("#primary-verify").isDisabled()).toBe(true);
    });
  },60000);
  it("prevents double clicks and ignores a delayed response after target change", async () => {
    await exercise({width:1440,height:900},async page=>{
      await selectClient(page);fixture.wait=new Promise<void>(done=>{fixture.release=done});
      await page.evaluate(()=>{const button=document.getElementById("primary-verify") as HTMLButtonElement;button.click();button.click()});
      await expect.poll(()=>fixture.githubCalls).toBe(1);expect(await page.locator("#primary-verify").isDisabled()).toBe(true);
      await page.locator("#primary-target").selectOption("development-test");fixture.release?.();fixture.wait=null;
      await expect.poll(async()=>await page.locator('#primary-update option[value="devtest-web-readiness-b11f5ff"]').count()).toBe(1);
      await page.waitForTimeout(300);expect(await page.locator("#primary-result").innerText()).not.toContain(candidate.slice(0,8));expect(fixture.githubCalls).toBe(1);
    });
  },30000);
  it.each(['development-test','client-production'] as const)("exercises the shared %s Web-only flow with isolated synthetic evidence",async id=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===id)!,now=Date.now(),candidateSha=id==='development-test'?devSource:candidate;
      fixture.railwayMode=id==='development-test'?'different':'valid';
      fixture.recovery={provenance:'VERIFIED',targetId:id,projectId:t.projectId,environmentId:t.environmentId,candidateSha,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:id==='development-test'?'DEVTEST_WEB_ONLY':'CLIENT_WEB_ONLY_STRICT',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(check=>({id:check,status:'PASS'}))};
      if(id==='development-test'){await page.locator('#primary-target').selectOption(id);await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);}else{await selectClient(page);await verify(page);}
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();
      const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);
      const withoutApproval=await page.evaluate(async()=>{const r=await fetch('/web-only-install',{method:'POST',headers:{'X-Update-Manager-Request':'1'}});return r.status});expect(withoutApproval).toBe(403);
      const crossOrigin=await page.request.post(new URL('/web-only-approval',page.url()).href,{headers:{Origin:'https://unauthorized.invalid','X-Update-Manager-Request':'1'},data:''});expect(crossOrigin.status()).toBe(403);expect(await crossOrigin.text()).toBe('ORIGIN_INVALID');
      let confirmation='';page.once('dialog',async dialog=>{confirmation=dialog.message();await dialog.accept()});await prepare.click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      for(const value of [id,candidateSha,t.projectId,t.environmentId,t.apiServiceId,t.webServiceId])expect(confirmation).toContain(value);
      const duplicate=await page.evaluate(async()=>{const r=await fetch('/web-only-approval',{method:'POST',headers:{'X-Update-Manager-Request':'1'}});return r.status});expect(duplicate).toBe(403);
      const install=page.getByRole('button',{name:'Instalează Web — SIMULAT'});await expect.poll(async()=>await install.count()).toBe(1);
      page.once('dialog',dialog=>void dialog.accept());await install.click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('SIMULAT — NU S-A EXECUTAT DEPLOYMENT');
      expect(fixture.liveFake.calls()).toHaveLength(1);const variables=JSON.parse(fixture.liveFake.calls()[0].body).variables;
      expect(variables).toEqual({serviceId:t.webServiceId,environmentId:t.environmentId,commitSha:candidateSha});expect(variables.serviceId).not.toBe(t.apiServiceId);
      await page.getByRole('button',{name:'Verifică rezultatul comun'}).click();
      const audit=page.getByRole('button',{name:'Înregistrează revizuirea comună'});await expect.poll(async()=>await audit.count()).toBe(1);page.once('dialog',dialog=>void dialog.accept());await audit.click();
      await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('Revizuire locală: RECONCILIATION_REQUIRED');
      expect(fixture.liveFake.calls()).toHaveLength(1);
    },true,true,id);
  },45000);
  it.each(['development-test','client-production'] as const)("invalidates %s preparation when the selected target or session changes",async id=>{
    await exercise({width:1440,height:900},async page=>{
      const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===id)!,now=Date.now(),candidateSha=id==='development-test'?devSource:candidate;fixture.railwayMode=id==='development-test'?'different':'valid';
      fixture.recovery={provenance:'VERIFIED',targetId:id,projectId:t.projectId,environmentId:t.environmentId,candidateSha,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+90000).toISOString(),evidenceDigest:'a'.repeat(64),webOnlyPolicy:{profile:id==='development-test'?'DEVTEST_WEB_ONLY':'CLIENT_WEB_ONLY_STRICT',source:'PASS',files:'PASS',rollback:'PROVIDER_AVAILABLE'},checks:['backup_coverage','backup_integrity','object_storage','restore_test','schema_compatibility','web_configuration','recovery_and_rollback'].map(check=>({id:check,status:'PASS'}))};
      if(id==='development-test'){await page.locator('#primary-target').selectOption(id);await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator('#primary-devtest-check').isEnabled()).toBe(true);}else{await selectClient(page);await verify(page);}
      await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();const prepare=page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'});await expect.poll(async()=>await prepare.count()).toBe(1);page.once('dialog',dialog=>void dialog.accept());await prepare.click();await expect.poll(async()=>await page.locator('#primary-result').innerText()).toContain('PREPARED_NOT_EXECUTED');
      await page.locator('#primary-target').selectOption(id==='development-test'?'client-production':'development-test');await expect.poll(()=>fixture.requests.some(path=>path==='/release-candidate-refs/'+(id==='development-test'?'client-production':'development-test'))).toBe(true);
      const status=await page.evaluate(async()=>{const r=await fetch('/web-only-confirm',{method:'POST',headers:{'X-Update-Manager-Request':'1'}});return r.status});expect(status).toBe(403);expect(fixture.liveFake.calls()).toHaveLength(0);
      await technicalClick(page,'logout');const afterLogout=await page.evaluate(async()=>{const r=await fetch('/web-only-confirm',{method:'POST',headers:{'X-Update-Manager-Request':'1'}});return r.status});expect(afterLogout).toBe(401);
    },true,true,id);
  },45000);
  it("renders and verifies at a narrow viewport", async () => {
    await exercise({width:390,height:844},async page=>{
      await page.locator("#primary-target").selectOption("development-test");await expect.poll(async()=>await page.locator("#primary-devtest-check").isEnabled()).toBe(true);await technicalClick(page,'primary-devtest-check');await expect.poll(async()=>await page.locator("#primary-devtest-check").isEnabled()).toBe(true);expect(await page.locator("#primary-result").innerText()).toContain("Nu există o actualizare nouă");
      await selectClient(page);await verify(page);
      expect(await page.locator("#primary-result").innerText()).toContain("versiunile serviciilor au fost verificate");
      if(process.env.UM_TEST_VISUAL_DIR)await page.screenshot({path:join(process.env.UM_TEST_VISUAL_DIR,"mobile-simulated.png"),fullPage:true});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
      await openAdvanced(page);expect(await page.locator("#web-preview").isVisible()).toBe(true);
    });
  },30000);
});

it('shows Client configurationReasons in one-click and technical diagnostics without blaming the token or bypassing stops',async()=>{
 await exercise({width:1280,height:800},async page=>{
  const t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='client-production')!;let reasons:unknown,reads=0,mutations=0,dialogs=0;
  await page.route('**/web-only-oneclick**',async route=>{
   if(route.request().method()!=='GET'){mutations++;return route.fulfill({status:403,body:'UNEXPECTED_TEST_MUTATION'});}
   reads++;return route.fulfill({json:{ready:false,target:t,candidateSha:candidate,currentWebSha:baseline,currentApiSha:baseline,api:'UNCHANGED',executionMode:'LIVE_CLIENT_IPHONE_CONFIGURED',recovery:{profile:'CLIENT_WEB_ONLY_STRICT',restorePolicy:'CLIENT_IPHONE_WEB_ROLLBACK_V1',source:'PASS',files:'PASS',configuration:'UNKNOWN',rollback:'PROVIDER_AVAILABLE',configurationReasons:reasons},stops:['WEB_CONFIGURATION_UNVERIFIED','INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED','OPERATOR_APPROVAL_REQUIRED','LOCAL_INTENT_MISSING'],authorizedToDeploy:false}});
  });
  page.on('dialog',dialog=>{dialogs++;void dialog.dismiss();});
  await selectClient(page);await openAdvanced(page);
  const cases:unknown[]=[['IDENTITY_UNVERIFIED','CLIENT_API_ROUTE_UNVERIFIED','STAGED_CHANGES','STAGED_CHANGES'],['isolated-private-reason','CREDENTIAL_REJECTED',{raw:'isolated-private-detail'}],[],undefined,'isolated-private-reason'];
  for(let i=0;i<cases.length;i++){
   reasons=cases[i];await page.getByRole('button',{name:'Verifică și instalează'}).click();
   const expected=i===0?'CLIENT_API_ROUTE_UNVERIFIED':'motiv indisponibil în raport';
   await expect.poll(()=>page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain(expected);
   const main=await page.locator('#oneclick-result').innerText(),technical=await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'');
   expect(main).toContain('Configurația Web nu este verificată');expect(main).not.toContain('BLOCKED');expect(main).not.toContain('Configurează o singură dată tokenul');expect(main).not.toContain('IDENTITY_UNVERIFIED');
   expect(await page.locator('#operator-credential').isHidden()).toBe(true);expect(await page.locator('#operator-explain').isVisible()).toBe(true);
   if(i===0){await page.locator('#advanced > summary').click();await page.locator('#operator-explain').click();expect(await page.locator('#advanced').getAttribute('open')).not.toBeNull();}
   expect(technical).toContain(expected);expect(await page.locator('#primary-diagnostics').isHidden()).toBe(true);
   for(const value of [main,technical]){expect(value).not.toContain('isolated-private');expect(value).not.toContain('CREDENTIAL_REJECTED');}if(i===0){expect(technical).toContain('IDENTITY_UNVERIFIED');expect(technical.match(/STAGED_CHANGES/g)).toHaveLength(1);}else expect(technical).not.toContain('CLIENT_API_ROUTE_UNVERIFIED');
  }
  expect(reads).toBe(cases.length);expect(mutations).toBe(0);expect(dialogs).toBe(0);expect(fixture.projectPromptReads).toBe(0);expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
 },false,false,'client-production');
},30000);

it('shows exact Client identity fields and read failures in both diagnostics without leaking rejected values',async()=>{
 await exercise({width:1280,height:800},async page=>{
  const t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='client-production')!;let diagnostic:any,reads=0,mutations=0,dialogs=0;
  await page.route('**/web-only-oneclick**',async route=>{
   if(route.request().method()!=='GET'){mutations++;return route.fulfill({status:403,body:'UNEXPECTED_TEST_MUTATION'});}
   reads++;return route.fulfill({json:{ready:false,target:t,candidateSha:candidate,currentWebSha:baseline,currentApiSha:baseline,api:'UNCHANGED',executionMode:'LIVE_CLIENT_IPHONE_CONFIGURED',recovery:{profile:'CLIENT_WEB_ONLY_STRICT',restorePolicy:'CLIENT_IPHONE_WEB_ROLLBACK_V1',source:'PASS',files:'PASS',configuration:'UNKNOWN',rollback:'PROVIDER_AVAILABLE',configurationReasons:['IDENTITY_UNVERIFIED'],configurationDiagnostics:[diagnostic]},stops:['WEB_CONFIGURATION_UNVERIFIED','INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED'],authorizedToDeploy:false}});
  });
  page.on('dialog',dialog=>{dialogs++;void dialog.dismiss();});
  await selectClient(page);await openAdvanced(page);
  const cases:[any,string][]=[
   [{request:'SNAPSHOT',field:'data.service.projectId',reason:'MISMATCH',httpStatus:null,received:'isolated-private-value'},'data.service.projectId'],
   [{request:'SETTINGS',field:'data.environment.id',reason:'MISSING',httpStatus:null},'câmp absent'],
   [{request:'SETTINGS',field:null,reason:'HTTP_ERROR',httpStatus:400},'HTTP 400'],
   [{request:'SNAPSHOT',field:null,reason:'TIMEOUT',httpStatus:null},'citirea a expirat'],
   [{request:'SNAPSHOT',field:'errors',reason:'GRAPHQL_ERROR',httpStatus:null,message:'isolated-private-graphql'},'GRAPHQL_ERROR'],
   [{request:'SNAPSHOT',field:null,reason:'READ_FAILED',httpStatus:null,transport:{phase:'REQUEST_VALIDATION',code:'REQUEST_HEADERS_REJECTED'}},'REQUEST_HEADERS_REJECTED'],
   [{request:'SETTINGS',field:null,reason:'READ_FAILED',httpStatus:null,transport:{phase:'REQUEST',code:'ENOTFOUND',message:'isolated-private-message'}},'ENOTFOUND'],
   [{request:'SNAPSHOT',field:null,reason:'READ_FAILED',httpStatus:null,transport:{phase:'RESPONSE_READ',code:'CERT_HAS_EXPIRED'}},'CERT_HAS_EXPIRED'],
   [{request:'SNAPSHOT',field:null,reason:'READ_FAILED',httpStatus:null,transport:{phase:'UNKNOWN',code:'UNKNOWN'}},'subcauză recunoscută'],
   [{request:'SNAPSHOT',field:null,reason:'READ_FAILED',httpStatus:null,transport:{phase:'REQUEST',code:'isolated-private-code'}},'subcauză indisponibilă'],
   [{request:'SNAPSHOT',field:null,reason:'READ_FAILED',httpStatus:null,transport:{phase:'isolated-private-phase',code:'ENOTFOUND'}},'subcauză indisponibilă'],
   [{request:'SNAPSHOT',field:'isolated-private-field',reason:'MISMATCH',httpStatus:null},'motiv indisponibil în raport'],
   [{request:'isolated-private-request',field:null,reason:'READ_FAILED',httpStatus:null},'motiv indisponibil în raport'],
   [{request:'SNAPSHOT',field:null,reason:'isolated-private-reason',httpStatus:null},'motiv indisponibil în raport'],
   [{request:'SNAPSHOT',field:null,reason:'HTTP_ERROR',httpStatus:'isolated-private-status'},'motiv indisponibil în raport'],
  ];
  for(const [value,expected] of cases){
   diagnostic=value;await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(()=>page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain(expected);
   expect(await page.locator('#oneclick-result').innerText()).not.toContain('isolated-private');{const text=await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'');expect(text).toContain('IDENTITY_UNVERIFIED');expect(text).toContain(expected);expect(text).not.toContain('isolated-private');}
  }
  expect(reads).toBe(cases.length);expect(mutations).toBe(0);expect(dialogs).toBe(0);expect(fixture.projectPromptReads).toBe(0);expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
 },false,false,'client-production');
},30000);

it('shows all Client route and health subreasons safely and clears them on the next check',async()=>{
 await exercise({width:1280,height:800},async page=>{
  const t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='client-production')!;let diagnostics:any[]=[],reads=0,mutations=0,dialogs=0;
  await page.route('**/web-only-oneclick**',async route=>{
   if(route.request().method()!=='GET'){mutations++;return route.fulfill({status:403,body:'UNEXPECTED_TEST_MUTATION'});}
   reads++;return route.fulfill({json:{ready:false,target:t,candidateSha:candidate,currentWebSha:baseline,currentApiSha:baseline,api:'UNCHANGED',executionMode:'LIVE_CLIENT_IPHONE_CONFIGURED',recovery:{profile:'CLIENT_WEB_ONLY_STRICT',restorePolicy:'CLIENT_IPHONE_WEB_ROLLBACK_V1',source:'PASS',files:'PASS',configuration:'UNKNOWN',rollback:'PROVIDER_AVAILABLE',configurationReasons:['STAGED_CHANGES','CLIENT_API_ROUTE_UNVERIFIED','HEALTHCHECK'],configurationDiagnostics:diagnostics},stops:['WEB_CONFIGURATION_UNVERIFIED','INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED'],authorizedToDeploy:false}});
  });
  page.on('dialog',dialog=>{dialogs++;void dialog.dismiss();});await selectClient(page);await openAdvanced(page);
  diagnostics=[
   {request:'SNAPSHOT',field:'data.variablesForServiceDeployment.API_PROXY_UPSTREAM',reason:'UNAPPROVED_ROUTE',httpStatus:null,received:'https://isolated-private-route.invalid/secret'},
   {request:'SNAPSHOT',field:'data.variablesForServiceDeployment.VITE_API_URL',reason:'NULL',httpStatus:null},
   {request:'SETTINGS',field:'data.serviceInstance.healthcheckPath',reason:'UNEXPECTED_PATH',httpStatus:null},
   {request:'SETTINGS',field:'data.serviceInstance.healthcheckTimeout',reason:'OUT_OF_RANGE',httpStatus:null},
  ];
  await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(()=>page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('OUT_OF_RANGE');
  expect(await page.locator('#oneclick-result').innerText()).not.toContain('isolated-private');{const text=await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'');for(const d of diagnostics){expect(text).toContain(d.field);expect(text).toContain(d.reason);}expect(text).toContain('între 1 și 300');expect(text).not.toContain('isolated-private');}
  diagnostics=[
   {request:'SNAPSHOT',field:'data.variablesForServiceDeployment.API_PROXY_UPSTREAM',reason:'UNAPPROVED_ROUTE',httpStatus:null,uri:{form:'HTTP_URL',host:'RAILWAY_INTERNAL',port:'OTHER',issue:'SCHEME',raw:'http://isolated-private:3000/'}},
   {request:'SETTINGS',field:'data.serviceInstance.healthcheckTimeout',reason:'NULL',httpStatus:null,timeoutFallback:{check:'MANIFEST_HEALTHCHECK_TIMEOUT',reason:'INVALID_TYPE',raw:'isolated-private-timeout'}},
  ];
  await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(()=>page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('MANIFEST_HEALTHCHECK_TIMEOUT');
  expect(await page.locator('#oneclick-result').innerText()).not.toContain('isolated-private');{const text=await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'');for(const code of ['HTTP_URL','RAILWAY_INTERNAL','OTHER','SCHEME','MANIFEST_HEALTHCHECK_TIMEOUT','INVALID_TYPE'])expect(text).toContain('['+code+']');expect(text).toContain('prima condiție eșuată');expect(text).toContain('data.web.activeDeployments[0].meta.serviceManifest.deploy.healthcheckTimeout');expect(text).not.toContain('isolated-private');expect(text).not.toContain('3000');}
  diagnostics[0].uri.host='isolated-private-class';diagnostics[1].timeoutFallback.reason='isolated-private-reason';
  await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(()=>page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('clasificare indisponibilă');
  expect(await page.locator('#oneclick-result').innerText()).not.toContain('isolated-private');{const text=await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'');expect(text).toContain('prima condiție eșuată este indisponibilă');expect(text).not.toContain('RAILWAY_INTERNAL');expect(text).not.toContain('MANIFEST_HEALTHCHECK_TIMEOUT');expect(text).not.toContain('isolated-private');}
  diagnostics=[{request:'SNAPSHOT',field:'isolated-private-field',reason:'UNAPPROVED_ROUTE',httpStatus:null}];await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(()=>page.locator('#result-diagnostics').evaluate(el=>el.textContent??'')).toContain('motiv indisponibil în raport');
  expect(await page.locator('#oneclick-result').innerText()).not.toContain('isolated-private');{const text=await page.locator('#result-diagnostics').evaluate(el=>el.textContent??'');expect(text).not.toContain('OUT_OF_RANGE');expect(text).not.toContain('isolated-private');}
  expect(reads).toBe(4);expect(mutations).toBe(0);expect(dialogs).toBe(0);expect(fixture.projectPromptReads).toBe(0);expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
 },false,false,'client-production');
},30000);

it('shows the same Client configuration reason in the existing read-only shared preflight',async()=>{
 await exercise({width:1280,height:800},async page=>{
  const t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='client-production')!;let reads=0;
  await page.route('**/web-only-preflight?**',async route=>{
   expect(route.request().method()).toBe('GET');reads++;
   return route.fulfill({json:{scope:'WEB_ONLY',target:t,candidateSha:candidate,api:'UNCHANGED',currentWebSha:baseline,currentApiSha:baseline,authorizedToDeploy:false,confirmationAvailable:false,executionMode:'OFFLINE_ONLY',stops:['WEB_CONFIGURATION_UNVERIFIED'],webOnlyPolicy:{profile:'CLIENT_WEB_ONLY_STRICT',restorePolicy:'CLIENT_IPHONE_WEB_ROLLBACK_V1',configuration:'UNKNOWN',configurationReasons:['CONFIGURATION_INCOMPLETE','IDENTITY_UNVERIFIED','CLIENT_API_ROUTE_UNVERIFIED','HEALTHCHECK'],configurationDiagnostics:[{request:'SETTINGS',field:'data.service.id',reason:'NULL',httpStatus:null},{request:'SNAPSHOT',field:'data.variablesForServiceDeployment.API_PROXY_UPSTREAM',reason:'UNAPPROVED_ROUTE',httpStatus:null,uri:{form:'AUTHORITY',host:'RAILWAY_INTERNAL',port:'OTHER',issue:'HOST'}},{request:'SETTINGS',field:'data.serviceInstance.healthcheckTimeout',reason:'NULL',httpStatus:null,timeoutFallback:{check:'SERVICE_MANIFEST_OBJECT',reason:'MISSING'}}]}}});
  });
  await selectClient(page);await verify(page);await page.getByRole('button',{name:'Verifică pregătirea comună Web-only'}).click();
  await expect.poll(()=>page.locator('#primary-result').innerText()).toContain('CONFIGURATION_INCOMPLETE');
  expect(await page.locator('#primary-result').innerText()).toContain('Railway nu a furnizat toate câmpurile obligatorii');
  expect(await page.locator('#primary-result').innerText()).toContain('data.service.id: valoare nulă [NULL]');
  expect(await page.locator('#primary-result').innerText()).toContain('data.variablesForServiceDeployment.API_PROXY_UPSTREAM');
  expect(await page.locator('#primary-result').innerText()).toContain('[RAILWAY_INTERNAL]');
  expect(await page.locator('#primary-result').innerText()).toContain('data.serviceInstance.healthcheckTimeout: valoare nulă [NULL]');
  expect(await page.locator('#primary-result').innerText()).toContain('data.web.activeDeployments[0].meta.serviceManifest [SERVICE_MANIFEST_OBJECT]; câmp absent [MISSING]');
  expect(await page.getByRole('button',{name:'Aprobă pregătirea comună Web-only'}).count()).toBe(0);expect(reads).toBe(1);expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
 },false,false,'client-production');
},30000);

it('shows HTTP and allowlisted Client setup diagnostics without exposing response bodies or creating an intent',async()=>{
 await exercise({width:1280,height:800},async page=>{
  let kind='validation',posts=0;
  await page.route('**/client-project-credential/**',async route=>{
   if(new URL(route.request().url()).pathname.endsWith('/status'))return route.fulfill({json:{available:true,authorizedToDeploy:false}});
   posts++;
   if(kind==='transport')return route.abort();
   if(kind==='success')return route.fulfill({json:{state:'REPLACED',authorizedToDeploy:false}});
   if(kind==='invalid-json')return route.fulfill({status:200,body:'isolated-private-response'});
   const body=kind==='validation'?'CREDENTIAL_VALIDATION_UNAVAILABLE':kind==='save'?'CREDENTIAL_SAVE_FAILED':kind==='session'?'SESSION_REQUIRED_OR_INVALID':'isolated-private-response';
   return route.fulfill({status:kind==='session'?401:403,body});
  });
  await selectClient(page);await openAdvanced(page);
  await expect.poll(()=>page.locator('#devtest-project-credential-replace').isVisible()).toBe(true);
  const cases=[['validation','HTTP 403 — CREDENTIAL_VALIDATION_UNAVAILABLE'],['save','HTTP 403 — CREDENTIAL_SAVE_FAILED'],['session','HTTP 401 — SESSION_REQUIRED_OR_INVALID'],['unknown','HTTP 403 — CREDENTIAL_RESPONSE_UNRECOGNIZED'],['invalid-json','HTTP 200 — CREDENTIAL_RESPONSE_INVALID'],['transport','HTTP NECONFIRMAT — CREDENTIAL_TRANSPORT_FAILED'],['success','HTTP 200 — REPLACED']] as const;
  for(const [mode,message]of cases){kind=mode;await technicalClick(page,'devtest-project-credential-replace');await expect.poll(()=>page.locator('#devtest-project-credential-status').innerText()).toContain(message);expect(await page.locator('#devtest-project-credential-status').innerText()).not.toContain('isolated-private-response');}
  expect(posts).toBe(cases.length);expect(fixture.journalCalls).toBe(0);expect(fixture.projectActions).toHaveLength(0);expect(fixture.liveCalls).toHaveLength(0);
 },false,false,'client-production');
},30000);

it('renders the narrow Client live mode, collects its credential and asks for exactly one confirmation',async()=>{
 await exercise({width:1280,height:800},async page=>{
  const t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='client-production')!,baseline='155039f0f8dc0459cdfb87ae109901376e760b7f',id='a'.repeat(64);let credentialCalls=0,installCalls=0;const confirmations:string[]=[];
  await page.route('**/web-only-oneclick**',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.pathname==='/web-only-oneclick'&&req.method()==='GET')return route.fulfill({json:{ready:true,reviewId:id,target:t,candidateSha:candidate,currentWebSha:baseline,currentApiSha:baseline,api:'UNCHANGED',executionMode:'LIVE_CLIENT_IPHONE_CONFIGURED',credentialMode:'WINDOWS_PROTECTED',recovery:{profile:'CLIENT_IPHONE_WEB_ONLY',restorePolicy:'CLIENT_IPHONE_WEB_ROLLBACK_V1'},stops:[],authorizedToDeploy:false}});
   if(u.pathname==='/web-only-oneclick/credential'){credentialCalls++;return route.fulfill({json:{state:'CREDENTIAL_COLLECTED',target:t,candidateSha:candidate,currentWebSha:baseline,currentApiSha:baseline,api:'UNCHANGED',authorizedToDeploy:false}});}
   if(u.pathname==='/web-only-oneclick'&&req.method()==='POST'){installCalls++;return route.fulfill({status:403,body:'CREDENTIAL_REJECTED'});}
   return route.continue();
  });
  page.on('dialog',dialog=>{confirmations.push(dialog.message());void dialog.accept();});
  await selectClient(page);await page.getByRole('button',{name:'Verifică și instalează'}).click();await expect.poll(()=>installCalls).toBe(1);
  expect(credentialCalls).toBe(1);expect(confirmations).toHaveLength(1);expect(confirmations[0]).toContain('client-production');expect(confirmations[0]).toContain(candidate);expect(confirmations[0]).toContain('Politică Client limitată');expect(fixture.journalCalls).toBe(0);expect(fixture.liveCalls).toHaveLength(0);
 },false,false,'client-production');
},30000);
