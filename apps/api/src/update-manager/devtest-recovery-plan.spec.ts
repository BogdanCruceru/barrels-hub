import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
const trusted = vi.hoisted(() => ({ github: new WeakSet<object>(), railway: new WeakSet<object>(), diff: new WeakSet<object>(), history: new WeakSet<object>(), settings: new WeakSet<object>(), local: new WeakSet<object>(), smoke: new WeakSet<object>() }));
vi.mock("./github-candidate", () => ({ isTrustedGithubCandidate: (v: unknown) => !!v && typeof v === "object" && trusted.github.has(v), isTrustedDevtestWebDiff: (v: unknown) => !!v && typeof v === "object" && trusted.diff.has(v), isTrustedWebOnlyDiff: (v: unknown) => !!v && typeof v === "object" && trusted.diff.has(v) }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (v: unknown) => !!v && typeof v === "object" && trusted.railway.has(v), isTrustedBrowserWebHistory: (v: unknown) => !!v && typeof v === "object" && trusted.history.has(v), isTrustedBrowserWebSettings: (v: unknown) => !!v && typeof v === "object" && trusted.settings.has(v) }));
vi.mock("./backup-recovery-evidence", async importOriginal => { const original=await importOriginal<typeof import("./backup-recovery-evidence")>(); return {...original,isKnownDevtestChecksum:(v:unknown)=>!!v&&typeof v==='object'&&trusted.local.has(v)}; });
vi.mock("./https-health-collector",()=>({isTrustedDevtestWebSmoke:(v:unknown)=>!!v&&typeof v==='object'&&trusted.smoke.has(v)}));
import { createDevtestRecoveryPlan, isTrustedDevtestRecovery } from "./devtest-recovery-plan";
import { bindDevtestOperatorApproval, confirmDevtestWebInstall, executeDevtestWebOnly, inspectDevtestWebOnly } from "./devtest-execution-coordinator";
import { DevtestApprovalStore } from "./devtest-approval-store";
import { createExactShaHttpTestDouble } from "./railway-exact-sha-http";
const t = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "development-test")!;
const now = new Date("2026-11-09T10:00:00.000Z"), sha = "a".repeat(40), digest = "b".repeat(64);
const item = () => ({ present: true as boolean | null, expectedSha256: digest as string | null, observedSha256: digest as string | null });
const backup = () => ({ instanceId: t.id, projectId: t.projectId, environmentId: t.environmentId, backupId: "synthetic", capturedAt: "2026-11-09T09:00:00.000Z", artifacts: { database: item(), files: item(), objectStorage: item(), auth: item(), manifest: item() }, restore: { instanceId: t.id, backupId: "synthetic", manifestSha256: digest, completedAt: "2026-11-09T09:30:00.000Z", isolated: true, outcome: "SUCCESS", coverage: { database: true, files: true, objectStorage: true, auth: true, vault: true } }, recoveryPlan: true, rollbackCompatible: true });
const wrap = (evidence: unknown, schema: unknown = true) => ({ candidateSha: sha, instanceId: t.id, projectId: t.projectId, environmentId: t.environmentId, observedAt: "2026-11-09T09:59:00.000Z", kind: "SIMULATED", backup: evidence, schemaCompatible: schema });
const check = (r: ReturnType<typeof createDevtestRecoveryPlan>, id: string) => r.checks.find(c => c.id === id)?.status;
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
  it("projects only fresh authenticated DevTest Web-only evidence and never invents restore or configuration proof", () => {
    const observedAt="2026-11-09T09:59:59.000Z", expiresAt="2026-11-09T10:00:20.000Z", sessionExpiresAt=Date.parse(expiresAt), ref="refs/heads/codex/approval-no-self-20261030", base="b".repeat(40);
    const github={instanceId:t.id,repository:"BogdanCruceru/barrels-hub",ref,sha,status:"VERIFIED_SOURCE",approvedForRelease:false,authorizedToDeploy:false,observedAt,expiresAt};
    const railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:"11111111-1111-1111-1111-111111111111",sha:"c".repeat(40),state:"SUCCESS"},web:{serviceId:t.webServiceId,id:"22222222-2222-2222-2222-222222222222",sha:base,state:"SUCCESS"}}};
    const diff={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,baseSha:base,candidateSha:sha,ref,status:"WEB_FILES_ONLY",source:"GITHUB_API",authorizedToDeploy:false,observedAt,expiresAt};
    const history={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",rollback:"PROVIDER_AVAILABILITY_ONLY",authorizedToDeploy:false,observedAt,expiresAt,current:{id:railway.services.web.id,sha:base,canRollback:true}};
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
  it("applies the explicit partial-backup and restore exception only to current trusted DevTest Web-only evidence", async () => {
    const time=new Date('2026-11-10T12:00:00.000Z'),observedAt=new Date(time.getTime()-1000).toISOString(),expiresAt=new Date(time.getTime()+20000).toISOString(),sessionExpiresAt=time.getTime()+25000,ref='refs/heads/codex/approval-no-self-20261030',base='b'.repeat(40);
    const github={instanceId:t.id,repository:'BogdanCruceru/barrels-hub',ref,sha,status:'VERIFIED_SOURCE',approvedForRelease:false,authorizedToDeploy:false,observedAt,expiresAt};
    const railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:'11111111-1111-1111-1111-111111111111',sha:'c'.repeat(40),state:'SUCCESS'},web:{serviceId:t.webServiceId,id:'22222222-2222-2222-2222-222222222222',sha:base,state:'SUCCESS'}}};
    const diff={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,baseSha:base,candidateSha:sha,ref,status:'WEB_FILES_ONLY',source:'GITHUB_API',authorizedToDeploy:false,observedAt,expiresAt};
    const history={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',rollback:'PROVIDER_AVAILABILITY_ONLY',authorizedToDeploy:false,observedAt,expiresAt,current:{id:railway.services.web.id,sha:base,canRollback:true}};
    const local={status:'MATCH',source:'LOCAL_FILE_BYTES_ONLY',observedAt,authorizedToDeploy:false};
    trusted.github.add(github);trusted.railway.add(railway);trusted.diff.add(diff);trusted.history.add(history);trusted.local.add(local);
    const context={github,railway,diff,history,selection:'source',sessionConnected:true,sessionExpiresAt};
    const plan=createDevtestRecoveryPlan(sha,null,time,local,context);
    expect(isTrustedDevtestRecovery(plan)).toBe(true);expect(Object.isFrozen(plan)).toBe(true);expect(Object.isFrozen(plan.checks)).toBe(true);
    expect(plan).toMatchObject({provenance:'VERIFIED_PARTIAL',verdict:'BLOCKED',authorizedToDeploy:false,webOnlyPolicy:{restore:'NOT_TESTED',restorePolicy:'DEVTEST_WEB_ONLY_EXCEPTION',storage:'EXCLUDED_DEVTEST_ACCEPTED',schema:'UNKNOWN',configuration:'UNKNOWN',postChecks:'UNKNOWN'}});
    expect(check(plan,'backup_coverage')).toBe('PARTIAL_DEVTEST_ACCEPTED');expect(check(plan,'backup_integrity')).toBe('LOCAL_CHECKSUM_MATCH');expect(check(plan,'restore_test')).toBe('EXEMPT_DEVTEST_WEB_ONLY');
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha,null,time,{...local},context))).toBe(false);
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha,null,time,local,{...context,railway:{...railway,instanceId:'client-production'}}))).toBe(false);
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha,null,new Date(time.getTime()+31_000),local,context))).toBe(false);
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha,wrap(backup()),time,local,context))).toBe(false);
    const marked={...diff,staticReadinessMarkerOnly:true};trusted.diff.add(marked);
    const settings={targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,source:'RAILWAY_OAUTH',scope:'SERVICE_SETTINGS_ONLY',provenance:'VERIFIED',observedAt,expiresAt,preDeploy:'NONE',root:'ROOT',builder:'RAILPACK',dockerfile:'EXPECTED_SERVICE_PATH',dockerfileOverride:'ABSENT',configFile:'EXPECTED_SERVICE_FILE',authorizedToDeploy:false};trusted.settings.add(settings);
    const compatible=createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings});
    expect(check(compatible,'web_configuration')).toBe('PASS');expect(compatible.webOnlyPolicy).toMatchObject({configuration:'PASS',postChecks:'UNKNOWN',restore:'NOT_TESTED'});expect(compatible.authorizedToDeploy).toBe(false);
    const explicitBuilder={...settings,builder:'DOCKERFILE'};trusted.settings.add(explicitBuilder);
    expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:explicitBuilder}),'web_configuration')).toBe('PASS');
    const redactedOverride={...settings,dockerfile:'UNSET',dockerfileOverride:'PRESENT'};trusted.settings.add(redactedOverride);
    expect(check(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:redactedOverride}),'web_configuration')).toBe('UNKNOWN');
    // A provider-attested value is bound to the active Web deployment.
    const verifiedOverride={...settings,scope:'SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE',dockerfile:'UNSET',dockerfileOverride:'VERIFIED_EXPECTED',overrideDeploymentId:railway.services.web.id,overrideDeploymentSha:railway.services.web.sha};trusted.settings.add(verifiedOverride);
    const overridePlan=createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:verifiedOverride});
    expect(check(overridePlan,'web_configuration')).toBe('PASS');expect(overridePlan.evidenceDigest).not.toBe(compatible.evidenceDigest);
    expect(overridePlan.webOnlyPolicy?.configurationReasons).toEqual([]);
    // Configuration provenance is independent of the backup. Missing recovery
    // must still prevent approval and execution, even when this check passes.
    const noBackup=createDevtestRecoveryPlan(sha,null,time,null,{...context,diff:marked,settings:verifiedOverride});
    expect(noBackup).toMatchObject({provenance:'UNVERIFIED',webOnlyPolicy:{configuration:'PASS',restore:'NOT_TESTED'},authorizedToDeploy:false});
    expect(check(noBackup,'web_configuration')).toBe('PASS');expect(isTrustedDevtestRecovery(noBackup)).toBe(false);
    const noBackupInput={shared:true,targetId:t.id,candidateSha:sha,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,expectedApiSha:railway.services.api.sha,expectedWebSha:base,intentId:null,claim:null,selection:'source',githubProof:github,railwayProof:railway,recoveryContext:{...context,diff:marked,settings:verifiedOverride},localObservation:null,sessionExpiresAt,sessionConnected:true};
    const noBackupInspection=await inspectDevtestWebOnly(noBackupInput,null,time);
    expect(noBackupInspection.stops).not.toContain('WEB_CONFIGURATION_UNVERIFIED');expect(noBackupInspection.stops).toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');expect(noBackupInspection).toMatchObject({evidenceHash:null,approvalDeadline:null,authorizedToDeploy:false,networkRequest:'NOT_SENT'});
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
    expect(staleBackupInspection.stops).toContain('INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED');expect(staleBackupInspection).toMatchObject({evidenceHash:null,approvalDeadline:null,authorizedToDeploy:false,networkRequest:'NOT_SENT'});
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
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,settings:absentConfig}).webOnlyPolicy?.configurationReasons).toEqual(expect.arrayContaining(['CONFIG_AS_CODE_UNVERIFIED_OR_UNSUPPORTED','PREDEPLOY_UNVERIFIED_OR_PRESENT']));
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
    expect(checked.webOnlyPolicy).toMatchObject({schema:'UNCHANGED_STATIC_MARKER',sourceConfiguration:'UNCHANGED_AUTHENTICATED_DIFF',healthMechanism:'PUBLIC_TLS_SHELL_ASSET',postChecks:'UNKNOWN',configuration:'UNKNOWN',verdict:'BLOCKED'});
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:{...marked}}).webOnlyPolicy?.sourceConfiguration).toBe('UNKNOWN');
    expect(createDevtestRecoveryPlan(sha,null,new Date(sessionExpiresAt+1),local,{...context,diff:marked}).webOnlyPolicy?.sourceConfiguration).toBe('UNKNOWN');
    expect(check(checked,'schema_compatibility')).toBe('NO_SCHEMA_CHANGE_STATIC_MARKER');expect(check(checked,'health_verification')).toBe('UNKNOWN');
    const wrongAfter={...afterRailway,services:{...afterRailway.services,api:{...afterRailway.services.api,sha:'d'.repeat(40)}}};trusted.railway.add(wrongAfter);
    expect(createDevtestRecoveryPlan(sha,null,time,local,{...context,diff:marked,smoke,afterRailway:wrongAfter}).webOnlyPolicy?.healthMechanism).toBe('UNKNOWN');
  });
});
