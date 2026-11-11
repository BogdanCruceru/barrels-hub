import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";
import { createExactShaHttpTestDouble, dispatchDevtestWebExactSha } from "./railway-exact-sha-http";

const fixture = vi.hoisted(() => ({ github: null as any, railway: null as any, railwayAfter: null as any, recovery: null as any, history: null as any, smoke: null as any }));
vi.mock("./github-candidate", () => ({ isTrustedGithubCandidate: (value: unknown) => value === fixture.github }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (value: unknown) => value === fixture.railway || value === fixture.railwayAfter, isTrustedBrowserWebHistory: (value: unknown) => value === fixture.history }));
vi.mock("./https-health-collector", () => ({ isTrustedDevtestWebSmoke: (value: unknown) => value === fixture.smoke }));
// This fixture tests the guarded branch only. Production has no authenticated recovery source.
vi.mock("./devtest-recovery-plan", () => ({ createDevtestRecoveryPlan: () => fixture.recovery, isTrustedDevtestRecovery: (value: unknown) => value === fixture.recovery }));
import { bindDevtestOperatorApproval, bindDevtestReconciliationReview, confirmDevtestWebInstall, executeDevtestWebOnly, exerciseDevtestWebOnly, inspectDevtestWebOnly, reconcileDevtestWebOnly } from "./devtest-execution-coordinator";

const target=APPROVED_READ_ONLY_TARGETS.find(value=>value.id==="development-test")!;
const candidate="a".repeat(40), currentWeb="b".repeat(40), currentApi="c".repeat(40);
const checks=["backup_coverage","backup_integrity","object_storage","restore_test","schema_compatibility","web_configuration","recovery_and_rollback","health_verification"];
const accepted=()=>createExactShaHttpTestDouble({kind:"response",status:200,body:JSON.stringify({data:{serviceInstanceDeployV2:"33333333-3333-3333-3333-333333333333"}})});

async function scenario(longApproval=false, storageExcluded=false) {
  const root=resolve(process.cwd()), dir=mkdtempSync(join(root,".web-only-synthetic-"));
  if(!dir.startsWith(root+sep+".web-only-synthetic-"))throw Error("TEMP_INVALID");
  const file=join(dir,"journal.sqlite"), now=Date.now(), observedAt=new Date(now).toISOString(), expiresAt=new Date(now+25000).toISOString();
  fixture.github={instanceId:target.id,status:"VERIFIED_SOURCE",repository:"BogdanCruceru/barrels-hub",ref:"refs/heads/codex/approval-no-self-20261030",sha:candidate,observedAt,expiresAt,approvedForRelease:false,authorizedToDeploy:false};
  fixture.railway={instanceId:target.id,projectId:target.projectId,environmentId:target.environmentId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:target.apiServiceId,id:"11111111-1111-1111-1111-111111111111",sha:currentApi,state:"SUCCESS"},web:{serviceId:target.webServiceId,id:"22222222-2222-2222-2222-222222222222",sha:currentWeb,state:"SUCCESS"}}};
  fixture.recovery={provenance:"VERIFIED",targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,candidateSha:candidate,observedAt,expiresAt:new Date(now+(longApproval?120000:25000)).toISOString(),evidenceDigest:"d".repeat(64),webOnlyPolicy:{profile:"DEVTEST_WEB_ONLY",source:"PASS",files:"PASS",rollback:"PROVIDER_AVAILABLE"},checks:checks.map(id=>({id,status:"PASS"}))};
  if(storageExcluded){fixture.recovery.provenance="VERIFIED_DEVTEST_WEB_POLICY";fixture.recovery.storageExclusion={scope:"DEVTEST_17_DISPOSABLE_OBJECTS"};Object.assign(fixture.recovery.webOnlyPolicy,{recoveryStatus:"SATISFIED",restore:"NOT_TESTED",restorePolicy:"DEVTEST_WEB_ONLY_EXCEPTION"});fixture.recovery.checks.find((v:any)=>v.id==="object_storage").status="EXCLUDED_DEVTEST_ACCEPTED";}
  let active=true;
  const store=new DevtestApprovalStore(file), base={candidateSha:candidate,projectId:target.projectId,environmentId:target.environmentId,apiServiceId:target.apiServiceId,webServiceId:target.webServiceId,expectedApiSha:currentApi,expectedWebSha:currentWeb,intentId:undefined,claim:null,githubProof:fixture.github,railwayProof:fixture.railway,sessionConnected:true,sessionExpiresAt:now+(longApproval?120000:30000)};
  const preflight=await inspectDevtestWebOnly(base,store,new Date(now));if(!preflight.evidenceHash)throw Error("SYNTHETIC_PREFLIGHT_INVALID");
  const expires=now+(longApproval?90000:20000), operation=store.recordDevtestWebOperation(candidate,expires,preflight.evidenceHash,now,{apiSha:currentApi,apiDeploymentId:fixture.railway.services.api.id,webSha:currentWeb,webDeploymentId:fixture.railway.services.web.id}), approval={id:operation.approvalId}, intent={id:operation.intentId};
  const operatorProof=bindDevtestOperatorApproval({id:approval.id,sha:candidate,expiresAt:expires,evidenceHash:preflight.evidenceHash},()=>active);
  const input={...base,intentId:intent.id,operatorProof};
  const refresh=async()=>({githubProof:fixture.github,railwayProof:fixture.railway});
  return {dir,file,store,input,approval,intent,now,expires,hash:preflight.evidenceHash,refresh,expire:()=>{active=false},cleanup:()=>{try{store.close()}catch{};if(dir.startsWith(root+sep+".web-only-synthetic-"))rmSync(dir,{recursive:true,force:true})}};
}

describe("DevTest Web-only boundary with synthetic recovery and sealed HTTP fake",()=>{
  it("limits the accepted Storage exclusion to trusted DevTest policy evidence",async()=>{
    const s=await scenario(false,true),fake=accepted();try{
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"SIMULATED_UNVERIFIED",api:"UNCHANGED",authorizedToDeploy:false});
      expect(fake.calls()).toHaveLength(1);
    }finally{s.cleanup()}
    const other=await scenario(false,true),second=accepted();try{
      fixture.recovery.storageExclusion.scope="OTHER_TARGET";
      expect(await exerciseDevtestWebOnly(other.input,other.store,second,other.refresh)).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["BACKUP_UNVERIFIED"])});
      expect(second.calls()).toHaveLength(0);
    }finally{other.cleanup()}
  });
  it("keeps the connected live path disabled before refresh, credentials, journal claim or network",async()=>{
    const s=await scenario();try{
      const refresh=vi.fn(s.refresh), credentials=vi.fn(async()=>"synthetic-only"), revalidate=vi.fn(async()=>true);
      expect(await executeDevtestWebOnly(s.input,s.store,refresh,credentials)).toMatchObject({reason:"REAL_EXECUTOR_DISABLED",networkRequest:"NOT_SENT",authorizedToDeploy:false});
      expect(await dispatchDevtestWebExactSha({projectId:target.projectId,environmentId:target.environmentId,serviceId:target.apiServiceId,sha:candidate},credentials,revalidate,accepted())).toMatchObject({reason:"INVALID_TARGET_OR_SHA",authorizedToDeploy:false});
      expect(refresh).not.toHaveBeenCalled();expect(credentials).not.toHaveBeenCalled();expect(revalidate).not.toHaveBeenCalled();expect(s.store.inspectIntent(s.intent.id)?.state).toBe("PREPARED_NOT_EXECUTED");
    }finally{s.cleanup()}
  });
  it("does not treat local preparation as live installation consent even if configured",async()=>{
    const s=await scenario();try{
      const refresh=vi.fn(s.refresh),credentials=vi.fn(async()=>"synthetic-only");
      expect(await executeDevtestWebOnly(s.input,s.store,refresh,credentials,undefined,{enabled:true,fake:accepted()})).toMatchObject({reason:"LIVE_INSTALL_AUTHORIZATION_REQUIRED",networkRequest:"NOT_SENT",authorizedToDeploy:false});
      expect(refresh).not.toHaveBeenCalled();expect(credentials).not.toHaveBeenCalled();expect(s.store.inspectIntent(s.intent.id)?.state).toBe("PREPARED_NOT_EXECUTED");
    }finally{vi.restoreAllMocks();s.cleanup()}
  });
  it("requires a separate one-shot confirmation bound to the operator, operation and target",async()=>{
    const s=await scenario(),fake=accepted();try{
      const credentials=vi.fn(async()=>"synthetic-project-token"), confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);
      expect(confirmation).not.toBeNull();expect(await confirmDevtestWebInstall(s.input,s.store,s.refresh)).toBeNull();
      expect(await executeDevtestWebOnly({...s.input,expectedApiSha:"e".repeat(40)},s.store,s.refresh,credentials,confirmation!.capability,{enabled:true,fake})).toMatchObject({reason:"LIVE_INSTALL_AUTHORIZATION_REQUIRED"});
      const result=await executeDevtestWebOnly(s.input,s.store,s.refresh,credentials,confirmation!.capability,{enabled:true,fake});
      expect(result).toMatchObject({outcome:"SIMULATED_UNVERIFIED",state:"RECONCILIATION_REQUIRED",api:"UNCHANGED",authorizedToDeploy:false});
      expect(fake.calls()).toHaveLength(1);expect(JSON.parse(fake.calls()[0]!.body).variables).toEqual({serviceId:target.webServiceId,environmentId:target.environmentId,commitSha:candidate});
      expect(await executeDevtestWebOnly(s.input,s.store,s.refresh,credentials,confirmation!.capability,{enabled:true,fake})).toMatchObject({reason:"LIVE_INSTALL_AUTHORIZATION_REQUIRED"});expect(fake.calls()).toHaveLength(1);
    }finally{s.cleanup()}
  });
  it("rejects forged, expired or revoked live confirmations before accessing credentials",async()=>{
    const s=await scenario(),fake=accepted();try{
      const credentials=vi.fn(async()=>"synthetic-project-token"), confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);expect(confirmation).not.toBeNull();
      expect(await executeDevtestWebOnly(s.input,s.store,s.refresh,credentials,{}, {enabled:true,fake})).toMatchObject({reason:"LIVE_INSTALL_AUTHORIZATION_REQUIRED"});
      s.expire();expect(await executeDevtestWebOnly(s.input,s.store,s.refresh,credentials,confirmation!.capability,{enabled:true,fake})).toMatchObject({reason:"LIVE_INSTALL_AUTHORIZATION_REQUIRED"});
      expect(credentials).not.toHaveBeenCalled();expect(fake.calls()).toHaveLength(0);
    }finally{s.cleanup()}
  });
  it("expires a live confirmation without requesting a credential",async()=>{
    vi.useFakeTimers({toFake:["Date"]});const s=await scenario(true),fake=accepted();try{
      const credentials=vi.fn(async()=>"synthetic"), confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);expect(confirmation).not.toBeNull();
      vi.setSystemTime(s.now+31000);expect(await executeDevtestWebOnly(s.input,s.store,s.refresh,credentials,confirmation!.capability,{enabled:true,fake})).toMatchObject({reason:"LIVE_INSTALL_AUTHORIZATION_REQUIRED"});expect(credentials).not.toHaveBeenCalled();expect(fake.calls()).toHaveLength(0);
    }finally{vi.useRealTimers();s.cleanup()}
  });
  it("refuses a project token for a different target without sending a mutation",async()=>{
    const s=await scenario(),fake=createExactShaHttpTestDouble({kind:"response",status:200,body:"{}"},{kind:"response",status:200,body:JSON.stringify({data:{projectToken:{projectId:"wrong",environmentId:target.environmentId}}})});try{
      const confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);expect(confirmation).not.toBeNull();
      expect(await executeDevtestWebOnly(s.input,s.store,s.refresh,async()=>"synthetic",confirmation!.capability,{enabled:true,fake})).toMatchObject({reason:"PROJECT_TOKEN_WRONG_TARGET",state:"RECONCILIATION_REQUIRED",authorizedToDeploy:false});expect(fake.calls()).toHaveLength(0);
    }finally{s.cleanup()}
  });
  it("fails closed without exposing errors when the durable baseline is unavailable",async()=>{
    const s=await scenario(),fake=accepted();try{
      const confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh),credentials=vi.fn(async()=>"synthetic");expect(confirmation).not.toBeNull();
      vi.spyOn(s.store,"inspectWebBaseline").mockImplementation(()=>{throw Error("synthetic-private-journal-error")});
      const result=await executeDevtestWebOnly(s.input,s.store,s.refresh,credentials,confirmation!.capability,{enabled:true,fake});
      expect(result).toMatchObject({reason:"JOURNAL_UNAVAILABLE",networkRequest:"NOT_SENT"});expect(JSON.stringify(result)).not.toContain("synthetic-private-journal-error");expect(credentials).not.toHaveBeenCalled();expect(fake.calls()).toHaveLength(0);
    }finally{vi.restoreAllMocks();s.cleanup()}
  });
  it("recollects both authenticated observations after credential verification and blocks a moved ref",async()=>{
    const s=await scenario(),fake=accepted();try{
      const confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);expect(confirmation).not.toBeNull();let reads=0;
      const refresh=async()=>{reads++;if(reads===3)fixture.github.sha='e'.repeat(40);return s.refresh()};
      const result=await executeDevtestWebOnly(s.input,s.store,refresh,async()=>"synthetic",confirmation!.capability,{enabled:true,fake});
      expect(result).toMatchObject({reason:"AUTHORIZATION_OR_EVIDENCE_EXPIRED",state:"RECONCILIATION_REQUIRED",authorizedToDeploy:false});expect(reads).toBe(3);expect(fake.calls()).toHaveLength(0);
    }finally{s.cleanup()}
  });
  it("sends exactly one simulated Web request and never an API request",async()=>{
    const s=await scenario(),fake=accepted();try{
      const result=await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh);
      expect(result).toMatchObject({scope:"WEB_ONLY",outcome:"SIMULATED_UNVERIFIED",reason:"SIMULATED_ACCEPTED_UNVERIFIED",state:"RECONCILIATION_REQUIRED",api:"UNCHANGED",authorizedToDeploy:false,networkRequest:"NOT_SENT",retry:"NEVER_AUTOMATIC"});
      expect(fake.calls()).toHaveLength(1);const body=JSON.parse(fake.calls()[0]!.body);
      expect(body.variables).toEqual({serviceId:target.webServiceId,environmentId:target.environmentId,commitSha:candidate});expect(body.variables.serviceId).not.toBe(target.apiServiceId);
      expect(s.store.inspectIntent(s.intent.id)?.state).toBe("RECONCILIATION_REQUIRED");
      expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:s.intent.id,dispatchAt:expect.any(String),providerDeploymentId:"33333333-3333-3333-3333-333333333333",dispatchProvenance:"LOCAL_UNVERIFIED"})]));
      expect(()=>s.store.recordDevtestWebReceipt(s.intent.id,s.approval.id,candidate,s.hash,"33333333-3333-3333-3333-333333333333")).toThrow("RECEIPT_BLOCKED");
      expect((await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).outcome).toBe("BLOCKED");expect(fake.calls()).toHaveLength(1);
    }finally{s.cleanup()}
  });
  it("blocks wrong targets, changed SHAs, expired evidence and missing approval",async()=>{
    const s=await scenario(),fake=accepted();try{
      for(const input of [{...s.input,projectId:"wrong"},{...s.input,environmentId:"wrong"},{...s.input,webServiceId:target.apiServiceId},{...s.input,candidateSha:"e".repeat(40)},{...s.input,expectedWebSha:"e".repeat(40)},{...s.input,expectedApiSha:"e".repeat(40)},{...s.input,operatorProof:undefined}])expect((await exerciseDevtestWebOnly(input,s.store,fake,s.refresh)).outcome).toBe("BLOCKED");
      fixture.github.expiresAt=new Date(Date.now()-1).toISOString();expect((await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).outcome).toBe("BLOCKED");
      expect(fake.calls()).toHaveLength(0);expect(s.store.inspectIntent(s.intent.id)?.state).toBe("PREPARED_NOT_EXECUTED");
    }finally{s.cleanup()}
  });
  it("revalidates the active Web SHA after approval and refuses a changed target",async()=>{
    const s=await scenario(),fake=accepted();try{
      const refresh=async()=>{fixture.railway.services.web.sha="e".repeat(40);return s.refresh()};
      const result=await exerciseDevtestWebOnly(s.input,s.store,fake,refresh);
      expect(result).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["CURRENT_WEB_CHANGED"])});expect(fake.calls()).toHaveLength(0);expect(s.store.inspectIntent(s.intent.id)?.state).toBe("PREPARED_NOT_EXECUTED");
    }finally{s.cleanup()}
  });
  it("retains approval for a fresh equivalent provider observation",async()=>{
    const s=await scenario(),fake=accepted();try{
      fixture.github.observedAt=new Date(Date.parse(fixture.github.observedAt)-1000).toISOString();
      const result=await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh);
      expect(result).toMatchObject({outcome:"SIMULATED_UNVERIFIED",state:"RECONCILIATION_REQUIRED",authorizedToDeploy:false});
      expect(fake.calls()).toHaveLength(1);
    }finally{s.cleanup()}
  });
  it("requires fresh provider proofs after 30 seconds without extending approval",async()=>{
    const s=await scenario(true);try{
      let result=await inspectDevtestWebOnly(s.input,s.store,new Date(s.now+31000));
      expect(result.stops).toEqual(expect.arrayContaining(["GITHUB_EVIDENCE_REQUIRED","RAILWAY_EVIDENCE_REQUIRED"]));
      for(const proof of [fixture.github,fixture.railway]){proof.observedAt=new Date(s.now+30000).toISOString();proof.expiresAt=new Date(s.now+55000).toISOString()}
      result=await inspectDevtestWebOnly(s.input,s.store,new Date(s.now+31000));
      expect(result).toMatchObject({operatorApproval:"SESSION_CONFIRMED",authorizedToDeploy:false});
      expect(result.stops).not.toContain("GITHUB_EVIDENCE_REQUIRED");expect(result.stops).not.toContain("RAILWAY_EVIDENCE_REQUIRED");
      result=await inspectDevtestWebOnly(s.input,s.store,new Date(s.expires+1));expect(result.stops).toContain("OPERATOR_APPROVAL_REQUIRED");
    }finally{s.cleanup()}
  });
  it("invalidates approval when a deployment identity changes even if SHA matches",async()=>{
    const s=await scenario(),fake=accepted();try{
      fixture.railway.services.web.id="44444444-4444-4444-4444-444444444444";
      const result=await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh);
      expect(result).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["OPERATOR_APPROVAL_REQUIRED","INTENT_BINDING_MISMATCH"])});expect(fake.calls()).toHaveLength(0);
    }finally{s.cleanup()}
  });
  it("does not use an expired or revoked session approval",async()=>{
    const s=await scenario(),fake=accepted();try{
      const later=await inspectDevtestWebOnly(s.input,s.store,new Date(s.expires+1));expect(later.stops).toContain("OPERATOR_APPROVAL_REQUIRED");
      s.expire();expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["OPERATOR_APPROVAL_REQUIRED"])});expect(fake.calls()).toHaveLength(0);
    }finally{s.cleanup()}
  });
  it("rejects a corrupted scope key without calling the fake transport",async()=>{
    const s=await scenario(),fake=accepted();try{
      const writer=new DatabaseSync(s.file);try{writer.prepare("UPDATE attempts SET scope_key=? WHERE id=?").run("synthetic-wrong-scope",s.intent.id)}finally{writer.close()}
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"BLOCKED",reason:"INTENT_BLOCKED_RECONCILIATION_REQUIRED"});expect(fake.calls()).toHaveLength(0);
    }finally{s.cleanup()}
  });
  it("rejects invalid or mismatched receipt identities without accepting a response",async()=>{
    const s=await scenario();try{
      s.store.claimDevtestWebIntent(s.intent.id,s.approval.id,candidate,s.hash,s.expires);
      expect(()=>s.store.recordDevtestWebReceipt(s.intent.id,s.approval.id,candidate,s.hash,"bad-id")).toThrow("RECEIPT_BLOCKED");
      expect(()=>s.store.recordDevtestWebReceipt(s.intent.id,s.approval.id,"e".repeat(40),s.hash,"33333333-3333-3333-3333-333333333333")).toThrow("RECEIPT_BLOCKED");
      expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:s.intent.id,providerDeploymentId:null})]));
    }finally{s.cleanup()}
  });
  it("keeps reconciliation required if receipt persistence fails",async()=>{
    const s=await scenario(),fake=accepted();try{
      vi.spyOn(s.store,"recordDevtestWebReceipt").mockImplementation(()=>{throw Error("SYNTHETIC_WRITE_FAILURE")});
      const result=await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh);
      expect(result).toMatchObject({reason:"LOCAL_RECEIPT_UNRECORDED",state:"RECONCILIATION_REQUIRED",retry:"NEVER_AUTOMATIC",authorizedToDeploy:false});
      expect(fake.calls()).toHaveLength(1);expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:s.intent.id,providerDeploymentId:null})]));
    }finally{s.cleanup()}
  });
  it("rejects a corrupted dispatch record without repairing it",async()=>{
    const s=await scenario();try{
      s.store.claimDevtestWebIntent(s.intent.id,s.approval.id,candidate,s.hash,s.expires);
      const writer=new DatabaseSync(s.file);try{writer.prepare("UPDATE web_dispatches SET provider_deployment_id=? WHERE attempt_id=?").run("synthetic-invalid",s.intent.id)}finally{writer.close()}
      expect(readDevtestPendingOperations(s.file)).toMatchObject({status:"UNKNOWN",operations:[],authorizedToDeploy:false});
    }finally{s.cleanup()}
  });
  it("blocks missing or contradictory recovery evidence and a candidate already active",async()=>{
    const s=await scenario(),fake=accepted();try{
      fixture.recovery.checks.find((x:any)=>x.id==="backup_coverage").status="UNKNOWN";
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["BACKUP_UNVERIFIED"])});
      fixture.recovery.checks.find((x:any)=>x.id==="backup_coverage").status="PASS";fixture.recovery.checks.find((x:any)=>x.id==="restore_test").status="UNKNOWN";
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["RESTORE_UNVERIFIED"])});
      fixture.recovery.checks.find((x:any)=>x.id==="restore_test").status="PASS";fixture.recovery.checks.push({id:"restore_test",status:"BLOCKED"});
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED"])});
      expect((await inspectDevtestWebOnly({...s.input,expectedWebSha:candidate},s.store)).stops).toContain("CANDIDATE_ALREADY_ACTIVE");expect(fake.calls()).toHaveLength(0);
    }finally{s.cleanup()}
  });
  it("requires the DevTest-only authenticated source, Web-only diff and provider rollback evidence",async()=>{
    const s=await scenario(),fake=accepted();try{
      fixture.recovery.webOnlyPolicy.files="BLOCKED";
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["WEB_ONLY_CHANGE_SCOPE_INVALID"])});
      fixture.recovery.webOnlyPolicy.files="UNKNOWN";
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["WEB_ONLY_CHANGE_SCOPE_UNVERIFIED"])});
      fixture.recovery.webOnlyPolicy.files="PASS";fixture.recovery.webOnlyPolicy.source="UNKNOWN";
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["WEB_ONLY_SOURCE_UNVERIFIED"])});
      fixture.recovery.webOnlyPolicy.source="PASS";fixture.recovery.webOnlyPolicy.rollback="UNKNOWN";
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({outcome:"BLOCKED",stops:expect.arrayContaining(["WEB_ROLLBACK_UNVERIFIED"])});
      expect(fake.calls()).toHaveLength(0);
    }finally{s.cleanup()}
  });
  it("keeps authenticated post-deployment health pending rather than requiring a future result before dispatch",async()=>{
    const s=await scenario();try{
      fixture.recovery.checks.find((item:any)=>item.id==='health_verification').status='UNKNOWN';
      const report=await inspectDevtestWebOnly(s.input,s.store);expect(report.stops).not.toContain('AUTHENTICATED_HEALTH_VERIFICATION_UNAVAILABLE');
      expect(report.postDeployment).toMatchObject({health:'PENDING',authenticatedSmoke:'PENDING',reconciliation:'PENDING'});
      expect(await confirmDevtestWebInstall(s.input,s.store,s.refresh)).not.toBeNull();expect(s.store.inspectIntent(s.intent.id)?.state).toBe('PREPARED_NOT_EXECUTED');
    }finally{s.cleanup()}
  });
  it("prevents concurrent sends and keeps uncertainty after restart",async()=>{
    const s=await scenario(),fake=accepted();try{
      const results=await Promise.all([exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh),exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)]);
      expect(results.filter(result=>result.outcome==="SIMULATED_UNVERIFIED")).toHaveLength(1);expect(fake.calls()).toHaveLength(1);s.store.close();
      const reopened=new DevtestApprovalStore(s.file);try{
        expect(reopened.inspectIntent(s.intent.id)?.state).toBe("RECONCILIATION_REQUIRED");expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:s.intent.id,state:"RECONCILIATION_REQUIRED",dispatchAt:expect.any(String),providerDeploymentId:"33333333-3333-3333-3333-333333333333",dispatchProvenance:"LOCAL_UNVERIFIED"})]));
        expect(()=>reopened.recordDevtestWebIntent(s.approval.id,candidate,s.hash,s.expires)).toThrow("INTENT_BLOCKED");
        expect((await exerciseDevtestWebOnly({...s.input,operatorProof:undefined},reopened,fake,s.refresh)).outcome).toBe("BLOCKED");
      }finally{reopened.close()}
    }finally{s.cleanup()}
  });
  it("retains the durable fence if a process stops after claim and before transport",async()=>{
    const s=await scenario(),fake=accepted();try{
      s.store.claimDevtestWebIntent(s.intent.id,s.approval.id,candidate,s.hash,s.expires);s.store.close();const reopened=new DevtestApprovalStore(s.file);
      try{expect(reopened.inspectIntent(s.intent.id)?.state).toBe("RECONCILIATION_REQUIRED");expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:s.intent.id,dispatchAt:expect.any(String),providerDeploymentId:null})]));expect((await exerciseDevtestWebOnly(s.input,reopened,fake,s.refresh)).outcome).toBe("BLOCKED");expect(fake.calls()).toHaveLength(0)}finally{reopened.close()}
    }finally{s.cleanup()}
  });
  it("retains a locally declared API and Web baseline after restart without treating it as authenticated",async()=>{
    const s=await scenario();try{
      s.store.claimDevtestWebIntent(s.intent.id,s.approval.id,candidate,s.hash,s.expires);s.store.close();
      const reopened=new DevtestApprovalStore(s.file);try{
        expect(reopened.inspectWebBaseline(s.intent.id)).toEqual({apiSha:currentApi,apiDeploymentId:"11111111-1111-1111-1111-111111111111",webSha:currentWeb,webDeploymentId:"22222222-2222-2222-2222-222222222222"});
        expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:s.intent.id,state:"RECONCILIATION_REQUIRED",baseline:expect.objectContaining({apiSha:currentApi,provenance:"LOCAL_UNVERIFIED"})})]));
      }finally{reopened.close()}
    }finally{s.cleanup()}
  });
  it("does not migrate a v2 journal or execute without a durable baseline",async()=>{
    const s=await scenario(),fake=accepted();try{
      s.store.close();const synthetic=new DatabaseSync(s.file);try{synthetic.exec("DROP TABLE web_baselines; PRAGMA user_version=2;")}finally{synthetic.close()}
      const old=new DevtestApprovalStore(s.file);try{
        expect(old.inspectWebBaseline(s.intent.id)).toBeNull();expect(()=>old.recordDevtestWebOperation(candidate,s.expires,s.hash)).toThrow("JOURNAL_UPGRADE_REQUIRED");
        const confirmation=await confirmDevtestWebInstall(s.input,old,s.refresh);expect(confirmation).toBeNull();
        expect(await executeDevtestWebOnly(s.input,old,s.refresh,async()=>"synthetic",undefined,{enabled:true,fake})).toMatchObject({reason:"LIVE_INSTALL_AUTHORIZATION_REQUIRED",networkRequest:"NOT_SENT"});expect(fake.calls()).toHaveLength(0);
        const verify=new DatabaseSync(s.file,{readOnly:true});try{expect(verify.prepare("PRAGMA user_version").get()?.user_version).toBe(2)}finally{verify.close()}
      }finally{old.close()}
    }finally{s.cleanup()}
  });
  it("does not migrate an existing v3 journal or permit live confirmation without audited reconciliation",async()=>{
    const s=await scenario();try{
      s.store.close();const synthetic=new DatabaseSync(s.file);try{synthetic.exec('DROP TABLE web_reconciliation_events; PRAGMA user_version=3;')}finally{synthetic.close()}
      const old=new DevtestApprovalStore(s.file);try{expect(old.supportsAuditedReconciliation()).toBe(false);expect(await confirmDevtestWebInstall(s.input,old,s.refresh)).toBeNull();expect(readDevtestPendingOperations(s.file)).toMatchObject({status:'AVAILABLE'});}finally{old.close()}
      const verify=new DatabaseSync(s.file,{readOnly:true});try{expect(verify.prepare('PRAGMA user_version').get()?.user_version).toBe(3);expect(verify.prepare("SELECT name FROM sqlite_master WHERE name='web_reconciliation_events'").get()).toBeUndefined()}finally{verify.close()}
    }finally{s.cleanup()}
  });
  it("fails closed and retains the fence if revalidation throws after the claim",async()=>{
    const s=await scenario(),fake=accepted();try{
      const claim=s.store.claimDevtestWebIntent.bind(s.store);
      vi.spyOn(s.store,"claimDevtestWebIntent").mockImplementation((...args)=>{const result=claim(...args);Object.defineProperty(fixture.recovery,"observedAt",{get(){throw Error("synthetic-private-error")}});return result});
      const result=await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh);
      expect(result).toMatchObject({outcome:"BLOCKED",reason:"EVIDENCE_CHANGED_RECONCILIATION_REQUIRED",state:"RECONCILIATION_REQUIRED",networkRequest:"NOT_SENT"});
      expect(JSON.stringify(result)).not.toContain("synthetic-private-error");expect(fake.calls()).toHaveLength(0);expect(s.store.inspectIntent(s.intent.id)?.state).toBe("RECONCILIATION_REQUIRED");
    }finally{s.cleanup()}
  });
  it("keeps timeout, bad health and disconnected reconciliation uncertain without retry",async()=>{
    const s=await scenario(),fake=createExactShaHttpTestDouble({kind:"timeout"});try{
      expect(await exerciseDevtestWebOnly(s.input,s.store,fake,s.refresh)).toMatchObject({reason:"TIMEOUT_UNKNOWN",state:"RECONCILIATION_REQUIRED",retry:"NEVER_AUTOMATIC"});expect(fake.calls()).toHaveLength(1);
      expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:s.intent.id,dispatchAt:expect.any(String),providerDeploymentId:null})]));
      fixture.railway.services.web.sha=candidate;
      const health={kind:"SIMULATED",projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,observedAt:new Date().toISOString(),httpStatus:503,response:null};
      const session={connected:true,expiresAt:Date.now()+30000};
      const apiDeploymentId="11111111-1111-1111-1111-111111111111";
      expect(reconcileDevtestWebOnly(candidate,currentApi,apiDeploymentId,fixture.railway,health,session)).toMatchObject({state:"RECONCILIATION_REQUIRED",web:"OBSERVED_MATCH_NOT_POST_VERIFIED",api:"MATCHES_DECLARED_BASELINE_UNVERIFIED",health:"BLOCKED",smokeTests:"UNKNOWN",authorizedToDeploy:false,retry:"NEVER_AUTOMATIC"});
      const available={...health,httpStatus:200,response:{contentType:"text/html",htmlDocument:true,scriptReference:true}};expect(reconcileDevtestWebOnly(candidate,currentApi,apiDeploymentId,fixture.railway,available,session)).toMatchObject({state:"RECONCILIATION_REQUIRED",health:"UNKNOWN",smokeTests:"UNKNOWN"});
      fixture.railway.services.api.id="44444444-4444-4444-4444-444444444444";expect(reconcileDevtestWebOnly(candidate,currentApi,apiDeploymentId,fixture.railway,health,session).api).toBe("UNKNOWN");
      expect(reconcileDevtestWebOnly(candidate,currentApi,apiDeploymentId,fixture.railway,health,{...session,connected:false}).web).toBe("UNKNOWN");
    }finally{s.cleanup()}
  });
  it("correlates provider status with the exact local receipt while preserving the reconciliation fence",async()=>{
    const s=await scenario();try{
      const id="33333333-3333-3333-3333-333333333333",now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString(),session={connected:true,expiresAt:now+30000};
      fixture.railway.services.web={...fixture.railway.services.web,id,sha:candidate};
      fixture.history={targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt,expiresAt,current:{id,sha:candidate},recent:[{id,sha:candidate,status:"SUCCESS",createdAt:observedAt}]};
      const evidence={history:fixture.history,providerDeploymentId:id,dispatchAt:new Date(now-1000).toISOString()};
      const check=()=>reconcileDevtestWebOnly(candidate,currentApi,fixture.railway.services.api.id,fixture.railway,null,session,new Date(now),evidence);
      expect(check()).toMatchObject({providerDisposition:"ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED",state:"RECONCILIATION_REQUIRED",health:"UNKNOWN",authorizedToDeploy:false,retry:"NEVER_AUTOMATIC"});
      fixture.history.recent[0].status="FAILED";expect(check().providerDisposition).toBe("PROVIDER_FAILED_LOCAL_RECEIPT_UNVERIFIED");
      fixture.history.recent[0].status="DEPLOYING";expect(check().providerDisposition).toBe("IN_PROGRESS_LOCAL_RECEIPT_UNVERIFIED");
      fixture.history.recent[0].sha="d".repeat(40);expect(check().providerDisposition).toBe("UNKNOWN");
      fixture.history.recent[0].sha=candidate;fixture.history.environmentId="wrong";expect(check().providerDisposition).toBe("UNKNOWN");
      expect(reconcileDevtestWebOnly(candidate,currentApi,fixture.railway.services.api.id,fixture.railway,null,{...session,connected:false},new Date(now),evidence).providerDisposition).toBe("UNKNOWN");
    }finally{s.cleanup()}
  });
  it("binds a TLS shell-and-asset smoke to stable authenticated Web and API observations",async()=>{
    const s=await scenario();try{
      const id='33333333-3333-3333-3333-333333333333',now=Date.now(),beforeAt=new Date(now-3000).toISOString(),afterAt=new Date(now-500).toISOString(),smokeAt=new Date(now-1000).toISOString(),expiresAt=new Date(now+20000).toISOString(),session={connected:true,expiresAt:now+30000};
      fixture.railway.observedAt=beforeAt;fixture.railway.expiresAt=expiresAt;fixture.railway.services.web={...fixture.railway.services.web,id,sha:candidate};
      fixture.railwayAfter={...fixture.railway,observedAt:afterAt,services:{api:{...fixture.railway.services.api},web:{...fixture.railway.services.web}}};
      fixture.history={targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:afterAt,expiresAt,current:{id,sha:candidate},recent:[{id,sha:candidate,status:'SUCCESS',createdAt:beforeAt}]};
      fixture.smoke={status:'PUBLIC_WEB_SMOKE_OK',source:'FIXED_HTTPS_TLS',targetId:target.id,observedAt:smokeAt,expiresAt,authorizedToDeploy:false};
      const evidence={history:fixture.history,providerDeploymentId:id,dispatchAt:new Date(now-4000).toISOString(),afterRailwayProof:fixture.railwayAfter,smoke:fixture.smoke};
      const check=()=>reconcileDevtestWebOnly(candidate,currentApi,fixture.railway.services.api.id,fixture.railway,null,session,new Date(now),evidence);
      expect(check()).toMatchObject({deploymentLinkedSmoke:'PUBLIC_SHELL_ASSET_MATCH_LOCAL_RECEIPT_UNVERIFIED',state:'RECONCILIATION_REQUIRED',authorizedToDeploy:false});
      fixture.railwayAfter.services.api.sha='d'.repeat(40);expect(check().deploymentLinkedSmoke).toBe('UNKNOWN');fixture.railwayAfter.services.api.sha=currentApi;
      fixture.smoke={...fixture.smoke};expect(check().deploymentLinkedSmoke).toBe('UNKNOWN');expect(reconcileDevtestWebOnly(candidate,currentApi,fixture.railway.services.api.id,fixture.railway,null,{...session,connected:false},new Date(now),evidence).deploymentLinkedSmoke).toBe('UNKNOWN');
    }finally{s.cleanup()}
  });
  it.each(['SUCCESS','FAILED'] as const)("durably audits a session-reviewed %s result and prevents replay",async outcome=>{
    const s=await scenario();try{
      const providerId='33333333-3333-3333-3333-333333333333';s.store.claimDevtestWebIntent(s.intent.id,s.approval.id,candidate,s.hash,s.expires);s.store.recordDevtestWebReceipt(s.intent.id,s.approval.id,candidate,s.hash,providerId);
      const now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString(),session={connected:true,expiresAt:now+30000};
      fixture.railway.observedAt=observedAt;fixture.railway.expiresAt=expiresAt;
      if(outcome==='SUCCESS')fixture.railway.services.web={...fixture.railway.services.web,id:providerId,sha:candidate};
      fixture.railwayAfter={...fixture.railway,services:{api:{...fixture.railway.services.api},web:{...fixture.railway.services.web}}};
      fixture.history={targetId:target.id,projectId:target.projectId,environmentId:target.environmentId,serviceId:target.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt,expiresAt,current:{id:fixture.railway.services.web.id,sha:fixture.railway.services.web.sha},recent:[{id:providerId,sha:candidate,status:outcome,createdAt:observedAt}]};
      fixture.smoke={status:'PUBLIC_WEB_SMOKE_OK',source:'FIXED_HTTPS_TLS',targetId:target.id,observedAt,expiresAt,authorizedToDeploy:false};
      const report=reconcileDevtestWebOnly(candidate,currentApi,fixture.railway.services.api.id,fixture.railway,null,session,new Date(now),{history:fixture.history,providerDeploymentId:providerId,dispatchAt:observedAt,afterRailwayProof:fixture.railwayAfter,smoke:fixture.smoke});
      const baseline={apiSha:currentApi,apiDeploymentId:fixture.railway.services.api.id,webSha:currentWeb,webDeploymentId:'22222222-2222-2222-2222-222222222222'};
      expect(bindDevtestReconciliationReview({...report},s.intent.id,baseline,()=>true,true)).toBeNull();
      const capability=bindDevtestReconciliationReview(report,s.intent.id,baseline,()=>true,true);expect(capability).not.toBeNull();
      const expected=outcome==='SUCCESS'?'RECONCILIATION_REQUIRED':'RECONCILED_FAILURE',event=outcome==='SUCCESS'?'OBSERVED_UNCERTAIN':'RECONCILED_FAILURE';expect(s.store.recordDevtestWebReconciliation(capability)).toMatchObject({state:expected,provenance:'LOCAL_AUDIT_ONLY',authorizedToDeploy:false,retry:'NEVER_AUTOMATIC'});
      expect(()=>s.store.recordDevtestWebReconciliation(capability)).toThrow('RECONCILIATION_BLOCKED');const pending=readDevtestPendingOperations(s.file);expect(pending.status).toBe('AVAILABLE');expect(pending.operations.length).toBe(outcome==='SUCCESS'?1:0);
      s.store.close();const reopened=new DevtestApprovalStore(s.file);try{expect(reopened.inspectIntent(s.intent.id)?.state).toBe(expected);const db=new DatabaseSync(s.file,{readOnly:true});try{expect(db.prepare('SELECT outcome FROM web_reconciliation_events WHERE attempt_id=?').get(s.intent.id)?.outcome).toBe(event)}finally{db.close()}}finally{reopened.close()}
    }finally{s.cleanup()}
  });
  it('audits uncertain or post-restart observations without clearing the durable fence',async()=>{
    const s=await scenario();try{
      s.store.claimDevtestWebIntent(s.intent.id,s.approval.id,candidate,s.hash,s.expires);
      const now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString();fixture.railway.observedAt=observedAt;fixture.railway.expiresAt=expiresAt;
      const report=reconcileDevtestWebOnly(candidate,currentApi,fixture.railway.services.api.id,fixture.railway,null,{connected:true,expiresAt:now+30000},new Date(now));
      const baseline={apiSha:currentApi,apiDeploymentId:fixture.railway.services.api.id,webSha:currentWeb,webDeploymentId:fixture.railway.services.web.id};
      expect(bindDevtestReconciliationReview(report,s.intent.id,baseline,()=>false,true)).toBeNull();
      const cap=bindDevtestReconciliationReview(report,s.intent.id,baseline,()=>true,false);expect(s.store.recordDevtestWebReconciliation(cap)).toMatchObject({state:'RECONCILIATION_REQUIRED',authorizedToDeploy:false});
      expect(readDevtestPendingOperations(s.file).operations).toEqual(expect.arrayContaining([expect.objectContaining({id:s.intent.id,state:'RECONCILIATION_REQUIRED'})]));
      expect(()=>s.store.recordDevtestWebOperation('e'.repeat(40),s.expires,'f'.repeat(64))).toThrow('INTENT_BLOCKED');
    }finally{s.cleanup()}
  });
  it("does not accept an ordinary HTTP object or call a credential provider",async()=>{
    const s=await scenario();try{let refreshed=false;const result=await exerciseDevtestWebOnly(s.input,s.store,{},async()=>{refreshed=true;return s.refresh()});expect(result).toMatchObject({outcome:"BLOCKED",reason:"TRANSPORT_DISABLED",networkRequest:"NOT_SENT"});expect(refreshed).toBe(false);expect(s.store.inspectIntent(s.intent.id)?.state).toBe("PREPARED_NOT_EXECUTED");}finally{s.cleanup()}
  });
  it("blocks a different SHA and the combined scope while Web remains unresolved",async()=>{
    const s=await scenario();try{
      const other="e".repeat(40), web=s.store.recordDevtestWebApproval(other,s.expires,s.hash), combined=s.store.recordApproval(other,s.expires,s.hash);
      expect(()=>s.store.recordDevtestWebIntent(web.id,other,s.hash,s.expires)).toThrow("INTENT_BLOCKED");
      expect(()=>s.store.recordIntent(combined.id,other,s.hash,s.expires)).toThrow("INTENT_BLOCKED");
    }finally{s.cleanup()}
  });
  it("leaves a v1 journal intact and blocks a dispatch without an approved upgrade",async()=>{
    const s=await scenario();try{
      s.store.close();const synthetic=new DatabaseSync(s.file);try{synthetic.exec("DROP TABLE web_dispatches; PRAGMA user_version=1;")}finally{synthetic.close()}
      const old=new DevtestApprovalStore(s.file);try{
        expect(()=>old.claimDevtestWebIntent(s.intent.id,s.approval.id,candidate,s.hash,s.expires)).toThrow("JOURNAL_UPGRADE_REQUIRED");
        expect(()=>old.recordDevtestWebOperation(candidate,s.expires,s.hash)).toThrow("JOURNAL_UPGRADE_REQUIRED");
        expect(old.inspectIntent(s.intent.id)?.state).toBe("PREPARED_NOT_EXECUTED");
      }finally{old.close()}
      const check=new DatabaseSync(s.file,{readOnly:true});try{expect(check.prepare("PRAGMA user_version").get()?.user_version).toBe(1);expect(check.prepare("SELECT name FROM sqlite_master WHERE name='web_dispatches'").get()).toBeUndefined()}finally{check.close()}
      expect(readDevtestPendingOperations(s.file)).toMatchObject({status:"AVAILABLE",authorizedToDeploy:false});
    }finally{s.cleanup()}
  });
});
