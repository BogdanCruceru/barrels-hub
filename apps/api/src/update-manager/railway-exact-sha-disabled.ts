import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createDevtestExecutionBoundary } from "./devtest-execution-boundary";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const boundary = createDevtestExecutionBoundary();

/** Non-executable request descriptor; never attaches credentials or opens a connection. */
export function inspectDisabledRailwayTransport(input: { sha: unknown; projectId: unknown; environmentId: unknown; serviceId: unknown; claim: unknown }, now = new Date()) {
  const valid = typeof input.sha === "string" && /^[a-f0-9]{40}$/.test(input.sha) && input.projectId === target.projectId && input.environmentId === target.environmentId && (input.serviceId === target.apiServiceId || input.serviceId === target.webServiceId);
  if (!valid) return { status: "BLOCKED" as const, reason: "INVALID_TARGET_OR_SHA" as const, authorizedToDeploy: false as const, networkRequest: "NOT_SENT" as const, descriptor: null };
  const assessment = boundary.assess(input.claim, input.sha, now);
  return { status: "BLOCKED" as const, reason: "TRANSPORT_DISABLED" as const, authorizedToDeploy: false as const, networkRequest: "NOT_SENT" as const, stops: assessment.stops, descriptor: { operation: "serviceInstanceDeployV2" as const, projectId: target.projectId, environmentId: target.environmentId, serviceId: input.serviceId, commitSha: input.sha }, retry: "NEVER_AUTOMATIC" as const, rollback: "NOT_IMPLEMENTED" as const };
}

/** Independent simulation only; output is never an authenticated deployment observation. */
export function modelDisabledTransportOutcome(input: Parameters<ReturnType<typeof createDevtestExecutionBoundary>["simulate"]>[0]) {
  return boundary.simulate(input);
}
