import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createDevtestExecutionBoundary } from "./devtest-execution-boundary";
import { createDevtestRecoveryPlan } from "./devtest-recovery-plan";
import { inspectDisabledRailwayTransport } from "./railway-exact-sha-disabled";
import { exerciseExactShaHttp } from "./railway-exact-sha-http";
import { isTrustedGithubCandidate } from "./github-candidate";
import { isTrustedBrowserObservation } from "./browser-oauth";
import type { DevtestApprovalStore } from "./devtest-approval-store";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
type OperatorApproval = { id: string; sha: string; expiresAt: number; evidenceHash: string };
const operatorProofs = new WeakMap<object, { approval: OperatorApproval; isCurrent: () => boolean }>();
/** In-process session binding only: never a deployment credential or authority. */
export function bindDevtestOperatorApproval(approval: OperatorApproval, isCurrent: () => boolean): object {
  const proof = Object.freeze({}); operatorProofs.set(proof, { approval: { ...approval }, isCurrent }); return proof;
}
type Input = { candidateSha: unknown; projectId: unknown; environmentId: unknown; apiServiceId: unknown; webServiceId: unknown; intentId: unknown; claim: unknown; githubProof?: unknown; railwayProof?: unknown; sessionExpiresAt?: number; sessionConnected?: boolean; operatorProof?: unknown };

/** Read-only preparation boundary. Never invokes a credential provider or HTTP transport. */
export async function inspectDevtestExecution(input: Input, journal: DevtestApprovalStore | null, now = new Date()) {
  const valid = typeof input.candidateSha === "string" && /^[a-f0-9]{40}$/.test(input.candidateSha) && input.projectId === target.projectId && input.environmentId === target.environmentId && input.apiServiceId === target.apiServiceId && input.webServiceId === target.webServiceId && now instanceof Date && Number.isFinite(now.getTime());
  const stops = new Set<string>(["REAL_EXECUTOR_DISABLED", "OPERATOR_SESSION_REVALIDATION_REQUIRED", "BACKUP_UNVERIFIED", "RESTORE_UNVERIFIED", "SCHEMA_UNVERIFIED", "WEB_CONFIGURATION_UNVERIFIED"]);
  if (!valid) stops.add("INVALID_TARGET_OR_SHA");
  const current = now instanceof Date ? now.getTime() : NaN, sessionFresh = input.sessionConnected === true && Number.isFinite(current) && Number.isSafeInteger(input.sessionExpiresAt) && input.sessionExpiresAt! > current;
  const gh = input.githubProof as Record<string, any> | undefined, rail = input.railwayProof as Record<string, any> | undefined;
  const fresh = (value: Record<string, any> | undefined) => { const start=Date.parse(value?.observedAt), end=Date.parse(value?.expiresAt); return Number.isFinite(start) && Number.isFinite(end) && start<=current && end>current && end-start<=30000 && end<=input.sessionExpiresAt!; };
  const githubValid = !!(valid && sessionFresh && gh && isTrustedGithubCandidate(gh) && gh.status === "VERIFIED_SOURCE" && gh.repository === "BogdanCruceru/barrels-hub" && gh.ref === "refs/heads/codex/approval-no-self-20261030" && gh.sha === input.candidateSha && gh.approvedForRelease === false && gh.authorizedToDeploy === false && fresh(gh));
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/, sha = /^[a-f0-9]{40}$/;
  const api=rail?.services?.api, web=rail?.services?.web;
  const railwayValid = !!(valid && sessionFresh && rail && isTrustedBrowserObservation(rail, target.id) && rail.provenance === "VERIFIED" && rail.source === "RAILWAY_OAUTH" && rail.authorizedToDeploy === false && rail.instanceId === target.id && rail.projectId === target.projectId && rail.environmentId === target.environmentId && api?.serviceId === target.apiServiceId && web?.serviceId === target.webServiceId && uuid.test(api?.id ?? "") && uuid.test(web?.id ?? "") && api.id !== web.id && sha.test(api?.sha ?? "") && sha.test(web?.sha ?? "") && api.state === "SUCCESS" && web.state === "SUCCESS" && fresh(rail));
  if (!githubValid) stops.add("GITHUB_EVIDENCE_REQUIRED");
  if (!railwayValid) stops.add("RAILWAY_EVIDENCE_REQUIRED");
  const proof = input.operatorProof && typeof input.operatorProof === "object" ? operatorProofs.get(input.operatorProof) : undefined;
  let operatorValid = false;
  try { operatorValid = !!(proof && githubValid && railwayValid && proof.approval.sha === input.candidateSha && /^[a-f0-9-]{36}$/.test(proof.approval.id) && /^[a-f0-9]{64}$/.test(proof.approval.evidenceHash) && Number.isSafeInteger(proof.approval.expiresAt) && proof.approval.expiresAt > current && proof.approval.expiresAt <= input.sessionExpiresAt! && proof.isCurrent()); } catch { operatorValid = false; }
  let intent: ReturnType<DevtestApprovalStore["inspectIntent"]> = null;
  try { if (journal && typeof input.intentId === "string") intent = journal.inspectIntent(input.intentId); } catch { stops.add("JOURNAL_UNAVAILABLE"); }
  if (!intent) stops.add("LOCAL_INTENT_MISSING");
  else {
    if (intent.state !== "PREPARED_NOT_EXECUTED") stops.add("RECONCILIATION_REQUIRED");
    if (intent.sha !== input.candidateSha || intent.repository !== "BogdanCruceru/barrels-hub" || intent.projectId !== target.projectId || intent.environmentId !== target.environmentId || intent.apiServiceId !== target.apiServiceId || intent.webServiceId !== target.webServiceId || intent.action !== "DEPLOY_EXACT_SHA") stops.add("INTENT_BINDING_MISMATCH");
    if (typeof intent.expiresAt !== "string" || !Number.isFinite(Date.parse(intent.expiresAt)) || Date.parse(intent.expiresAt) <= now.getTime()) stops.add("LOCAL_APPROVAL_EXPIRED");
    if (!proof || typeof proof.approval.expiresAt !== "number" || !Number.isFinite(new Date(proof.approval.expiresAt).getTime()) || intent.approvalId !== proof.approval.id || intent.evidenceHash !== proof.approval.evidenceHash || intent.expiresAt !== new Date(proof.approval.expiresAt).toISOString()) { stops.add("OPERATOR_APPROVAL_BINDING_MISMATCH"); operatorValid = false; }
  }
  if (operatorValid) stops.delete("OPERATOR_SESSION_REVALIDATION_REQUIRED");
  const approval = createDevtestExecutionBoundary().assess(input.claim, input.candidateSha, now);
  for (const stop of approval.stops) if (!(railwayValid && stop === "RAILWAY_OBSERVATION_UNVERIFIED") && !(operatorValid && (stop === "APPROVAL_NOT_AUTHENTICATED" || stop === "APPROVAL_MISSING"))) stops.add(stop);
  const recovery = createDevtestRecoveryPlan(input.candidateSha, null, now);
  const transports = [target.apiServiceId, target.webServiceId].map(serviceId => inspectDisabledRailwayTransport({ sha: input.candidateSha, projectId: input.projectId, environmentId: input.environmentId, serviceId, claim: null }, now));
  // No fake or write credential is supplied: the real transport is hard-disabled.
  const http = await Promise.all([target.apiServiceId, target.webServiceId].map(serviceId => exerciseExactShaHttp({ sha: input.candidateSha, projectId: input.projectId, environmentId: input.environmentId, serviceId }, async () => { throw Error("CREDENTIALS_DISABLED"); })));
  return { verdict: "BLOCKED" as const, authorizedToDeploy: false as const, operation: "DEPLOY_EXACT_SHA" as const, intentState: intent?.state ?? "UNKNOWN", operatorApproval: operatorValid ? "SESSION_CONFIRMED" as const : "UNKNOWN" as const, evidence: { github: githubValid ? "VERIFIED" as const : "UNKNOWN" as const, railway: railwayValid ? "VERIFIED" as const : "UNKNOWN" as const }, stops: [...stops], recovery, transports, http, networkRequest: "NOT_SENT" as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const };
}

/** Reconciliation of supplied results is untrusted and never performs recovery or retry. */
export function reconcileDevtestResults(api: Awaited<ReturnType<typeof exerciseExactShaHttp>> | null, web: Awaited<ReturnType<typeof exerciseExactShaHttp>> | null) {
  const accepted = (value: typeof api) => value?.authorizedToDeploy === false && value.outcome === "UNKNOWN" && value.reason === "SIMULATED_ACCEPTED_UNVERIFIED" && typeof value.deploymentId === "string";
  const disposition = !api && !web ? "NOT_STARTED" : accepted(api) && accepted(web) && api?.deploymentId !== web?.deploymentId ? "UNVERIFIED_RECONCILIATION_REQUIRED" : "RECONCILIATION_REQUIRED";
  return { disposition, provenance: "UNVERIFIED" as const, authorizedToDeploy: false as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const };
}
