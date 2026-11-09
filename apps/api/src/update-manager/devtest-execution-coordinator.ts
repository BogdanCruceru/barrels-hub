import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createDevtestExecutionBoundary } from "./devtest-execution-boundary";
import { createDevtestRecoveryPlan } from "./devtest-recovery-plan";
import { inspectDisabledRailwayTransport } from "./railway-exact-sha-disabled";
import { exerciseExactShaHttp } from "./railway-exact-sha-http";
import type { DevtestApprovalStore } from "./devtest-approval-store";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
type Input = { candidateSha: unknown; projectId: unknown; environmentId: unknown; apiServiceId: unknown; webServiceId: unknown; intentId: unknown; claim: unknown };

/** Read-only preparation boundary. Never invokes a credential provider or HTTP transport. */
export async function inspectDevtestExecution(input: Input, journal: DevtestApprovalStore, now = new Date()) {
  const valid = typeof input.candidateSha === "string" && /^[a-f0-9]{40}$/.test(input.candidateSha) && input.projectId === target.projectId && input.environmentId === target.environmentId && input.apiServiceId === target.apiServiceId && input.webServiceId === target.webServiceId && now instanceof Date && Number.isFinite(now.getTime());
  const stops = new Set<string>(["REAL_EXECUTOR_DISABLED", "OPERATOR_SESSION_REVALIDATION_REQUIRED", "GITHUB_EVIDENCE_REQUIRED", "RAILWAY_EVIDENCE_REQUIRED", "BACKUP_UNVERIFIED", "RESTORE_UNVERIFIED", "SCHEMA_UNVERIFIED", "WEB_CONFIGURATION_UNVERIFIED"]);
  if (!valid) stops.add("INVALID_TARGET_OR_SHA");
  let intent: ReturnType<DevtestApprovalStore["inspectIntent"]> = null;
  try { if (typeof input.intentId === "string") intent = journal.inspectIntent(input.intentId); } catch { stops.add("JOURNAL_UNAVAILABLE"); }
  if (!intent) stops.add("LOCAL_INTENT_MISSING");
  else {
    if (intent.state !== "PREPARED_NOT_EXECUTED") stops.add("RECONCILIATION_REQUIRED");
    if (intent.sha !== input.candidateSha || intent.repository !== "BogdanCruceru/barrels-hub" || intent.projectId !== target.projectId || intent.environmentId !== target.environmentId || intent.apiServiceId !== target.apiServiceId || intent.webServiceId !== target.webServiceId || intent.action !== "DEPLOY_EXACT_SHA") stops.add("INTENT_BINDING_MISMATCH");
    if (typeof intent.expiresAt !== "string" || !Number.isFinite(Date.parse(intent.expiresAt)) || Date.parse(intent.expiresAt) <= now.getTime()) stops.add("LOCAL_APPROVAL_EXPIRED");
  }
  const approval = createDevtestExecutionBoundary().assess(input.claim, input.candidateSha, now);
  for (const stop of approval.stops) stops.add(stop);
  const recovery = createDevtestRecoveryPlan(input.candidateSha, null, now);
  const transports = [target.apiServiceId, target.webServiceId].map(serviceId => inspectDisabledRailwayTransport({ sha: input.candidateSha, projectId: input.projectId, environmentId: input.environmentId, serviceId, claim: null }, now));
  // No fake or write credential is supplied: the real transport is hard-disabled.
  const http = await Promise.all([target.apiServiceId, target.webServiceId].map(serviceId => exerciseExactShaHttp({ sha: input.candidateSha, projectId: input.projectId, environmentId: input.environmentId, serviceId }, async () => { throw Error("CREDENTIALS_DISABLED"); })));
  return { verdict: "BLOCKED" as const, authorizedToDeploy: false as const, operation: "DEPLOY_EXACT_SHA" as const, intentState: intent?.state ?? "UNKNOWN", stops: [...stops], recovery, transports, http, networkRequest: "NOT_SENT" as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const };
}

/** Reconciliation of supplied results is untrusted and never performs recovery or retry. */
export function reconcileDevtestResults(api: Awaited<ReturnType<typeof exerciseExactShaHttp>> | null, web: Awaited<ReturnType<typeof exerciseExactShaHttp>> | null) {
  const accepted = (value: typeof api) => value?.authorizedToDeploy === false && value.outcome === "UNKNOWN" && value.reason === "SIMULATED_ACCEPTED_UNVERIFIED" && typeof value.deploymentId === "string";
  const disposition = !api && !web ? "NOT_STARTED" : accepted(api) && accepted(web) && api?.deploymentId !== web?.deploymentId ? "UNVERIFIED_RECONCILIATION_REQUIRED" : "RECONCILIATION_REQUIRED";
  return { disposition, provenance: "UNVERIFIED" as const, authorizedToDeploy: false as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const };
}
