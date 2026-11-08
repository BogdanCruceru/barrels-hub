import { afterEach, describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { inspectDisabledRailwayTransport, modelDisabledTransportOutcome } from "./railway-exact-sha-disabled";
const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const sha = "a".repeat(40);
const base = { sha, projectId: target.projectId, environmentId: target.environmentId, serviceId: target.apiServiceId, claim: null };
afterEach(() => vi.unstubAllGlobals());
describe("disabled Railway exact-SHA transport", () => {
  it("builds a fixed-target descriptor but never invokes even a mocked network", () => {
    const network = vi.fn(); vi.stubGlobal("fetch", network);
    for (const serviceId of [target.apiServiceId, target.webServiceId]) {
      const result = inspectDisabledRailwayTransport({ ...base, serviceId });
      expect(result.descriptor).toEqual({ operation: "serviceInstanceDeployV2", projectId: target.projectId, environmentId: target.environmentId, serviceId, commitSha: sha });
      expect(result.networkRequest).toBe("NOT_SENT"); expect(result.authorizedToDeploy).toBe(false); expect(result.stops).toContain("APPROVAL_MISSING");
    }
    expect(network).not.toHaveBeenCalled();
  });
  it("rejects bad SHA or any wrong identity before preparing a descriptor", () => {
    for (const bad of [{ ...base, sha: "bad" }, { ...base, projectId: "wrong" }, { ...base, environmentId: "wrong" }, { ...base, serviceId: "wrong" }]) expect(inspectDisabledRailwayTransport(bad)).toMatchObject({ reason: "INVALID_TARGET_OR_SHA", descriptor: null, authorizedToDeploy: false });
  });
  it("rejects fabricated authorization and cannot send a request", () => {
    const network = vi.fn(); vi.stubGlobal("fetch", network);
    const result = inspectDisabledRailwayTransport({ ...base, claim: { approved: true, authenticated: true } });
    expect(result.stops).toContain("APPROVAL_NOT_AUTHENTICATED"); expect(result.status).toBe("BLOCKED"); expect(network).not.toHaveBeenCalled();
  });
  it.each([["web-fails", "SIMULATED_PARTIAL"], ["timeout", "SIMULATED_UNCERTAIN"], ["contradictory", "SIMULATED_UNCERTAIN"]])("models %s without invoking network or rollback", (scenario, disposition) => {
    const network = vi.fn(); vi.stubGlobal("fetch", network);
    const result = modelDisabledTransportOutcome({ sha, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, scenario });
    expect(result.disposition).toBe(disposition); expect(result.authorizedToDeploy).toBe(false); expect(result.retry).toBe("NEVER_AUTOMATIC"); expect(result.databaseRecovery).toBe("NOT_PERFORMED"); expect(network).not.toHaveBeenCalled();
  });
});
