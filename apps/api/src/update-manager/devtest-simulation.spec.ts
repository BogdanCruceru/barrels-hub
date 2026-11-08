import { describe, expect, it } from "vitest";
import { simulateDevtestDeployment } from "./devtest-simulation";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const base = { sha: "a".repeat(40), apiServiceId: target.apiServiceId, webServiceId: target.webServiceId };
describe("strictly simulated DevTest executor", () => {
  it.each([
    ["success", "SIMULATED_SUCCESS", "SIMULATED_SUCCESS", 2],
    ["web-fails", "SIMULATED_SUCCESS", "SIMULATED_FAILURE", 2],
    ["api-fails", "SIMULATED_FAILURE", "NOT_STARTED", 1],
    ["timeout", "SIMULATED_UNKNOWN", "NOT_STARTED", 1],
    ["contradictory", "SIMULATED_UNKNOWN", "NOT_STARTED", 1],
  ])("stops or continues safely for %s", (scenario, api, web, count) => {
    const result = simulateDevtestDeployment({ ...base, scenario });
    expect(result.outcomes).toEqual({ api, web }); expect(result.calls).toHaveLength(count);
    expect(result.authorizedToDeploy).toBe(false); expect(result.provenance).toBe("SIMULATED_UNVERIFIED"); expect(result.verdict).toBe("BLOCKED"); expect(result.message).toBe("NO DEPLOYMENT EXECUTED");
  });
  it("rejects invalid SHA, targets and scenarios before any simulation", () => {
    for (const input of [{ ...base, sha: "bad", scenario: "success" }, { ...base, apiServiceId: target.webServiceId, scenario: "success" }, { ...base, webServiceId: "wrong", scenario: "success" }, { ...base, scenario: "unknown" }]) expect(() => simulateDevtestDeployment(input)).toThrow("INVALID_SIMULATION_INPUT");
  });
});
