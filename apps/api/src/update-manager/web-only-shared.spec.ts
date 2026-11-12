import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS, approvedGitHubRef } from "./approved-read-only-targets";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";
import { bindDevtestOperatorApproval, bindDevtestReconciliationReview, consumeDevtestReconciliationReview, confirmDevtestWebInstall, executeDevtestWebOnly, inspectWebOnly, reconcileDevtestWebOnly } from "./devtest-execution-coordinator";
import { createExactShaHttpTestDouble, dispatchWebOnlyExactSha, exerciseWebOnlyExactSha } from "./railway-exact-sha-http";

const fixture=vi.hoisted(()=>({github:null as any,railway:null as any,diff:null as any,recovery:null as any,history:null as any,smoke:null as any,auth:null as any}));
vi.mock("./github-candidate",()=>({isTrustedGithubCandidate:(v:unknown)=>v===fixture.github,isTrustedWebOnlyDiff:(v:unknown)=>v===fixture.diff}));
vi.mock("./browser-oauth",()=>({isTrustedBrowserObservation:(v:unknown)=>v===fixture.railway,isTrustedBrowserWebHistory:(v:unknown)=>v===fixture.history}));
vi.mock("./devtest-recovery-plan",()=>({createDevtestRecoveryPlan:()=>fixture.recovery,isTrustedDevtestRecovery:(v:unknown)=>v===fixture.recovery,createWebOnlyRecoveryPlan:()=>fixture.recovery,isTrustedWebOnlyRecovery:(v:unknown)=>v===fixture.recovery}));
vi.mock("./https-health-collector",()=>({isTrustedDevtestWebSmoke:(v:unknown)=>!!v&&v===fixture.smoke,isTrustedAuthenticatedWebSmoke:(v:unknown)=>!!v&&v===fixture.auth}));
const sha="a".repeat(40), apiSha="b".repeat(40), oldWeb="c".repeat(40);
const apiId="11111111-1111-1111-1111-111111111111",webId="22222222-2222-2222-2222-222222222222",deploymentId="33333333-3333-3333-3333-333333333333";

async function scenario(id: "development-test" | "client-production") {
  const target=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===id)!, now=Date.now(),observedAt=new Date(now).toISOString(),expiresAt=new Date(now+25000).toISOString(),sessionExpiresAt=now+120000,selection="source",ref=approvedGitHubRef(id,selection)!;
  fixture.github={instanceId:id,repository:"BogdanCruceru/barrels-hub",ref,sha,status:"VERIFIED_SOURCE",observedAt,expiresAt,approvedForRelease:false,authorizedToDeploy:false};
  fixture.railway={instanceId:id,projectId:target.projectId,environmentId:target.environmentId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:target.apiServiceId,id:apiId,sha:apiSha,state:"SUCCESS"},web:{serviceId:target.webServiceId,id:webId,sha:oldWeb,state:"SUCCESS"}}};
  // This executor-only fixture substitutes trusted evidence; the real GitHub
  // collector separately verifies the historical marker's exact SHA and diff.
  fixture.diff={targetId:id,projectId:target.projectId,environmentId:target.environmentId,apiServiceId:target.apiServiceId,webServiceId:target.webServiceId,baseSha:oldWeb,candidateSha:sha,ref,status:"WEB_FILES_ONLY",staticReadinessMarkerOnly:id==="development-test",source:"GITHUB_API",observedAt,expiresAt,authorizedToDeploy:false};
  fixture.recovery={provenance:"VERIFIED",targetId:id,projectId:target.projectId,environmentId:target.environmentId,candidateSha:sha,observedAt,expiresAt:new Date(now+90000).toISOString(),evidenceDigest:"d".repeat(64),webOnlyPolicy:{profile:id==="development-test"?"DEVTEST_WEB_ONLY":"CLIENT_WEB_ONLY_STRICT",source:"PASS",files:"PASS",rollback:"PROVIDER_AVAILABLE"},checks:["backup_coverage","backup_integrity","object_storage","restore_test","schema_compatibility","web_configuration","recovery_and_rollback"].map(check=>({id:check,status:"PASS"}))};
  fixture.history=null;fixture.smoke=null;fixture.auth=null;
  const root=resolve(process.cwd()),dir=mkdtempSync(join(root,".shared-web-synthetic-")),file=join(dir,"journal.sqlite"),store=new DevtestApprovalStore(file,{newVersion:5});
  const context={github:fixture.github,railway:fixture.railway,diff:fixture.diff,selection,sessionExpiresAt,sessionConnected:true};
  const base={targetId:id,shared:true,candidateSha:sha,projectId:target.projectId,environmentId:target.environmentId,apiServiceId:target.apiServiceId,webServiceId:target.webServiceId,expectedApiSha:apiSha,expectedWebSha:oldWeb,intentId:undefined,claim:null,selection,githubProof:fixture.github,railwayProof:fixture.railway,recoveryContext:context,sessionConnected:true,sessionExpiresAt};
  const pre=await inspectWebOnly(base,store);if(!pre.evidenceHash)throw Error("SYNTHETIC_PREFLIGHT_INVALID");
  const expires=now+60000,baseline={apiSha,apiDeploymentId:apiId,webSha:oldWeb,webDeploymentId:webId},operation=store.recordWebOnlyOperation(id,sha,expires,pre.evidenceHash,baseline,now);let active=true;
  const operatorProof=bindDevtestOperatorApproval({id:operation.approvalId,sha,expiresAt:expires,evidenceHash:pre.evidenceHash},()=>active);
  const input={...base,intentId:operation.intentId,operatorProof},refresh=async()=>({githubProof:fixture.github,railwayProof:fixture.railway,recoveryContext:context});
  const fake=createExactShaHttpTestDouble({kind:"response",status:200,body:JSON.stringify({data:{serviceInstanceDeployV2:deploymentId}})},{kind:"response",status:200,body:JSON.stringify({data:{projectToken:{projectId:target.projectId,environmentId:target.environmentId}}})});
  return {target,now,expires,file,store,input,refresh,fake,operation,baseline,expire:()=>{active=false},cleanup:()=>{try{store.close()}catch{};if(dir.startsWith(root+sep+".shared-web-synthetic-"))rmSync(dir,{recursive:true,force:true})}};
}

describe("shared Web-only executor with synthetic provider evidence",()=>{
  it("blocks the DevTest recovery policy and approval when Web configuration is unverified",async()=>{
    const s=await scenario("development-test");try{
      fixture.recovery.provenance="UNVERIFIED";
      fixture.recovery.storageExclusion=null;
      Object.assign(fixture.recovery.webOnlyPolicy,{recoveryStatus:"BLOCKED",storage:"UNKNOWN",restore:"NOT_TESTED",restorePolicy:"UNKNOWN",schema:"UNKNOWN"});
      const partial:Record<string,string>={backup_coverage:"UNKNOWN",backup_integrity:"UNKNOWN",object_storage:"UNKNOWN",restore_test:"UNKNOWN",schema_compatibility:"UNKNOWN",recovery_and_rollback:"UNKNOWN"};
      for(const item of fixture.recovery.checks)if(partial[item.id])item.status=partial[item.id];
      fixture.recovery.checks.find((item:any)=>item.id==="web_configuration").status="UNKNOWN";
      const result=await inspectWebOnly(s.input,s.store);
      expect(result.evidence.recovery).toBe("UNKNOWN");
      expect(result.webOnlyPolicy).toMatchObject({recoveryStatus:"BLOCKED",restore:"NOT_TESTED",storage:"UNKNOWN"});
      expect(result.stops).toContain("WEB_CONFIGURATION_UNVERIFIED");
      expect(result.stops).toContain("INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED");
      expect(result.evidenceHash).toBeNull();expect(result.approvalDeadline).toBeNull();
      expect(await confirmDevtestWebInstall(s.input,s.store,s.refresh)).toBeNull();
      expect(s.fake.calls()).toHaveLength(0);
    }finally{s.cleanup()}
  });
  it("cannot enable real transport for Client Production even with an injected credential",async()=>{
    const s=await scenario("client-production");try{
      const credentials=vi.fn(async()=>"synthetic");
      const result=await executeDevtestWebOnly(s.input,s.store,s.refresh,credentials,{}, {enabled:true});
      expect(result).toMatchObject({reason:"INVALID_TARGET_OR_SHA",networkRequest:"NOT_SENT"});
      expect(credentials).not.toHaveBeenCalled();expect(s.fake.calls()).toHaveLength(0);
      expect(s.store.inspectIntent(s.operation.intentId)?.state).toBe("PREPARED_NOT_EXECUTED");
    }finally{s.cleanup()}
  });
  it.each(["development-test","client-production"] as const)("records a single %s Web dispatch and never names the API",async id=>{
    const s=await scenario(id);try{
      const before=await inspectWebOnly(s.input,s.store);expect(before.postDeployment).toMatchObject({authenticatedSmoke:"PENDING",reconciliation:"PENDING"});
      const confirmed=await confirmDevtestWebInstall(s.input,s.store,s.refresh);expect(confirmed).not.toBeNull();
      const credentials=vi.fn(async()=>{throw Error("must not be called")});
      const result=await executeDevtestWebOnly(s.input,s.store,s.refresh,credentials,confirmed!.capability,{enabled:true,fake:s.fake});
      expect(result).toMatchObject({state:"DISPATCH_RECORDED",outcome:"SIMULATED_UNVERIFIED",api:"UNCHANGED",authorizedToDeploy:false});expect(credentials).not.toHaveBeenCalled();
      expect(JSON.parse(s.fake.calls()[0]!.body).variables).toEqual({serviceId:s.target.webServiceId,environmentId:s.target.environmentId,commitSha:sha});
      expect(s.store.inspectIntent(s.operation.intentId)?.state).toBe("DISPATCH_RECORDED");
      expect(readDevtestPendingOperations(s.file)).toMatchObject({status:"AVAILABLE",operations:[{id:s.operation.intentId,targetId:id,state:"DISPATCH_RECORDED",providerDeploymentId:deploymentId}],authorizedToDeploy:false});
      expect((await executeDevtestWebOnly(s.input,s.store,s.refresh,credentials,confirmed!.capability,{enabled:true,fake:s.fake})).reason).toBe("LIVE_INSTALL_AUTHORIZATION_REQUIRED");expect(s.fake.calls()).toHaveLength(1);
    }finally{s.cleanup()}
  });
  it("rejects API, wrong project, unknown target and an unsealed transport before credentials",async()=>{
    for(const id of ["development-test","client-production"] as const){const t=APPROVED_READ_ONLY_TARGETS.find(value=>value.id===id)!;
      for(const bad of [{targetId:id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,sha},{targetId:id,projectId:"wrong",environmentId:t.environmentId,serviceId:t.webServiceId,sha},{targetId:id,projectId:t.projectId,environmentId:"wrong",serviceId:t.webServiceId,sha},{targetId:id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,sha:"short"},{targetId:"commercial",projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,sha}]){const credential=vi.fn(async()=>"never-used");expect((await exerciseWebOnlyExactSha(bad,{},async()=>true)).reason).toBe("INVALID_TARGET_OR_SHA");expect((await dispatchWebOnlyExactSha(bad,credential,async()=>true)).reason).toBe("INVALID_TARGET_OR_SHA");expect(credential).not.toHaveBeenCalled();}
      expect((await exerciseWebOnlyExactSha({targetId:id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,sha},{},async()=>true)).reason).toBe("REAL_EXECUTOR_DISABLED");
    }
  });
  it("does not let Client Production inherit the DevTest Storage or restore exception",async()=>{
    const s=await scenario("client-production");try{fixture.recovery.webOnlyPolicy.profile="DEVTEST_WEB_ONLY";fixture.recovery.webOnlyPolicy.restore="NOT_TESTED";fixture.recovery.webOnlyPolicy.restorePolicy="DEVTEST_WEB_ONLY_EXCEPTION";fixture.recovery.storageExclusion={scope:"DEVTEST_17_DISPOSABLE_OBJECTS",databaseSha256:"8278a553efbe6aa765500526c74cc96c76777f24bfadd472d96ea97704f6abad"};fixture.recovery.checks.find((x:any)=>x.id==="restore_test").status="EXEMPT_DEVTEST_WEB_ONLY";expect((await inspectWebOnly(s.input,s.store)).stops).toEqual(expect.arrayContaining(["WEB_ONLY_SOURCE_UNVERIFIED","RESTORE_UNVERIFIED"]));}finally{s.cleanup()}
  });
  it("blocks stale, wrong-target or changed Web-only evidence",async()=>{
    const s=await scenario("client-production");try{fixture.diff.targetId="development-test";expect((await inspectWebOnly(s.input,s.store)).stops).toContain("WEB_ONLY_CHANGE_SCOPE_UNVERIFIED");fixture.diff.targetId="client-production";fixture.github.sha="f".repeat(40);expect((await inspectWebOnly(s.input,s.store)).stops).toContain("GITHUB_EVIDENCE_REQUIRED");fixture.github.sha=sha;fixture.github.expiresAt=new Date(s.now-1).toISOString();expect((await inspectWebOnly(s.input,s.store)).stops).toContain("GITHUB_EVIDENCE_REQUIRED");expect((await inspectWebOnly({...s.input,projectId:"wrong"},s.store)).stops).toContain("INVALID_TARGET_OR_SHA");expect((await inspectWebOnly({...s.input,apiServiceId:s.target.webServiceId},s.store)).stops).toContain("INVALID_TARGET_OR_SHA");expect(s.fake.calls()).toHaveLength(0)}finally{s.cleanup()}
  });
  it.each(["development-test","client-production"] as const)("requires fresh authenticated post-checks before %s can be marked successful",async id=>{
    const s=await scenario(id);try{
      const confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);expect(confirmation).not.toBeNull();await executeDevtestWebOnly(s.input,s.store,s.refresh,async()=>"unused",confirmation!.capability,{enabled:true,fake:s.fake});
      const now=Date.now(),at=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString();fixture.railway.observedAt=at;fixture.railway.expiresAt=expiresAt;fixture.railway.services.web.id=deploymentId;fixture.railway.services.web.sha=sha;
      fixture.history={targetId:id,projectId:s.target.projectId,environmentId:s.target.environmentId,serviceId:s.target.webServiceId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt:at,expiresAt,current:{id:deploymentId,sha},recent:[{id:deploymentId,sha,status:"SUCCESS",createdAt:at}]};
      fixture.smoke={targetId:id,source:"FIXED_HTTPS_TLS",status:"PUBLIC_WEB_SMOKE_OK",observedAt:at,expiresAt,authorizedToDeploy:false};
      const pending=readDevtestPendingOperations(s.file).operations[0]!,session={connected:true,expiresAt:now+30000},post=(auth:unknown)=>reconcileDevtestWebOnly(sha,apiSha,apiId,fixture.railway,null,session,new Date(),{targetId:id,history:fixture.history,providerDeploymentId:deploymentId,dispatchAt:pending.dispatchAt,afterRailwayProof:fixture.railway,smoke:fixture.smoke,authenticatedSmoke:auth});
      let capability=bindDevtestReconciliationReview(post(null),s.operation.intentId,s.baseline,()=>true,true);expect(s.store.recordWebOnlyReconciliation(capability)).toMatchObject({state:"RECONCILIATION_REQUIRED",authorizedToDeploy:false});
      fixture.auth={targetId:id==="development-test"?"client-production":"development-test",source:"FIXED_HTTPS_APP_SESSION",status:"AUTHENTICATED_SMOKE_OK",observedAt:at,expiresAt,authorizedToDeploy:false};expect(post(fixture.auth).authenticatedSmoke).toBe("UNKNOWN");
      fixture.auth.targetId=id;fixture.auth.status="BLOCKED";expect(post(fixture.auth).authenticatedSmoke).toBe("UNKNOWN");
      fixture.auth={targetId:id,source:"FIXED_HTTPS_APP_SESSION",status:"AUTHENTICATED_SMOKE_OK",observedAt:at,expiresAt,authorizedToDeploy:false};
      capability=bindDevtestReconciliationReview(post(fixture.auth),s.operation.intentId,s.baseline,()=>true,true);expect(s.store.recordWebOnlyReconciliation(capability)).toMatchObject({state:"VERIFIED_SUCCESS",authorizedToDeploy:false});
      expect(readDevtestPendingOperations(s.file).operations).toHaveLength(0);
      const next=s.store.recordWebOnlyOperation(id,sha,Date.now()+30000,"e".repeat(64),s.baseline);expect(next.intentId).not.toBe(s.operation.intentId);
    }finally{s.cleanup()}
  });
  it("does not resume a recorded dispatch after restart or allow another preparation",async()=>{
    const s=await scenario("client-production");try{const c=await confirmDevtestWebInstall(s.input,s.store,s.refresh);await executeDevtestWebOnly(s.input,s.store,s.refresh,async()=>"unused",c!.capability,{enabled:true,fake:s.fake});s.store.close();s.expire();const reopened=new DevtestApprovalStore(s.file);try{expect(readDevtestPendingOperations(s.file).operations[0]).toMatchObject({targetId:"client-production",state:"DISPATCH_RECORDED"});expect(()=>reopened.recordWebOnlyOperation("client-production",sha,Date.now()+30000,"e".repeat(64),s.baseline)).toThrow("INTENT_BLOCKED");expect(await confirmDevtestWebInstall(s.input,reopened,s.refresh)).toBeNull();}finally{reopened.close()}}finally{s.cleanup()}
  });
  it.each(["development-test","client-production"] as const)("keeps %s restart reconciliation uncertain despite matching provider observations",async id=>{
    const s=await scenario(id);try{
      const confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);expect(confirmation).not.toBeNull();
      await executeDevtestWebOnly(s.input,s.store,s.refresh,async()=>"unused",confirmation!.capability,{enabled:true,fake:s.fake});s.store.close();s.expire();
      const reopened=new DevtestApprovalStore(s.file);try{
        const pending=readDevtestPendingOperations(s.file).operations[0]!;expect(pending).toMatchObject({targetId:id,state:"DISPATCH_RECORDED",providerDeploymentId:deploymentId,baseline:{provenance:"LOCAL_UNVERIFIED"}});
        const now=Date.now(),at=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString();fixture.railway.observedAt=at;fixture.railway.expiresAt=expiresAt;fixture.railway.services.web.id=deploymentId;fixture.railway.services.web.sha=sha;
        fixture.history={targetId:id,projectId:s.target.projectId,environmentId:s.target.environmentId,serviceId:s.target.webServiceId,source:"RAILWAY_OAUTH",provenance:"VERIFIED",authorizedToDeploy:false,observedAt:at,expiresAt,current:{id:deploymentId,sha},recent:[{id:deploymentId,sha,status:"SUCCESS",createdAt:at}]};
        fixture.smoke={targetId:id,source:"FIXED_HTTPS_TLS",status:"PUBLIC_WEB_SMOKE_OK",observedAt:at,expiresAt,authorizedToDeploy:false};fixture.auth={targetId:id,source:"FIXED_HTTPS_APP_SESSION",status:"AUTHENTICATED_SMOKE_OK",observedAt:at,expiresAt,authorizedToDeploy:false};
        const report=reconcileDevtestWebOnly(sha,apiSha,apiId,fixture.railway,null,{connected:true,expiresAt:now+30000},new Date(),{targetId:id,history:fixture.history,providerDeploymentId:deploymentId,dispatchAt:pending.dispatchAt,afterRailwayProof:fixture.railway,smoke:fixture.smoke,authenticatedSmoke:fixture.auth});
        expect(report).toMatchObject({providerDisposition:"ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED",authenticatedSmoke:"VERIFIED",state:"RECONCILIATION_REQUIRED",authorizedToDeploy:false});
        expect(bindDevtestReconciliationReview({...report},s.operation.intentId,s.baseline,()=>true,false)).toBeNull();
        const review=bindDevtestReconciliationReview(report,s.operation.intentId,s.baseline,()=>true,false);expect(reopened.recordWebOnlyReconciliation(review)).toMatchObject({state:"RECONCILIATION_REQUIRED",authorizedToDeploy:false});
        expect(()=>reopened.recordWebOnlyReconciliation(review)).toThrow("RECONCILIATION_BLOCKED");expect(()=>reopened.recordWebOnlyOperation(id,sha,Date.now()+30000,"e".repeat(64),s.baseline)).toThrow("INTENT_BLOCKED");expect(s.fake.calls()).toHaveLength(1);
      }finally{reopened.close()}
    }finally{s.cleanup()}
  });
  it("reconciles a restarted DevTest operation only with corroborated provider history and authenticated checks",async()=>{
    const s=await scenario("development-test");try{
      const confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);expect(confirmation).not.toBeNull();
      await executeDevtestWebOnly(s.input,s.store,s.refresh,async()=>"unused",confirmation!.capability,{enabled:true,fake:s.fake});s.store.close();s.expire();
      const reopened=new DevtestApprovalStore(s.file);try{
        const pending=readDevtestPendingOperations(s.file).operations[0]!, now=Date.now(), at=new Date(now).toISOString(), expiresAt=new Date(now+20000).toISOString(), before=new Date(Date.parse(pending.dispatchAt!)-1000).toISOString();
        fixture.railway.observedAt=at;fixture.railway.expiresAt=expiresAt;fixture.railway.services.web.id=deploymentId;fixture.railway.services.web.sha=sha;
        fixture.history={targetId:'development-test',projectId:s.target.projectId,environmentId:s.target.environmentId,serviceId:s.target.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:at,expiresAt,current:{id:deploymentId,sha},historyCoverage:'ORDERED_PREFIX',recent:[{id:deploymentId,sha,status:'SUCCESS',createdAt:at},{id:webId,sha:oldWeb,status:'REMOVED',createdAt:before}]};
        fixture.smoke={targetId:'development-test',source:'FIXED_HTTPS_TLS',status:'PUBLIC_WEB_SMOKE_OK',observedAt:at,expiresAt,authorizedToDeploy:false};fixture.auth={targetId:'development-test',source:'FIXED_HTTPS_APP_SESSION',status:'AUTHENTICATED_SMOKE_OK',observedAt:at,expiresAt,authorizedToDeploy:false};
        const evidence={targetId:'development-test',history:fixture.history,providerDeploymentId:deploymentId,dispatchAt:pending.dispatchAt,baselineWeb:{id:webId,sha:oldWeb},afterRailwayProof:fixture.railway,smoke:fixture.smoke,authenticatedSmoke:fixture.auth};
        const review=()=>reconcileDevtestWebOnly(sha,apiSha,apiId,fixture.railway,null,{connected:true,expiresAt:now+30000},new Date(),evidence);
        const outcome=()=>consumeDevtestReconciliationReview(bindDevtestReconciliationReview(review(),s.operation.intentId,s.baseline,()=>true,false))?.outcome;
        expect(review().baselineEvidence).toBe('PROVIDER_CORROBORATED');
        fixture.auth.status='BLOCKED';expect(outcome()).toBe('OBSERVED_UNCERTAIN');fixture.auth.status='AUTHENTICATED_SMOKE_OK';
        fixture.history.expiresAt=new Date(now-1).toISOString();expect(outcome()).toBe('OBSERVED_UNCERTAIN');fixture.history.expiresAt=expiresAt;
        fixture.history.historyCoverage='UNKNOWN';expect(outcome()).toBe('OBSERVED_UNCERTAIN');fixture.history.historyCoverage='ORDERED_PREFIX';
        fixture.history.recent[0].sha='d'.repeat(40);expect(outcome()).toBe('OBSERVED_UNCERTAIN');fixture.history.recent[0].sha=sha;
        fixture.history.recent[1].sha='d'.repeat(40);expect(outcome()).toBe('OBSERVED_UNCERTAIN');fixture.history.recent[1].sha=oldWeb;
        fixture.history.recent.push({id:'44444444-4444-4444-4444-444444444444',sha:'d'.repeat(40),status:'FAILED',createdAt:at});expect(outcome()).toBe('OBSERVED_UNCERTAIN');fixture.history.recent.pop();
        fixture.history.recent.push({id:'44444444-4444-4444-4444-444444444444',sha:null,status:'UNKNOWN',createdAt:at});expect(outcome()).toBe('OBSERVED_UNCERTAIN');fixture.history.recent.pop();
        fixture.railway.services.api.sha='d'.repeat(40);expect(outcome()).toBe('OBSERVED_UNCERTAIN');fixture.railway.services.api.sha=apiSha;
        const cap=bindDevtestReconciliationReview(review(),s.operation.intentId,s.baseline,()=>true,false);
        expect(reopened.recordWebOnlyReconciliation(cap)).toMatchObject({state:'VERIFIED_SUCCESS',authorizedToDeploy:false});
        expect(readDevtestPendingOperations(s.file).operations).toHaveLength(0);expect(s.fake.calls()).toHaveLength(1);
      }finally{reopened.close()}
    }finally{s.cleanup()}
  });
  it.each(['development-test','client-production'] as const)("keeps %s restart uncertain for missing receipt or an inapplicable corroboration",async id=>{
    const s=await scenario(id);try{
      const fake=id==='development-test' ? createExactShaHttpTestDouble({kind:'timeout'},{kind:'response',status:200,body:JSON.stringify({data:{projectToken:{projectId:s.target.projectId,environmentId:s.target.environmentId}}})}) : s.fake;
      const confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);await executeDevtestWebOnly(s.input,s.store,s.refresh,async()=>"unused",confirmation!.capability,{enabled:true,fake});s.store.close();s.expire();
      const reopened=new DevtestApprovalStore(s.file);try{
        const pending=readDevtestPendingOperations(s.file).operations[0]!,now=Date.now(),at=new Date(now).toISOString(),expiresAt=new Date(now+20000).toISOString(),before=new Date(Date.parse(pending.dispatchAt!)-1000).toISOString();
        fixture.railway.observedAt=at;fixture.railway.expiresAt=expiresAt;fixture.railway.services.web={...fixture.railway.services.web,id:deploymentId,sha};
        fixture.history={targetId:id,projectId:s.target.projectId,environmentId:s.target.environmentId,serviceId:s.target.webServiceId,source:'RAILWAY_OAUTH',provenance:'VERIFIED',authorizedToDeploy:false,observedAt:at,expiresAt,current:{id:deploymentId,sha},historyCoverage:'ORDERED_PREFIX',recent:[{id:deploymentId,sha,status:'SUCCESS',createdAt:at},{id:webId,sha:oldWeb,status:'REMOVED',createdAt:before}]};
        fixture.smoke={targetId:id,source:'FIXED_HTTPS_TLS',status:'PUBLIC_WEB_SMOKE_OK',observedAt:at,expiresAt,authorizedToDeploy:false};fixture.auth={targetId:id,source:'FIXED_HTTPS_APP_SESSION',status:'AUTHENTICATED_SMOKE_OK',observedAt:at,expiresAt,authorizedToDeploy:false};
        const evidence={targetId:id,history:fixture.history,providerDeploymentId:id==='development-test'?null:deploymentId,dispatchAt:pending.dispatchAt,baselineWeb:{id:webId,sha:oldWeb},afterRailwayProof:fixture.railway,smoke:fixture.smoke,authenticatedSmoke:fixture.auth};
        const report=reconcileDevtestWebOnly(sha,apiSha,apiId,fixture.railway,null,{connected:true,expiresAt:now+30000},new Date(),evidence);
        expect(report.baselineEvidence).toBe('LOCAL_UNVERIFIED');expect(reopened.recordWebOnlyReconciliation(bindDevtestReconciliationReview(report,s.operation.intentId,s.baseline,()=>true,false))).toMatchObject({state:'RECONCILIATION_REQUIRED'});
        expect(()=>reopened.recordWebOnlyOperation(id,sha,Date.now()+30000,'e'.repeat(64),s.baseline)).toThrow('INTENT_BLOCKED');expect(fake.calls()).toHaveLength(1);
      }finally{reopened.close()}
    }finally{s.cleanup()}
  });
  it("does not replay an old preparation or approval after restart",async()=>{
    const s=await scenario("development-test");try{s.store.close();s.expire();const reopened=new DevtestApprovalStore(s.file);try{expect(readDevtestPendingOperations(s.file).operations[0]).toMatchObject({targetId:"development-test",state:"PREPARED_NOT_EXECUTED"});expect(await confirmDevtestWebInstall(s.input,reopened,s.refresh)).toBeNull();expect(()=>reopened.recordWebOnlyOperation("development-test",sha,Date.now()+30000,"e".repeat(64),s.baseline)).toThrow("INTENT_BLOCKED");expect(s.fake.calls()).toHaveLength(0)}finally{reopened.close()}}finally{s.cleanup()}
  });
  it("renews an expired DevTest preparation only after a new session-bound approval and preserves its operation",async()=>{
    vi.useFakeTimers();const s=await scenario("development-test");
    try{
      const original=s.store.inspectIntent(s.operation.intentId)!, hash=String(original.evidenceHash);
      expect(()=>s.store.renewPreparedWebOnlyOperation(sha,s.now+90000,hash,s.baseline,s.now)).toThrow("INTENT_BLOCKED");
      s.store.close();s.expire();
      vi.setSystemTime(s.expires+1);
      const now=Date.now(),at=new Date(now).toISOString(),until=new Date(now+20000).toISOString();
      for(const proof of [fixture.github,fixture.railway,fixture.diff]){proof.observedAt=at;proof.expiresAt=until;}
      const reopened=new DevtestApprovalStore(s.file);
      try{
        expect(await confirmDevtestWebInstall(s.input,reopened,s.refresh)).toBeNull();
        expect(()=>reopened.renewPreparedWebOnlyOperation("f".repeat(40),now+15000,hash,s.baseline,now)).toThrow("INTENT_BLOCKED");
        expect(()=>reopened.renewPreparedWebOnlyOperation(sha,now+15000,"f".repeat(64),s.baseline,now)).toThrow("INTENT_BLOCKED");
        expect(()=>reopened.renewPreparedWebOnlyOperation(sha,now+15000,hash,{...s.baseline,apiSha:"f".repeat(40)},now)).toThrow("INTENT_BLOCKED");
        const renewal=reopened.renewPreparedWebOnlyOperation(sha,now+15000,hash,s.baseline,now);
        expect(renewal.intentId).toBe(s.operation.intentId);expect(renewal.approvalId).not.toBe(s.operation.approvalId);
        expect(reopened.inspectIntent(renewal.intentId)).toEqual(original);
        expect(()=>reopened.renewPreparedWebOnlyOperation(sha,now+15000,hash,s.baseline,now)).toThrow("INTENT_BLOCKED");
        let active=true;
        const operatorProof=bindDevtestOperatorApproval({id:renewal.approvalId,sha,expiresAt:now+15000,evidenceHash:hash},()=>active);
        const input={...s.input,operatorProof};
        expect(reopened.matchesWebOnlyApproval("client-production",renewal.intentId,renewal.approvalId,sha,hash,now+15000)).toBe(false);
        active=false;expect(await confirmDevtestWebInstall(input,reopened,s.refresh)).toBeNull();expect(s.fake.calls()).toHaveLength(0);active=true;
        expect((await inspectWebOnly(input,reopened)).stops).toEqual(["REAL_EXECUTOR_DISABLED"]);
        const confirmation=await confirmDevtestWebInstall(input,reopened,s.refresh);expect(confirmation).not.toBeNull();
        const result=await executeDevtestWebOnly(input,reopened,s.refresh,async()=>"unused",confirmation!.capability,{enabled:true,fake:s.fake});
        expect(result).toMatchObject({state:"DISPATCH_RECORDED",api:"UNCHANGED",authorizedToDeploy:false});
        expect(JSON.parse(s.fake.calls()[0]!.body).variables).toEqual({serviceId:s.target.webServiceId,environmentId:s.target.environmentId,commitSha:sha});
        expect(()=>reopened.renewPreparedWebOnlyOperation(sha,now+15000,hash,s.baseline,now)).toThrow("INTENT_BLOCKED");
        active=false;expect(await confirmDevtestWebInstall(input,reopened,s.refresh)).toBeNull();expect(s.fake.calls()).toHaveLength(1);
      }finally{reopened.close()}
    }finally{vi.useRealTimers();s.cleanup()}
  });
  it("never renews a Client Production preparation under the DevTest exception",async()=>{
    vi.useFakeTimers();const s=await scenario("client-production");
    try{const original=s.store.inspectIntent(s.operation.intentId)!;vi.setSystemTime(s.expires+1);expect(()=>s.store.renewPreparedWebOnlyOperation(sha,Date.now()+10000,String(original.evidenceHash),s.baseline)).toThrow("INTENT_BLOCKED");expect(s.store.inspectIntent(s.operation.intentId)).toEqual(original);expect(s.fake.calls()).toHaveLength(0)}finally{vi.useRealTimers();s.cleanup()}
  });
  it.each(["development-test","client-production"] as const)("fences a %s timeout and never retries",async id=>{
    const s=await scenario(id);try{
      const fake=createExactShaHttpTestDouble({kind:"timeout"},{kind:"response",status:200,body:JSON.stringify({data:{projectToken:{projectId:s.target.projectId,environmentId:s.target.environmentId}}})});
      const confirmation=await confirmDevtestWebInstall(s.input,s.store,s.refresh);expect(confirmation).not.toBeNull();
      const result=await executeDevtestWebOnly(s.input,s.store,s.refresh,async()=>{throw Error("NO_CREDENTIAL")},confirmation!.capability,{enabled:true,fake});
      expect(result).toMatchObject({state:"RECONCILIATION_REQUIRED",reason:"TIMEOUT_UNKNOWN",api:"UNCHANGED",authorizedToDeploy:false});expect(fake.calls()).toHaveLength(1);
      expect(readDevtestPendingOperations(s.file).operations[0]).toMatchObject({targetId:id,state:"RECONCILIATION_REQUIRED",providerDeploymentId:null});
      expect(await confirmDevtestWebInstall(s.input,s.store,s.refresh)).toBeNull();expect(()=>s.store.recordWebOnlyOperation(id,sha,Date.now()+30000,"e".repeat(64),s.baseline)).toThrow("INTENT_BLOCKED");
    }finally{s.cleanup()}
  });
  it("blocks concurrent confirmation, changed SHA and interruption after the dispatch fence",async()=>{
    const s=await scenario("development-test");try{
      expect((await inspectWebOnly({...s.input,expectedWebSha:"d".repeat(40)},s.store)).stops).toContain("CURRENT_WEB_CHANGED");
      const pair=await Promise.all([confirmDevtestWebInstall(s.input,s.store,s.refresh),confirmDevtestWebInstall(s.input,s.store,s.refresh)]);expect(pair.filter(Boolean)).toHaveLength(1);
      let calls=0;const interrupted=async()=>{if(++calls>1)throw Error("synthetic interruption");return s.refresh()};
      const result=await executeDevtestWebOnly(s.input,s.store,interrupted,async()=>"unused",pair.find(Boolean)!.capability,{enabled:true,fake:s.fake});
      expect(result).toMatchObject({state:"RECONCILIATION_REQUIRED",reason:"EVIDENCE_CHANGED_RECONCILIATION_REQUIRED",authorizedToDeploy:false});expect(s.fake.calls()).toHaveLength(0);
      expect(readDevtestPendingOperations(s.file).operations[0]).toMatchObject({state:"RECONCILIATION_REQUIRED",providerDeploymentId:null});
    }finally{s.cleanup()}
  });
  it.each(["development-test","client-production"] as const)("prevents duplicate %s preparation across journal connections",async id=>{
    const s=await scenario(id);try{const second=new DevtestApprovalStore(s.file);try{expect(()=>second.recordWebOnlyOperation(id,sha,Date.now()+30000,"e".repeat(64),s.baseline)).toThrow("INTENT_BLOCKED");expect(readDevtestPendingOperations(s.file).operations).toHaveLength(1)}finally{second.close()}}finally{s.cleanup()}
  });
  it("does not migrate an existing v4 journal to v5",()=>{
    const root=resolve(process.cwd()),dir=mkdtempSync(join(root,".shared-web-old-journal-")),file=join(dir,"synthetic.sqlite");
    try{const old=new DevtestApprovalStore(file);old.close();const before=readFileSync(file);const reopened=new DevtestApprovalStore(file,{newVersion:5});try{expect(reopened.supportsAuditedReconciliation()).toBe(true);expect(reopened.supportsSharedWebOnly()).toBe(false);expect(()=>reopened.recordWebOnlyOperation("client-production",sha,Date.now()+30000,"e".repeat(64),{apiSha,apiDeploymentId:apiId,webSha:oldWeb,webDeploymentId:webId})).toThrow("INVALID_APPROVAL");}finally{reopened.close()}expect(readFileSync(file)).toEqual(before)}
    finally{if(dir.startsWith(root+sep+".shared-web-old-journal-"))rmSync(dir,{recursive:true,force:true})}
  });
});
