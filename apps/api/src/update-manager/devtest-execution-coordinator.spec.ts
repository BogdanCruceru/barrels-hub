import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { DevtestApprovalStore } from "./devtest-approval-store";
import { inspectDevtestExecution, inspectDevtestWebOnly, reconcileDevtestResults } from "./devtest-execution-coordinator";
import { createExactShaHttpTestDouble, exerciseExactShaHttp } from "./railway-exact-sha-http";
import * as transport from "./railway-exact-sha-http";

const t = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "development-test")!, sha = "a".repeat(40), digest = "b".repeat(64);
const fixed = { candidateSha: sha, projectId: t.projectId, environmentId: t.environmentId, apiServiceId: t.apiServiceId, webServiceId: t.webServiceId, claim: null };
const create = () => new DevtestApprovalStore(join(mkdtempSync(join(process.cwd(), ".coordinator-test-")), "journal.sqlite"));

describe("disabled DevTest execution coordinator", () => {
  it("never invokes a deployment transport during read-only Web preflight", async () => {
    const spy=vi.spyOn(transport,"exerciseExactShaHttp");try{
      const r=await inspectDevtestWebOnly({...fixed,expectedApiSha:"b".repeat(40),expectedWebSha:"c".repeat(40),intentId:undefined},null);
      expect(r).toMatchObject({verdict:"BLOCKED",authorizedToDeploy:false,networkRequest:"NOT_SENT"});expect(spy).not.toHaveBeenCalled();
    }finally{spy.mockRestore()}
  });
  it("keeps Web-only blocked with the real, unauthenticated recovery evaluator", async () => {
    const r=await inspectDevtestWebOnly({...fixed,expectedApiSha:"b".repeat(40),expectedWebSha:"c".repeat(40),intentId:undefined},null);
    expect(r).toMatchObject({scope:"WEB_ONLY",verdict:"BLOCKED",api:"UNCHANGED",authorizedToDeploy:false,networkRequest:"NOT_SENT",evidence:{recovery:"UNKNOWN"}});
    expect(r.stops).toEqual(expect.arrayContaining(["REAL_EXECUTOR_DISABLED","BACKUP_UNVERIFIED","RESTORE_UNVERIFIED","SCHEMA_UNVERIFIED","WEB_CONFIGURATION_UNVERIFIED","INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED"]));
  });
  it("binds a durable intent but blocks all unverified release gates and network", async () => {
    const store = create(), now = Date.now(), approval = store.recordApproval(sha, now + 60000, digest, now), intent = store.recordIntent(approval.id, sha, digest, now + 60000, now);
    try {
      const r = await inspectDevtestExecution({ ...fixed, intentId: intent.id }, store, new Date(now));
      expect(r).toMatchObject({ verdict: "BLOCKED", authorizedToDeploy: false, intentState: "PREPARED_NOT_EXECUTED", networkRequest: "NOT_SENT", retry: "NEVER_AUTOMATIC" });
      expect(r.stops).toEqual(expect.arrayContaining(["REAL_EXECUTOR_DISABLED", "OPERATOR_SESSION_REVALIDATION_REQUIRED", "BACKUP_UNVERIFIED", "RESTORE_UNVERIFIED", "SCHEMA_UNVERIFIED", "WEB_CONFIGURATION_UNVERIFIED"]));
      expect(r.http.map(x => x.reason)).toEqual(["TRANSPORT_DISABLED", "TRANSPORT_DISABLED"]);
      expect(() => store.recordIntent(approval.id, sha, digest, now + 60000, now)).toThrow("INTENT_BLOCKED");
      const wrong = await inspectDevtestExecution({ ...fixed, apiServiceId: t.webServiceId, intentId: intent.id }, store, new Date(now)); expect(wrong.stops).toContain("INVALID_TARGET_OR_SHA");
      const stale = await inspectDevtestExecution({ ...fixed, intentId: intent.id }, store, new Date(now + 60001)); expect(stale.stops).toContain("LOCAL_APPROVAL_EXPIRED");
      store.markUncertain(intent.id); const uncertain = await inspectDevtestExecution({ ...fixed, intentId: intent.id }, store, new Date(now)); expect(uncertain.stops).toContain("RECONCILIATION_REQUIRED");
    } finally { store.close(); }
  });
  it("keeps a missing intent and forged approval blocked", async () => {
    const store = create(); try { const now=Date.now(), proof={status:'VERIFIED_SOURCE',provenance:'VERIFIED',sha,observedAt:new Date(now).toISOString(),expiresAt:new Date(now+20000).toISOString()}; const r = await inspectDevtestExecution({ ...fixed, intentId: "bad", claim: { approved: true }, githubProof:proof, railwayProof:proof, sessionConnected:true, sessionExpiresAt:now+30000 }, store); expect(r.stops).toEqual(expect.arrayContaining(["LOCAL_INTENT_MISSING", "APPROVAL_INVALID", "GITHUB_EVIDENCE_REQUIRED", "RAILWAY_EVIDENCE_REQUIRED"])); expect(r.evidence).toEqual({github:'UNKNOWN',railway:'UNKNOWN'}); expect(r.authorizedToDeploy).toBe(false); } finally { store.close(); }
  });
  it("retains uncertainty and rejects duplicates across journal restart", async () => {
    const file = join(mkdtempSync(join(process.cwd(), ".coordinator-restart-")), "journal.sqlite"), now = Date.now();
    const first = new DevtestApprovalStore(file), approval = first.recordApproval(sha, now + 60000, digest, now), intent = first.recordIntent(approval.id, sha, digest, now + 60000, now);
    first.markUncertain(intent.id); first.close();
    const second = new DevtestApprovalStore(file);
    try { expect((await inspectDevtestExecution({ ...fixed, intentId: intent.id }, second, new Date(now))).stops).toContain("RECONCILIATION_REQUIRED"); expect(() => second.recordIntent(approval.id, sha, digest, now + 60000, now)).toThrow("INTENT_BLOCKED"); } finally { second.close(); }
  });
  it("reconciles mock accepted and uncertain replies without retry or rollback", async () => {
    const input = { projectId:t.projectId, environmentId:t.environmentId, serviceId:t.apiServiceId, sha }, accepted = createExactShaHttpTestDouble({ kind:"response", status:200, body:JSON.stringify({data:{serviceInstanceDeployV2:"11111111-1111-1111-1111-111111111111"}}) }), timeout = createExactShaHttpTestDouble({kind:"timeout"}), denied = createExactShaHttpTestDouble({kind:"response",status:403,body:"synthetic"});
    const [a, b, c] = await Promise.all([exerciseExactShaHttp(input, async () => "synthetic", accepted), exerciseExactShaHttp({...input,serviceId:t.webServiceId}, async () => "synthetic", timeout), exerciseExactShaHttp(input, async () => "synthetic", denied)]);
    expect(a.reason).toBe("SIMULATED_ACCEPTED_UNVERIFIED"); expect(b.reason).toBe("TIMEOUT_UNKNOWN"); expect(c.reason).toBe("HTTP_UNKNOWN");
    expect(reconcileDevtestResults(a, b)).toMatchObject({ disposition:"RECONCILIATION_REQUIRED", authorizedToDeploy:false, retry:"NEVER_AUTOMATIC" });
    expect(reconcileDevtestResults(c, null).disposition).toBe("RECONCILIATION_REQUIRED");
    expect(reconcileDevtestResults(a, a).disposition).toBe("RECONCILIATION_REQUIRED");
    expect(accepted.calls()).toHaveLength(1); expect(timeout.calls()).toHaveLength(1); expect(denied.calls()).toHaveLength(1);
  });
});
