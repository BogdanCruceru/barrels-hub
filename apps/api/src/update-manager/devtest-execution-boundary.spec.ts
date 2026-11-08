import { describe, expect, it } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createDevtestExecutionBoundary } from "./devtest-execution-boundary";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const now = new Date("2026-11-09T10:00:00.000Z"), sha = "a".repeat(40);
const claim = () => ({ requestId: "1".repeat(32), repository: "BogdanCruceru/barrels-hub", candidateSha: sha, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, action: "DEPLOY_EXACT_SHA", expiresAt: "2026-11-09T10:05:00.000Z" });
describe("DevTest disabled execution boundary", () => {
  it("never authorizes even a complete manually supplied claim or forged evidence", () => {
    const boundary = createDevtestExecutionBoundary();
    const result = boundary.assess(claim(), sha, now);
    expect(result.authorizedToDeploy).toBe(false); expect(result.verdict).toBe("BLOCKED");
    expect(result.stops).toEqual(expect.arrayContaining(["APPROVAL_NOT_AUTHENTICATED", "SCHEMA_UNVERIFIED", "BACKUP_UNVERIFIED", "RESTORE_UNVERIFIED", "WEB_CONFIGURATION_UNVERIFIED", "RAILWAY_OBSERVATION_UNVERIFIED", "REAL_EXECUTOR_DISABLED"]));
    expect(boundary.assess({ ...claim(), approved: true, verified: true }, sha, now).stops).toContain("APPROVAL_INVALID");
    expect(boundary.assess(null, sha, now).stops).toContain("APPROVAL_MISSING");
  });
  it("rejects target, SHA, action, identity and expiry mismatches", () => {
    for (const bad of [{ ...claim(), repository: "wrong/repo" }, { ...claim(), projectId: "wrong" }, { ...claim(), environmentId: "wrong" }, { ...claim(), apiServiceId: target.webServiceId }, { ...claim(), webServiceId: "wrong" }, { ...claim(), candidateSha: "b".repeat(40) }, { ...claim(), action: "ROLLBACK" }]) {
      const result = createDevtestExecutionBoundary().assess(bad, sha, now); expect(result.stops).toContain("AUTHORIZATION_BINDING_MISMATCH"); expect(result.authorizedToDeploy).toBe(false);
    }
    expect(createDevtestExecutionBoundary().assess({ ...claim(), expiresAt: "2026-11-09T09:59:59.000Z" }, sha, now).stops).toContain("APPROVAL_EXPIRED_OR_INVALID");
  });
  it("detects a replay only within the isolated in-memory model", () => {
    const boundary = createDevtestExecutionBoundary(); boundary.assess(claim(), sha, now);
    const replay = boundary.assess(claim(), sha, now); expect(replay.stops).toContain("REPLAY_DETECTED"); expect(replay.replayScope).toBe("IN_MEMORY_MODEL_ONLY");
  });
  it.each([["success", "SIMULATED_COMPLETE"], ["web-fails", "SIMULATED_PARTIAL"], ["api-fails", "SIMULATED_STOPPED"], ["timeout", "SIMULATED_UNCERTAIN"], ["contradictory", "SIMULATED_UNCERTAIN"]])("models %s without authority or recovery", (scenario, disposition) => {
    const result = createDevtestExecutionBoundary().simulate({ sha, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, scenario });
    expect(result.disposition).toBe(disposition); expect(result.authorizedToDeploy).toBe(false); expect(result.simulation.provenance).toBe("SIMULATED_UNVERIFIED"); expect(result.retry).toBe("NEVER_AUTOMATIC"); expect(result.rollback).toBe("UNKNOWN_REQUIRES_SEPARATE_AUTHORIZATION"); expect(result.databaseRecovery).toBe("NOT_PERFORMED");
  });
});
