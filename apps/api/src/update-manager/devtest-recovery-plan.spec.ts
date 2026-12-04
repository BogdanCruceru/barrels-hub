import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
const trusted = vi.hoisted(() => ({ github: new WeakSet<object>(), railway: new WeakSet<object>(), diff: new WeakSet<object>(), history: new WeakSet<object>(), settings: new WeakSet<object>(), local: new WeakSet<object>(), smoke: new WeakSet<object>(), saved: new WeakSet<object>(), compatibility: new WeakSet<object>() }));
vi.mock('./github-compatibility-evidence', () => ({ isTrustedGitHubCompatibility: (v: unknown) => !!v && typeof v === 'object' && trusted.compatibility.has(v) }));
vi.mock("./github-candidate", () => ({ isTrustedGithubCandidate: (v: unknown) => !!v && typeof v === "object" && trusted.github.has(v), isTrustedDevtestWebDiff: (v: unknown) => !!v && typeof v === "object" && trusted.diff.has(v), isTrustedWebOnlyDiff: (v: unknown) => !!v && typeof v === "object" && trusted.diff.has(v) }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserSavedConfiguration: (v: unknown) => !!v && typeof v === "object" && trusted.saved.has(v), isTrustedBrowserObservation: (v: unknown) => !!v && typeof v === "object" && trusted.railway.has(v), isTrustedBrowserWebHistory: (v: unknown) => !!v && typeof v === "object" && trusted.history.has(v), isTrustedBrowserWebSettings: (v: unknown) => !!v && typeof v === "object" && trusted.settings.has(v) }));
vi.mock("./backup-recovery-evidence", async importOriginal => { const original=await importOriginal<typeof import("./backup-recovery-evidence")>(); return {...original,isKnownDevtestChecksum:(v:unknown)=>!!v&&typeof v==='object'&&trusted.local.has(v)}; });
vi.mock("./https-health-collector",()=>({isTrustedDevtestWebSmoke:(v:unknown)=>!!v&&typeof v==='object'&&trusted.smoke.has(v)}));
import { createDevtestRecoveryPlan, createWebOnlyRecoveryPlan, isTrustedDevtestRecovery } from "./devtest-recovery-plan";
import { bindDevtestOperatorApproval, confirmDevtestWebInstall, executeDevtestWebOnly, inspectDevtestWebOnly } from "./devtest-execution-coordinator";
import { DevtestApprovalStore } from "./devtest-approval-store";
import { classifyDevtestWebBehavior } from "./devtest-web-behavior";
import { createExactShaHttpTestDouble } from "./railway-exact-sha-http";
const t = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "development-test")!;
const now = new Date("2026-11-09T10:00:00.000Z"), sha = "a".repeat(40), digest = "b".repeat(64);
const item = () => ({ present: true as boolean | null, expectedSha256: digest as string | null, observedSha256: digest as string | null });
const backup = () => ({ instanceId: t.id, projectId: t.projectId, environmentId: t.environmentId, backupId: "synthetic", capturedAt: "2026-11-09T09:00:00.000Z", artifacts: { database: item(), files: item(), objectStorage: item(), auth: item(), manifest: item() }, restore: { instanceId: t.id, backupId: "synthetic", manifestSha256: digest, completedAt: "2026-11-09T09:30:00.000Z", isolated: true, outcome: "SUCCESS", coverage: { database: true, files: true, objectStorage: true, auth: true, vault: true } }, recoveryPlan: true, rollbackCompatible: true });
const wrap = (evidence: unknown, schema: unknown = true) => ({ candidateSha: sha, instanceId: t.id, projectId: t.projectId, environmentId: t.environmentId, observedAt: "2026-11-09T09:59:00.000Z", kind: "SIMULATED", backup: evidence, schemaCompatible: schema });
const check = (r: ReturnType<typeof createDevtestRecoveryPlan>, id: string) => r.checks.find(c => c.id === id)?.status;

function nativeFixture() {
  const time=new Date('2026-12-02T12:00:00.000Z'),observedAt=new Date(time.getTime()-1000).toISOString(),expiresAt=new Date(time.getTime()+20000).toISOString(),sessionExpiresAt=time.getTime()+60000,base='b'.repeat(40);
  const github:any={instanceId:t.id,repository:'BogdanCruceru/barrels-hub',ref:'refs/heads/codex/approval-no-self-20261030',sha,status:'VERIFIED_SOURCE',approvedForRelease:false,authorizedToDeploy:false,observedAt,expiresAt};
  const railway:any={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:'11111111-1111-4111-8111-111111111111',sha:'c'.repeat(40),state:'SUCCESS'},web:{serviceId:t.webServiceId,id:'22222222-2222-4222-8222-222222222222',sha:base,state:'SUCCESS'}}};
  const diff:any={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,baseSha:base,candidateSha:sha,ref:github.ref,status:'WEB_FILES_ONLY',staticReadinessMarkerOnly:false,staticIcons:{status:'VERIFIED',reason:'VERIFIED_PNG_ICONS'},reviewedBuildInputs:'MATCH',apiSourceParity:'MATCH',apiSourceSha:railway.services.api.sha,apiSourceDeploymentId:railway.services.api.id,source:'GITHUB_API',authorizedToDeploy:false,observedAt,expiresAt};
  const history:any={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',rollback:'PROVIDER_AVAILABILITY_ONLY',authorizedToDeploy:false,observedAt,expiresAt,current:{id:railway.services.web.id,sha:base,canRollback:true},previous:{id:'33333333-3333-4333-8333-333333333333',sha:'d'.repeat(40),createdAt:'2026-11-30T12:00:00.000Z'}};
  const settings:any={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',scope:'SERVICE_SETTINGS_ONLY',provenance:'VERIFIED',observedAt,expiresAt,preDeploy:'NONE',root:'ROOT',builder:'RAILPACK',dockerfile:'EXPECTED_SERVICE_PATH',dockerfileOverride:'ABSENT',configFile:'UNSET',authorizedToDeploy:false};
  const saved:any={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',observedAt,expiresAt,status:'MATCH',staged:'EMPTY',reasons:[],authorizedToDeploy:false,effectiveDeploymentConfiguration:'UNKNOWN',webDeploymentId:railway.services.web.id,webSha:base,apiDeploymentId:railway.services.api.id,apiSha:railway.services.api.sha};
  trusted.github.add(github);trusted.railway.add(railway);trusted.diff.add(diff);trusted.history.add(history);trusted.settings.add(settings);trusted.saved.add(saved);
  const context:any={github,railway,diff,history,settings,savedConfiguration:saved,selection:'source',sessionConnected:true,sessionExpiresAt};
  const input=()=>({targetId:t.id,shared:true,candidateSha:sha,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,expectedApiSha:railway.services.api.sha,expectedWebSha:base,intentId:undefined,claim:null,selection:'source',githubProof:github,railwayProof:railway,recoveryContext:context,localObservation:null,sessionExpiresAt,sessionConnected:context.sessionConnected});
  return {time,github,railway,diff,history,settings,saved,context,input,plan:()=>createDevtestRecoveryPlan(sha,null,time,null,context)};
}

describe('native configuration reuse and behavior evidence boundaries',()=>{
  it.each([false, true])('uses the request footprint policy, independently of optional passive CSS (css=%s)', async mixed => {
    const x = nativeFixture();
    x.diff.staticIcons = { status: 'NOT_STATIC', reason: 'UNSUPPORTED_CHANGE' };
    const file = { filename: 'apps/web/src/CreateRequestPage.tsx', status: 'modified', additions: 1, deletions: 1, patch: '@@ -1 +1 @@\n-old\n+setTitle(value.trim())' };
    x.diff.webBehavior = classifyDevtestWebBehavior(mixed ? [file, { ...file, filename: 'apps/web/src/layout.css', patch: '@@ -1 +1 @@\n-old\n+body { color: navy; }' }] : [file]);
    x.diff.passiveCss = mixed ? 'VERIFIED' : 'UNKNOWN';
    x.diff.compatibility = { status: 'VERIFIED', source: 'GITHUB_ACTIONS', candidateSha: sha, apiSha: x.railway.services.api.sha, observedAt: x.diff.observedAt, expiresAt: x.diff.expiresAt, coverage: ['CSS_ONLY','REQUEST_CREATION_BASIC_V1'], reportDigest: 'f'.repeat(64) };
    trusted.compatibility.add(x.diff.compatibility);
    expect(x.plan().webOnlyPolicy).toMatchObject({ recoveryStatus: 'SATISFIED', restore: 'NOT_TESTED', restorePolicy: 'DEVTEST_REQUEST_FORM_EXCEPTION', schema: 'UNCHANGED_API_REQUEST_CONTRACT', behavior: { recovery: 'REQUEST_FORM_EXISTING_API_WEB_ROLLBACK' } });
    const review = await inspectDevtestWebOnly(x.input(), null, x.time);
    expect(review.evidenceHash).toMatch(/^[a-f0-9]{64}$/); expect(review.stops).toContain('OPERATOR_APPROVAL_REQUIRED');
    x.diff.compatibility.coverage = ['CSS_ONLY'];
    expect(isTrustedDevtestRecovery(x.plan())).toBe(false);
  });
  function cssFixture() {
    const x = nativeFixture();
    x.diff.staticIcons = { status: 'NOT_STATIC', reason: 'UNSUPPORTED_CHANGE' };
    x.diff.webBehavior = classifyDevtestWebBehavior([{ filename: 'apps/web/src/layout.css', status: 'modified', additions: 1, deletions: 1, patch: '@@ -1 +1 @@\n-body { color: blue; }\n+body { color: navy; }' }]);
    x.diff.passiveCss = 'VERIFIED';
    x.diff.compatibility = { status: 'VERIFIED', source: 'GITHUB_ACTIONS', reason: 'COMPATIBILITY_CSS_ONLY_VERIFIED', candidateSha: sha, apiSha: x.railway.services.api.sha, observedAt: x.diff.observedAt, expiresAt: x.diff.expiresAt, coverage: ['CSS_ONLY'], reportDigest: 'f'.repeat(64) };
    trusted.compatibility.add(x.diff.compatibility);
    return x;
  }
  it('uses exact-SHA CI for passive CSS with independent Web rollback, never a database restore claim', async () => {
    const x = cssFixture(), plan = x.plan();
    expect(isTrustedDevtestRecovery(plan)).toBe(true);
    expect(plan.webOnlyPolicy).toMatchObject({ recoveryStatus: 'SATISFIED', restore: 'NOT_TESTED', restorePolicy: 'DEVTEST_PASSIVE_CSS_EXCEPTION', schema: 'UNCHANGED_PASSIVE_CSS', behavior: { status: 'VERIFIED', reportDigest: 'f'.repeat(64) } });
    const inspected = await inspectDevtestWebOnly(x.input(), null, x.time);
    expect(inspected.evidenceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(inspected.stops).not.toEqual(expect.arrayContaining(['WEB_COMPATIBILITY_UNVERIFIED', 'RESTORE_UNVERIFIED', 'BACKUP_UNVERIFIED']));
    expect(inspected.stops).toContain('OPERATOR_APPROVAL_REQUIRED');
    expect(inspected.networkRequest).toBe('NOT_SENT');
  });
  it.each([
    (x: any) => { x.diff.compatibility = { ...x.diff.compatibility }; },
    (x: any) => { x.diff.compatibility.apiSha = 'e'.repeat(40); },
    (x: any) => { x.diff.compatibility.candidateSha = 'e'.repeat(40); },
    (x: any) => { x.diff.compatibility.observedAt = new Date(x.time.getTime() + 1).toISOString(); },
    (x: any) => { x.diff.passiveCss = 'UNKNOWN'; },
    (x: any) => { x.diff.webBehavior = { ...x.diff.webBehavior, categories: ['REACT_UI'] }; },
    (x: any) => { x.history.current.canRollback = false; },
    (x: any) => { x.context.sessionExpiresAt = x.time.getTime(); },
  ])('keeps missing coverage, foreign/copied/future evidence, rollback and sessions blocked (case %#)', change => { const x = cssFixture(); change(x); expect(isTrustedDevtestRecovery(x.plan())).toBe(false); });
  it('reuses the migrated comparator plus Dockerfile proof beyond the legacy cutoff for eligible icons',async()=>{
    const x=nativeFixture(),plan=x.plan();expect(isTrustedDevtestRecovery(plan)).toBe(true);
    expect(plan.webOnlyPolicy).toMatchObject({configuration:'PASS',recoveryStatus:'SATISFIED',restore:'NOT_TESTED',restorePolicy:'DEVTEST_STATIC_ICONS_EXCEPTION',behavior:null});
    const inspection=await inspectDevtestWebOnly(x.input(),null,x.time);
    expect(inspection.evidenceHash).toMatch(/^[a-f0-9]{64}$/);expect(inspection.stops).not.toContain('WEB_CONFIGURATION_UNVERIFIED');expect(inspection.stops).not.toContain('WEB_COMPATIBILITY_UNVERIFIED');expect(inspection.stops).toContain('OPERATOR_APPROVAL_REQUIRED');expect(inspection.authorizedToDeploy).toBe(false);
  });
  it.each([
    (s:any)=>{s.projectId='wrong';},(s:any)=>{s.environmentId='wrong';},(s:any)=>{s.serviceId='wrong';},(s:any)=>{s.source='DECLARED';},
    (s:any)=>{s.status='MISMATCH';},(s:any)=>{s.staged='PRESENT';},(s:any)=>{s.reasons=['START_COMMAND'];},(s:any)=>{s.authorizedToDeploy=true;},
    (s:any)=>{s.webDeploymentId='wrong';},(s:any)=>{s.webSha='e'.repeat(40);},(s:any)=>{s.apiDeploymentId='wrong';},(s:any)=>{s.apiSha='e'.repeat(40);},
    (s:any)=>{s.expiresAt='2026-12-01T00:00:00.000Z';},(s:any)=>{s.effectiveDeploymentConfiguration='VERIFIED';},
  ])('rejects a mismatched, incomplete or stale native proof (case %#)',change=>{
    const x=nativeFixture();change(x.saved);expect(isTrustedDevtestRecovery(x.plan())).toBe(false);expect(x.plan().webOnlyPolicy?.configurationReasons).toContain('NATIVE_SAVED_CONFIGURATION_UNVERIFIED');
  });
  it('rejects copied JSON and keeps the override and build-input gates mandatory',()=>{
    const copied=nativeFixture();copied.context.savedConfiguration={...copied.saved};expect(isTrustedDevtestRecovery(copied.plan())).toBe(false);
    const override=nativeFixture();override.settings.dockerfileOverride='PRESENT';expect(override.plan().webOnlyPolicy?.configurationReasons).toContain('DOCKERFILE_SELECTION_UNVERIFIED');
    const build=nativeFixture();build.diff.reviewedBuildInputs='UNKNOWN';expect(build.plan().webOnlyPolicy?.configurationReasons).toContain('CANDIDATE_CONFIGURATION_DIFF_UNVERIFIED');
    const conflict=nativeFixture();conflict.settings.preDeploy='PRESENT';conflict.settings.root='OTHER';conflict.settings.builder='OTHER';expect(conflict.plan().webOnlyPolicy?.configurationReasons).toEqual(expect.arrayContaining(['PREDEPLOY_UNVERIFIED_OR_PRESENT','WEB_ROOT_UNVERIFIED_OR_UNSUPPORTED','WEB_BUILDER_UNVERIFIED_OR_UNSUPPORTED']));
  });
  it('never promotes ordinary behavior or local successful tests to compatibility evidence',async()=>{
    const x=nativeFixture();x.diff.staticIcons={status:'NOT_STATIC',reason:'UNSUPPORTED_CHANGE'};x.diff.webBehavior=classifyDevtestWebBehavior([{filename:'apps/web/src/Feature.tsx',status:'modified',additions:1,deletions:1,patch:'@@ -1 +1 @@\n-old\n+return <form onSubmit={save} />'}]);x.context.compatibility={status:'PASS',candidateSha:sha,apiSha:x.railway.services.api.sha};
    const plan=x.plan();expect(plan.webOnlyPolicy).toMatchObject({configuration:'PASS',recoveryStatus:'BLOCKED',behavior:{reason:'WEB_BEHAVIOR_TEST_EVIDENCE_MISSING',candidateSha:sha,apiSha:x.railway.services.api.sha,authorizedToDeploy:false}});expect(isTrustedDevtestRecovery(plan)).toBe(false);
    const inspection=await inspectDevtestWebOnly(x.input(),null,x.time);expect(inspection.stops).toContain('WEB_BEHAVIOR_TEST_EVIDENCE_MISSING');expect(inspection.evidenceHash).toBeNull();expect(inspection.networkRequest).toBe('NOT_SENT');
  });
  it('keeps active API changes, missing rollback and an expired session blocked',async()=>{
    const api=nativeFixture();api.railway.services.api.sha='e'.repeat(40);expect(isTrustedDevtestRecovery(api.plan())).toBe(false);
    const rollback=nativeFixture();rollback.history.current.canRollback=false;expect((await inspectDevtestWebOnly(rollback.input(),null,rollback.time)).stops).toContain('WEB_ROLLBACK_UNVERIFIED');
    const expired=nativeFixture();expired.context.sessionExpiresAt=expired.time.getTime();expired.context.sessionConnected=false;expect(isTrustedDevtestRecovery(expired.plan())).toBe(false);
  });
});
describe("DevTest integrated recovery release plan", () => {
  it("binds the candidate and target but never promotes declarations to evidence", () => {
    const r = createDevtestRecoveryPlan(sha, wrap(backup()), now);
    expect(r).toMatchObject({ candidateSha: sha, targetId: t.id, projectId: t.projectId, environmentId: t.environmentId, provenance: "UNVERIFIED", verdict: "BLOCKED", authorizedToDeploy: false });
    expect(r.checks.every(c => c.status === "UNKNOWN")).toBe(true);
    expect(JSON.stringify(r)).not.toContain(digest);
  });
  it("separates missing backup, invalid checksum, restore and schema", () => {
    const e = backup(); e.artifacts.database.present = false; e.artifacts.objectStorage.observedSha256 = "c".repeat(64);
    const r = createDevtestRecoveryPlan(sha, wrap({ ...e, restore: null }, false), now);
    expect(check(r, "backup_coverage")).toBe("BLOCKED"); expect(check(r, "backup_integrity")).toBe("BLOCKED"); expect(check(r, "object_storage")).toBe("BLOCKED"); expect(check(r, "restore_test")).toBe("UNKNOWN"); expect(check(r, "schema_compatibility")).toBe("BLOCKED"); expect(check(r, "web_configuration")).toBe("UNKNOWN");
  });
  it("blocks wrong identity, candidate and forged verified provenance", () => {
    for (const d of [{ ...wrap(backup()), projectId: "wrong" }, { ...wrap(backup()), candidateSha: "d".repeat(40) }, { ...wrap(backup()), kind: "VERIFIED" }, { ...wrap(backup()), verified: true }]) expect(createDevtestRecoveryPlan(sha, d, now).checks.every(c => c.status === "BLOCKED")).toBe(true);
    expect(isTrustedDevtestRecovery({provenance:"VERIFIED",checks:[]})).toBe(false);
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha, wrap(backup()), now))).toBe(false);
    const forged = { status: "MATCH", source: "LOCAL_FILE_BYTES_ONLY", observedAt: now.toISOString(), authorizedToDeploy: false };
    expect(createDevtestRecoveryPlan(sha, null, now, forged).localBackup).toBeNull();
  });
  it("keeps missing, stale and unverified restore data unknown", () => {
    const r = createDevtestRecoveryPlan(sha, { ...wrap({ ...backup(), restore: null }), observedAt: "2025-01-01T00:00:00.000Z" }, now);
    expect(check(r, "restore_test")).toBe("UNKNOWN"); expect(r.evidenceFreshness).toBe("STALE"); expect(r.provenance).toBe("UNVERIFIED"); expect(r.authorizedToDeploy).toBe(false);
    expect(createDevtestRecoveryPlan(sha, null, now).checks.every(c => c.status === "UNKNOWN")).toBe(true);
  });
  it.each(['MARKER','ICONS'] as const)("uses the fresh DevTest %s rollback policy without requiring a new dump", async kind => {
    const time=new Date('2026-11-12T12:00:00.000Z'), observedAt=new Date(time.getTime()-1000).toISOString(), expiresAt=new Date(time.getTime()+20000).toISOString(), sessionExpiresAt=time.getTime()+120000, ref='refs/heads/codex/approval-no-self-20261030', base='b'.repeat(40);
    const github={instanceId:t.id,repository:'BogdanCruceru/barrels-hub',ref,sha,status:'VERIFIED_SOURCE',approvedForRelease:false,authorizedToDeploy:false,observedAt,expiresAt};
    const railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:'11111111-1111-1111-1111-111111111111',sha:'c'.repeat(40),state:'SUCCESS'},web:{serviceId:t.webServiceId,id:'22222222-2222-2222-2222-222222222222',sha:base,state:'SUCCESS'}}};
    const diff={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,baseSha:base,candidateSha:sha,ref,status:'WEB_FILES_ONLY',staticReadinessMarkerOnly:kind==='MARKER',staticIcons:kind==='ICONS'?{status:'VERIFIED',reason:'VERIFIED_PNG_ICONS'}:undefined,reviewedBuildInputs:'MATCH',apiSourceParity:'MATCH',apiSourceSha:railway.services.api.sha,apiSourceDeploymentId:railway.services.api.id,source:'GITHUB_API',authorizedToDeploy:false,observedAt,expiresAt};
    const history={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',rollback:'PROVIDER_AVAILABILITY_ONLY',authorizedToDeploy:false,observedAt,expiresAt,current:{id:railway.services.web.id,sha:base,canRollback:true},previous:{id:'33333333-3333-3333-3333-333333333333',sha:'d'.repeat(40),createdAt:'2026-11-10T12:00:00.000Z'}};
    const settings={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',scope:'SERVICE_SETTINGS_ONLY',provenance:'VERIFIED',observedAt,expiresAt,preDeploy:'NONE',root:'ROOT',builder:'RAILPACK',dockerfile:'EXPECTED_SERVICE_PATH',dockerfileOverride:'ABSENT',configFile:'EXPECTED_SERVICE_FILE',authorizedToDeploy:false};
    const local={status:'MATCH',source:'LOCAL_FILE_BYTES_ONLY',observedAt,authorizedToDeploy:false};
    trusted.github.add(github);trusted.railway.add(railway);trusted.diff.add(diff);trusted.history.add(history);trusted.settings.add(settings);trusted.local.add(local);
    const context={github,railway,diff,history,settings,selection:'source',sessionConnected:true,sessionExpiresAt};
    const plan=createDevtestRecoveryPlan(sha,null,time,local,context), noDump=createDevtestRecoveryPlan(sha,null,time,null,context);
    expect(isTrustedDevtestRecovery(plan)).toBe(true);expect(isTrustedDevtestRecovery(noDump)).toBe(true);
    expect(plan).toMatchObject({provenance:'VERIFIED_DEVTEST_WEB_POLICY',authorizedToDeploy:false,webOnlyPolicy:{recoveryStatus:'SATISFIED',restore:'NOT_TESTED',storage:kind==='MARKER'?'EXCLUDED_DEVTEST_ACCEPTED':'NO_STORAGE_BEHAVIOR_CHANGE',schema:kind==='MARKER'?'UNCHANGED_STATIC_MARKER':'UNCHANGED_STATIC_ICONS',configuration:'PASS',postChecks:'UNKNOWN'}});
    if(kind==='ICONS'){expect(plan.storageExclusion).toBeNull();expect(check(plan,'object_storage')).toBe('NO_STORAGE_BEHAVIOR_CHANGE');expect(check(plan,'schema_compatibility')).toBe('NO_SCHEMA_CHANGE_STATIC_ICONS');}
    expect(check(plan,'backup_coverage')).toBe('EXEMPT_DEVTEST_WEB_ONLY');expect(check(plan,'backup_integrity')).toBe('HISTORICAL_LOCAL_CHECKSUM_MATCH');expect(check(plan,'restore_test')).toBe('EXEMPT_DEVTEST_WEB_ONLY');expect(check(noDump,'backup_integrity')).toBe('UNKNOWN');
    expect(noDump.evidenceDigest).toBe(plan.evidenceDigest);
    const mismatch={...local,status:'MISMATCH'};trusted.local.add(mismatch);
    const mismatchedDump=createDevtestRecoveryPlan(sha,null,time,mismatch,context);
    expect(check(mismatchedDump,'backup_integrity')).toBe('HISTORICAL_LOCAL_CHECKSUM_MISMATCH');expect(mismatchedDump.evidenceDigest).toBe(plan.evidenceDigest);
    const input={shared:true,targetId:t.id,candidateSha:sha,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,expectedApiSha:railway.services.api.sha,expectedWebSha:base,intentId:null,claim:null,selection:'source',githubProof:github,railwayProof:railway,recoveryContext:context,localObservation:null,sessionExpiresAt,sessionConnected:true};
    const inspection=await inspectDevtestWebOnly(input,null,time);
    expect(inspection.stops).not.toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');expect(inspection.stops).toContain('OPERATOR_APPROVAL_REQUIRED');expect(inspection).toMatchObject({authorizedToDeploy:false,networkRequest:'NOT_SENT'});expect(inspection.evidenceHash).toMatch(/^[a-f0-9]{64}$/);
    const root=resolve(process.cwd()),dir=mkdtempSync(join(root,'.um-static-policy-'));if(!dir.startsWith(root+sep+'.um-static-policy-'))throw Error('TEMP_INVALID');
    let store:DevtestApprovalStore|undefined;vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(time);
    try {
      store=new DevtestApprovalStore(join(dir,'synthetic.sqlite'),{newVersion:5});
      const baseline={apiSha:railway.services.api.sha,apiDeploymentId:railway.services.api.id,webSha:base,webDeploymentId:railway.services.web.id},approvalEnd=time.getTime()+60000;
      const operation=store.recordWebOnlyOperation(t.id,sha,approvalEnd,inspection.evidenceHash!,baseline,time.getTime());
      const operatorProof=bindDevtestOperatorApproval({id:operation.approvalId,sha,expiresAt:approvalEnd,evidenceHash:inspection.evidenceHash!},()=>true),approved={...input,intentId:operation.intentId,operatorProof};
      const credentials=vi.fn(async()=>'synthetic-only');
      const fake=createExactShaHttpTestDouble({kind:'response',status:200,body:JSON.stringify({data:{serviceInstanceDeployV2:'44444444-4444-4444-4444-444444444444'}})});
      expect(await executeDevtestWebOnly(approved,store,async()=>({githubProof:github,railwayProof:railway,recoveryContext:context,localObservation:null}),credentials,undefined,{enabled:true,fake})).toMatchObject({reason:'LIVE_INSTALL_AUTHORIZATION_REQUIRED',networkRequest:'NOT_SENT'});
      // The approval survives only an equivalent, newly authenticated snapshot;
      // a displayed old observation is never reused after its 30-second limit.
      const renewedTime=time.getTime()+31000,renewedAt=new Date(renewedTime-1000).toISOString(),renewedExpiry=new Date(renewedTime+20000).toISOString();vi.setSystemTime(renewedTime);
      const renewedGithub={...github,observedAt:renewedAt,expiresAt:renewedExpiry},renewedRailway={...railway,observedAt:renewedAt,expiresAt:renewedExpiry},renewedDiff={...diff,observedAt:renewedAt,expiresAt:renewedExpiry},renewedHistory={...history,observedAt:renewedAt,expiresAt:renewedExpiry},renewedSettings={...settings,observedAt:renewedAt,expiresAt:renewedExpiry};
      trusted.github.add(renewedGithub);trusted.railway.add(renewedRailway);trusted.diff.add(renewedDiff);trusted.history.add(renewedHistory);trusted.settings.add(renewedSettings);
      const renewedContext={...context,github:renewedGithub,railway:renewedRailway,diff:renewedDiff,history:renewedHistory,settings:renewedSettings},renewedInput={...approved,githubProof:renewedGithub,railwayProof:renewedRailway,recoveryContext:renewedContext};
      const renewed=await inspectDevtestWebOnly(renewedInput,store,new Date(renewedTime));expect(renewed.evidenceHash).toBe(inspection.evidenceHash);expect(renewed.operatorApproval).toBe('SESSION_CONFIRMED');
      const refresh=async()=>({githubProof:renewedGithub,railwayProof:renewedRailway,recoveryContext:renewedContext,localObservation:null});
      const confirmation=await confirmDevtestWebInstall(renewedInput,store,refresh);expect(confirmation).not.toBeNull();
      const sent=await executeDevtestWebOnly(renewedInput,store,refresh,credentials,confirmation!.capability,{enabled:true,fake});
      expect(sent).toMatchObject({outcome:'SIMULATED_UNVERIFIED',state:'DISPATCH_RECORDED',api:'UNCHANGED',authorizedToDeploy:false});
      expect(fake.calls()).toHaveLength(1);expect(JSON.parse(fake.calls()[0]!.body).variables).toEqual({serviceId:t.webServiceId,environmentId:t.environmentId,commitSha:sha});expect(credentials).not.toHaveBeenCalled();
      expect(await executeDevtestWebOnly(renewedInput,store,refresh,credentials,confirmation!.capability,{enabled:true,fake})).toMatchObject({reason:'LIVE_INSTALL_AUTHORIZATION_REQUIRED'});expect(fake.calls()).toHaveLength(1);
    } finally {store?.close();vi.useRealTimers();rmSync(dir,{recursive:true,force:true});}
    const noPrior={...history,previous:null};trusted.history.add(noPrior);
    const wrongPrior={...history,previous:{...history.previous,id:history.current.id}};trusted.history.add(wrongPrior);
    const changedPrior={...history,previous:{...history.previous,id:'44444444-4444-4444-4444-444444444444'}};trusted.history.add(changedPrior);
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,history:changedPrior}).evidenceDigest).not.toBe(plan.evidenceDigest);
    const noRollback={...history,current:{...history.current,canRollback:false}};trusted.history.add(noRollback);
    const staleHistory={...history,expiresAt:new Date(time.getTime()-1).toISOString()};trusted.history.add(staleHistory);
    const badConfig={...settings,dockerfile:'OTHER_SERVICE_PATH'};trusted.settings.add(badConfig);
    const staleConfig={...settings,expiresAt:new Date(time.getTime()-1).toISOString()};trusted.settings.add(staleConfig);
    const unsafeDiff={...diff,staticReadinessMarkerOnly:false,staticIcons:{status:'NOT_STATIC',reason:'UNSUPPORTED_CHANGE'}};trusted.diff.add(unsafeDiff);
    const blockedDiff={...diff,status:'BLOCKED'};trusted.diff.add(blockedDiff);
    const expiredGithub={...github,expiresAt:new Date(time.getTime()-1).toISOString()};trusted.github.add(expiredGithub);
    const expiredRailway={...railway,expiresAt:new Date(time.getTime()-1).toISOString()};trusted.railway.add(expiredRailway);
    const wrongRailway={...railway,projectId:'wrong'};trusted.railway.add(wrongRailway);
    for(const bad of [{history:noPrior},{history:wrongPrior},{history:noRollback},{history:staleHistory},{settings:badConfig},{settings:staleConfig},{diff:unsafeDiff},{diff:blockedDiff},{diff:{...diff}},{github:expiredGithub},{railway:expiredRailway},{railway:wrongRailway}])expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha,null,time,local,{...context,...bad}))).toBe(false);
    expect(createWebOnlyRecoveryPlan('client-production',sha,time,local,context)).toMatchObject({provenance:'UNVERIFIED',webOnlyPolicy:{profile:'CLIENT_WEB_ONLY_STRICT'},authorizedToDeploy:false});
    const commercial = createWebOnlyRecoveryPlan("commercial", sha, time, local, context);
    expect(commercial).toMatchObject({
      targetId: "commercial", provenance: "UNVERIFIED", authorizedToDeploy: false, verdict: "BLOCKED",
      expiresAt: null, evidenceDigest: null,
      webOnlyPolicy: { recoveryStatus: "BLOCKED", source: "UNKNOWN", rollback: "UNKNOWN" },
    });
    expect(isTrustedDevtestRecovery(commercial)).toBe(false);
  });
  it("projects only fresh authenticated DevTest Web-only evidence and never invents restore or configuration proof", () => {
    const observedAt="2026-11-09T09:59:59.000Z", expiresAt="2026-11-09T10:00:20.000Z", sessionExpiresAt=Date.parse(expiresAt), ref="refs/heads/codex/approval-no-self-20261030", base="b".repeat(40);
    const github={instanceId:t.id,repository:"BogdanCruceru/barrels-hub",ref,sha,status:"VERIFIED_SOURCE",approvedForRelease:false,authorizedToDeploy:false,observedAt,expiresAt};
    const railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:"11111111-1111-1111-1111-111111111111",sha:"c".repeat(40),state:"SUCCESS"},web:{serviceId:t.webServiceId,id:"22222222-2222-2222-2222-222222222222",sha:base,state:"SUCCESS"}}};
    const diff={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,baseSha:base,candidateSha:sha,ref,status:"WEB_FILES_ONLY",source:"GITHUB_API",authorizedToDeploy:false,observedAt,expiresAt};
    const history={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",rollback:"PROVIDER_AVAILABILITY_ONLY",authorizedToDeploy:false,observedAt,expiresAt,current:{id:railway.services.web.id,sha:base,canRollback:true},previous:{id:"33333333-3333-3333-3333-333333333333",sha:"d".repeat(40),createdAt:"2026-11-08T09:00:00.000Z"}};
    trusted.github.add(github);trusted.railway.add(railway);trusted.diff.add(diff);trusted.history.add(history);
    const context={github,railway,diff,history,selection:"source",sessionConnected:true,sessionExpiresAt};
    const plan=createDevtestRecoveryPlan(sha,null,now,null,context);
    expect(plan.webOnlyPolicy).toMatchObject({profile:"DEVTEST_WEB_ONLY",source:"PASS",files:"PASS",sourceConfiguration:"UNKNOWN",rollback:"PROVIDER_AVAILABLE",restore:"NOT_TESTED",schema:"UNKNOWN",configuration:"UNKNOWN",postChecks:"UNKNOWN",verdict:"BLOCKED",authorizedToDeploy:false});
    expect(isTrustedDevtestRecovery(plan)).toBe(false);
    expect(createDevtestRecoveryPlan(sha,null,now,null,{...context,railway:{...railway,instanceId:"client-production"}}).webOnlyPolicy).toMatchObject({source:"UNKNOWN",files:"UNKNOWN",rollback:"UNKNOWN",verdict:"BLOCKED"});
    expect(createDevtestRecoveryPlan(sha,null,new Date(sessionExpiresAt+1),null,context).webOnlyPolicy).toMatchObject({source:"UNKNOWN",files:"UNKNOWN",rollback:"UNKNOWN",verdict:"BLOCKED"});
    const contradictory={...diff,baseSha:"d".repeat(40)};trusted.diff.add(contradictory);
    expect(createDevtestRecoveryPlan(sha,null,now,null,{...context,diff:contradictory}).webOnlyPolicy?.files).toBe("UNKNOWN");
    const unsafe={...diff,status:"BLOCKED"};trusted.diff.add(unsafe);
    expect(createDevtestRecoveryPlan(sha,null,now,null,{...context,diff:unsafe}).webOnlyPolicy?.files).toBe("BLOCKED");
  });
  it("binds the DevTest static-Web exception to fresh provider evidence and revalidates before dispatch", async () => {
    const time=new Date('2026-11-10T12:00:00.000Z'),observedAt=new Date(time.getTime()-1000).toISOString(),expiresAt=new Date(time.getTime()+20000).toISOString(),sessionExpiresAt=time.getTime()+25000,ref='refs/heads/codex/approval-no-self-20261030',base='b'.repeat(40);
    const github={instanceId:t.id,repository:'BogdanCruceru/barrels-hub',ref,sha,status:'VERIFIED_SOURCE',approvedForRelease:false,authorizedToDeploy:false,observedAt,expiresAt};
    const railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:'11111111-1111-1111-1111-111111111111',sha:'c'.repeat(40),state:'SUCCESS'},web:{serviceId:t.webServiceId,id:'22222222-2222-2222-2222-222222222222',sha:base,state:'SUCCESS'}}};
    const diff={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,baseSha:base,candidateSha:sha,ref,status:'WEB_FILES_ONLY',staticReadinessMarkerOnly:true,source:'GITHUB_API',authorizedToDeploy:false,observedAt,expiresAt};
    const history={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',rollback:'PROVIDER_AVAILABILITY_ONLY',authorizedToDeploy:false,observedAt,expiresAt,current:{id:railway.services.web.id,sha:base,canRollback:true},previous:{id:'33333333-3333-3333-3333-333333333333',sha:'d'.repeat(40),createdAt:'2026-11-09T09:00:00.000Z'}};
    const local={status:'MATCH',source:'LOCAL_FILE_BYTES_ONLY',observedAt,authorizedToDeploy:false};
    const settings={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',scope:'SERVICE_SETTINGS_ONLY',provenance:'VERIFIED',observedAt,expiresAt,preDeploy:'NONE',root:'ROOT',builder:'RAILPACK',dockerfile:'EXPECTED_SERVICE_PATH',dockerfileOverride:'ABSENT',configFile:'EXPECTED_SERVICE_FILE',authorizedToDeploy:false};
    trusted.github.add(github);trusted.railway.add(railway);trusted.diff.add(diff);trusted.history.add(history);trusted.local.add(local);trusted.settings.add(settings);
    const context={github,railway,diff,history,settings,selection:'source',sessionConnected:true,sessionExpiresAt};
    const plan=createDevtestRecoveryPlan(sha,null,time,local,context);
    expect(isTrustedDevtestRecovery(plan)).toBe(true);expect(Object.isFrozen(plan)).toBe(true);expect(Object.isFrozen(plan.checks)).toBe(true);
    expect(plan).toMatchObject({provenance:'VERIFIED_DEVTEST_WEB_POLICY',verdict:'BLOCKED',authorizedToDeploy:false,webOnlyPolicy:{recoveryStatus:'SATISFIED',restore:'NOT_TESTED',restorePolicy:'DEVTEST_WEB_ONLY_EXCEPTION',storage:'EXCLUDED_DEVTEST_ACCEPTED',schema:'UNCHANGED_STATIC_MARKER',configuration:'PASS',postChecks:'UNKNOWN'}});
    expect(check(plan,'backup_coverage')).toBe('EXEMPT_DEVTEST_WEB_ONLY');expect(check(plan,'backup_integrity')).toBe('HISTORICAL_LOCAL_CHECKSUM_MATCH');expect(check(plan,'restore_test')).toBe('EXEMPT_DEVTEST_WEB_ONLY');
    const forgedLocal=createDevtestRecoveryPlan(sha,null,time,{...local},context);expect(forgedLocal.localBackup).toBeNull();expect(check(forgedLocal,'backup_integrity')).toBe('UNKNOWN');
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha,null,time,local,{...context,railway:{...railway,instanceId:'client-production'}}))).toBe(false);
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha,null,new Date(time.getTime()+31_000),local,context))).toBe(false);
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha,wrap(backup()),time,local,context))).toBe(false);
    const marked={...diff,staticReadinessMarkerOnly:true};trusted.diff.add(marked);
    const compatible=createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings});
    expect(check(compatible,'web_configuration')).toBe('PASS');expect(compatible.webOnlyPolicy).toMatchObject({configuration:'PASS',postChecks:'UNKNOWN',restore:'NOT_TESTED'});expect(compatible.authorizedToDeploy).toBe(false);
    const unsupportedBuilder={...settings,builder:'DOCKERFILE'};trusted.settings.add(unsupportedBuilder);
    expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:unsupportedBuilder}),'web_configuration')).toBe('UNKNOWN');
    const redactedOverride={...settings,dockerfile:'UNSET',dockerfileOverride:'PRESENT'};trusted.settings.add(redactedOverride);
    expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:redactedOverride}),'web_configuration')).toBe('UNKNOWN');
    // A provider-attested value is bound to the active Web deployment.
    const verifiedOverride={...settings,scope:'SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE',dockerfile:'UNSET',dockerfileOverride:'VERIFIED_EXPECTED',overrideDeploymentId:railway.services.web.id,overrideDeploymentSha:railway.services.web.sha};trusted.settings.add(verifiedOverride);
    const overridePlan=createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:verifiedOverride});
    expect(check(overridePlan,'web_configuration')).toBe('PASS');expect(overridePlan.evidenceDigest).not.toBe(compatible.evidenceDigest);
    expect(overridePlan.webOnlyPolicy?.configurationReasons).toEqual([]);
    // A historical dump is informational; the current static-Web policy still
    // requires authenticated source, history and configuration independently.
    const noBackup=createDevtestRecoveryPlan(sha,null,time,null,{...context,diff:marked,settings:verifiedOverride});
    expect(noBackup).toMatchObject({provenance:'VERIFIED_DEVTEST_WEB_POLICY',webOnlyPolicy:{recoveryStatus:'SATISFIED',configuration:'PASS',restore:'NOT_TESTED'},authorizedToDeploy:false});
    expect(check(noBackup,'web_configuration')).toBe('PASS');expect(isTrustedDevtestRecovery(noBackup)).toBe(true);expect(check(noBackup,'backup_integrity')).toBe('UNKNOWN');
    const noBackupInput={shared:true,targetId:t.id,candidateSha:sha,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,expectedApiSha:railway.services.api.sha,expectedWebSha:base,intentId:null,claim:null,selection:'source',githubProof:github,railwayProof:railway,recoveryContext:{...context,diff:marked,settings:verifiedOverride},localObservation:null,sessionExpiresAt,sessionConnected:true};
    const noBackupInspection=await inspectDevtestWebOnly(noBackupInput,null,time);
    expect(noBackupInspection.stops).not.toContain('WEB_CONFIGURATION_UNVERIFIED');expect(noBackupInspection.stops).not.toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');expect(noBackupInspection.stops).toContain('OPERATOR_APPROVAL_REQUIRED');expect(noBackupInspection).toMatchObject({authorizedToDeploy:false,networkRequest:'NOT_SENT'});expect(noBackupInspection.evidenceHash).toMatch(/^[a-f0-9]{64}$/);
    const genericDiff={...marked,staticReadinessMarkerOnly:false,reviewedBuildInputs:'MATCH',apiSourceParity:'MATCH',apiSourceSha:railway.services.api.sha,apiSourceDeploymentId:railway.services.api.id};trusted.diff.add(genericDiff);
    const generic=await inspectDevtestWebOnly({...noBackupInput,recoveryContext:{...noBackupInput.recoveryContext,diff:genericDiff}},null,time);
    expect(generic.stops).toEqual(expect.arrayContaining(['WEB_COMPATIBILITY_UNVERIFIED','INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED']));
    expect(generic.webOnlyPolicy?.apiSourceParity).toBe('MATCH');
    expect(generic).toMatchObject({authorizedToDeploy:false,networkRequest:'NOT_SENT',evidenceHash:null});
    const icons={...genericDiff,staticIcons:{status:'VERIFIED',reason:'VERIFIED_PNG_ICONS'}};trusted.diff.add(icons);
    const iconPlan=createDevtestRecoveryPlan(sha,null,time,null,{...context,diff:icons,settings:verifiedOverride});
    expect(iconPlan).toMatchObject({provenance:'VERIFIED_DEVTEST_WEB_POLICY',storageExclusion:null,webOnlyPolicy:{staticIcons:'VERIFIED',apiSourceParity:'MATCH',restore:'NOT_TESTED',restorePolicy:'DEVTEST_STATIC_ICONS_EXCEPTION',storage:'NO_STORAGE_BEHAVIOR_CHANGE',schema:'UNCHANGED_STATIC_ICONS'}});
    expect(check(iconPlan,'backup_coverage')).toBe('EXEMPT_DEVTEST_WEB_ONLY');expect(check(iconPlan,'restore_test')).toBe('EXEMPT_DEVTEST_WEB_ONLY');
    const iconInspection=await inspectDevtestWebOnly({...noBackupInput,recoveryContext:{...noBackupInput.recoveryContext,diff:icons}},null,time);
    expect(iconInspection.stops).not.toContain('WEB_COMPATIBILITY_UNVERIFIED');expect(iconInspection.stops).not.toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');expect(iconInspection.stops).toContain('OPERATOR_APPROVAL_REQUIRED');expect(iconInspection.evidenceHash).toMatch(/^[a-f0-9]{64}$/);
    for(const change of [{apiSourceSha:'e'.repeat(40)},{apiSourceDeploymentId:'44444444-4444-4444-4444-444444444444'},{apiSourceParity:'DIFFERENT'},{reviewedBuildInputs:'UNKNOWN'},{staticIcons:{status:'NOT_STATIC',reason:'INVALID_PNG'}},{staticIcons:{status:'UNKNOWN',reason:'ASSET_PROOF_UNAVAILABLE'}}]) {
      const bad={...icons,...change};trusted.diff.add(bad);
      const blocked=await inspectDevtestWebOnly({...noBackupInput,recoveryContext:{...noBackupInput.recoveryContext,diff:bad}},null,time);
      expect(blocked.stops).toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');expect(blocked.evidenceHash).toBeNull();expect(blocked.authorizedToDeploy).toBe(false);
    }
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha,null,time,null,{...context,diff:{...icons}}))).toBe(false);
    const wrongApi={...genericDiff,apiSourceSha:'e'.repeat(40)};trusted.diff.add(wrongApi);
    expect(createDevtestRecoveryPlan(sha,null,time,null,{...context,diff:wrongApi}).webOnlyPolicy?.apiSourceParity).toBe('UNKNOWN');
    const wrongApiDeployment={...genericDiff,apiSourceDeploymentId:'44444444-4444-4444-4444-444444444444'};trusted.diff.add(wrongApiDeployment);
    expect(createDevtestRecoveryPlan(sha,null,time,null,{...context,diff:wrongApiDeployment}).webOnlyPolicy?.apiSourceParity).toBe('UNKNOWN');
    expect(createDevtestRecoveryPlan(sha,null,time,null,{...context,diff:{...genericDiff}}).webOnlyPolicy?.apiSourceParity).toBe('UNKNOWN');
    for(const stop of ['WEB_ONLY_SOURCE_UNVERIFIED','WEB_ONLY_CHANGE_SCOPE_UNVERIFIED','WEB_ROLLBACK_UNVERIFIED'])expect(noBackupInspection.stops).not.toContain(stop);
    const missingHistory=await inspectDevtestWebOnly({...noBackupInput,recoveryContext:{...noBackupInput.recoveryContext,history:null}},null,time);
    expect(missingHistory.stops).toContain('WEB_ROLLBACK_UNVERIFIED');expect(missingHistory.stops).not.toContain('WEB_ONLY_SOURCE_UNVERIFIED');expect(missingHistory.stops).not.toContain('WEB_ONLY_CHANGE_SCOPE_UNVERIFIED');expect(missingHistory.authorizedToDeploy).toBe(false);
    const missingDiff=await inspectDevtestWebOnly({...noBackupInput,recoveryContext:{...noBackupInput.recoveryContext,diff:null}},null,time);
    expect(missingDiff.stops).toContain('WEB_ONLY_CHANGE_SCOPE_UNVERIFIED');expect(missingDiff.stops).not.toContain('WEB_ONLY_SOURCE_UNVERIFIED');expect(missingDiff.stops).not.toContain('WEB_ROLLBACK_UNVERIFIED');expect(missingDiff.evidenceHash).toBeNull();
    const wrongHistory={...history,current:{...history.current,id:'33333333-3333-3333-3333-333333333333'}};trusted.history.add(wrongHistory);
    const wrongHistoryInspection=await inspectDevtestWebOnly({...noBackupInput,recoveryContext:{...noBackupInput.recoveryContext,history:wrongHistory}},null,time);
    expect(wrongHistoryInspection.stops).toContain('WEB_ROLLBACK_UNVERIFIED');expect(wrongHistoryInspection.authorizedToDeploy).toBe(false);
    const movedGithub={...github,sha:'d'.repeat(40)};trusted.github.add(movedGithub);
    const movedInspection=await inspectDevtestWebOnly({...noBackupInput,githubProof:movedGithub,recoveryContext:{...noBackupInput.recoveryContext,github:movedGithub}},null,time);
    expect(movedInspection.stops).toContain('WEB_ONLY_SOURCE_UNVERIFIED');expect(movedInspection.evidenceHash).toBeNull();
    const expiredSession=time.getTime()-1;
    const expiredInspection=await inspectDevtestWebOnly({...noBackupInput,sessionExpiresAt:expiredSession,recoveryContext:{...noBackupInput.recoveryContext,sessionExpiresAt:expiredSession}},null,time);
    expect(expiredInspection.stops).toContain('WEB_ONLY_SOURCE_UNVERIFIED');expect(expiredInspection.authorizedToDeploy).toBe(false);
    const wrongTargetInspection=await inspectDevtestWebOnly({...noBackupInput,projectId:'wrong'},null,time);
    expect(wrongTargetInspection.stops).toEqual(expect.arrayContaining(['INVALID_TARGET_OR_SHA','WEB_ONLY_SOURCE_UNVERIFIED']));expect(wrongTargetInspection.evidenceHash).toBeNull();
    // Fresh provider observations do not refresh the captured time of the known dump.
    const later=new Date(time.getTime()+24*60*60_000),laterStart=new Date(later.getTime()-1000).toISOString(),laterEnd=new Date(later.getTime()+20000).toISOString(),laterSession=later.getTime()+25000;
    const laterGithub={...github,observedAt:laterStart,expiresAt:laterEnd},laterRailway={...railway,observedAt:laterStart,expiresAt:laterEnd},laterDiff={...marked,observedAt:laterStart,expiresAt:laterEnd},laterHistory={...history,observedAt:laterStart,expiresAt:laterEnd},laterSettings={...verifiedOverride,observedAt:laterStart,expiresAt:laterEnd},laterLocal={...local,observedAt:laterStart};
    trusted.github.add(laterGithub);trusted.railway.add(laterRailway);trusted.diff.add(laterDiff);trusted.history.add(laterHistory);trusted.settings.add(laterSettings);trusted.local.add(laterLocal);
    const laterContext={...noBackupInput.recoveryContext,github:laterGithub,railway:laterRailway,diff:laterDiff,history:laterHistory,settings:laterSettings,sessionExpiresAt:laterSession};
    const staleBackupInspection=await inspectDevtestWebOnly({...noBackupInput,githubProof:laterGithub,railwayProof:laterRailway,recoveryContext:laterContext,localObservation:laterLocal,sessionExpiresAt:laterSession},null,later);
    for(const stop of ['WEB_ONLY_SOURCE_UNVERIFIED','WEB_ONLY_CHANGE_SCOPE_UNVERIFIED','WEB_ROLLBACK_UNVERIFIED'])expect(staleBackupInspection.stops).not.toContain(stop);
    expect(staleBackupInspection.stops).not.toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');expect(staleBackupInspection.stops).toContain('OPERATOR_APPROVAL_REQUIRED');expect(staleBackupInspection).toMatchObject({authorizedToDeploy:false,networkRequest:'NOT_SENT'});expect(staleBackupInspection.evidenceHash).toMatch(/^[a-f0-9]{64}$/);
    const staleSettings={...verifiedOverride,observedAt:new Date(time.getTime()-31000).toISOString(),expiresAt:new Date(time.getTime()-1).toISOString(),reviewExpiresAt:new Date(time.getTime()+240000).toISOString()}, wrongTarget={...verifiedOverride,projectId:'wrong'}, wrongBaseline={...verifiedOverride,overrideDeploymentSha:'d'.repeat(40)};
    for(const proof of [staleSettings,wrongTarget,wrongBaseline])trusted.settings.add(proof);
    for(const proof of [staleSettings,wrongTarget,wrongBaseline,{...verifiedOverride}]) {
      const invalid=await inspectDevtestWebOnly({...noBackupInput,recoveryContext:{...noBackupInput.recoveryContext,settings:proof}},null,time);
      expect(invalid.stops).toContain('WEB_CONFIGURATION_UNVERIFIED');expect(invalid.evidenceHash).toBeNull();expect(invalid.authorizedToDeploy).toBe(false);
    }
    const loggedOut=await inspectDevtestWebOnly({...noBackupInput,sessionConnected:false},null,time);
    expect(loggedOut.stops).toContain('WEB_CONFIGURATION_UNVERIFIED');expect(loggedOut.authorizedToDeploy).toBe(false);
    const matchingPaths={...verifiedOverride,dockerfile:'EXPECTED_SERVICE_PATH'};trusted.settings.add(matchingPaths);
    expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:matchingPaths}),'web_configuration')).toBe('PASS');
    const conflict={...verifiedOverride,dockerfile:'OTHER_SERVICE_PATH'};trusted.settings.add(conflict);
    expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:conflict}),'web_configuration')).toBe('UNKNOWN');
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:conflict}).webOnlyPolicy?.configurationReasons).toContain('DOCKERFILE_PATH_CONFLICT');
    const absentConfig={...verifiedOverride,configFile:'UNSET',preDeploy:'UNKNOWN'};trusted.settings.add(absentConfig);
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:absentConfig}).webOnlyPolicy?.configurationReasons).toEqual(expect.arrayContaining(['SUPPORTED_SERVICE_SETTINGS_UNVERIFIED','EFFECTIVE_CONFIGURATION_UNVERIFIED','PREDEPLOY_UNVERIFIED_OR_PRESENT']));
    const nativeSettings={...settings,configFile:'UNSET',builder:'RAILPACK',supportedServiceSettings:'MATCH',supportedDeploymentId:railway.services.web.id,supportedDeploymentSha:railway.services.web.sha,stagedChanges:'NONE',effectiveDeploymentConfiguration:'UNKNOWN'};trusted.settings.add(nativeSettings);
    const native=createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:genericDiff,settings:nativeSettings});
    expect(native.webOnlyPolicy?.configurationReasons).toEqual(['EFFECTIVE_CONFIGURATION_UNVERIFIED']);
    expect(check(native,'web_configuration')).toBe('UNKNOWN');expect(isTrustedDevtestRecovery(native)).toBe(false);
    expect(createDevtestRecoveryPlan(sha,null,time,null,{...context,diff:icons,settings:nativeSettings}).webOnlyPolicy?.configurationReasons).toContain('EFFECTIVE_CONFIGURATION_UNVERIFIED');
    const nativeInspection=await inspectDevtestWebOnly({...noBackupInput,recoveryContext:{...noBackupInput.recoveryContext,diff:genericDiff,settings:nativeSettings}},null,time);
    expect(nativeInspection.stops).toContain('EFFECTIVE_CONFIGURATION_UNVERIFIED');expect(nativeInspection.evidenceHash).toBeNull();
    const stagedSettings={...nativeSettings,stagedChanges:'PRESENT'};trusted.settings.add(stagedSettings);
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:genericDiff,settings:stagedSettings}).webOnlyPolicy?.configurationReasons).toContain('RAILWAY_STAGED_CHANGES_UNVERIFIED');
    const postCutoff=new Date('2026-12-02T12:00:00.000Z'),postObserved=new Date(postCutoff.getTime()-1000).toISOString(),postExpires=new Date(postCutoff.getTime()+20000).toISOString(),postSession=postCutoff.getTime()+25000;
    const postGithub={...github,observedAt:postObserved,expiresAt:postExpires},postRailway={...railway,observedAt:postObserved,expiresAt:postExpires},postDiff={...genericDiff,observedAt:postObserved,expiresAt:postExpires},postHistory={...history,observedAt:postObserved,expiresAt:postExpires},postNative={...nativeSettings,observedAt:postObserved,expiresAt:postExpires},postLegacy={...settings,observedAt:postObserved,expiresAt:postExpires};
    trusted.github.add(postGithub);trusted.railway.add(postRailway);trusted.diff.add(postDiff);trusted.history.add(postHistory);trusted.settings.add(postNative);trusted.settings.add(postLegacy);
    const postContext={...context,github:postGithub,railway:postRailway,diff:postDiff,history:postHistory,settings:postNative,sessionExpiresAt:postSession};
    const postPlan=createDevtestRecoveryPlan(sha,null,postCutoff,null,postContext);
    expect(postPlan.webOnlyPolicy?.configurationReasons).toContain('EFFECTIVE_CONFIGURATION_UNVERIFIED');
    expect(postPlan.webOnlyPolicy?.configurationReasons).not.toContain('CONFIG_AS_CODE_LEGACY_CUTOFF_REACHED');
    expect(createDevtestRecoveryPlan(sha,null,postCutoff,null,{...postContext,settings:postLegacy}).webOnlyPolicy?.configurationReasons).toContain('CONFIG_AS_CODE_LEGACY_CUTOFF_REACHED');
    const postIcons={...icons,observedAt:postObserved,expiresAt:postExpires};trusted.diff.add(postIcons);
    const postIconLegacy=createDevtestRecoveryPlan(sha,null,postCutoff,null,{...postContext,diff:postIcons,settings:postLegacy});
    expect(postIconLegacy.webOnlyPolicy?.configurationReasons).toContain('CONFIG_AS_CODE_LEGACY_CUTOFF_REACHED');expect(isTrustedDevtestRecovery(postIconLegacy)).toBe(false);
    expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:{...verifiedOverride}}),'web_configuration')).toBe('UNKNOWN');
    for (const change of [{scope:'SERVICE_SETTINGS_ONLY'},{serviceId:t.apiServiceId},{overrideDeploymentId:'33333333-3333-3333-3333-333333333333'},{overrideDeploymentSha:'d'.repeat(40)},{expiresAt:new Date(time.getTime()-1).toISOString()}]) {
      const invalidOverride={...verifiedOverride,...change};trusted.settings.add(invalidOverride);
      expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:invalidOverride}),'web_configuration')).toBe('UNKNOWN');
    }
    const wrongDeployment={...verifiedOverride,overrideDeploymentId:'33333333-3333-3333-3333-333333333333'};trusted.settings.add(wrongDeployment);
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:wrongDeployment}).webOnlyPolicy?.configurationReasons).toContain('DOCKERFILE_DEPLOYMENT_MISMATCH');
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:{...verifiedOverride}}).webOnlyPolicy?.configurationReasons).toContain('WEB_SETTINGS_UNVERIFIED_OR_STALE');
    const bound={...context,diff:marked,settings};
    const inspection=await inspectDevtestWebOnly({shared:true,targetId:t.id,candidateSha:sha,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,expectedApiSha:railway.services.api.sha,expectedWebSha:base,intentId:null,claim:null,selection:'source',githubProof:github,railwayProof:railway,recoveryContext:bound,localObservation:local,sessionExpiresAt,sessionConnected:true},null,time);
    expect(inspection.stops).not.toContain('WEB_CONFIGURATION_UNVERIFIED');expect(inspection.stops).not.toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');expect(inspection.stops).toContain('REAL_EXECUTOR_DISABLED');expect(inspection.authorizedToDeploy).toBe(false);expect(inspection.evidenceHash).toMatch(/^[a-f0-9]{64}$/);
    // A still-visible five-minute review cannot be used for an actual dispatch:
    // exercise the real evaluator and coordinator with an isolated fake journal.
    const root=resolve(process.cwd()),dir=mkdtempSync(join(root,'.um-review-proof-'));if(!resolve(dir).startsWith(root+sep+'.um-review-proof-'))throw Error('TEMP_INVALID');
    let store:DevtestApprovalStore|undefined;vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(time);
    try {
      store=new DevtestApprovalStore(join(dir,'synthetic.sqlite'));
      const initial={targetId:t.id,candidateSha:sha,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,expectedApiSha:railway.services.api.sha,expectedWebSha:base,intentId:undefined,claim:null,selection:'source',githubProof:github,railwayProof:railway,recoveryContext:{...context,diff:marked,settings:verifiedOverride},localObservation:local,sessionExpiresAt,sessionConnected:true};
      const fresh=await inspectDevtestWebOnly(initial,store,time);expect(fresh.evidenceHash).toBeTruthy();const approvalEnd=time.getTime()+15000;
      const record=store.recordDevtestWebOperation(sha,approvalEnd,fresh.evidenceHash!,time.getTime(),{apiSha:railway.services.api.sha,apiDeploymentId:railway.services.api.id,webSha:base,webDeploymentId:railway.services.web.id});
      const operatorProof=bindDevtestOperatorApproval({id:record.approvalId,sha,expiresAt:approvalEnd,evidenceHash:fresh.evidenceHash!},()=>true),input={...initial,intentId:record.intentId,operatorProof};
      const refresh=(evidence:unknown)=>async()=>({githubProof:github,railwayProof:railway,localObservation:local,recoveryContext:{...context,diff:marked,settings:evidence}});
      const confirmed=await confirmDevtestWebInstall(input,store,refresh(verifiedOverride));expect(confirmed).not.toBeNull();
      const fake=createExactShaHttpTestDouble({kind:'response',status:200,body:'{}'}),credentials=vi.fn(async()=>'synthetic-only');
      const result=await executeDevtestWebOnly(input,store,refresh(staleSettings),credentials,confirmed!.capability,{enabled:true,fake});
      expect(result).toMatchObject({outcome:'BLOCKED',reason:'PREFLIGHT_BLOCKED',authorizedToDeploy:false,networkRequest:'NOT_SENT'});if(result.outcome!=='BLOCKED')throw Error('EXPECTED_BLOCKED');expect(result.stops).toContain('WEB_CONFIGURATION_UNVERIFIED');expect(fake.calls()).toHaveLength(0);expect(credentials).not.toHaveBeenCalled();expect(store.inspectIntent(record.intentId)?.state).toBe('PREPARED_NOT_EXECUTED');
      store.close();store=new DevtestApprovalStore(join(dir,'synthetic-revalidation.sqlite'));
      const another=store.recordDevtestWebOperation(sha,approvalEnd,fresh.evidenceHash!,time.getTime(),{apiSha:railway.services.api.sha,apiDeploymentId:railway.services.api.id,webSha:base,webDeploymentId:railway.services.web.id});
      const anotherProof=bindDevtestOperatorApproval({id:another.approvalId,sha,expiresAt:approvalEnd,evidenceHash:fresh.evidenceHash!},()=>true),anotherInput={...initial,intentId:another.intentId,operatorProof:anotherProof};
      const anotherConfirmation=await confirmDevtestWebInstall(anotherInput,store,refresh(verifiedOverride));expect(anotherConfirmation).not.toBeNull();
      let reads=0;const sequence=async()=>refresh(++reads===3?staleSettings:verifiedOverride)(),fakeAtDispatch=createExactShaHttpTestDouble({kind:'response',status:200,body:'{}'}),localCredential=vi.fn(async()=>'synthetic-only');
      const rejected=await executeDevtestWebOnly(anotherInput,store,sequence,localCredential,anotherConfirmation!.capability,{enabled:true,fake:fakeAtDispatch});
      expect(rejected).toMatchObject({reason:'AUTHORIZATION_OR_EVIDENCE_EXPIRED',state:'RECONCILIATION_REQUIRED',authorizedToDeploy:false});expect(reads).toBe(3);expect(fakeAtDispatch.calls()).toHaveLength(0);expect(localCredential).toHaveBeenCalledOnce();expect(store.inspectIntent(another.intentId)?.state).toBe('RECONCILIATION_REQUIRED');
    } finally {store?.close();vi.useRealTimers();rmSync(dir,{recursive:true,force:true});}
    for(const changed of [{preDeploy:'PRESENT'},{preDeploy:'UNKNOWN'},{dockerfileOverride:'PRESENT'},{dockerfileOverride:'UNKNOWN'},{dockerfile:'UNSET'},{builder:'OTHER'},{root:'OTHER'},{serviceId:t.apiServiceId},{configFile:'OTHER_SERVICE_FILE'},{expiresAt:new Date(time.getTime()-1).toISOString()}]) { const different={...settings,...changed};trusted.settings.add(different);expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:different}),'web_configuration')).toBe('UNKNOWN'); }
    expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:{...settings}}),'web_configuration')).toBe('UNKNOWN');
    const smoke={status:'PUBLIC_WEB_SMOKE_OK',source:'FIXED_HTTPS_TLS',targetId:t.id,observedAt,expiresAt,authorizedToDeploy:false};trusted.smoke.add(smoke);
    const afterRailway={...railway,services:{api:{...railway.services.api},web:{...railway.services.web}}};trusted.railway.add(afterRailway);
    const checked=createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,smoke,afterRailway});
    expect(checked.webOnlyPolicy).toMatchObject({schema:'UNCHANGED_STATIC_MARKER',sourceConfiguration:'UNCHANGED_AUTHENTICATED_DIFF',healthMechanism:'PUBLIC_TLS_SHELL_ASSET',postChecks:'UNKNOWN',configuration:'PASS',verdict:'BLOCKED'});
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:{...marked}}).webOnlyPolicy?.sourceConfiguration).toBe('UNKNOWN');
    expect(createDevtestRecoveryPlan(sha,null,new Date(sessionExpiresAt+1),local,{...context,diff:marked}).webOnlyPolicy?.sourceConfiguration).toBe('UNKNOWN');
    expect(check(checked,'schema_compatibility')).toBe('NO_SCHEMA_CHANGE_STATIC_MARKER');expect(check(checked,'health_verification')).toBe('UNKNOWN');
    const wrongAfter={...afterRailway,services:{...afterRailway.services,api:{...afterRailway.services.api,sha:'d'.repeat(40)}}};trusted.railway.add(wrongAfter);
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,smoke,afterRailway:wrongAfter}).webOnlyPolicy?.healthMechanism).toBe('UNKNOWN');
  });
});
