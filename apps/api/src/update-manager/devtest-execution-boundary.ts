import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { simulateDevtestDeployment } from "./devtest-simulation";

/** Data contract only: this object is not an authenticated approval or a capability. */
export type DeploymentAuthorizationClaim = Readonly<{
  requestId: string; repository: string; candidateSha: string; projectId: string;
  environmentId: string; apiServiceId: string; webServiceId: string;
  action: "DEPLOY_EXACT_SHA"; expiresAt: string;
}>;
const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const sha = /^[a-f0-9]{40}$/;
const requestId = /^[a-f0-9]{32}$/;
const keys = ["requestId", "repository", "candidateSha", "projectId", "environmentId", "apiServiceId", "webServiceId", "action", "expiresAt"];
const object = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === "object" && !Array.isArray(x);

/** Isolated local replay model only. It cannot issue, authenticate or consume a real approval. */
export function createDevtestExecutionBoundary() {
  const seen = new Set<string>();
  return {
    assess(claim: unknown, intendedSha: unknown, now = new Date()) {
      const stops: string[] = ["APPROVAL_NOT_AUTHENTICATED", "SCHEMA_UNVERIFIED", "BACKUP_UNVERIFIED", "RESTORE_UNVERIFIED", "WEB_CONFIGURATION_UNVERIFIED", "RAILWAY_OBSERVATION_UNVERIFIED", "REAL_EXECUTOR_DISABLED"];
      if (claim == null) stops.unshift("APPROVAL_MISSING");
      else if (!object(claim) || Object.keys(claim).length !== keys.length || !keys.every(k => Object.hasOwn(claim, k))) stops.unshift("APPROVAL_INVALID");
      else {
        const timestamp = typeof claim.expiresAt === "string" ? Date.parse(claim.expiresAt) : NaN;
        if (typeof intendedSha !== "string" || !sha.test(intendedSha) || claim.candidateSha !== intendedSha || claim.repository !== "BogdanCruceru/barrels-hub" || claim.projectId !== target.projectId || claim.environmentId !== target.environmentId || claim.apiServiceId !== target.apiServiceId || claim.webServiceId !== target.webServiceId || claim.action !== "DEPLOY_EXACT_SHA") stops.unshift("AUTHORIZATION_BINDING_MISMATCH");
        if (!Number.isFinite(timestamp) || !(now instanceof Date) || !Number.isFinite(now.getTime()) || timestamp <= now.getTime() || new Date(timestamp).toISOString() !== claim.expiresAt) stops.unshift("APPROVAL_EXPIRED_OR_INVALID");
        if (typeof claim.requestId !== "string" || !requestId.test(claim.requestId)) stops.unshift("REQUEST_ID_INVALID");
        else if (seen.has(claim.requestId)) stops.unshift("REPLAY_DETECTED");
        else if (seen.size >= 1000) stops.unshift("REPLAY_MODEL_FULL");
        else seen.add(claim.requestId);
      }
      return { verdict: "BLOCKED" as const, authorizedToDeploy: false as const, stops, replayScope: "IN_MEMORY_MODEL_ONLY" as const };
    },
    simulate(input: Parameters<typeof simulateDevtestDeployment>[0]) {
      const result = simulateDevtestDeployment(input);
      const { api, web } = result.outcomes;
      const disposition = api === "SIMULATED_SUCCESS" && web === "SIMULATED_SUCCESS" ? "SIMULATED_COMPLETE" : api === "SIMULATED_SUCCESS" && web === "SIMULATED_FAILURE" ? "SIMULATED_PARTIAL" : api === "SIMULATED_FAILURE" ? "SIMULATED_STOPPED" : "SIMULATED_UNCERTAIN";
      return { simulation: result, disposition, retry: "NEVER_AUTOMATIC" as const, rollback: "UNKNOWN_REQUIRES_SEPARATE_AUTHORIZATION" as const, databaseRecovery: "NOT_PERFORMED" as const, authorizedToDeploy: false as const };
    }
  };
}
