import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createDevtestRecoveryPlan } from "./devtest-recovery-plan";
import { createDevtestExecutionBoundary } from "./devtest-execution-boundary";
import { inspectDisabledRailwayTransport } from "./railway-exact-sha-disabled";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
/** Workflow report is a simulation, not authenticated candidate or target evidence. */
export function createDevtestWorkflow(sha: string, scenario: string, operatorIntent: boolean, now = new Date(), localObservation: unknown = null) {
  if (!/^[a-f0-9]{40}$/.test(sha) || !["success", "web-fails", "api-fails", "timeout", "contradictory"].includes(scenario) || typeof operatorIntent !== "boolean") throw Error("INVALID_WORKFLOW_INPUT");
  const boundary = createDevtestExecutionBoundary();
  const approval = boundary.assess(null, sha, now);
  const recovery = createDevtestRecoveryPlan(sha, null, now, localObservation);
  const prepare = [target.apiServiceId, target.webServiceId].map(serviceId => inspectDisabledRailwayTransport({ sha, projectId: target.projectId, environmentId: target.environmentId, serviceId, claim: null }, now));
  const result = boundary.simulate({ sha, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, scenario });
  return { mode: "SIMULATED_UNVERIFIED" as const, message: "NO DEPLOYMENT EXECUTED" as const, verdict: "BLOCKED" as const, authorizedToDeploy: false as const, sha, target: { id: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId }, observedAt: now.toISOString(), candidate: { status: "MANUAL_UNAPPROVED" as const }, targetVerification: "UNKNOWN" as const, recovery, approval: { intent: operatorIntent ? "DECLARED_SIMULATED_INTENT" as const : "ABSENT" as const, authorizedToDeploy: false as const, stops: approval.stops }, prepare, simulation: result.simulation, reconciliation: { disposition: result.disposition, retry: result.retry, rollback: result.rollback, databaseRecovery: result.databaseRecovery }, realStop: ["APPROVAL", "CANDIDATE_PROVENANCE", "TARGET_FRESHNESS", "SCHEMA", "BACKUP", "RESTORE", "WEB_CONFIGURATION", "ARTIFACT_IDENTITY"] };
}
