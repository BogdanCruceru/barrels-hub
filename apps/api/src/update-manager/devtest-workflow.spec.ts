import { describe, expect, it } from "vitest";
import { createDevtestWorkflow } from "./devtest-workflow";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!, sha = "a".repeat(40), now = new Date("2026-11-09T10:00:00.000Z");
describe("DevTest integrated workflow", () => {
  it("binds candidate and fixed target, never treating operator intent as approval", () => {
    const r = createDevtestWorkflow(sha, "success", true, now);
    expect(r).toMatchObject({ sha, target: { id: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId }, verdict: "BLOCKED", authorizedToDeploy: false, candidate: { status: "MANUAL_UNAPPROVED" }, targetVerification: "UNKNOWN", approval: { intent: "DECLARED_SIMULATED_INTENT", authorizedToDeploy: false } });
    expect(r.approval.stops).toContain("APPROVAL_MISSING"); expect(r.recovery.provenance).toBe("UNVERIFIED"); expect(r.prepare.every(p => p.networkRequest === "NOT_SENT" && p.authorizedToDeploy === false)).toBe(true);
  });
  it.each([["web-fails", "SIMULATED_PARTIAL"], ["api-fails", "SIMULATED_STOPPED"], ["timeout", "SIMULATED_UNCERTAIN"], ["contradictory", "SIMULATED_UNCERTAIN"]])("reconciles %s without retry or recovery", (scenario, disposition) => {
    const r = createDevtestWorkflow(sha, scenario, false, now); expect(r.reconciliation).toMatchObject({ disposition, retry: "NEVER_AUTOMATIC", rollback: "UNKNOWN_REQUIRES_SEPARATE_AUTHORIZATION", databaseRecovery: "NOT_PERFORMED" }); expect(r.authorizedToDeploy).toBe(false); expect(r.simulation.provenance).toBe("SIMULATED_UNVERIFIED");
  });
  it("rejects invalid candidate and scenario", () => { expect(() => createDevtestWorkflow("bad", "success", false, now)).toThrow(); expect(() => createDevtestWorkflow(sha, "unexpected", false, now)).toThrow(); });
});
