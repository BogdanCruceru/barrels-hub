import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

type Scenario = "success" | "web-fails" | "api-fails" | "timeout" | "contradictory";
type Outcome = "SIMULATED_SUCCESS" | "SIMULATED_FAILURE" | "SIMULATED_UNKNOWN" | "NOT_STARTED";
const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const scenarios: readonly string[] = ["success", "web-fails", "api-fails", "timeout", "contradictory"];

/** Pure in-memory simulation. No provider client, credentials or network access. */
export function simulateDevtestDeployment(input: { sha: unknown; apiServiceId: unknown; webServiceId: unknown; scenario: unknown }) {
  if (typeof input.sha !== "string" || !/^[a-f0-9]{40}$/.test(input.sha) || input.apiServiceId !== target.apiServiceId || input.webServiceId !== target.webServiceId || typeof input.scenario !== "string" || !scenarios.includes(input.scenario)) throw new Error("INVALID_SIMULATION_INPUT");
  const scenario = input.scenario as Scenario;
  const outcomes: { api: Outcome; web: Outcome } = { api: "NOT_STARTED", web: "NOT_STARTED" };
  const calls: string[] = [];
  // Deliberately closed fake adapter; its results are never provider observations.
  const fakeDeploy = (serviceId: string): Outcome => {
    calls.push(serviceId);
    if (serviceId === target.apiServiceId) {
      const evidence = scenario === "contradictory" ? ["SIMULATED_SUCCESS", "SIMULATED_FAILURE"] : scenario === "api-fails" ? ["SIMULATED_FAILURE"] : scenario === "timeout" ? [] : ["SIMULATED_SUCCESS"];
      return evidence.length === 1 ? evidence[0] as Outcome : "SIMULATED_UNKNOWN";
    }
    return scenario === "web-fails" ? "SIMULATED_FAILURE" : "SIMULATED_SUCCESS";
  };
  outcomes.api = fakeDeploy(target.apiServiceId);
  if (outcomes.api === "SIMULATED_SUCCESS") outcomes.web = fakeDeploy(target.webServiceId);
  return { mode: "SIMULATED" as const, message: "NO DEPLOYMENT EXECUTED" as const, authorizedToDeploy: false as const, provenance: "SIMULATED_UNVERIFIED" as const, verdict: "BLOCKED" as const, targetId: target.id, sha: input.sha, scenario, outcomes, calls };
}
