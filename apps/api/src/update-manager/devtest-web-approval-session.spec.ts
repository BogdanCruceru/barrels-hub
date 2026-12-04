import { request } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chromium } from "playwright-core";
import { APPROVED_READ_ONLY_TARGETS, devtestCssCatalogRef, devtestCssCatalogSelection } from "./approved-read-only-targets";
import { readDevtestCatalogPilot } from "./devtest-catalog-pilot";
import { releaseDigest } from "./release-manifest";
import { createLocalStatusServer, type LiveOptions } from "./local-status-server";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";
import { createExactShaHttpTestDouble } from "./railway-exact-sha-http";
import { createOperationalReleaseCatalog } from "./operational-release-catalog";
import { makeCatalogFixture } from "./release-catalog-fixtures";

const fixture=vi.hoisted(()=>({projectReads:0,projectCredentialFailure:'',projectSettingFailure:false,projectOutcomeUnknown:false,projectSaved:null as any,github:null as any,railway:null as any,recovery:null as any,history:null as any,smoke:null as any,authSmoke:null as any,connected:true,storeCalls:0,githubReads:0,railwayReads:0,healthReads:0,credentialReads:0,appSessionReads:0,appSmokeReads:0,appSessionFailure:'',trustRecovery:true,diff:null as any,compatibility:null as any, dispatch: null as null | typeof import("./railway-exact-sha-http").dispatchWebOnlyExactSha,credentialWait:null as Promise<void>|null,credentialRelease:null as (()=>void)|null,railwayWait:null as Promise<void>|null,railwayRelease:null as (()=>void)|null}));
vi.mock("./github-candidate",()=>({readVerifiedGitHubCandidate:async()=>{fixture.githubReads++;return fixture.github},isTrustedGithubCandidate:(value:unknown)=>value===fixture.github,
  readVerifiedWebOnlyDiff:async()=>fixture.diff,isTrustedWebOnlyDiff:(value:unknown)=>!!value&&value===fixture.diff}));
vi.mock("./railway-exact-sha-http", async importOriginal => {
  const actual = await importOriginal<typeof import("./railway-exact-sha-http")>();
  return { ...actual, dispatchWebOnlyExactSha: (...args: Parameters<typeof actual.dispatchWebOnlyExactSha>) => {
    if (!fixture.dispatch) throw Error("TEST_TRANSPORT_NOT_CONFIGURED");
    return fixture.dispatch(...args);
  } };
});
vi.mock("./github-compatibility-evidence",()=>({isTrustedGitHubCompatibility:(value:unknown)=>!!value&&value===fixture.compatibility}));
vi.mock("./backup-recovery-evidence",()=>({collectKnownDevtestChecksum:async()=>null}));
vi.mock("./browser-oauth",()=>({
  isTrustedBrowserObservation:(value:unknown)=>value===fixture.railway,
  isTrustedBrowserWebHistory:(value:unknown)=>!!value&&value===fixture.history,
  isTrustedBrowserSavedConfiguration:(value:unknown)=>!!value&&value===fixture.projectSaved,
  async collectDevtestProjectObservations(credential: string, purpose?: string) {
    expect(credential).toBe("synthetic-project-token");
    if (purpose !== "active") fixture.projectReads++;
    return { railway: fixture.railway, history: fixture.history,
      settings: fixture.projectSettingFailure ? null : { dockerfileOverride: "VERIFIED_EXPECTED" },
      savedConfiguration: fixture.projectSaved ?? { status: "MATCH" } };
  },
}));
vi.mock("./https-health-collector",()=>({collectHttpsHealth:async()=>{fixture.healthReads++;return {status:"UNKNOWN",reason:"WEB_CONTENT_UNAUTHENTICATED",provenance:"UNVERIFIED",source:"HTTPS_COLLECTION",authorizedToDeploy:false}},collectDevtestWebSmoke:async()=>fixture.smoke,collectWebOnlySmoke:async()=>fixture.smoke,collectAuthenticatedWebSmoke:async(id:string,credential:{token:string})=>{fixture.appSmokeReads++;if(id!=='development-test'||credential.token!=='synthetic-app-session')throw Error('INVALID_SYNTHETIC_SESSION');return fixture.authSmoke},isTrustedDevtestWebSmoke:(value:unknown)=>!!value&&value===fixture.smoke,isTrustedAuthenticatedWebSmoke:(value:unknown)=>!!value&&value===fixture.authSmoke}));
// Only this test supplies a synthetic independent-recovery capability.
vi.mock("./devtest-recovery-plan",()=>({createDevtestRecoveryPlan:()=>fixture.recovery,isTrustedDevtestRecovery:(value:unknown)=>fixture.trustRecovery&&value===fixture.recovery}));
const servers:ReturnType<typeof createLocalStatusServer>[]=[],pass="synthetic-local-password-12345";
const dirs:string[]=[];
afterEach(async()=>{fixture.credentialRelease?.();fixture.railwayRelease?.();fixture.credentialRelease=null;fixture.railwayRelease=null;await Promise.all(servers.splice(0).map(server=>new Promise<void>(done=>server.close(()=>done()))));vi.useRealTimers();for(const dir of dirs.splice(0))if(dir.startsWith(resolve(process.cwd())+sep+'.web-approval-session-')||dir.startsWith(resolve(tmpdir())+sep+'barrels-catalog-lab-'))rmSync(dir,{recursive:true,force:true})});

async function setup(live=false, catalogMode?: "read-only" | "fake" | "standard-journal" | "pilot" | "project", html = "synthetic", configurePilot?: (config: Record<string, unknown>) => void, reuseProjectFile?: string, bootstrap = true, configureLive?: (options: LiveOptions) => void){
  const target=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==="development-test")!,now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+25000).toISOString(),candidate="a".repeat(40);
  fixture.projectReads=0;fixture.projectCredentialFailure='';fixture.projectSettingFailure=false;fixture.projectOutcomeUnknown=false;fixture.projectSaved=null;
  fixture.connected=true;fixture.storeCalls=0;fixture.githubReads=0;fixture.railwayReads=0;fixture.healthReads=0;fixture.credentialReads=0;fixture.appSessionReads=0;fixture.appSmokeReads=0;fixture.appSessionFailure='';fixture.trustRecovery=true;fixture.history=null;fixture.smoke=null;fixture.authSmoke=null;fixture.credentialWait=null;fixture.credentialRelease=null;fixture.railwayWait=null;fixture.railwayRelease=null;
  fixture.github={instanceId:target.id,status:"VERIFIED_SOURCE",repository:"BogdanCruceru/barrels-hub",ref:"refs/heads/codex/approval-no-self-20261030",sha:candidate,observedAt,expiresAt,approvedForRelease:false,authorizedToDeploy:false};
  fixture.railway={instanceId:target.id,projectId:target.projectId,environmentId:target.environmentId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:target.apiServiceId,id:"11111111-1111-1111-1111-111111111111",sha:"b".repeat(40),state:"SUCCESS"},web:{serviceId:target.webServiceId,id:"22222222-2222-2222-2222-222222222222",sha:"c".repeat(40),state:"SUCCESS"}}};
  fixture.recovery={provenance:"VERIFIED",targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,candidateSha:candidate,observedAt,expiresAt:new Date(now+120000).toISOString(),evidenceDigest:"d".repeat(64),webOnlyPolicy:{profile:"DEVTEST_WEB_ONLY",source:"PASS",files:"PASS",rollback:"PROVIDER_AVAILABLE"},checks:["backup_coverage","backup_integrity","object_storage","restore_test","schema_compatibility","web_configuration","recovery_and_rollback","health_verification"].map(id=>({id,status:"PASS"}))};
  const catalogEnabled = !!catalogMode;
  const dir = catalogEnabled ? mkdtempSync(join(tmpdir(), "barrels-catalog-lab-")) :
    mkdtempSync(join(resolve(process.cwd()), ".web-approval-session-"));
  dirs.push(dir);
  const file = reuseProjectFile ?? join(dir, catalogEnabled ? "catalog-lab.sqlite" : "synthetic.sqlite");
  let laboratory: DevtestApprovalStore | undefined;
  let serverOwnsLaboratory = false;
  const useLaboratory = catalogMode === "fake" || catalogMode === "read-only";
  const getStore = () => {
    fixture.storeCalls++;
    if (!useLaboratory) return new DevtestApprovalStore(file, catalogMode === "pilot" || catalogMode === "project" ? { newVersion: 5 } : undefined);
    serverOwnsLaboratory = true;
    return laboratory ??= DevtestApprovalStore.openCatalogLaboratory(file);
  };
  if (useLaboratory) laboratory = DevtestApprovalStore.openCatalogLaboratory(file);
  const readPending = (confirmed?: boolean): ReturnType<typeof readDevtestPendingOperations> => {
    if (!laboratory) return readDevtestPendingOperations(file, confirmed);
    const state = laboratory.readCatalogLaboratoryState();
    const { state: intentState, sha, expiresAt } = state.intent ?? {};
    const operations = state.id && state.baseline && state.createdAt && typeof intentState === "string" &&
      typeof sha === "string" && typeof expiresAt === "string" &&
      ["PREPARED_NOT_EXECUTED", "DISPATCH_RECORDED", "RECONCILIATION_REQUIRED"].includes(intentState) ? [{
        targetId: "development-test" as const, id: state.id, state: intentState, sha,
        createdAt: state.createdAt, approvalExpiresAt: expiresAt, baseline: { ...state.baseline, provenance: "LOCAL_UNVERIFIED" as const },
        dispatchAt: state.dispatchAt ?? undefined, providerDeploymentId: state.providerDeploymentId,
      }] : [];
    return { status: "AVAILABLE", operations, authorizedToDeploy: false };
  };
  const manifest = makeCatalogFixture("first").manifest;
  Object.assign(manifest, { sourceSha: candidate, baseline: { ...manifest.baseline, apiSha: "b".repeat(40), webSha: "c".repeat(40) } });
  manifest.candidate = { ...manifest.baseline, webSha: candidate };
  manifest.rollback = manifest.baseline;
  manifest.evidenceRefs.compatibility = "github-actions-42";
  manifest.ref = devtestCssCatalogRef;
  if (catalogEnabled) fixture.github.ref = devtestCssCatalogRef;
  const versioned = { revision: "f".repeat(40), reads: 0 };
  const catalog = createOperationalReleaseCatalog(async location => {
    versioned.reads++;
    return { ...location, revision: versioned.revision,
      contents: JSON.stringify({ version: 1, offers: [{ id: manifest.releaseId, manifest }] }) };
  });
  fixture.compatibility = { status: "VERIFIED", candidateRef: manifest.ref, candidateSha: candidate, apiSha: "b".repeat(40), coverage: ["CSS_ONLY"], runId: 42 };
  fixture.diff = { targetId: target.id, projectId: target.projectId, environmentId: target.environmentId,
    webServiceId: target.webServiceId, apiServiceId: target.apiServiceId, ref: manifest.ref, source: "GITHUB_API",
    status: "WEB_FILES_ONLY", baseSha: manifest.baseline.webSha, candidateSha: candidate, observedAt, expiresAt,
    reviewedBuildInputs: "MATCH", reviewedCiFiles: 0, passiveCss: "VERIFIED",
    apiSourceParity: "MATCH", apiSourceSha: manifest.baseline.apiSha, compatibility: fixture.compatibility,
    webBehavior: { status: "BEHAVIOR", categories: ["CSS"] }, authorizedToDeploy: false };
  if (catalogEnabled) Object.assign(fixture.recovery.webOnlyPolicy, { behavior: { status: "VERIFIED" } });
  const oauth={begin:async()=>"",close:()=>{fixture.connected=false},state:()=>fixture.connected?"CONNECTED" as const:"DISCONNECTED" as const,read:async()=>{fixture.railwayReads++;if(fixture.railwayWait)await fixture.railwayWait;return fixture.railway},readWebHistory:async()=>fixture.history};
  const fake=createExactShaHttpTestDouble({kind:"response",status:200,body:JSON.stringify({data:{serviceInstanceDeployV2:"33333333-3333-3333-3333-333333333333"}})});
  const credentials=async()=>{fixture.credentialReads++;if(fixture.credentialWait)await fixture.credentialWait;return "synthetic-project-token"};
  fixture.dispatch = null;
  const sends: Array<Parameters<typeof import("./railway-exact-sha-http").dispatchWebOnlyExactSha>[0]> = [];
  const config = { version: 1, offerId: manifest.releaseId, catalogRevision: versioned.revision,
    manifestDigest: releaseDigest(manifest), apiSha: manifest.baseline.apiSha, webBaselineSha: manifest.baseline.webSha,
    webCandidateSha: candidate, apiDeploymentId: fixture.railway.services.api.id, webDeploymentId: fixture.railway.services.web.id,
    expiresAt: new Date(now + 20_000).toISOString() };
  configurePilot?.(config);
  if (catalogMode === "pilot") fixture.dispatch = async (target, credential, revalidate) => {
    expect(await credential()).toBe("synthetic-project-token");
    expect(await revalidate()).toBe(true);
    expect(readDevtestPendingOperations(file).operations).toMatchObject([{ state: "DISPATCH_RECORDED", sha: candidate }]);
    sends.push(target);
    return { outcome: "UNKNOWN", reason: "PROVIDER_OUTCOME_NOT_VERIFIED",
      deploymentId: "33333333-3333-3333-3333-333333333333", authorizedToDeploy: false, retry: false };
  };
  if (catalogMode === "project") {
    fixture.railway.source = "RAILWAY_PROJECT_TOKEN";
    fixture.history = { prior: true, recent: [] };
    fixture.recovery.webOnlyPolicy.healthMechanism = "PUBLIC_TLS_SHELL_ASSET";
    fixture.dispatch = async (target, credential, authorize) => {
      expect(await credential()).toBe("synthetic-project-token");
      if (!await authorize()) return { outcome: "UNKNOWN", reason: "NOT_SENT", deploymentId: null, authorizedToDeploy: false, retry: false };
      expect(readDevtestPendingOperations(file).operations).toMatchObject([{ state: "DISPATCH_RECORDED", sha: candidate }]);
      sends.push(target);
      return { outcome: "UNKNOWN", reason: fixture.projectOutcomeUnknown ? "TIMEOUT_UNKNOWN" : "ACCEPTED_UNVERIFIED",
        deploymentId: fixture.projectOutcomeUnknown ? null : "33333333-3333-4333-8333-333333333333", authorizedToDeploy: false, retry: false };
    };
  }
  const options = catalogMode === "project" ? { enabled: true, fake, postSmoke: async () => fixture.authSmoke, devtestProjectWeb: true as const, projectCredentials: {
    acquire: async () => { throw Error("UNEXPECTED_DIALOG"); },
    acquireExisting: async () => { if (fixture.projectCredentialFailure) throw Error(fixture.projectCredentialFailure); return credentials(); },
    replace: async () => { throw Error("UNEXPECTED_REPLACEMENT"); }, remove: async () => { throw Error("UNEXPECTED_REMOVAL"); },
  } } : catalogMode === "pilot"
    ? { enabled: true, catalogPilot: readDevtestCatalogPilot(JSON.stringify(config)), projectCredentialCheck: async () => {} }
    : catalogMode === "read-only" ? { enabled: true, projectCredentialCheck: async () => { throw Error("LIVE_TRANSPORT_FORBIDDEN"); } } :
    live || catalogMode ? { enabled: true, fake, postSmoke: async () => fixture.authSmoke } : undefined;
  if (options) configureLive?.(options);
  const password = catalogMode === "project" ? "A".repeat(43) : pass;
  const server=createLocalStatusServer(password,html,undefined,oauth,catalogMode === "project" ? { strong: true } : undefined,getStore,readPending,credentials,options,
    undefined,catalogEnabled ? catalog : undefined);
  server.once("close",()=>{ if (!serverOwnsLaboratory) laboratory?.close(); });servers.push(server);await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));
  const address=server.address();if(!address||typeof address==="string")throw Error("BIND_INVALID");const host=`127.0.0.1:${address.port}`;
  const send=(path:string,method="GET",headers:Record<string,string>={})=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:"127.0.0.1",port:address.port,path,method,headers:{host,...headers}},res=>{let body="";res.on("data",chunk=>body+=chunk);res.on("end",()=>done({status:res.statusCode!,body,cookie:res.headers["set-cookie"]?.[0]?.split(";")[0]??""}))});req.on("error",fail);req.end()});
  const nav={"sec-fetch-site":"none","sec-fetch-mode":"navigate","sec-fetch-dest":"document",authorization:"Basic "+Buffer.from("operator:"+password).toString("base64")};const cookie=bootstrap ? (await send("/","GET",nav)).cookie : "";fixture.connected=catalogMode !== "project";
  const headers={"sec-fetch-site":"same-origin","sec-fetch-mode":"cors","sec-fetch-dest":"empty",cookie},postHeaders={...headers,origin:`http://${host}`,"x-update-manager-request":"1","content-length":"0"};
  return {candidate,now,file,fake,server,oauth,host,port:address.port,password,send,manifest,versioned,laboratory,sends,get:(path:string)=>send(path,"GET",headers),post:(path:string)=>send(path,"POST",postHeaders),headers,postHeaders};
}

describe("DevTest Web with a durable confirmation", () => {
  async function review(s: Awaited<ReturnType<typeof setup>>) {
    const catalog = await s.get("/release-catalog-operational");
    expect(catalog.status, catalog.body).toBe(200);
    const offer = JSON.parse(catalog.body).offers[0];
    const reply = await s.get("/web-only-oneclick?offer=" + offer.id);
    expect(reply.status, reply.body).toBe(200);
    return JSON.parse(reply.body);
  }
  const postReview = (s: Awaited<ReturnType<typeof setup>>, id: string, suffix = "") =>
    s.send("/web-only-oneclick" + suffix, "POST", { ...s.postHeaders, "x-update-manager-review": id });

  it("runs two reviews without OAuth or a timed session and fences exactly one send", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const s = await setup(false, "project");
    const reviewed = await review(s);
    expect(reviewed).toMatchObject({ ready: true, durableConfirmation: true, candidateSha: s.candidate });
    expect(fixture.githubReads).toBe(1);
    expect(fixture.projectReads).toBe(1);
    vi.setSystemTime(s.now + 50 * 60_000);
    const sent = await postReview(s, reviewed.reviewId);
    expect(sent.status, sent.body).toBe(200);
    expect(JSON.parse(sent.body)).toMatchObject({ state: "DISPATCH_RECORDED", operationId: expect.any(String) });
    expect(fixture.githubReads).toBe(2);
    expect(fixture.projectReads).toBe(2);
    expect(s.sends).toMatchObject([{ sha: s.candidate, serviceId: APPROVED_READ_ONLY_TARGETS[0]!.webServiceId }]);
    expect((await postReview(s, reviewed.reviewId)).status).toBe(403);
    expect(await review(s)).toMatchObject({ ready: false, stops: ["RECONCILIATION_REQUIRED"] });
    expect(s.sends).toHaveLength(1);
  });

  it("preserves confirmation across restart after a definite pre-send block", async () => {
    const s = await setup(false, "project");
    const reviewed = await review(s);
    fixture.projectCredentialFailure = "CREDENTIAL_VALIDATION_UNAVAILABLE";
    expect(JSON.parse((await postReview(s, reviewed.reviewId)).body))
      .toMatchObject({ state: "BLOCKED_BEFORE_SEND", confirmationRetained: true });
    expect(s.sends).toHaveLength(0);
    expect(readDevtestPendingOperations(s.file).operations).toHaveLength(0);
    await new Promise<void>(done => s.server.close(() => done()));
    const next = await setup(false, "project", undefined, undefined, s.file);
    const resumed = await review(next);
    expect(resumed).toMatchObject({ ready: true, alreadyConfirmed: true });
    expect(fixture.githubReads).toBe(0);
    expect(JSON.parse((await postReview(next, resumed.reviewId)).body)).toMatchObject({ state: "DISPATCH_RECORDED" });
    expect(fixture.githubReads).toBe(1);
    expect(next.sends).toHaveLength(1);
  });

  it("invalidates drift and allows an explicit cancellation of a retained confirmation", async () => {
    const s = await setup(false, "project");
    const reviewed = await review(s);
    s.versioned.revision = "e".repeat(40);
    expect(JSON.parse((await postReview(s, reviewed.reviewId)).body)).toMatchObject({ state: "BLOCKED_BEFORE_SEND", reason: "CONDITIONS_CHANGED" });
    const updated = await review(s);
    expect(updated).toMatchObject({ ready: true });
    fixture.projectCredentialFailure = "CREDENTIAL_VALIDATION_UNAVAILABLE";
    expect(JSON.parse((await postReview(s, updated.reviewId)).body)).toMatchObject({ confirmationRetained: true });
    const retained = await review(s);
    expect(JSON.parse((await postReview(s, retained.reviewId, "/cancel")).body)).toEqual(expect.objectContaining({ state: "CANCELLED" }));
    expect(s.sends).toHaveLength(0);
    expect(readDevtestPendingOperations(s.file).operations).toHaveLength(0);
  });

  it("reconciles an exact provider receipt without reopening OAuth or sending again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const s = await setup(false, "project"), baseline = { ...fixture.railway.services.web };
    const reviewed = await review(s);
    const sent = JSON.parse((await postReview(s, reviewed.reviewId)).body);
    expect(sent).toMatchObject({ state: "DISPATCH_RECORDED" });
    vi.setSystemTime(s.now + 2000);
    const observedAt = new Date().toISOString();
    const receipt = { id: "33333333-3333-4333-8333-333333333333", sha: s.candidate, status: "SUCCESS", createdAt: new Date(s.now + 1000).toISOString() };
    Object.assign(fixture.railway, { observedAt });
    Object.assign(fixture.railway.services.web, { id: receipt.id, sha: receipt.sha });
    fixture.history = { targetId: "development-test", projectId: fixture.railway.projectId, environmentId: fixture.railway.environmentId,
      serviceId: baseline.serviceId, source: "RAILWAY_PROJECT_TOKEN", provenance: "VERIFIED", observedAt, authorizedToDeploy: false,
      current: receipt, historyCoverage: "ORDERED_PREFIX", recent: [receipt, {
        id: baseline.id, sha: baseline.sha, status: "REMOVED", createdAt: new Date(s.now - 1000).toISOString(),
      }] };
    const expiresAt = new Date(Date.now() + 30_000).toISOString();
    fixture.smoke = { targetId: "development-test", source: "FIXED_HTTPS_TLS", status: "PUBLIC_WEB_SMOKE_OK", observedAt, expiresAt, authorizedToDeploy: false };
    fixture.authSmoke = { targetId: "development-test", source: "FIXED_HTTPS_APP_SESSION", status: "AUTHENTICATED_SMOKE_OK", observedAt, expiresAt, authorizedToDeploy: false };
    const result = await s.get("/web-only-result?id=" + sent.operationId);
    expect(result.status, result.body).toBe(200);
    expect(JSON.parse(result.body)).toMatchObject({ providerDisposition: "ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED",
      health: "SCOPED_CHECKS_VERIFIED", baselineProvenance: "PROVIDER_CORROBORATED" });
    const recorded = await s.post("/web-only-reconcile?id=" + sent.operationId);
    expect(recorded.status, recorded.body).toBe(200);
    expect(JSON.parse(recorded.body).state).toBe("VERIFIED_SUCCESS");
    expect(readDevtestPendingOperations(s.file).operations).toHaveLength(0);
    expect(s.sends).toHaveLength(1);
  });

  it("manages only the application credential of the selected instance on the protected local route", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const createAccess = () => ({
      status: vi.fn(async () => "SAVED" as const), forgetSession: vi.fn(), existingDevtestAccess: vi.fn(() => null),
      replace: vi.fn(async () => {}), remove: vi.fn(async () => {}), acquire: vi.fn(),
    });
    const devtest = createAccess(), client = createAccess(), commercial = createAccess();
    const s = await setup(false, "project", undefined, undefined, undefined, true, live => {
      live.appAccess = devtest;
      live.client = { enabled: true, appAccess: client };
      live.commercial = { enabled: true, appAccess: commercial };
    });
    vi.setSystemTime(s.now + 75*60_000);
    const status = await s.get("/client-app-session/status");
    expect(JSON.parse(status.body)).toMatchObject({ state: "SAVED", savedLoginAvailable: true, authorizedToDeploy: false });
    expect((await s.send("/commercial-app-session/replace","POST",{...s.postHeaders,origin:"http://example.invalid"})).status).toBe(403);
    expect((await s.post("/commercial-app-session/replace")).status).toBe(200);
    expect((await s.post("/client-app-session/remove")).status).toBe(200);
    expect(commercial.replace).toHaveBeenCalledOnce();
    expect(client.remove).toHaveBeenCalledOnce();
    expect(devtest.replace).not.toHaveBeenCalled();
    expect(devtest.remove).not.toHaveBeenCalled();
    expect(s.sends).toHaveLength(0);
  });

  it("resumes a journaled Railway deployment after a server restart and verifies it after more than 60 observations", async () => {
    const current = await setup(false, "project"), baseline = { ...fixture.railway.services.web };
    const { reviewId } = await review(current);
    const sent = JSON.parse((await postReview(current, reviewId)).body);
    expect(sent).toMatchObject({ state: "DISPATCH_RECORDED" });
    const [operation] = readDevtestPendingOperations(current.file).operations;
    expect(operation).toMatchObject({ id: sent.operationId, providerDeploymentId: expect.any(String) });
    const historical = { id: baseline.id, sha: baseline.sha, status: "SUCCESS", createdAt: new Date(current.now-1000).toISOString() };
    const setHistory = (deployment?: { id: string; sha: string; status: string; createdAt: string }, active = false) => {
      const observedAt = new Date().toISOString();
      fixture.railway.observedAt = observedAt;
      if (active && deployment) Object.assign(fixture.railway.services.web, { id: deployment.id, sha: deployment.sha });
      fixture.history = { targetId: "development-test", projectId: fixture.railway.projectId,
        environmentId: fixture.railway.environmentId, serviceId: baseline.serviceId, source: "RAILWAY_PROJECT_TOKEN",
        provenance: "VERIFIED", observedAt, authorizedToDeploy: false, historyCoverage: "ORDERED_PREFIX",
        current: active ? deployment : historical,
        recent: deployment ? [deployment, { ...historical, status: active ? "REMOVED" : "SUCCESS" }] : [historical] };
      const expiresAt = new Date(Date.now()+30_000).toISOString();
      fixture.smoke = { targetId: "development-test", source: "FIXED_HTTPS_TLS", status: "PUBLIC_WEB_SMOKE_OK", observedAt, expiresAt, authorizedToDeploy: false };
      fixture.authSmoke = { targetId: "development-test", source: "FIXED_HTTPS_APP_SESSION", status: "AUTHENTICATED_SMOKE_OK", observedAt, expiresAt, authorizedToDeploy: false };
    };
    setHistory();
    const beforeIndexing = await current.get("/web-only-result?id=" + operation!.id);
    expect(beforeIndexing.status, beforeIndexing.body).toBe(200);
    expect(JSON.parse(beforeIndexing.body)).toMatchObject({ awaitingProviderReceipt: true, health: "UNKNOWN" });
    expect(fixture.appSmokeReads).toBe(0);
    expect(current.sends).toHaveLength(1);
    await new Promise<void>(done => current.server.close(() => done()));

    const next = await setup(false, "project", readFileSync(resolve("../../tools/update-manager-browser/index.html"), "utf8"), undefined, current.file, false);
    const origin = "http://" + next.host;
    const browser = await chromium.launch({ executablePath: resolve("C:/Program Files/Google/Chrome/Application/chrome.exe"),
      chromiumSandbox: true, headless: true, timeout: 15_000 });
    try {
      const receipt = { id: operation!.providerDeploymentId!, sha: next.candidate, status: "BUILDING",
        createdAt: operation!.dispatchAt! };
      let reads = 0;
      const posts: string[] = [];
      const context = await browser.newContext({ httpCredentials: { username: "operator", password: next.password, origin }, serviceWorkers: "block" });
      await context.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (route.request().method() === "POST") posts.push(url.pathname);
        if (url.pathname === "/web-only-result") {
          expect(url.searchParams.get("id")).toBe(operation!.id);
          reads++;
          if (reads === 2) return route.fulfill({ status: 503, body: "RECONCILIATION_UNAVAILABLE" });
          setHistory(reads > 65 ? { ...receipt, status: "SUCCESS" } : receipt, reads > 65);
        }
        await route.continue();
      });
      const page = await context.newPage();
      await page.addInitScript(() => {
        const original = window.setTimeout.bind(window);
        Object.defineProperty(window,"setTimeout",{ value: (handler: TimerHandler, delay?: number, ...args: unknown[]) =>
          original(handler, delay === 5000 ? 10 : delay, ...args) });
      });
      await page.goto(origin + "/");
      await page.getByText("Actualizare instalată și verificată", { exact: true }).waitFor({ timeout: 20000 });
      expect(reads).toBeGreaterThan(65);
      expect(posts).toEqual(["/web-only-reconcile"]);
      expect(next.sends).toHaveLength(0);
      expect(fixture.railwayReads).toBe(0);
      expect(readDevtestPendingOperations(next.file, true)).toMatchObject({ operations: [],
        confirmed: [{ scope: "WEB_ONLY", sha: next.candidate, deploymentId: receipt.id }] });
    } finally { await browser.close(); }
  }, 35000);

  function setClosureBaseline(now: number) {
    const { api, web } = fixture.railway.services;
    fixture.history = { current: { id: web.id, sha: web.sha }, historyCoverage: "ORDERED_PREFIX",
      recent: [{ id: web.id, sha: web.sha, status: "SUCCESS", createdAt: new Date(now - 60_000).toISOString() }] };
    fixture.projectSaved = { status: "MATCH", staged: "EMPTY", deploymentsSettled: true,
      apiDeploymentId: api.id, apiSha: api.sha, webDeploymentId: web.id, webSha: web.sha };
  }

  async function createUncertain(s: Awaited<ReturnType<typeof setup>>) {
    const reviewed = await review(s);
    fixture.projectOutcomeUnknown = true;
    const sent = JSON.parse((await postReview(s, reviewed.reviewId)).body);
    expect(sent).toMatchObject({ state: "RECONCILIATION_REQUIRED", reason: "TIMEOUT_UNKNOWN" });
    setClosureBaseline(s.now);
    return sent.operationId as string;
  }

  function archiveRows(file: string) {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return ["approvals", "attempts", "web_dispatches", "web_baselines", "web_reconciliation_events"]
        .map(table => db.prepare("SELECT * FROM " + table).all());
    } finally { db.close(); }
  }

  const closurePath = (id: string) => "/web-only-supersede?id=" + id;
  const inspectClosure = async (s: Awaited<ReturnType<typeof setup>>, id: string) => {
    const response = await s.get("/web-only-result?id=" + id);
    expect(response.status, response.body).toBe(200);
    return JSON.parse(response.body);
  };
  const submitClosure = (s: Awaited<ReturnType<typeof setup>>, id: string, reviewId: string) =>
    s.send(closurePath(id), "POST", { ...s.postHeaders, "x-update-manager-review": reviewId });

  it("appends an audited closure with no timed confirmation, preserves every historical row and fences late evidence", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = await setup(false, "project"), id = await createUncertain(first);
    const original = archiveRows(first.file);
    expect((await first.post(closurePath(id))).status).toBe(403);
    const { administrativeReview } = await inspectClosure(first, id);
    expect(administrativeReview).toMatchObject({ webSha: "c".repeat(40), apiSha: "b".repeat(40) });
    expect(archiveRows(first.file)).toEqual(original);
    const beforeCloseReads = fixture.credentialReads;
    vi.setSystemTime(first.now + 50 * 60_000);
    const closed = await submitClosure(first, id, administrativeReview.reviewId);
    expect(closed.status, closed.body).toBe(200);
    expect(JSON.parse(closed.body)).toEqual({ state: "UNKNOWN_SUPERSEDED", operationId: id,
      installation: "NOT_STARTED", authorizedToDeploy: false });
    expect(fixture.credentialReads).toBe(beforeCloseReads + 1);
    expect(first.sends).toHaveLength(1);
    expect((await submitClosure(first, id, administrativeReview.reviewId)).status).toBe(403);
    expect(archiveRows(first.file)).toEqual(original);
    const db = new DatabaseSync(first.file, { readOnly: true });
    try {
      const row = db.prepare("SELECT * FROM devtest_web_supersessions").get();
      expect(row).toMatchObject({ attempt_id: id, disposition: "UNKNOWN_SUPERSEDED" });
      expect(JSON.parse(String(row?.proof_json))).toMatchObject({ candidateSha: first.candidate,
        source: "RAILWAY_PROJECT_TOKEN", operationId: id });
    } finally { db.close(); }

    await new Promise<void>(done => first.server.close(() => done()));
    const next = await setup(false, "project", undefined, undefined, first.file);
    setClosureBaseline(first.now);
    expect(readDevtestPendingOperations(next.file, true)).toMatchObject({
      status: "AVAILABLE", operations: [], confirmed: [],
    });
    const ready = await review(next);
    expect(ready).toMatchObject({ ready: true, candidateSha: next.candidate });
    fixture.history.recent.unshift({ id: "77777777-7777-7777-7777-777777777777", sha: next.candidate,
      status: "FAILED", createdAt: new Date(next.now).toISOString() });
    expect(JSON.parse((await postReview(next, ready.reviewId)).body)).toMatchObject({
      state: "BLOCKED_BEFORE_SEND", reason: "RAILWAY_HISTORY_CHANGED_AFTER_CLOSURE",
    });
    expect(next.sends).toHaveLength(0);
    expect(archiveRows(next.file)).toEqual(original);
  });

  it.each([
    ["historicul nu acoperă tentativa", () => { fixture.history.historyCoverage = "UNKNOWN"; }],
    ["există o instalare nouă", () => { fixture.history.recent.unshift({ status: "FAILED" }); }],
    ["există o operațiune Railway în curs", () => { fixture.projectSaved.deploymentsSettled = false; }],
    ["există modificări staged", () => { fixture.projectSaved.staged = "PRESENT"; }],
    ["API-ul nu mai este la baseline", () => { fixture.railway.services.api.sha = "d".repeat(40); }],
  ])("nu propune închiderea dacă %s", async (_reason, change) => {
    const s = await setup(false, "project"), id = await createUncertain(s);
    change();
    expect(await inspectClosure(s, id)).toMatchObject({ state: "RECONCILIATION_REQUIRED", administrativeReview: null });
    expect((await submitClosure(s, id, "0".repeat(64))).status).toBe(403);
    expect(s.sends).toHaveLength(1);
  });

  it("refuses a stale closure after explicit consent if Railway changed", async () => {
    const s = await setup(false, "project"), id = await createUncertain(s);
    const original = archiveRows(s.file), { administrativeReview } = await inspectClosure(s, id);
    const wrongOrigin = await s.send(closurePath(id), "POST", { ...s.postHeaders,
      origin: "http://example.invalid", "x-update-manager-review": administrativeReview.reviewId });
    expect(wrongOrigin.status).toBe(403);
    fixture.projectSaved.staged = "PRESENT";
    const blocked = await submitClosure(s, id, administrativeReview.reviewId);
    expect(blocked).toMatchObject({ status: 409, body: "DEVTEST_CLOSURE_CONDITIONS_CHANGED" });
    expect(archiveRows(s.file)).toEqual(original);
    expect(readDevtestPendingOperations(s.file).operations).toMatchObject([{ id, state: "RECONCILIATION_REQUIRED" }]);
    expect(s.sends).toHaveLength(1);
  });

  it("has no administrative closure for a Client Production Web attempt", async () => {
    const s = await setup(false, "project");
    setClosureBaseline(s.now);
    const { api, web } = fixture.railway.services;
    const baseline = { apiSha: api.sha, apiDeploymentId: api.id, webSha: web.sha, webDeploymentId: web.id };
    const storage = new DevtestApprovalStore(s.file, { newVersion: 5 });
    const sha = s.candidate, expires = Date.now() + 60_000, hash = "d".repeat(64);
    try {
      const { intentId, approvalId } = storage.recordWebOnlyOperation("client-production", sha, expires, hash, baseline);
      storage.claimWebOnlyIntent("client-production", intentId, approvalId, sha, hash, expires);
      storage.markWebOnlyUncertain("client-production", intentId);
      expect((await submitClosure(s, intentId, "0".repeat(64))).status).toBe(403);
      expect(readDevtestPendingOperations(s.file).operations).toMatchObject([
        { id: intentId, targetId: "client-production", state: "RECONCILIATION_REQUIRED" },
      ]);
      expect(s.sends).toHaveLength(0);
    } finally { storage.close(); }
  });

  it("uses one native confirmation per action and closes an uncertain operation from Chrome", async () => {
    const s = await setup(false, "project", readFileSync(resolve("../../tools/update-manager-browser/index.html"), "utf8"), undefined, undefined, false);
    const origin = "http://" + s.host;
    const browser = await chromium.launch({ executablePath: resolve("C:/Program Files/Google/Chrome/Application/chrome.exe"),
      chromiumSandbox: true, headless: true, timeout: 15_000 });
    try {
      const context = await browser.newContext({ httpCredentials: { username: "operator", password: s.password, origin }, serviceWorkers: "block" });
      await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage(), requests: string[] = [], confirmations: string[] = [];
      page.on("request", item => { if (item.method() === "POST") requests.push(new URL(item.url()).pathname); });
      page.on("dialog", async dialog => { confirmations.push(dialog.message()); await dialog.accept(); });
      await page.goto(origin + "/");
      await page.locator("#primary-target").selectOption("development-test");
      const option = page.locator("#primary-update option").filter({ hasText: s.manifest.title });
      await option.waitFor({ state: "attached" });
      await page.locator("#primary-update").selectOption(await option.getAttribute("value") ?? "");
      fixture.projectOutcomeUnknown = true;
      setClosureBaseline(s.now);
      await page.getByRole("button", { name: "Verifică oferta", exact: true }).click();
      await page.getByRole("button", { name: "Verifică rezultatul", exact: true }).first().waitFor();
      expect(confirmations).toHaveLength(1);
      expect(confirmations[0]).toContain(s.candidate);
      expect(requests.filter(path => path === "/web-only-oneclick")).toHaveLength(1);
      expect(requests).not.toContain("/web-only-oneclick/credential");
      expect(requests).not.toContain("/oauth/start");
      expect(requests).not.toContain("/oauth/devtest-config/start");
      expect(s.sends).toHaveLength(1);
      await page.getByRole("button", { name: "Verifică rezultatul", exact: true }).first().click({ timeout: 6000 });
      const close = page.getByRole("button", { name: "Închide operațiunea", exact: true });
      await close.click({ timeout: 6000 });
      await page.getByText("Operațiunea a fost închisă administrativ.", { exact: false }).first().waitFor({ timeout: 6000 });
      expect(confirmations).toHaveLength(2);
      expect(confirmations[1]).toContain("Rezultatul rămâne necunoscut");
      expect(requests.filter(path => path === "/web-only-supersede")).toHaveLength(1);
      expect(requests.filter(path => path === "/web-only-oneclick")).toHaveLength(1);
      expect(readDevtestPendingOperations(s.file, true)).toMatchObject({ operations: [], confirmed: [] });
      expect(s.sends).toHaveLength(1);
    } finally { await browser.close(); }
  }, 30_000);

  it("blocks missing project read scope and distinguishes a later uncertain send", async () => {
    const s = await setup(false, "project");
    fixture.projectSettingFailure = true;
    expect(await review(s)).toMatchObject({ ready: false, reason: "PROJECT_DOCKERFILE_OVERRIDE_UNVERIFIED" });
    expect(s.sends).toHaveLength(0);
    fixture.projectSettingFailure = false;
    const reviewed = await review(s);
    fixture.projectOutcomeUnknown = true;
    const sent = JSON.parse((await postReview(s, reviewed.reviewId)).body);
    expect(sent).toMatchObject({ state: "RECONCILIATION_REQUIRED", reason: "TIMEOUT_UNKNOWN" });
    expect(await review(s)).toMatchObject({ ready: false, reconcileId: sent.operationId });
    expect(s.sends).toHaveLength(1);
  });
});

describe("Catalog selection in the existing Web-only coordinator", () => {
  async function listing(s: Awaited<ReturnType<typeof setup>>) {
    const response = await s.get("/release-catalog-operational");
    expect(response.status, response.body).toBe(200);
    const { offers } = JSON.parse(response.body);
    expect(offers).toEqual([{ id: expect.stringMatching(/^catalog-[a-f0-9]{32}$/), title: s.manifest.title }]);
    return "/web-only-oneclick?offer=" + offers[0].id;
  }
  it("binds the opted-in offer to the existing one-click confirmation and exact dispatch", async () => {
    const s = await setup(false, "pilot");
    const path = await listing(s);
    expect((await s.get("/web-only-oneclick?target=development-test&selection=" + devtestCssCatalogSelection)).status).toBe(404);
    const review = JSON.parse((await s.get(path)).body);
    expect(review).toMatchObject({ ready: true, executionMode: "LIVE_DEVTEST_CONFIGURED", candidateSha: s.candidate });
    const h = { ...s.postHeaders, "x-update-manager-review": review.reviewId };
    expect((await s.send("/web-only-oneclick", "POST", h)).body).toBe("CREDENTIAL_UNAVAILABLE");
    const reviewed = JSON.parse((await s.get(path)).body);
    h["x-update-manager-review"] = reviewed.reviewId;
    expect((await s.send("/web-only-oneclick/credential", "POST", h)).status).toBe(200);
    expect(s.sends).toHaveLength(0);
    const sent = await s.send("/web-only-oneclick", "POST", h);
    expect(sent.status, sent.body).toBe(202);
    expect(s.sends).toEqual([{ targetId: "development-test", sha: s.candidate, projectId: fixture.railway.projectId,
      environmentId: fixture.railway.environmentId, serviceId: fixture.railway.services.web.serviceId }]);
    expect((await s.send("/web-only-oneclick", "POST", h)).status).toBe(403);
    expect(s.sends).toHaveLength(1);
    expect(JSON.parse((await s.get(path)).body)).toMatchObject({ ready: false, stops: ["RECONCILIATION_REQUIRED"] });
  });
  it.each([
    ["different catalog revision", { catalogRevision: "4".repeat(40) }],
    ["different manifest digest", { manifestDigest: "4".repeat(64) }],
    ["different deployment ID", { apiDeploymentId: "44444444-4444-4444-4444-444444444444" }],
    ["expired authorization", { expiresAt: "2020-01-01T00:00:00.000Z" }],
  ])("blocks %s before credentials or journaling", async (_label, change) => {
    const s = await setup(false, "pilot", undefined, config => Object.assign(config, change));
    const review = JSON.parse((await s.get(await listing(s))).body);
    expect(review).toMatchObject({ ready: false, reviewId: null, executionMode: "OFFLINE_ONLY" });
    expect(fixture.credentialReads).toBe(0);
    expect(fixture.storeCalls).toBe(0);
    expect(s.sends).toHaveLength(0);
  });
  it("blocks catalog drift after acquiring a scoped credential", async () => {
    const s = await setup(false, "pilot");
    const review = JSON.parse((await s.get(await listing(s))).body);
    const h = { ...s.postHeaders, "x-update-manager-review": review.reviewId };
    expect((await s.send("/web-only-oneclick/credential", "POST", h)).status).toBe(200);
    s.versioned.revision = "e".repeat(40);
    expect((await s.send("/web-only-oneclick", "POST", h)).status).not.toBe(202);
    expect(s.sends).toHaveLength(0);
    expect(fixture.storeCalls).toBe(0);
  });
  it("uses the established confirmation, v5 journal and sealed transport once", async () => {
    const s = await setup(false, "fake");
    const path = await listing(s);
    const response = await s.get(path);
    expect(response.status, response.body).toBe(200);
    const review = JSON.parse(response.body);
    expect(review).toMatchObject({ candidateSha: s.candidate, ready: true, executionMode: "OFFLINE_TEST_FAKE", authorizedToDeploy: false });
    expect((await s.post("/web-only-oneclick")).status).toBe(403);
    const headers = { ...s.postHeaders, "x-update-manager-review": review.reviewId };
    expect((await s.send("/web-only-oneclick/credential","POST",headers)).status).toBe(403);
    expect((await s.send("/web-only-approval","POST",headers)).status).toBe(403);
    const sent = await s.send("/web-only-oneclick","POST",headers);
    expect(sent.status, sent.body).toBe(202);
    expect(JSON.parse(sent.body)).toMatchObject({ outcome: "SIMULATED_UNVERIFIED", state: "DISPATCH_RECORDED", networkRequest: "NOT_SENT" });
    expect(s.laboratory?.readCatalogLaboratoryState()).toMatchObject({ dispatches: 1, providerDeploymentId: "33333333-3333-3333-3333-333333333333" });
    expect((await s.send("/web-only-oneclick","POST",headers)).status).toBe(403);
    const pending = JSON.parse((await s.get(path)).body);
    const { operationId } = JSON.parse(sent.body);
    expect(pending).toMatchObject({ ready: false, stops: ["RECONCILIATION_REQUIRED"], reconcileId: operationId });
    const result = await s.get("/web-only-result?id=" + operationId);
    expect(result.status, result.body).toBe(200);
    expect(JSON.parse(result.body)).toMatchObject({ state: "RECONCILIATION_REQUIRED", retry: "NEVER_AUTOMATIC",
      rollback: "REQUIRES_SEPARATE_AUTHORIZATION", executionMode: "OFFLINE_TEST_FAKE" });
    expect(s.laboratory?.readCatalogLaboratoryState().dispatches).toBe(1);
    expect(fixture.credentialReads).toBe(0);
  });
  it("keeps a catalog offer read-only when the real executor is configured", async () => {
    const s = await setup(false, "read-only");
    const path = await listing(s);
    expect(JSON.parse((await s.get(path)).body)).toMatchObject({ ready: false, reviewId: null, catalogStatus: "VERIFIED_READ_ONLY", executionMode: "OFFLINE_ONLY", stops: expect.arrayContaining(["REAL_EXECUTOR_DISABLED"]) });
    expect((await s.post("/web-only-oneclick")).status).toBe(403);
    expect((await s.post("/web-only-approval")).status).toBe(403);
    expect(fixture.storeCalls).toBe(0);
    expect(fixture.credentialReads).toBe(0);
  });
  it("renders a catalog offer in Chrome and sends only the opaque selection", async () => {
    const s = await setup(false, "read-only", readFileSync(resolve("../../tools/update-manager-browser/index.html"), "utf8"));
    const origin = "http://" + s.host;
    const browser = await chromium.launch({ executablePath: resolve("C:/Program Files/Google/Chrome/Application/chrome.exe"),
      chromiumSandbox: true, headless: true, timeout: 15_000 });
    try {
      const context = await browser.newContext({ httpCredentials: { username: "operator", password: pass, origin }, serviceWorkers: "block" });
      await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage();
      await page.goto(origin + "/");
      fixture.connected = true;
      await page.locator("#primary-target").selectOption("development-test");
      const option = page.locator("#primary-update option").filter({ hasText: s.manifest.title });
      await option.waitFor({ state: "attached" });
      await page.locator("#primary-update").selectOption(await option.getAttribute("value") ?? "");
      const observed = page.waitForRequest(request => request.url().includes("/web-only-oneclick?offer="));
      const button = page.getByRole("button", { name: "Verifică oferta", exact: true });
      await button.click();
      const request = await observed;
      expect(new URL(request.url()).search).toMatch(/^\?offer=catalog-[a-f0-9]{32}$/);
      await page.getByText("Compatibilitatea CSS pasiv a fost verificată. Instalarea reală din catalog este dezactivată.", { exact: false }).first().waitFor();
      expect(fixture.credentialReads).toBe(0);
    } finally { await browser.close(); }
  }, 30_000);
  it("rejects a changed catalog after selection and after review", async () => {
    const s = await setup(false, "fake");
    let path = await listing(s);
    s.versioned.revision = "e".repeat(40);
    const changed = await s.get(path);
    expect(changed).toMatchObject({ status: 409, body: "CATALOG_REVISION_CHANGED" });
    path = await listing(s);
    const review = JSON.parse((await s.get(path)).body);
    expect(review.ready).toBe(true);
    s.manifest.title = "Updated after review";
    expect((await s.send("/web-only-oneclick","POST",{ ...s.postHeaders, "x-update-manager-review": review.reviewId })).status).not.toBe(202);
    expect(s.laboratory?.readCatalogLaboratoryState().dispatches).toBe(0);
  });
  it.each([
    ["wrong-run", "CATALOG_CI_EVIDENCE_MISMATCH"],
    ["other-profile", "CATALOG_PASSIVE_CSS_UNVERIFIED"],
    ["other-baseline", "CATALOG_BASELINE_MISMATCH"],
    ["api-parity", "CATALOG_API_PARITY_UNVERIFIED"],
    ["build-inputs", "CATALOG_BUILD_INPUTS_UNVERIFIED"],
  ])("blocks catalog offers with %s and reports only the failed stage", async (problem, code) => {
    const s = await setup(false, "fake");
    const path = await listing(s);
    if (problem === "wrong-run") fixture.compatibility.runId = 43;
    if (problem === "other-profile") fixture.diff.webBehavior.categories.push("REACT_UI");
    if (problem === "other-baseline") fixture.railway.services.web.sha = "d".repeat(40);
    if (problem === "api-parity") fixture.diff.apiSourceParity = "UNKNOWN";
    if (problem === "build-inputs") fixture.diff.reviewedBuildInputs = "UNKNOWN";
    expect((await s.get(path)).body).toBe(code);
    expect(s.laboratory?.readCatalogLaboratoryState().dispatches).toBe(0);
  });
  it("blocks an already active candidate and invalid offer IDs", async () => {
    const s = await setup(false, "fake");
    const path = await listing(s);
    fixture.railway.services.web.sha = s.candidate;
    expect((await s.get(path)).body).toBe("CANDIDATE_ALREADY_ACTIVE");
    expect((await s.get("/web-only-oneclick?offer=catalog-" + "0".repeat(32))).body).toBe("SOURCE_NOT_APPROVED");
    expect(s.laboratory?.readCatalogLaboratoryState().dispatches).toBe(0);
  });
  it("rejects dispatch with a simulated transport and an ordinary journal", async () => {
    const s = await setup(false, "standard-journal");
    const path = await listing(s);
    const review = JSON.parse((await s.get(path)).body);
    expect(review.ready).toBe(true);
    const response = await s.send("/web-only-oneclick","POST", { ...s.postHeaders, "x-update-manager-review": review.reviewId });
    expect(response.body).toBe("LAB_JOURNAL_REQUIRED");
  });
});

describe("DevTest Web-only approval in one authenticated synthetic operator session",()=>{
  it("requires authenticated session, CSRF and independent recovery evidence",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;
    const {cookie: _cookie, ...anonymous}=s.postHeaders;expect((await s.send(path,'POST',anonymous)).status).toBe(401);
    expect((await s.send('/devtest-web-install','POST',anonymous)).status).toBe(401);
    expect((await s.send('/devtest-web-install','POST',{...s.postHeaders,origin:'http://evil.invalid'})).status).toBe(403);
    expect((await s.post('/devtest-web-install')).status).toBe(403);
    await s.get('/github-candidate');await s.get('/live-status/development-test');
    expect((await s.send(path,'POST',{...s.postHeaders,origin:'http://evil.invalid'})).status).toBe(403);
    fixture.trustRecovery=false;expect((await s.post(path)).status).toBe(403);expect(fixture.storeCalls).toBe(0);
    expect((await s.get('/devtest-web-preflight')).body).toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');
  });
  it("rejects a wrong target or source even when provider-shaped data claims verification",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;
    fixture.railway.projectId='wrong';await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(403);
    fixture.railway.projectId=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!.projectId;fixture.github.ref='refs/heads/unapproved';
    await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(403);expect(fixture.storeCalls).toBe(0);
  });
  it("retains equivalent refreshed proofs after 30 seconds, but revokes on changed deployment identity",async()=>{
    vi.useFakeTimers({toFake:['Date']});const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;
    await s.get('/github-candidate');await s.get('/live-status/development-test');let report=JSON.parse((await s.get('/devtest-web-preflight')).body);
    expect(report).toMatchObject({confirmationAvailable:true,operatorApproval:'UNKNOWN',authorizedToDeploy:false,api:'UNCHANGED'});
    const accepted=await s.post(path);expect(accepted.status).toBe(200);expect(JSON.parse(accepted.body)).toMatchObject({state:'PREPARED_NOT_EXECUTED',persisted:true,api:'UNCHANGED',authorizedToDeploy:false});expect((await s.post(path)).status).toBe(409);
    expect(readDevtestPendingOperations(s.file)).toMatchObject({status:'AVAILABLE',operations:[{state:'PREPARED_NOT_EXECUTED',sha:s.candidate}],authorizedToDeploy:false});
    report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report.operatorApproval).toBe('SESSION_CONFIRMED');
    vi.setSystemTime(s.now+31000);report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report.operatorApproval).toBe('UNKNOWN');
    for(const proof of [fixture.github,fixture.railway]){proof.observedAt=new Date(s.now+31000).toISOString();proof.expiresAt=new Date(s.now+56000).toISOString()}
    await s.get('/github-candidate');await s.get('/live-status/development-test');report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report).toMatchObject({operatorApproval:'SESSION_CONFIRMED',authorizedToDeploy:false});
    fixture.railway.services.web.id='44444444-4444-4444-4444-444444444444';await s.get('/live-status/development-test');report=JSON.parse((await s.get('/devtest-web-preflight')).body);expect(report.operatorApproval).toBe('UNKNOWN');expect(fixture.storeCalls).toBe(1);
  });
  it("keeps installation disabled, then revokes approval on target change or logout",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    const reads=[fixture.githubReads,fixture.railwayReads],disabled=await s.post('/devtest-web-install');expect(disabled.status).toBe(403);expect(JSON.parse(disabled.body)).toMatchObject({reason:'REAL_EXECUTOR_DISABLED',networkRequest:'NOT_SENT',authorizedToDeploy:false});expect([fixture.githubReads,fixture.railwayReads]).toEqual(reads);expect(fixture.credentialReads).toBe(0);
    expect(JSON.parse((await s.get('/devtest-web-result')).body)).toMatchObject({state:'PREPARED_NOT_EXECUTED',web:'UNKNOWN',api:'UNKNOWN',authorizedToDeploy:false});
    await s.get('/release-candidate-refs/client-production');expect(JSON.parse((await s.get('/devtest-web-preflight')).body).operatorApproval).toBe('UNKNOWN');
    expect((await s.post('/devtest-web-install')).status).toBe(403);expect((await s.post('/devtest-web-execute')).status).toBe(405);expect((await s.post('/logout')).status).toBe(200);expect((await s.get('/devtest-web-preflight')).status).toBe(401);expect(fixture.storeCalls).toBe(1);
  });
  it("requires a separate authenticated live confirmation and consumes it once with a sealed fake",async()=>{
    const s=await setup(true),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    expect(JSON.parse((await s.post('/devtest-web-install')).body).reason).toBe('LIVE_INSTALL_AUTHORIZATION_REQUIRED');
    expect((await s.send('/devtest-web-live-confirm','POST',{...s.postHeaders,origin:'http://evil.invalid'})).status).toBe(403);
    const confirmed=await s.post('/devtest-web-live-confirm');expect(confirmed.status).toBe(200);expect(JSON.parse(confirmed.body)).toMatchObject({state:'LIVE_INSTALL_CONFIRMED',authorizedToDeploy:false});
    expect((await s.post('/devtest-web-live-confirm')).status).toBe(409);
    const results=await Promise.all([s.post('/devtest-web-install'),s.post('/devtest-web-install')]);expect(results.filter(r=>r.status===202)).toHaveLength(1);
    const accepted=JSON.parse(results.find(r=>r.status===202)!.body);expect(accepted).toMatchObject({outcome:'SIMULATED_UNVERIFIED',state:'RECONCILIATION_REQUIRED',api:'UNCHANGED',authorizedToDeploy:false});
    expect(s.fake.calls()).toHaveLength(1);expect(fixture.credentialReads).toBe(1);expect(JSON.stringify(results)).not.toContain('synthetic-project-token');
    expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({state:'RECONCILIATION_REQUIRED'})]));
  });
  it("does not mutate if the operator connection closes while the credential prompt is pending",async()=>{
    const s=await setup(true);await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post('/devtest-web-approval?candidate='+s.candidate)).status).toBe(200);expect((await s.post('/devtest-web-live-confirm')).status).toBe(200);
    fixture.credentialWait=new Promise<void>(resolve=>{fixture.credentialRelease=resolve});
    const req=request({hostname:'127.0.0.1',port:s.port,path:'/devtest-web-install',method:'POST',headers:{host:s.host,...s.postHeaders}});req.on('error',()=>{});req.end();
    await vi.waitFor(()=>expect(fixture.credentialReads).toBe(1));req.destroy();await new Promise(done=>setTimeout(done,100));fixture.credentialRelease?.();fixture.credentialRelease=null;
    await vi.waitFor(()=>expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({state:'RECONCILIATION_REQUIRED'})])));
    await new Promise(done=>setTimeout(done,50));expect(s.fake.calls()).toHaveLength(0);
  });
  it("revokes when another candidate is selected through the existing release view",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    await s.get('/release-candidate-view?target=development-test&scope=WEB_ONLY&candidate='+'f'.repeat(40));
    expect(JSON.parse((await s.get('/devtest-web-preflight')).body).operatorApproval).toBe('UNKNOWN');expect(fixture.storeCalls).toBe(1);
  });
  it("rechecks authenticated Web and API observations without resolving an uncertain operation",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    const db=new DatabaseSync(s.file,{readOnly:true});let row:any;try{row=db.prepare('SELECT attempts.id, approvals.id AS approval_id, approvals.evidence_hash, approvals.expires_at FROM attempts JOIN approvals ON approvals.id=attempts.approval_id').get()}finally{db.close()}
    const writer=new DevtestApprovalStore(s.file);try{writer.claimDevtestWebIntent(row.id,row.approval_id,s.candidate,row.evidence_hash,Date.parse(row.expires_at));writer.recordDevtestWebReceipt(row.id,row.approval_id,s.candidate,row.evidence_hash,'33333333-3333-3333-3333-333333333333')}finally{writer.close()}
    fixture.railway.services.web.sha=s.candidate;fixture.railway.services.web.id='33333333-3333-3333-3333-333333333333';
    let report=JSON.parse((await s.get('/devtest-web-result')).body);expect(report).toMatchObject({state:'RECONCILIATION_REQUIRED',web:'OBSERVED_RECEIPT_MATCH_LOCAL_UNVERIFIED',api:'MATCHES_SESSION_APPROVED_BASELINE',health:'UNKNOWN',healthProvenance:'UNVERIFIED',smokeTests:'UNKNOWN',authorizedToDeploy:false});
    fixture.railway.services.api.sha='e'.repeat(40);report=JSON.parse((await s.get('/devtest-web-result')).body);expect(report.api).toBe('UNKNOWN');
    expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:row.id,state:'RECONCILIATION_REQUIRED'})]));
    await s.post('/logout');expect((await s.get('/devtest-web-result')).status).toBe(401);
  });
  it.each(['SUCCESS','FAILED'] as const)('requires an explicit CSRF-protected review to audit a simulated %s result',async outcome=>{
    const s=await setup();await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post('/devtest-web-approval?candidate='+s.candidate)).status).toBe(200);
    const db=new DatabaseSync(s.file,{readOnly:true});let row:any;try{row=db.prepare('SELECT attempts.id, approvals.id AS approval_id, approvals.evidence_hash, approvals.expires_at FROM attempts JOIN approvals ON approvals.id=attempts.approval_id').get()}finally{db.close()}
    const providerId='33333333-3333-3333-3333-333333333333',writer=new DevtestApprovalStore(s.file);try{writer.claimDevtestWebIntent(row.id,row.approval_id,s.candidate,row.evidence_hash,Date.parse(row.expires_at));writer.recordDevtestWebReceipt(row.id,row.approval_id,s.candidate,row.evidence_hash,providerId)}finally{writer.close()}
    const t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!,now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString();fixture.railway.observedAt=observedAt;fixture.railway.expiresAt=expiresAt;
    if(outcome==='SUCCESS'){fixture.railway.services.web.sha=s.candidate;fixture.railway.services.web.id=providerId;}
    fixture.history={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,current:{id:fixture.railway.services.web.id,sha:fixture.railway.services.web.sha},recent:[{id:providerId,sha:s.candidate,status:outcome,createdAt:observedAt}]};
    fixture.smoke={status:'PUBLIC_WEB_SMOKE_OK',source:'FIXED_HTTPS_TLS',targetId:t.id,observedAt,expiresAt,authorizedToDeploy:false};
    const review=await s.get('/devtest-web-result');expect(review.status).toBe(200);expect(JSON.parse(review.body)).toMatchObject({state:'RECONCILIATION_REQUIRED',reviewId:row.id,authorizedToDeploy:false});
    const path='/devtest-web-reconcile?id='+row.id;expect((await s.send(path,'POST',{...s.postHeaders,origin:'http://evil.invalid'})).status).toBe(403);
    const result=await s.post(path);expect(result.status).toBe(200);expect(JSON.parse(result.body)).toMatchObject({state:outcome==='SUCCESS'?'RECONCILIATION_REQUIRED':'RECONCILED_FAILURE',provenance:'LOCAL_AUDIT_ONLY',authorizedToDeploy:false,retry:'NEVER_AUTOMATIC'});
    expect(readDevtestPendingOperations(s.file).operations.length).toBe(outcome==='SUCCESS'?1:0);expect((await s.post(path)).status).toBe(403);expect(s.fake.calls()).toHaveLength(0);
  });
  it("supports read-only reconciliation after restart with an explicitly unverified local baseline",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    const db=new DatabaseSync(s.file,{readOnly:true});let row:any;try{row=db.prepare('SELECT attempts.id, approvals.id AS approval_id, approvals.evidence_hash, approvals.expires_at FROM attempts JOIN approvals ON approvals.id=attempts.approval_id').get()}finally{db.close()}
    const writer=new DevtestApprovalStore(s.file);try{writer.claimDevtestWebIntent(row.id,row.approval_id,s.candidate,row.evidence_hash,Date.parse(row.expires_at));writer.recordDevtestWebReceipt(row.id,row.approval_id,s.candidate,row.evidence_hash,'33333333-3333-3333-3333-333333333333')}finally{writer.close()}
    await new Promise<void>(done=>s.server.close(()=>done()));fixture.connected=true;fixture.railway.services.web.sha=s.candidate;fixture.railway.services.web.id='33333333-3333-3333-3333-333333333333';
    const restarted=createLocalStatusServer(pass,'synthetic',undefined,s.oauth,undefined,()=>{throw Error('READ_ONLY_TEST')},()=>readDevtestPendingOperations(s.file));servers.push(restarted);await new Promise<void>(done=>restarted.listen(0,'127.0.0.1',done));
    const address=restarted.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');const host=`127.0.0.1:${address.port}`;
    const read=(url:string,headers:Record<string,string>)=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:'127.0.0.1',port:address.port,path:url,headers:{host,...headers}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>done({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}))});req.on('error',fail);req.end()});
    const nav={'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')};const login=await read('/',nav);fixture.connected=true;
    const same={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',cookie:login.cookie};const url='/devtest-pending-result?id='+row.id;
    expect((await read(url,{...same,origin:'http://evil.invalid'})).status).toBe(403);
    const result=await read(url,same);expect(result.status).toBe(200);expect(JSON.parse(result.body)).toMatchObject({state:'RECONCILIATION_REQUIRED',baselineProvenance:'LOCAL_UNVERIFIED',web:'OBSERVED_RECEIPT_MATCH_LOCAL_UNVERIFIED',api:'MATCHES_DECLARED_BASELINE_UNVERIFIED',health:'UNKNOWN',authorizedToDeploy:false});
    fixture.railway.services.api.sha='e'.repeat(40);expect(JSON.parse((await read(url,same)).body).api).toBe('UNKNOWN');
    expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:row.id,state:'RECONCILIATION_REQUIRED'})]));
  });
  it.each(['development-test','client-production'] as const)('requires an independently authenticated baseline after a %s restart',async targetId=>{
    const s=await setup(true),t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===targetId)!,now=Date.now(),created=now-2000,dispatch=now-1000,expiry=now+30000,hash='d'.repeat(64),providerId='33333333-3333-3333-3333-333333333333';
    const baseline={apiSha:'b'.repeat(40),apiDeploymentId:'11111111-1111-1111-1111-111111111111',webSha:'c'.repeat(40),webDeploymentId:'22222222-2222-2222-2222-222222222222'};
    const writer=new DevtestApprovalStore(s.file,{newVersion:5});const operation=writer.recordWebOnlyOperation(targetId,s.candidate,expiry,hash,baseline,created);writer.claimWebOnlyIntent(targetId,operation.intentId,operation.approvalId,s.candidate,hash,expiry,dispatch);writer.recordWebOnlyReceipt(targetId,operation.intentId,operation.approvalId,s.candidate,hash,providerId);writer.close();
    await new Promise<void>(done=>s.server.close(()=>done()));fixture.connected=true;
    const observedAt=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString();
    fixture.railway={instanceId:targetId,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:baseline.apiDeploymentId,sha:baseline.apiSha,state:'SUCCESS'},web:{serviceId:t.webServiceId,id:providerId,sha:s.candidate,state:'SUCCESS'}}};
    fixture.history={targetId,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,current:{id:providerId,sha:s.candidate},recent:[{id:providerId,sha:s.candidate,status:'SUCCESS',createdAt:observedAt}]};
    fixture.smoke={targetId,source:'FIXED_HTTPS_TLS',status:'PUBLIC_WEB_SMOKE_OK',observedAt,expiresAt,authorizedToDeploy:false};fixture.authSmoke={targetId,source:'FIXED_HTTPS_APP_SESSION',status:'AUTHENTICATED_SMOKE_OK',observedAt,expiresAt,authorizedToDeploy:false};
    const restarted=createLocalStatusServer(pass,'synthetic',undefined,s.oauth,undefined,()=>new DevtestApprovalStore(s.file),()=>readDevtestPendingOperations(s.file),undefined,{enabled:true,fake:s.fake,postSmoke:async()=>fixture.authSmoke});servers.push(restarted);await new Promise<void>(done=>restarted.listen(0,'127.0.0.1',done));
    const address=restarted.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');const host=`127.0.0.1:${address.port}`;
    const send=(path:string,method:string,headers:Record<string,string>)=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:'127.0.0.1',port:address.port,path,method,headers:{host,...headers}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>done({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}))});req.on('error',fail);req.end()});
    const nav={'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')},login=await send('/','GET',nav);fixture.connected=true;
    const same={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',cookie:login.cookie},path='/web-only-result?id='+operation.intentId;
    expect((await send(path,'GET',{...same,origin:'http://evil.invalid'})).status).toBe(403);
    const reviewed=await send(path,'GET',same);expect(reviewed.status).toBe(200);expect(JSON.parse(reviewed.body)).toMatchObject({state:'RECONCILIATION_REQUIRED',baselineProvenance:'LOCAL_UNVERIFIED',reviewBlocker:'PRE_DISPATCH_BASELINE_NOT_INDEPENDENTLY_AUTHENTICATED',providerDisposition:'ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED',authenticatedSmoke:'VERIFIED',authorizedToDeploy:false});
    const post={...same,origin:`http://${host}`,'x-update-manager-request':'1','content-length':'0'},audit=await send('/web-only-reconcile?id='+operation.intentId,'POST',post);expect(audit.status).toBe(200);expect(JSON.parse(audit.body)).toMatchObject({state:'RECONCILIATION_REQUIRED',provenance:'LOCAL_AUDIT_ONLY',authorizedToDeploy:false});
    const check=new DevtestApprovalStore(s.file);try{expect(()=>check.recordWebOnlyOperation(targetId,s.candidate,Date.now()+30000,hash,baseline)).toThrow('INTENT_BLOCKED')}finally{check.close()}
    expect(s.fake.calls()).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
  });
  it.each([false,true])('requires a fresh authenticated session and review after restart with live mode %s',async live=>{
    const s=await setup(true),t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now(),created=now-3000,dispatch=now-2000,expiry=now+30000,hash='d'.repeat(64),providerId='33333333-3333-3333-3333-333333333333';
    const baseline={apiSha:'b'.repeat(40),apiDeploymentId:'11111111-1111-1111-1111-111111111111',webSha:'c'.repeat(40),webDeploymentId:'22222222-2222-2222-2222-222222222222'};
    const writer=new DevtestApprovalStore(s.file,{newVersion:5});const operation=writer.recordWebOnlyOperation(t.id,s.candidate,expiry,hash,baseline,created);writer.claimWebOnlyIntent(t.id,operation.intentId,operation.approvalId,s.candidate,hash,expiry,dispatch);writer.recordWebOnlyReceipt(t.id,operation.intentId,operation.approvalId,s.candidate,hash,providerId);writer.close();
    await new Promise<void>(done=>s.server.close(()=>done()));fixture.connected=true;
    const observedAt=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString();
    fixture.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:baseline.apiDeploymentId,sha:baseline.apiSha,state:'SUCCESS'},web:{serviceId:t.webServiceId,id:providerId,sha:s.candidate,state:'SUCCESS'}}};
    fixture.history={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,current:{id:providerId,sha:s.candidate},historyCoverage:'ORDERED_PREFIX',recent:[{id:providerId,sha:s.candidate,status:'SUCCESS',createdAt:observedAt},{id:baseline.webDeploymentId,sha:baseline.webSha,status:'REMOVED',createdAt:new Date(created-1000).toISOString()}]};
    fixture.smoke={targetId:t.id,source:'FIXED_HTTPS_TLS',status:'PUBLIC_WEB_SMOKE_OK',observedAt,expiresAt,authorizedToDeploy:false};fixture.authSmoke={targetId:t.id,source:'FIXED_HTTPS_APP_SESSION',status:'AUTHENTICATED_SMOKE_OK',observedAt,expiresAt,authorizedToDeploy:false};
    const restarted=createLocalStatusServer(pass,'synthetic',undefined,s.oauth,undefined,()=>new DevtestApprovalStore(s.file),()=>readDevtestPendingOperations(s.file),live?async()=>{fixture.credentialReads++;throw Error('MUST_NOT_DISPATCH')}:undefined,{enabled:live,projectCredentialCheck:async()=>{throw Error('MUST_NOT_DISPATCH')},appSession:async()=>{fixture.appSessionReads++;if(fixture.appSessionFailure)throw Object.assign(Error('APPLICATION_AUTH_UNAVAILABLE'),{diagnostic:fixture.appSessionFailure});return {token:'synthetic-app-session',userId:'11111111-1111-1111-1111-111111111111'}}});servers.push(restarted);await new Promise<void>(done=>restarted.listen(0,'127.0.0.1',done));
    const address=restarted.address();if(!address||typeof address==='string')throw Error('BIND_INVALID');const host=`127.0.0.1:${address.port}`;
    const send=(path:string,method:string,headers:Record<string,string>)=>new Promise<{status:number;body:string;cookie:string}>((done,fail)=>{const req=request({hostname:'127.0.0.1',port:address.port,path,method,headers:{host,...headers}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>done({status:res.statusCode!,body,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]??''}))});req.on('error',fail);req.end()});
    const path='/web-only-result?id='+operation.intentId,same={'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty'};expect((await send(path,'GET',same)).status).toBe(401);
    const nav={'sec-fetch-site':'none','sec-fetch-mode':'navigate','sec-fetch-dest':'document',authorization:'Basic '+Buffer.from('operator:'+pass).toString('base64')},login=await send('/','GET',nav);fixture.connected=true;
    const session={...same,cookie:login.cookie},post={...session,origin:`http://${host}`,'x-update-manager-request':'1','content-length':'0'};expect((await send('/web-only-install','POST',post)).status).toBe(403);expect((await send('/web-only-oneclick','POST',post)).status).toBe(403);fixture.history.historyCoverage='UNKNOWN';expect(JSON.parse((await send(path,'GET',session)).body)).toMatchObject({baselineProvenance:'LOCAL_UNVERIFIED',authenticatedSmoke:'UNKNOWN',appSessionDiagnostic:'SESSION_NOT_ATTEMPTED'});expect(fixture.appSessionReads).toBe(0);
    fixture.history.historyCoverage='ORDERED_PREFIX';
    for(const code of ['SESSION_VAULT_UNAVAILABLE','SESSION_DIALOG_UNAVAILABLE','SESSION_DIALOG_START_FAILED','SESSION_DIALOG_PROCESS_FAILED','SESSION_DIALOG_CANCELLED','SESSION_DIALOG_TIMEOUT','SESSION_DIALOG_INVALID_RESPONSE','SESSION_AUTH_UNAVAILABLE','SYNTHETIC_PRIVATE_FAILURE']){
      fixture.appSessionFailure=code;const failed=await send(path,'GET',session);expect(failed.status).toBe(200);expect(JSON.parse(failed.body)).toMatchObject({baselineProvenance:'PROVIDER_CORROBORATED',authenticatedSmoke:'UNKNOWN',appSessionDiagnostic:code==='SYNTHETIC_PRIVATE_FAILURE'?'SESSION_AUTH_UNAVAILABLE':code});expect(failed.body).not.toContain('SYNTHETIC_PRIVATE_FAILURE');
    }
    fixture.appSessionFailure='SESSION_DIALOG_START_FAILED';const originalRead=s.oauth.read;let reads=0;
    s.oauth.read=async()=>{if(++reads===2)throw Error('SYNTHETIC_PRIVATE_FAILURE');return originalRead()};
    const laterFailure=await send(path,'GET',session);expect(laterFailure.status).toBe(503);expect(laterFailure.body).toBe('SESSION_DIALOG_START_FAILED');s.oauth.read=originalRead;
    fixture.appSessionFailure='';const review=await send(path,'GET',session);expect(review.status).toBe(200);expect(JSON.parse(review.body)).toMatchObject({baselineProvenance:'PROVIDER_CORROBORATED',state:'RECONCILIATION_REQUIRED',authenticatedSmoke:'VERIFIED',appSessionDiagnostic:'SESSION_AVAILABLE',executionMode:live?'LIVE_DEVTEST_CONFIGURED':'OFFLINE_ONLY',authorizedToDeploy:false});
    expect(readDevtestPendingOperations(s.file).operations).toHaveLength(1);
    const url='/web-only-reconcile?id='+operation.intentId;
    expect((await send(url,'POST',{...post,origin:'http://evil.invalid'})).status).toBe(403);
    expect(JSON.parse((await send(url,'POST',post)).body)).toMatchObject({state:'VERIFIED_SUCCESS',provenance:'LOCAL_AUDIT_ONLY',authorizedToDeploy:false});
    expect(readDevtestPendingOperations(s.file).operations).toHaveLength(0);expect((await send(url,'POST',post)).status).toBe(403);expect(s.fake.calls()).toHaveLength(0);expect(fixture.credentialReads).toBe(0);expect(fixture.appSessionReads).toBe(11);expect(fixture.appSmokeReads).toBe(1);expect(JSON.stringify(review)).not.toContain('synthetic-app-session');
  });
  it('blocks simultaneous checks and reconciliation for the same recorded operation',async()=>{
    const s=await setup(true),t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==='development-test')!,now=Date.now(),hash='d'.repeat(64);
    const baseline={apiSha:'b'.repeat(40),apiDeploymentId:'11111111-1111-1111-1111-111111111111',webSha:'c'.repeat(40),webDeploymentId:'22222222-2222-2222-2222-222222222222'};
    const writer=new DevtestApprovalStore(s.file,{newVersion:5});const operation=writer.recordWebOnlyOperation(t.id,s.candidate,now+30000,hash,baseline,now-3000);writer.claimWebOnlyIntent(t.id,operation.intentId,operation.approvalId,s.candidate,hash,now+30000,now-2000);writer.recordWebOnlyReceipt(t.id,operation.intentId,operation.approvalId,s.candidate,hash,'33333333-3333-3333-3333-333333333333');writer.close();
    fixture.railwayWait=new Promise<void>(resolve=>{fixture.railwayRelease=resolve});const before=fixture.railwayReads,url='/web-only-result?id='+operation.intentId,first=s.get(url);
    await vi.waitFor(()=>expect(fixture.railwayReads).toBe(before+1));
    expect(await s.get(url)).toMatchObject({status:409,body:'RESULT_CHECK_IN_PROGRESS'});
    expect(await s.post('/web-only-reconcile?id='+operation.intentId)).toMatchObject({status:409,body:'RESULT_CHECK_IN_PROGRESS'});
    fixture.railwayRelease?.();fixture.railwayRelease=null;expect((await first).status).toBe(200);
    expect(s.fake.calls()).toHaveLength(0);expect(fixture.credentialReads).toBe(0);
    expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:operation.intentId,state:'DISPATCH_RECORDED'})]));
  });
  it("does not request Web health after the authenticated session is closed",async()=>{
    const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    const db=new DatabaseSync(s.file,{readOnly:true});let row:any;try{row=db.prepare('SELECT attempts.id, approvals.id AS approval_id, approvals.evidence_hash, approvals.expires_at FROM attempts JOIN approvals ON approvals.id=attempts.approval_id').get()}finally{db.close()}
    const writer=new DevtestApprovalStore(s.file);try{writer.claimDevtestWebIntent(row.id,row.approval_id,s.candidate,row.evidence_hash,Date.parse(row.expires_at))}finally{writer.close()}
    fixture.railwayWait=new Promise<void>(resolve=>{fixture.railwayRelease=resolve});const before=fixture.railwayReads,pending=s.get('/devtest-web-result');await vi.waitFor(()=>expect(fixture.railwayReads).toBe(before+1));
    expect((await s.post('/logout')).status).toBe(200);fixture.railwayRelease?.();fixture.railwayRelease=null;expect((await pending).status).toBe(409);expect(fixture.healthReads).toBe(0);
  });
  it("expires approval with recovery evidence and rejects an expired operator session",async()=>{
    vi.useFakeTimers({toFake:['Date']});const s=await setup(),path='/devtest-web-approval?candidate='+s.candidate;await s.get('/github-candidate');await s.get('/live-status/development-test');expect((await s.post(path)).status).toBe(200);
    vi.setSystemTime(s.now+120001);expect(JSON.parse((await s.get('/devtest-web-preflight')).body).operatorApproval).toBe('UNKNOWN');expect((await s.post(path)).status).toBe(403);
    vi.setSystemTime(s.now+15*60000+1);expect((await s.get('/devtest-web-preflight')).status).toBe(401);expect(fixture.storeCalls).toBe(1);
  });
});
