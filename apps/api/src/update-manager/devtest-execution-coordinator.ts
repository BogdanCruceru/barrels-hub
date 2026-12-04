import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { CLIENT_IPHONE } from "./client-iphone-policy";
import { APPROVED_READ_ONLY_TARGETS, approvedGitHubRef, approvedWebOnlyTarget, devtestCssCatalogSelection, passiveCatalogSelection } from "./approved-read-only-targets";
import { devtestCatalogPilotDeadline } from "./devtest-catalog-pilot";
import { matchesCatalogPassiveCss, type OperationalCatalogOffer } from "./operational-release-catalog";
import { createHash } from "node:crypto";
import { createDevtestExecutionBoundary } from "./devtest-execution-boundary";
import { createDevtestRecoveryPlan, createPassiveCatalogRecovery, isTrustedDevtestRecovery, createWebOnlyRecoveryPlan, isTrustedWebOnlyRecovery } from "./devtest-recovery-plan";
import { inspectDisabledRailwayTransport } from "./railway-exact-sha-disabled";
import { dispatchDevtestWebExactSha, dispatchWebOnlyExactSha, exerciseExactShaHttp, exerciseWebOnlyExactSha, isExactShaHttpTestDouble } from "./railway-exact-sha-http";
import { assessHealthObservation } from "./health-observation";
import { isTrustedDevtestWebSmoke, isTrustedAuthenticatedWebSmoke } from "./https-health-collector";
import { isTrustedGithubCandidate, isTrustedWebOnlyDiff } from "./github-candidate";
import { isTrustedBrowserObservation, isTrustedBrowserWebHistory } from "./browser-oauth";
import type { DevtestApprovalStore } from "./devtest-approval-store";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
type OperatorApproval = { id: string; sha: string; expiresAt: number; evidenceHash: string };
const operatorProofs = new WeakMap<object, { approval: OperatorApproval; isCurrent: () => boolean }>();
/** In-process session binding only: never a deployment credential or authority. */
export function bindDevtestOperatorApproval(approval: OperatorApproval, isCurrent: () => boolean): object {
  const proof = Object.freeze({}); operatorProofs.set(proof, { approval: { ...approval }, isCurrent }); return proof;
}
type Input = { candidateSha: unknown; projectId: unknown; environmentId: unknown; apiServiceId: unknown; webServiceId: unknown; intentId: unknown; claim: unknown; targetId?: unknown; shared?: boolean; selection?: unknown; githubProof?: unknown; railwayProof?: unknown; recoveryContext?: unknown; localObservation?: unknown; sessionExpiresAt?: number; sessionConnected?: boolean; operatorProof?: unknown };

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
  // Preflight is descriptive only: it must never call a deployment transport.
  const http = transports.map(transport => ({ outcome: "UNKNOWN" as const, reason: transport.reason, deploymentId: null, authorizedToDeploy: false as const, retry: false as const }));
  return { verdict: "BLOCKED" as const, authorizedToDeploy: false as const, operation: "DEPLOY_EXACT_SHA" as const, intentState: intent?.state ?? "UNKNOWN", operatorApproval: operatorValid ? "SESSION_CONFIRMED" as const : "UNKNOWN" as const, evidence: { github: githubValid ? "VERIFIED" as const : "UNKNOWN" as const, railway: railwayValid ? "VERIFIED" as const : "UNKNOWN" as const }, stops: [...stops], recovery, transports, http, networkRequest: "NOT_SENT" as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const };
}

/** Reconciliation of supplied results is untrusted and never performs recovery or retry. */
export function reconcileDevtestResults(api: Awaited<ReturnType<typeof exerciseExactShaHttp>> | null, web: Awaited<ReturnType<typeof exerciseExactShaHttp>> | null) {
  const accepted = (value: typeof api) => value?.authorizedToDeploy === false && value.outcome === "UNKNOWN" && value.reason === "SIMULATED_ACCEPTED_UNVERIFIED" && typeof value.deploymentId === "string";
  const disposition = !api && !web ? "NOT_STARTED" : accepted(api) && accepted(web) && api?.deploymentId !== web?.deploymentId ? "UNVERIFIED_RECONCILIATION_REQUIRED" : "RECONCILIATION_REQUIRED";
  return { disposition, provenance: "UNVERIFIED" as const, authorizedToDeploy: false as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const };
}

type WebOnlyInput = Input & { expectedApiSha: unknown; expectedWebSha: unknown; catalogDigest?: string; catalogOffer?: OperationalCatalogOffer };
const fullSha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
type ReconciliationBaseline = { apiSha: string; apiDeploymentId: string; webSha: string; webDeploymentId: string };
type ReconciliationSnapshot = { durableProject: boolean; targetId: string; candidateSha: string; apiSha: string; apiId: string; webSha: string; webId: string; providerId: string | null; providerDisposition: string; corroboratedWebBaseline: { sha: string; id: string } | null; smokeValid: boolean; authenticatedSmokeValid: boolean; stable: boolean; validUntil: number | null; observedAt: string };
const commercialIphoneBaseline=(targetId:unknown,candidate:unknown,apiSha:unknown,apiId:unknown,web:{id:unknown;sha:unknown}|undefined)=>targetId==='commercial'&&candidate===COMMERCIAL_IPHONE.candidate&&apiSha===COMMERCIAL_IPHONE.baseline&&web?.sha===COMMERCIAL_IPHONE.baseline&&typeof apiId==='string'&&typeof web.id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(apiId)&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(web.id)&&apiId!==web.id;
const clientIphoneBaseline = (targetId: unknown, candidate: unknown, apiSha: unknown, apiId: unknown, web: { id: unknown; sha: unknown } | undefined) => targetId === 'client-production' && candidate === CLIENT_IPHONE.candidate && apiSha === CLIENT_IPHONE.baseline && apiId === CLIENT_IPHONE.apiId && web?.id === CLIENT_IPHONE.webId && web.sha === CLIENT_IPHONE.baseline;
type ReconciliationCapability = { intentId: string; targetId: string; candidateSha: string; baseline: ReconciliationBaseline; providerId: string | null; outcome: "OBSERVED_UNCERTAIN" | "VERIFIED_SUCCESS" | "RECONCILED_SUCCESS" | "RECONCILED_FAILURE"; observedAt: string; evidenceHash: string; operationScoped?: true; isCurrent: () => boolean };
const reconciliationSnapshots = new WeakMap<object, ReconciliationSnapshot>();
const reconciliationCapabilities = new WeakMap<object, ReconciliationCapability>();

/** Creates an in-memory, single-use review capability; browser JSON is never a proof. */
export function bindDevtestReconciliationReview(report: unknown, intentId: string, baseline: ReconciliationBaseline, isCurrent: () => boolean, allowTerminal = false) {
  const snapshot = report && typeof report === "object" ? reconciliationSnapshots.get(report) : undefined;
  const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  if (!snapshot || !uuid.test(intentId) || !baseline || !fullSha(baseline.apiSha) || !fullSha(baseline.webSha) || !uuid.test(baseline.apiDeploymentId) || !uuid.test(baseline.webDeploymentId) || baseline.apiDeploymentId===baseline.webDeploymentId || typeof isCurrent!=="function") return null;
  try { if (!isCurrent() || snapshot.validUntil !== null && Date.now() >= snapshot.validUntil) return null; } catch { return null; }
  const apiUnchanged=snapshot.apiId===baseline.apiDeploymentId && snapshot.apiSha===baseline.apiSha;
  // Restart never restores an install approval. Fresh provider corroboration
  // may close an existing operation for the same durable or legacy approval.
  const permittedTarget = snapshot.durableProject || commercialIphoneBaseline(snapshot.targetId,snapshot.candidateSha,baseline.apiSha,baseline.apiDeploymentId,{id:baseline.webDeploymentId,sha:baseline.webSha}) || snapshot.targetId === target.id || clientIphoneBaseline(snapshot.targetId, snapshot.candidateSha, baseline.apiSha, baseline.apiDeploymentId, { id: baseline.webDeploymentId, sha: baseline.webSha });
  const providerCorroborated=permittedTarget && snapshot.corroboratedWebBaseline?.id===baseline.webDeploymentId && snapshot.corroboratedWebBaseline?.sha===baseline.webSha;
  const terminalAllowed=allowTerminal || providerCorroborated;
  const failed=terminalAllowed && apiUnchanged && snapshot.stable && snapshot.smokeValid && snapshot.webId===baseline.webDeploymentId && snapshot.webSha===baseline.webSha && snapshot.providerDisposition==="PROVIDER_FAILED_LOCAL_RECEIPT_UNVERIFIED";
  const success=terminalAllowed && apiUnchanged && snapshot.stable && snapshot.smokeValid && snapshot.authenticatedSmokeValid && snapshot.providerId!==null && snapshot.webId===snapshot.providerId && snapshot.webSha===snapshot.candidateSha && snapshot.providerDisposition==="ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED";
  const outcome = success ? "VERIFIED_SUCCESS" as const : failed ? "RECONCILED_FAILURE" as const : "OBSERVED_UNCERTAIN" as const;
  const evidenceHash=createHash("sha256").update(JSON.stringify({intentId,targetId:snapshot.targetId,candidateSha:snapshot.candidateSha,baseline,providerId:snapshot.providerId,outcome,observedAt:snapshot.observedAt})).digest("hex");
  const cap=Object.freeze({});reconciliationCapabilities.set(cap,{intentId,targetId:snapshot.targetId,candidateSha:snapshot.candidateSha,baseline:{...baseline},providerId:snapshot.providerId,outcome,observedAt:snapshot.observedAt,evidenceHash,...(snapshot.validUntil === null ? { operationScoped: true as const } : {}),isCurrent:()=>(snapshot.validUntil === null || Date.now()<snapshot.validUntil) && isCurrent()});return cap;
}

/** Only the journal consumes this capability; stale or replayed reviews fail closed. */
export function consumeDevtestReconciliationReview(value: unknown): ReconciliationCapability | null {
  const cap=value && typeof value==="object" ? reconciliationCapabilities.get(value) : undefined;
  if (!cap || !value || typeof value!=="object") return null;
  reconciliationCapabilities.delete(value);
  try { return cap.isCurrent() ? cap : null; } catch { return null; }
}
const requiredRecovery = [
  ["backup_coverage", "BACKUP_UNVERIFIED"], ["backup_integrity", "BACKUP_UNVERIFIED"],
  ["object_storage", "BACKUP_UNVERIFIED"], ["restore_test", "RESTORE_UNVERIFIED"],
  ["schema_compatibility", "SCHEMA_UNVERIFIED"], ["web_configuration", "WEB_CONFIGURATION_UNVERIFIED"],
  ["recovery_and_rollback", "RECOVERY_UNVERIFIED"],
] as const;
/** Reuses the existing trust checks; no browser input is deployment authority. */
export async function inspectDevtestWebOnly(input: WebOnlyInput, journal: DevtestApprovalStore | null, now = new Date()) {
  const target = approvedWebOnlyTarget(input.targetId ?? "development-test");
  if (!target) return { scope: "WEB_ONLY" as const, verdict: "BLOCKED" as const, authorizedToDeploy: false as const, api: "UNCHANGED" as const, target: null, candidateSha: null, currentApiSha: null, currentWebSha: null, webOnlyPolicy: null, evidence: { github: "UNKNOWN" as const, railway: "UNKNOWN" as const, recovery: "UNKNOWN" as const }, evidenceHash: null, approvalDeadline: null, intentState: "UNKNOWN", operatorApproval: "UNKNOWN" as const, stops: ["INVALID_TARGET_OR_SHA"], networkRequest: "NOT_SENT" as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const };
  const isDevtest = target.id === "development-test", shared = input.shared === true;
  const current = now instanceof Date ? now.getTime() : NaN, stops = new Set<string>(["REAL_EXECUTOR_DISABLED"]);
  const gh = input.githubProof as Record<string, any> | undefined, rail = input.railwayProof as Record<string, any> | undefined;
  const selection = input.selection === undefined ? "source" : typeof input.selection === "string" && /^[a-z0-9-]+$/.test(input.selection) ? input.selection : "";
  const passiveCatalog = selection === passiveCatalogSelection && input.catalogOffer?.manifest.targetId === target.id &&
    input.catalogDigest === input.catalogOffer.digest && input.catalogOffer.manifest.candidate.webSha === input.candidateSha;
  const approvedRef = selection ? approvedGitHubRef(target.id, selection, passiveCatalog ? input.catalogOffer?.manifest.ref : undefined) : null;
  const operation = shared && rail?.source === "RAILWAY_PROJECT_TOKEN" && isTrustedBrowserObservation(rail, target.id);
  const observed = (start: number, end: number) => Number.isFinite(start) && start <= current &&
    (operation || Number.isSafeInteger(input.sessionExpiresAt) && input.sessionExpiresAt! > current &&
      Number.isFinite(end) && end > current && end > start && end - start <= 30000 && end <= input.sessionExpiresAt!);
  const githubStart = Date.parse(gh?.observedAt), githubEnd = Date.parse(gh?.expiresAt);
  const githubValid = !!(input.projectId === target.projectId && input.environmentId === target.environmentId && input.apiServiceId === target.apiServiceId && input.webServiceId === target.webServiceId && fullSha(input.candidateSha) && approvedRef && gh && isTrustedGithubCandidate(gh) && gh.instanceId === target.id && gh.status === "VERIFIED_SOURCE" && gh.repository === "BogdanCruceru/barrels-hub" && gh.ref === approvedRef && gh.sha === input.candidateSha && gh.approvedForRelease === false && gh.authorizedToDeploy === false && observed(githubStart, githubEnd));
  const railStart = Date.parse(rail?.observedAt), railEnd = Date.parse(rail?.expiresAt), uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  const api = rail?.services?.api, web = rail?.services?.web;
  const railwayValid = !!(input.sessionConnected === true && rail && isTrustedBrowserObservation(rail, target.id) && rail.provenance === "VERIFIED" && rail.source === (operation ? "RAILWAY_PROJECT_TOKEN" : "RAILWAY_OAUTH") && rail.authorizedToDeploy === false && rail.instanceId === target.id && rail.projectId === target.projectId && rail.environmentId === target.environmentId && api?.serviceId === target.apiServiceId && web?.serviceId === target.webServiceId && uuid.test(api?.id ?? "") && uuid.test(web?.id ?? "") && api.id !== web.id && fullSha(api?.sha) && fullSha(web?.sha) && api.state === "SUCCESS" && web.state === "SUCCESS" && observed(railStart, railEnd));
  if ((selection === devtestCssCatalogSelection || selection === passiveCatalogSelection) &&
      (!input.shared || !input.catalogOffer || input.catalogDigest !== input.catalogOffer.digest))
    stops.add("CATALOG_PILOT_AUTHORIZATION_REQUIRED");
  if (!githubValid) stops.add("GITHUB_EVIDENCE_REQUIRED");
  if (!railwayValid) stops.add("RAILWAY_EVIDENCE_REQUIRED");
  if (!fullSha(input.candidateSha) || input.projectId !== target.projectId || input.environmentId !== target.environmentId || input.apiServiceId !== target.apiServiceId || input.webServiceId !== target.webServiceId) stops.add("INVALID_TARGET_OR_SHA");
  if (!fullSha(input.expectedApiSha) || !fullSha(input.expectedWebSha)) stops.add("EXPECTED_CURRENT_INVALID");
  if (railwayValid && rail?.services?.web?.sha !== input.expectedWebSha) stops.add("CURRENT_WEB_CHANGED");
  if (railwayValid && rail?.services?.api?.sha !== input.expectedApiSha) stops.add("API_CHANGED");
  if (fullSha(input.candidateSha) && input.candidateSha === input.expectedWebSha) stops.add("CANDIDATE_ALREADY_ACTIVE");

  // DevTest can return a narrowly bound Web recovery-policy proof; Client
  // remains unverified. Browser JSON cannot manufacture provider evidence.
  const context = input.recoveryContext && typeof input.recoveryContext === "object" ? input.recoveryContext as Record<string, unknown> : null;
  const boundContext = context && context.github === input.githubProof && context.railway === input.railwayProof && context.selection === selection && context.sessionExpiresAt === input.sessionExpiresAt && context.sessionConnected === input.sessionConnected ? context : null;
  const diff = boundContext?.diff as Record<string, any> | undefined, diffStart=Date.parse(diff?.observedAt), diffEnd=Date.parse(diff?.expiresAt);
  const diffValid = !shared || !!(diff && isTrustedWebOnlyDiff(diff) && diff.status === "WEB_FILES_ONLY" && diff.targetId === target.id && diff.projectId === target.projectId && diff.environmentId === target.environmentId && diff.apiServiceId === target.apiServiceId && diff.webServiceId === target.webServiceId && diff.baseSha === input.expectedWebSha && diff.candidateSha === input.candidateSha && diff.ref === approvedRef && diff.source === "GITHUB_API" && diff.authorizedToDeploy === false && observed(diffStart, diffEnd));
  if (!diffValid) stops.add("WEB_ONLY_CHANGE_SCOPE_UNVERIFIED");
  const recovery = (passiveCatalog ? createPassiveCatalogRecovery(input.catalogOffer!, boundContext, now)
    : isDevtest ? createDevtestRecoveryPlan(input.candidateSha, null, now, input.localObservation, boundContext) : createWebOnlyRecoveryPlan(target.id, input.candidateSha, now, input.localObservation, boundContext)) as unknown as Record<string, any>;
  const start = Date.parse(recovery?.observedAt), end = Date.parse(recovery?.expiresAt);
  const recoveryVerified = !!((isDevtest ? isTrustedDevtestRecovery(recovery) : isTrustedWebOnlyRecovery(recovery)) && (passiveCatalog ? recovery?.provenance === "VERIFIED_PASSIVE_CATALOG_POLICY" && operation
    : isDevtest ? ["VERIFIED", "VERIFIED_DEVTEST_WEB_POLICY"].includes(recovery?.provenance) : ["VERIFIED", "VERIFIED_CLIENT_IPHONE_POLICY", "VERIFIED_COMMERCIAL_IPHONE_POLICY"].includes(recovery?.provenance)) && recovery.targetId === target.id && recovery.projectId === target.projectId && recovery.environmentId === target.environmentId && recovery.candidateSha === input.candidateSha && /^[a-f0-9]{64}$/.test(recovery.evidenceDigest ?? "") && Number.isFinite(start) && start <= current && (operation || Number.isFinite(end) && end > current && end > start) && Array.isArray(recovery.checks));
  // The restricted policy is an additional guard, never a substitute for the
  // independent recovery checks below. Its proof must come from the existing
  // authenticated evaluator for the exact DevTest candidate and target.
  const policy = recovery.webOnlyPolicy;
  const clientIphone = !isDevtest && target.id === "client-production" && input.candidateSha === CLIENT_IPHONE.candidate && input.expectedApiSha === CLIENT_IPHONE.baseline && input.expectedWebSha === CLIENT_IPHONE.baseline && recoveryVerified && recovery.provenance === "VERIFIED_CLIENT_IPHONE_POLICY";
  const commercialIphone=target.id==='commercial'&&input.candidateSha===COMMERCIAL_IPHONE.candidate&&input.expectedApiSha===COMMERCIAL_IPHONE.baseline&&input.expectedWebSha===COMMERCIAL_IPHONE.baseline&&recoveryVerified&&recovery.provenance==='VERIFIED_COMMERCIAL_IPHONE_POLICY';
  const expectedProfile = passiveCatalog ? "PASSIVE_CATALOG_WEB_ONLY" : isDevtest ? "DEVTEST_WEB_ONLY" : commercialIphone ? "COMMERCIAL_IPHONE_WEB_ONLY" : clientIphone ? "CLIENT_IPHONE_WEB_ONLY" : "CLIENT_WEB_ONLY_STRICT";
  const acceptedStorageExclusion = !!(isDevtest && recoveryVerified && recovery.provenance === "VERIFIED_DEVTEST_WEB_POLICY" && policy?.recoveryStatus === "SATISFIED" && recovery.storageExclusion?.scope === "DEVTEST_17_DISPOSABLE_OBJECTS");
  const policyReady = !!(recoveryVerified && policy?.profile === expectedProfile && (recovery.provenance !== "VERIFIED_DEVTEST_WEB_POLICY" || policy.recoveryStatus === "SATISFIED") && policy.source === "PASS" && policy.files === "PASS" && policy.rollback === "PROVIDER_AVAILABLE");
  // The local DevTest evaluator separately authenticates source, diff and
  // provider history even when it cannot attest the backup. Use those values
  // only for their own diagnostic STOPs; recoveryReady below is unchanged.
  const independentDevtestPolicy = !!(isDevtest && githubValid && railwayValid && boundContext && recovery.targetId === target.id && recovery.projectId === target.projectId && recovery.environmentId === target.environmentId && recovery.candidateSha === input.candidateSha && policy?.profile === "DEVTEST_WEB_ONLY");
  const policyEvidenceAvailable = isDevtest ? independentDevtestPolicy || (recoveryVerified && githubValid && railwayValid) : recoveryVerified;
  // A Web-only path inventory is not evidence that new client behavior is
  // compatible with the deployed API or data. No general proof producer exists.
  if (isDevtest && !passiveCatalog && policy?.behavior?.status !== "VERIFIED" && policyEvidenceAvailable && policy?.files === "PASS" && diff && isTrustedWebOnlyDiff(diff) && diff.status === "WEB_FILES_ONLY" && diff.staticReadinessMarkerOnly !== true && !(policy.staticIcons === "VERIFIED" && policy.apiSourceParity === "MATCH" && diff.reviewedBuildInputs === "MATCH")) {
    stops.add("WEB_COMPATIBILITY_UNVERIFIED");
    if (policy.behavior?.policyVersion === "DEVTEST_WEB_BEHAVIOR_V1") stops.add(policy.behavior.reason);
    else if (policy.staticReason === "UNSUPPORTED_CHANGE") stops.add("STATIC_ICONS_UNSUPPORTED_CHANGE");
    else if (policy.staticReason === "INVALID_PNG") stops.add("STATIC_ICONS_INVALID_CONTENT");
    else if (policy.staticIcons !== "VERIFIED") stops.add("STATIC_ICONS_EVIDENCE_UNAVAILABLE");
    else if (policy.apiSourceParity !== "MATCH") stops.add("STATIC_ICONS_API_SOURCE_UNVERIFIED");
  }
  if (!policyEvidenceAvailable || policy?.profile !== expectedProfile || policy.source !== "PASS") stops.add("WEB_ONLY_SOURCE_UNVERIFIED");
  if (!policyEvidenceAvailable || policy?.files !== "PASS") stops.add(policy?.files === "BLOCKED" ? "WEB_ONLY_CHANGE_SCOPE_INVALID" : "WEB_ONLY_CHANGE_SCOPE_UNVERIFIED");
  if (!policyEvidenceAvailable || policy?.rollback !== "PROVIDER_AVAILABLE") stops.add("WEB_ROLLBACK_UNVERIFIED");
  const acceptedDevtestException = recoveryVerified && policyReady && acceptedStorageExclusion && policy?.restore === "NOT_TESTED" && policy?.restorePolicy === "DEVTEST_WEB_ONLY_EXCEPTION";
  const acceptedIconsException = !!(isDevtest && recoveryVerified && policyReady && recovery.provenance === "VERIFIED_DEVTEST_WEB_POLICY" && recovery.storageExclusion === null && policy?.staticIcons === "VERIFIED" && policy?.apiSourceParity === "MATCH" && policy?.storage === "NO_STORAGE_BEHAVIOR_CHANGE" && policy?.restore === "NOT_TESTED" && policy?.restorePolicy === "DEVTEST_STATIC_ICONS_EXCEPTION" && policy?.schema === "UNCHANGED_STATIC_ICONS");
  const acceptedCssException = !!(isDevtest && recoveryVerified && policyReady && recovery.provenance === "VERIFIED_DEVTEST_WEB_POLICY" && recovery.storageExclusion === null && policy?.behavior?.status === "VERIFIED" && policy?.behavior?.compatibilityEvidence === "AUTHENTICATED_GITHUB_ACTIONS" && policy?.apiSourceParity === "MATCH" && policy?.storage === "NO_STORAGE_BEHAVIOR_CHANGE" && policy?.restore === "NOT_TESTED" && policy?.restorePolicy === "DEVTEST_PASSIVE_CSS_EXCEPTION" && policy?.schema === "UNCHANGED_PASSIVE_CSS");
  const acceptedFormException = !!(isDevtest && recoveryVerified && policyReady && recovery.provenance === "VERIFIED_DEVTEST_WEB_POLICY" && recovery.storageExclusion === null && policy?.behavior?.status === "VERIFIED" && policy?.behavior?.recovery === "REQUEST_FORM_EXISTING_API_WEB_ROLLBACK" && policy?.apiSourceParity === "MATCH" && policy?.storage === "NO_STORAGE_BEHAVIOR_CHANGE" && policy?.restore === "NOT_TESTED" && policy?.restorePolicy === "DEVTEST_REQUEST_FORM_EXCEPTION" && policy?.schema === "UNCHANGED_API_REQUEST_CONTRACT");
  const acceptedClientIphone = clientIphone && policyReady && policy?.recoveryStatus === "SATISFIED" && policy.restore === "NOT_TESTED" && policy.restorePolicy === "CLIENT_IPHONE_WEB_ROLLBACK_V1" && policy.schema === "NO_SCHEMA_CHANGE_CLIENT_IPHONE" && policy.storage === "NO_STORAGE_BEHAVIOR_CHANGE" && recovery.storageExclusion === null;
  const acceptedCommercialIphone=commercialIphone&&policyReady&&policy?.recoveryStatus==='SATISFIED'&&policy.restore==='NOT_TESTED'&&policy.restorePolicy==='COMMERCIAL_IPHONE_WEB_ROLLBACK_V1'&&policy.schema==='NO_SCHEMA_CHANGE_COMMERCIAL_IPHONE'&&policy.storage==='NO_STORAGE_BEHAVIOR_CHANGE'&&recovery.storageExclusion===null;
  const acceptedPassive = passiveCatalog && policyReady && policy?.recoveryStatus === "SATISFIED" &&
    policy.restorePolicy === "PASSIVE_CATALOG_WEB_ROLLBACK_V1" && recovery.storageExclusion === null;
  const passesRecoveryCheck = (id: string, check: Record<string, unknown>) => check.status === "PASS" ||
    (acceptedPassive && (id === "recovery_and_rollback" ? check.status === "PROVIDER_ROLLBACK_REPORTED"
      : id !== "web_configuration" && check.status === "NO_DATA_CHANGE_PASSIVE_WEB")) || (acceptedCommercialIphone && ((["backup_coverage","restore_test"].includes(id)&&check.status==="EXEMPT_COMMERCIAL_IPHONE_WEB_ONLY")||id==="backup_integrity"&&check.status==="NOT_REQUIRED_COMMERCIAL_IPHONE_WEB_ONLY"||id==="object_storage"&&check.status==="NO_STORAGE_BEHAVIOR_CHANGE"||id==="schema_compatibility"&&check.status==="NO_SCHEMA_CHANGE_COMMERCIAL_IPHONE"||id==="recovery_and_rollback"&&check.status==="PROVIDER_ROLLBACK_REPORTED")) || (acceptedClientIphone && ((["backup_coverage","restore_test"].includes(id) && check.status === "EXEMPT_CLIENT_IPHONE_WEB_ONLY") || id === "backup_integrity" && check.status === "NOT_REQUIRED_CLIENT_IPHONE_WEB_ONLY" || id === "object_storage" && check.status === "NO_STORAGE_BEHAVIOR_CHANGE" || id === "schema_compatibility" && check.status === "NO_SCHEMA_CHANGE_CLIENT_IPHONE" || id === "recovery_and_rollback" && check.status === "PROVIDER_ROLLBACK_REPORTED")) || (id === "object_storage" && check.status === "EXCLUDED_DEVTEST_ACCEPTED" && acceptedStorageExclusion) || ((acceptedDevtestException || acceptedIconsException || acceptedCssException || acceptedFormException) && ((id === "backup_coverage" && check.status === "EXEMPT_DEVTEST_WEB_ONLY") || (id === "backup_integrity" && ["HISTORICAL_LOCAL_CHECKSUM_MATCH", "HISTORICAL_LOCAL_CHECKSUM_MISMATCH", "UNKNOWN"].includes(String(check.status))) || (id === "restore_test" && check.status === "EXEMPT_DEVTEST_WEB_ONLY") || (id === "schema_compatibility" && (acceptedDevtestException && check.status === "NO_SCHEMA_CHANGE_STATIC_MARKER" || acceptedIconsException && check.status === "NO_SCHEMA_CHANGE_STATIC_ICONS" || acceptedCssException && check.status === "NO_SCHEMA_CHANGE_PASSIVE_CSS" || acceptedFormException && check.status === "NO_SCHEMA_CHANGE_REQUEST_FORM")) || (id === "object_storage" && (acceptedIconsException || acceptedCssException || acceptedFormException) && check.status === "NO_STORAGE_BEHAVIOR_CHANGE") || (id === "recovery_and_rollback" && check.status === "PROVIDER_ROLLBACK_REPORTED" && policy?.rollback === "PROVIDER_AVAILABLE")));
  // Configuration compatibility is a separate mandatory pre-dispatch gate. Its
  // authenticated evaluation must not depend on the separate recovery proof.
  // This locally-created plan is never accepted from the browser; its DevTest
  // configuration check independently validates provider and candidate proofs.
  const allChecksPass = (ids: readonly (typeof requiredRecovery)[number][]) => ids.every(([id]) => { const matches = recovery.checks.filter((check: Record<string, unknown>) => check.id === id); return matches.length === 1 && passesRecoveryCheck(id, matches[0]); });
  const recoveryReady = recoveryVerified && policyReady && allChecksPass(requiredRecovery.filter(([id]) => id !== "web_configuration"));
  const independentDevtestConfiguration = isDevtest && githubValid && railwayValid && diffValid && policy?.profile === "DEVTEST_WEB_ONLY" && policy.configuration === "PASS";
  const configurationReady = (recoveryVerified || independentDevtestConfiguration) && allChecksPass(requiredRecovery.filter(([id]) => id === "web_configuration"));
  for (const [id, reason] of requiredRecovery) if (id === "web_configuration" ? !configurationReady : !recoveryVerified || !recovery.checks.some((check: Record<string, unknown>) => check.id === id && passesRecoveryCheck(id, check))) stops.add(reason);
  if (isDevtest && Array.isArray(policy?.configurationReasons)) for (const code of ["CONFIG_AS_CODE_LEGACY_CUTOFF_REACHED", "SUPPORTED_SERVICE_SETTINGS_UNVERIFIED", "RAILWAY_STAGED_CHANGES_UNVERIFIED", "EFFECTIVE_CONFIGURATION_UNVERIFIED"]) if (policy.configurationReasons.includes(code)) stops.add(code);
  if (!recoveryReady) stops.add("INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED");

  let evidenceHash: string | null = null;
  if (githubValid && railwayValid && diffValid && recoveryReady && configurationReady && fullSha(input.candidateSha) && fullSha(input.expectedApiSha) && fullSha(input.expectedWebSha) && rail?.services?.api?.sha === input.expectedApiSha && rail?.services?.web?.sha === input.expectedWebSha) {
    // Re-observation times can change; the approved operation and recovery snapshot cannot.
    // Each provider proof is independently checked for freshness above on every call.
    const bound = { action: shared ? "EXECUTE_WEB_ONLY" : "PREPARE_DEVTEST_WEB_ONLY", repository: "BogdanCruceru/barrels-hub", targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, candidateSha: input.candidateSha, expectedApiSha: input.expectedApiSha, expectedWebSha: input.expectedWebSha, selection, githubRef: gh!.ref, apiDeploymentId: rail!.services.api.id, webDeploymentId: rail!.services.web.id, recoveryDigest: recovery.evidenceDigest, storageExclusion: acceptedStorageExclusion ? { scope: "DEVTEST_17_DISPOSABLE_OBJECTS" } : null };
    evidenceHash = createHash("sha256").update(JSON.stringify(input.catalogDigest === undefined ? bound : { ...bound, catalogDigest: input.catalogDigest })).digest("hex");
  }
  const proof = input.operatorProof && typeof input.operatorProof === "object" ? operatorProofs.get(input.operatorProof) : undefined;
  // The approved identity can outlive one observation only because every call
  // revalidates the same recovery digest and all required fresh provider proofs.
  const evidenceExpiry = ["VERIFIED_DEVTEST_WEB_POLICY", "VERIFIED_CLIENT_IPHONE_POLICY", "VERIFIED_COMMERCIAL_IPHONE_POLICY"].includes(recovery.provenance) ? Math.min(input.sessionExpiresAt ?? NaN, current + 120000) : Math.min(end, input.sessionExpiresAt ?? NaN);
  let operatorValid = false;
  try { operatorValid = !!(proof && evidenceHash && proof.approval.sha === input.candidateSha && proof.approval.evidenceHash === evidenceHash && Number.isSafeInteger(proof.approval.expiresAt) && proof.approval.expiresAt > current && proof.approval.expiresAt <= evidenceExpiry && proof.isCurrent()); } catch { operatorValid = false; }
  if (!operatorValid) stops.add("OPERATOR_APPROVAL_REQUIRED");
  let intent: ReturnType<DevtestApprovalStore["inspectIntent"]> = null;
  try { if (journal && typeof input.intentId === "string") intent = journal.inspectIntent(input.intentId); } catch { stops.add("JOURNAL_UNAVAILABLE"); }
  if (!intent) stops.add("LOCAL_INTENT_MISSING");
  else {
    if (intent.state !== "PREPARED_NOT_EXECUTED") stops.add("RECONCILIATION_REQUIRED");
    let approvalMatches = false;
    try {
      approvalMatches = !!(proof && Number.isSafeInteger(proof.approval.expiresAt) && Number.isFinite(new Date(proof.approval.expiresAt).getTime()) && evidenceHash && (shared
        ? journal?.matchesWebOnlyApproval(target.id, input.intentId as string, proof.approval.id, input.candidateSha as string, evidenceHash, proof.approval.expiresAt)
        : intent.approvalId === proof.approval.id && intent.expiresAt === new Date(proof.approval.expiresAt).toISOString()));
    } catch { approvalMatches = false; }
    if (!approvalMatches || intent.evidenceHash !== evidenceHash || intent.sha !== input.candidateSha || intent.repository !== "BogdanCruceru/barrels-hub" || intent.projectId !== target.projectId || intent.environmentId !== target.environmentId || intent.apiServiceId !== target.apiServiceId || intent.webServiceId !== target.webServiceId || intent.action !== (shared ? "EXECUTE_WEB_ONLY" : "PREPARE_DEVTEST_WEB_ONLY")) stops.add("INTENT_BINDING_MISMATCH");
  }
  return { scope: "WEB_ONLY" as const, verdict: "BLOCKED" as const, authorizedToDeploy: false as const, api: "UNCHANGED" as const, target: { ...target }, candidateSha: fullSha(input.candidateSha) ? input.candidateSha : null, currentApiSha: railwayValid ? rail!.services.api.sha as string : null, currentWebSha: railwayValid ? rail!.services.web.sha as string : null, webOnlyPolicy: recovery.webOnlyPolicy ?? null, recoveryEvidenceExpiresAt: recoveryReady ? recovery.expiresAt : null, evidence: { github: githubValid ? "VERIFIED" as const : "UNKNOWN" as const, railway: railwayValid ? "VERIFIED" as const : "UNKNOWN" as const, recovery: recoveryReady ? "TEST_GATE_ONLY" as const : "UNKNOWN" as const }, evidenceHash, approvalDeadline: recoveryReady && configurationReady && Number.isFinite(evidenceExpiry) ? evidenceExpiry : null, intentState: intent?.state ?? "UNKNOWN", operatorApproval: operatorValid ? "SESSION_CONFIRMED" as const : "UNKNOWN" as const, stops: [...stops], postDeployment: { deployment: "PENDING", webSha: "PENDING", apiUnchanged: "PENDING", health: "PENDING", authenticatedSmoke: "PENDING", reconciliation: "PENDING" } as const, networkRequest: "NOT_SENT" as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const };
}

/** The same coordinator serves both configured Web-only targets. */
export const inspectWebOnly = inspectDevtestWebOnly;

type WebRefresh = () => Promise<{ githubProof: unknown; railwayProof: unknown; recoveryContext?: unknown; localObservation?: unknown }>;
type WebSend = (request: { projectId: string; environmentId: string; serviceId: string; sha: string }, revalidate: () => Promise<boolean>) => ReturnType<typeof dispatchDevtestWebExactSha>;
type LiveConfirmation = { intentId: string; targetId: string; approvalId: string; sha: string; evidenceHash: string; apiSha: string; webSha: string; expiresAt: number; isCurrent: () => boolean; consumed: boolean };
const liveConfirmations = new WeakMap<object, LiveConfirmation>();
const confirmedIntents = new Map<string, LiveConfirmation>();
const blockedWeb = (reason: string, stops: string[] = []) => ({ scope: "WEB_ONLY" as const, outcome: "BLOCKED" as const, reason, stops, api: "UNCHANGED" as const, authorizedToDeploy: false as const, networkRequest: "NOT_SENT" as const, retry: "NEVER_AUTOMATIC" as const });

/** Separate explicit installation confirmation; never created from a journal or JSON alone. */
export async function confirmDevtestWebInstall(input: WebOnlyInput, journal: DevtestApprovalStore | null, refresh: WebRefresh) {
  const fixed = approvedWebOnlyTarget(input.targetId ?? "development-test");
  if (!fixed || !journal || !(input.shared ? journal.supportsSharedWebOnly() : journal.supportsAuditedReconciliation()) || typeof input.intentId !== "string") return null;
  try {
    const latest = await refresh();
    const check = await inspectDevtestWebOnly({ ...input, githubProof: latest.githubProof, railwayProof: latest.railwayProof, recoveryContext: latest.recoveryContext, localObservation: latest.localObservation }, journal);
    const proof = input.operatorProof && typeof input.operatorProof === "object" ? operatorProofs.get(input.operatorProof) : undefined;
    const now = Date.now(), expiresAt = Math.min(now + 30_000, proof?.approval.expiresAt ?? 0, input.sessionExpiresAt ?? 0, check.approvalDeadline ?? 0);
    const previous = confirmedIntents.get(input.intentId);
    if (previous && previous.expiresAt > now) return null;
    if (!proof || !proof.isCurrent() || !fullSha(input.candidateSha) || !fullSha(input.expectedApiSha) || !fullSha(input.expectedWebSha) || !check.evidenceHash || check.evidenceHash !== proof.approval.evidenceHash || expiresAt <= now || check.stops.some(stop => stop !== "REAL_EXECUTOR_DISABLED")) return null;
    const confirmation: LiveConfirmation = { intentId: input.intentId, targetId: fixed.id, approvalId: proof.approval.id, sha: input.candidateSha, evidenceHash: check.evidenceHash, apiSha: input.expectedApiSha, webSha: input.expectedWebSha, expiresAt, isCurrent: proof.isCurrent, consumed: false };
    const capability = Object.freeze({}); liveConfirmations.set(capability, confirmation); confirmedIntents.set(input.intentId, confirmation);
    const intentId = input.intentId;
    const timer = setTimeout(() => { if (confirmedIntents.get(intentId) === confirmation) confirmedIntents.delete(intentId); }, expiresAt - now); timer.unref();
    return { capability, expiresAt };
  } catch { return null; }
}

/** Shared boundary: the durable fence is committed before either transport is called. */
async function runDevtestWebOnly(input: WebOnlyInput, journal: DevtestApprovalStore, refresh: WebRefresh, send: WebSend, simulated: boolean, live?: LiveConfirmation) {
  const blocked = blockedWeb;
  const fixed = approvedWebOnlyTarget(input.targetId ?? "development-test");
  if (!fixed) return blocked("INVALID_TARGET_OR_SHA");
  let latest: Awaited<ReturnType<WebRefresh>>;
  try { latest = await refresh(); } catch { return blocked("REFRESH_FAILED"); }
  if (!latest || typeof latest !== "object") return blocked("REFRESH_FAILED");
  const current = { ...input, githubProof: latest.githubProof, railwayProof: latest.railwayProof, recoveryContext: latest.recoveryContext, localObservation: latest.localObservation };
  let check: Awaited<ReturnType<typeof inspectDevtestWebOnly>>;
  try { check = await inspectDevtestWebOnly(current, journal); } catch { return blocked("PREFLIGHT_UNAVAILABLE"); }
  if (check.stops.some(stop => stop !== "REAL_EXECUTOR_DISABLED") || !check.evidenceHash || typeof input.intentId !== "string") return blocked("PREFLIGHT_BLOCKED", check.stops);
  const proof = input.operatorProof && typeof input.operatorProof === "object" ? operatorProofs.get(input.operatorProof) : undefined;
  if (!proof || !fullSha(input.candidateSha)) return blocked("APPROVAL_REQUIRED");
  if (live) {
    try {
      const baseline = journal.inspectWebBaseline(input.intentId);
      const railway = current.railwayProof as Record<string, any> | undefined;
      if (!baseline || baseline.apiSha !== input.expectedApiSha || baseline.webSha !== input.expectedWebSha || baseline.apiDeploymentId !== railway?.services?.api?.id || baseline.webDeploymentId !== railway?.services?.web?.id) return blocked("JOURNAL_BASELINE_REQUIRED");
    } catch { return blocked("JOURNAL_UNAVAILABLE"); }
  }
  try { if (input.shared) journal.claimWebOnlyIntent(fixed.id, input.intentId, proof.approval.id, input.candidateSha, check.evidenceHash, proof.approval.expiresAt); else journal.claimDevtestWebIntent(input.intentId, proof.approval.id, input.candidateSha, check.evidenceHash, proof.approval.expiresAt); }
  catch { return blocked("INTENT_BLOCKED_RECONCILIATION_REQUIRED"); }
  const uncertain = () => { if (input.shared && typeof input.intentId === "string") { try { journal.markWebOnlyUncertain(fixed.id, input.intentId); } catch {} } };
  // The claim is durable before transport; expiry or interruption leaves reconciliation required.
  const revalidate = async () => {
    // Recollect authenticated evidence, including immediately before the HTTP mutation.
    const fresh = await refresh();
    const again = await inspectDevtestWebOnly({ ...input, githubProof: fresh.githubProof, railwayProof: fresh.railwayProof, recoveryContext: fresh.recoveryContext, localObservation: fresh.localObservation }, null);
    return (!live || Date.now() < live.expiresAt && live.isCurrent()) && again.evidenceHash === check.evidenceHash && again.operatorApproval === "SESSION_CONFIRMED" && again.stops.every(stop => stop === "REAL_EXECUTOR_DISABLED" || stop === "LOCAL_INTENT_MISSING");
  };
  try {
    if (!(await revalidate())) { uncertain(); return { ...blocked("EVIDENCE_CHANGED_RECONCILIATION_REQUIRED"), state: "RECONCILIATION_REQUIRED" as const }; }
  } catch {
    // The fence is already durable. An inspection failure must not resume or leak raw errors.
    uncertain(); return { ...blocked("EVIDENCE_CHANGED_RECONCILIATION_REQUIRED"), state: "RECONCILIATION_REQUIRED" as const };
  }
  let result: Awaited<ReturnType<WebSend>>;
  try { result = await send({ projectId: fixed.projectId, environmentId: fixed.environmentId, serviceId: fixed.webServiceId, sha: input.candidateSha }, revalidate); }
  catch { result = { outcome: "UNKNOWN", reason: "DISPATCH_UNKNOWN", deploymentId: null, authorizedToDeploy: false, retry: false }; }
  let reason = result.reason;
  if (result.deploymentId) {
    try { if (input.shared) journal.recordWebOnlyReceipt(fixed.id, input.intentId, proof.approval.id, input.candidateSha, check.evidenceHash, result.deploymentId); else journal.recordDevtestWebReceipt(input.intentId, proof.approval.id, input.candidateSha, check.evidenceHash, result.deploymentId); }
    catch { reason = "LOCAL_RECEIPT_UNRECORDED"; uncertain(); }
  }
  else uncertain();
  const state = input.shared && result.deploymentId && reason !== "LOCAL_RECEIPT_UNRECORDED" ? "DISPATCH_RECORDED" as const : "RECONCILIATION_REQUIRED" as const;
  return { scope: "WEB_ONLY" as const, outcome: simulated ? "SIMULATED_UNVERIFIED" as const : "UNKNOWN" as const, reason, deploymentId: result.deploymentId, state, api: "UNCHANGED" as const, authorizedToDeploy: false as const, networkRequest: simulated ? "NOT_SENT" as const : "UNKNOWN" as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const };
}

/** Offline exercise only: the sealed fake cannot reach Railway or accept real credentials. */
export async function exerciseDevtestWebOnly(input: WebOnlyInput, journal: DevtestApprovalStore, fake: unknown, refresh: WebRefresh) {
  if (!isExactShaHttpTestDouble(fake)) return blockedWeb("TRANSPORT_DISABLED");
  return runDevtestWebOnly(input, journal, refresh, request => exerciseExactShaHttp(request, async () => "synthetic-test-only", fake), true);
}

function catalogDispatchAuthorized(input: WebOnlyInput, grant: object | null | undefined, railwayProof: unknown, recovery: unknown) {
  const offer = input.catalogOffer;
  const context = recovery as { diff?: unknown } | undefined;
  const rail = railwayProof as { services?: { api?: { id?: unknown }; web?: { id?: unknown } } } | undefined;
  return !!(input.shared && offer && input.catalogDigest === offer.digest &&
    input.candidateSha === offer.manifest.candidate.webSha && input.expectedApiSha === offer.manifest.baseline.apiSha &&
    input.expectedWebSha === offer.manifest.baseline.webSha && matchesCatalogPassiveCss(offer, context?.diff) &&
    devtestCatalogPilotDeadline(grant, input.targetId, input.selection, offer, rail?.services?.api?.id, rail?.services?.web?.id));
}

/** Disabled by default; a separate, session-bound capability is consumed exactly once. */
export async function executeDevtestWebOnly(input: WebOnlyInput, journal: DevtestApprovalStore | null, refresh: WebRefresh, credentials: () => Promise<string>, confirmation?: unknown, options?: { enabled: boolean; fake?: unknown; catalogPilot?: object | null; clientIphone?: true;commercialIphone?:true }) {
  if (!options?.enabled) return blockedWeb("REAL_EXECUTOR_DISABLED");
  const catalog = input.selection === devtestCssCatalogSelection || input.catalogDigest !== undefined || input.catalogOffer !== undefined;
  if (catalog) {
    if (options.fake === undefined) {
      if (!journal || journal.isCatalogLaboratory() || !catalogDispatchAuthorized(input, options.catalogPilot, input.railwayProof, input.recoveryContext))
        return blockedWeb("CATALOG_EXECUTION_DISABLED");
    } else if (!isExactShaHttpTestDouble(options.fake) || !journal?.isCatalogLaboratory()) return blockedWeb("CATALOG_EXECUTION_DISABLED");
  }
  if (options.fake !== undefined && !isExactShaHttpTestDouble(options.fake)) return blockedWeb("TRANSPORT_DISABLED");
  // Client live opt-in is separate and limited to the approved iPhone pair.
  // Fresh trusted policy proof is still mandatory before the durable fence.
  if (options.fake === undefined && (input.targetId ?? "development-test") !== "development-test" && !(options.commercialIphone===true&&input.shared===true&&input.targetId==='commercial'&&input.candidateSha===COMMERCIAL_IPHONE.candidate&&input.expectedApiSha===COMMERCIAL_IPHONE.baseline&&input.expectedWebSha===COMMERCIAL_IPHONE.baseline) && !(options.clientIphone === true && input.shared === true && input.targetId === "client-production" && input.candidateSha === CLIENT_IPHONE.candidate && input.expectedApiSha === CLIENT_IPHONE.baseline && input.expectedWebSha === CLIENT_IPHONE.baseline)) return blockedWeb("INVALID_TARGET_OR_SHA");
  const live = confirmation && typeof confirmation === "object" ? liveConfirmations.get(confirmation) : undefined;
  const proof = input.operatorProof && typeof input.operatorProof === "object" ? operatorProofs.get(input.operatorProof) : undefined;
  let valid = false;
  try { valid = !!(live && !live.consumed && proof && live.isCurrent() && proof.isCurrent() && Date.now() < live.expiresAt && live.targetId === (input.targetId ?? "development-test") && live.intentId === input.intentId && live.approvalId === proof.approval.id && live.evidenceHash === proof.approval.evidenceHash && live.sha === input.candidateSha && live.apiSha === input.expectedApiSha && live.webSha === input.expectedWebSha); } catch { valid = false; }
  if (!valid || !live) return blockedWeb("LIVE_INSTALL_AUTHORIZATION_REQUIRED");
  live.consumed = true;
  if (!journal) return blockedWeb("JOURNAL_UNAVAILABLE");
  const fake = options.fake;
  // The browser injects only a sealed fake. A future server-side integration must
  // separately opt in, supply scoped credentials, and satisfy the same one-shot
  // confirmation, fresh evidence and durable journal fence before this path.
  const refreshAuthorized = catalog && fake === undefined ? async () => {
    const latest = await refresh();
    if (!catalogDispatchAuthorized(input, options.catalogPilot, latest.railwayProof, latest.recoveryContext)) throw Error("CATALOG_EXECUTION_DISABLED");
    return latest;
  } : refresh;
  return runDevtestWebOnly(input, journal, refreshAuthorized, (request, revalidate) => input.shared ? fake ? exerciseWebOnlyExactSha({ ...request, targetId: input.targetId }, fake, revalidate) : dispatchWebOnlyExactSha({ ...request, targetId: input.targetId }, credentials, revalidate) : dispatchDevtestWebExactSha(request, credentials, revalidate, fake as Parameters<typeof dispatchDevtestWebExactSha>[3]), !!fake, live);
}

/** Uses the existing exact-SHA transport. Its final callback runs after the
 * transport's project identity check and before any mutation can be sent. */
export async function dispatchConfirmedDevtestWeb(
  store: DevtestApprovalStore, id: string, sha: string, evidenceHash: string,
  baseline: NonNullable<ReturnType<DevtestApprovalStore["inspectWebBaseline"]>>,
  credential: string, valid: () => boolean, fake?: Parameters<typeof dispatchWebOnlyExactSha>[3],
  targetId = "development-test",
) {
  const target = approvedWebOnlyTarget(targetId);
  if (!target) throw Error("TARGET_NOT_APPROVED");
  let claimed = false, journalBlocked = false;
  const result = await dispatchWebOnlyExactSha({ targetId: target.id, projectId: target.projectId,
    environmentId: target.environmentId, serviceId: target.webServiceId, sha }, async () => credential, async () => {
    if (!valid()) return false;
    try { store.claimConfirmedDevtestWeb(id, sha, evidenceHash, baseline, target.id); }
    catch { journalBlocked = true; return false; }
    claimed = true;
    return true;
  }, fake);
  const base = { authorizedToDeploy: false as const, retry: "NEVER_AUTOMATIC" as const, reason: result.reason };
  if (!claimed) return { ...base, reason: journalBlocked ? "JOURNAL_OR_EVIDENCE_UNAVAILABLE" : result.reason, state: "BLOCKED_BEFORE_SEND" as const };
  try {
    if (result.deploymentId) {
      store.recordWebOnlyReceipt(target.id, id, id, sha, evidenceHash, result.deploymentId);
      return { ...base, state: "DISPATCH_RECORDED" as const, operationId: id };
    }
    store.markWebOnlyUncertain(target.id, id);
  } catch {
    // The durable fence already prevents a retry, even if a receipt write fails.
    return { ...base, reason: "JOURNAL_RESULT_UNCONFIRMED", state: "RECONCILIATION_REQUIRED" as const, operationId: id };
  }
  return { ...base, state: "RECONCILIATION_REQUIRED" as const, operationId: id };
}

/** Reconciliation reports observations only; it never clears an intent or retries. */
export function reconcileDevtestWebOnly(candidateSha: unknown, expectedApiSha: unknown, expectedApiDeploymentId: unknown, railwayProof: unknown, healthObservation: unknown, session: { connected: boolean; expiresAt: number }, now = new Date(), evidence?: { targetId?: unknown; durableProject?: boolean; history: unknown; providerDeploymentId: unknown; dispatchAt: unknown; baselineWeb?: { id: unknown; sha: unknown }; afterRailwayProof?: unknown; smoke?: unknown; authenticatedSmoke?: unknown }) {
  const fixed = approvedWebOnlyTarget(evidence?.targetId ?? "development-test");
  const raw = railwayProof as Record<string, any> | undefined;
  const durableProject = !!(fixed && evidence?.durableProject && raw?.source === "RAILWAY_PROJECT_TOKEN" && isTrustedBrowserObservation(raw, fixed.id));
  if (!fixed || fixed.id==='commercial'&&!durableProject&&!commercialIphoneBaseline(fixed.id,candidateSha,expectedApiSha,expectedApiDeploymentId,evidence?.baselineWeb)) return Object.freeze({ state: "RECONCILIATION_REQUIRED" as const, providerDisposition: "UNKNOWN" as const, baselineEvidence: "LOCAL_UNVERIFIED" as const, deploymentLinkedSmoke: "UNKNOWN" as const, web: "UNKNOWN" as const, api: "UNKNOWN" as const, health: "UNKNOWN" as const, healthReason: "INVALID_TARGET", smokeTests: "UNKNOWN" as const, authenticatedSmoke: "UNKNOWN" as const, authorizedToDeploy: false as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const });
  const target = fixed;
  const rail = railwayProof as Record<string, any> | undefined, current = now instanceof Date ? now.getTime() : NaN;
  const project = rail?.source === "RAILWAY_PROJECT_TOKEN" && isTrustedBrowserObservation(rail, target.id);
  const source = project ? "RAILWAY_PROJECT_TOKEN" : "RAILWAY_OAUTH";
  const observed = (start: number, end: number) => Number.isFinite(start) && start <= current &&
    (project || Number.isFinite(end) && end > current && end > start && end - start <= 30000 && end <= session.expiresAt);
  const start = Date.parse(rail?.observedAt), end = Date.parse(rail?.expiresAt), api = rail?.services?.api, web = rail?.services?.web;
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  const trusted = !!(session?.connected === true && (project || Number.isSafeInteger(session.expiresAt) && session.expiresAt > current) && fullSha(candidateSha) && fullSha(expectedApiSha) && typeof expectedApiDeploymentId === "string" && uuid.test(expectedApiDeploymentId) && rail && isTrustedBrowserObservation(rail, target.id) && rail.instanceId === target.id && rail.projectId === target.projectId && rail.environmentId === target.environmentId && rail.source === source && rail.provenance === "VERIFIED" && rail.authorizedToDeploy === false && api?.serviceId === target.apiServiceId && web?.serviceId === target.webServiceId && uuid.test(api?.id ?? "") && uuid.test(web?.id ?? "") && api.id !== web.id && fullSha(api.sha) && fullSha(web.sha) && observed(start, end));
  const h = evidence?.history as Record<string, any> | undefined, hStart=Date.parse(h?.observedAt), hEnd=Date.parse(h?.expiresAt), dispatch=typeof evidence?.dispatchAt === "string" ? Date.parse(evidence.dispatchAt) : NaN;
  const baselineWeb=evidence?.baselineWeb;
  const exactClientBaseline = clientIphoneBaseline(target.id, candidateSha, expectedApiSha, expectedApiDeploymentId, baselineWeb) || commercialIphoneBaseline(target.id,candidateSha,expectedApiSha,expectedApiDeploymentId,baselineWeb);
  // The two authenticated reads can straddle the baseline -> receipt handover.
  // Permit that forward observation only as progress; final success still
  // requires the receipt to be the same SUCCESS Web in both observations.
  const forwardHandover = (exactClientBaseline || project) && web?.state === 'SUCCESS' && web.id === baselineWeb?.id && web.sha === baselineWeb?.sha && hStart >= start && h?.current?.id === evidence?.providerDeploymentId && h?.current?.sha === candidateSha;
  const historyValid = !!(trusted && h && isTrustedBrowserWebHistory(h) && h.targetId === target.id && h.projectId === target.projectId && h.environmentId === target.environmentId && h.serviceId === target.webServiceId && h.source === source && h.provenance === "VERIFIED" && h.authorizedToDeploy === false && (h.current?.id === web.id && h.current?.sha === web.sha || forwardHandover) && observed(hStart, hEnd) && Array.isArray(h.recent) && h.recent.length <= 50 && typeof evidence?.providerDeploymentId === "string" && uuid.test(evidence.providerDeploymentId) && Number.isFinite(dispatch) && dispatch <= current);
  const matches = historyValid ? h!.recent.filter((item: Record<string, unknown> | null) => !!item && typeof item === "object" && item.id === evidence!.providerDeploymentId && item.sha === candidateSha && typeof item.createdAt === "string" && Number.isFinite(Date.parse(item.createdAt)) && Date.parse(item.createdAt) >= dispatch && Date.parse(item.createdAt) <= current) : [];
  const item = matches.length === 1 ? matches[0] : null;
  // The bounded history must include the exact old Web deployment and exactly
  // one deployment since dispatch: the recorded receipt. Missing history,
  // competing operations and absent receipts remain uncertain after a restart.
  const baselineMatches=historyValid && baselineWeb && typeof baselineWeb.id==="string" && uuid.test(baselineWeb.id) && fullSha(baselineWeb.sha) && baselineWeb.id!==evidence?.providerDeploymentId
    ? h!.recent.filter((v: Record<string, unknown> | null)=>!!v && v.id===baselineWeb.id && v.sha===baselineWeb.sha && (v.status==="SUCCESS" || v.status==="REMOVED") && typeof v.createdAt==="string" && Number.isFinite(Date.parse(v.createdAt)) && Date.parse(v.createdAt)<dispatch) : [];
  const sinceBaseline=baselineMatches.length===1 ? h!.recent.filter((v: Record<string, unknown> | null)=>!!v && typeof v.createdAt==="string" && Number.isFinite(Date.parse(v.createdAt)) && Date.parse(v.createdAt)>Date.parse(baselineMatches[0].createdAt)) : [];
  const apiUnchanged = api?.id === expectedApiDeploymentId && api?.sha === expectedApiSha && api?.state === 'SUCCESS';
  const awaitingProviderReceipt = !!(project && historyValid && h?.historyCoverage === 'ORDERED_PREFIX' &&
    apiUnchanged && baselineMatches.length === 1 && sinceBaseline.length === 0 &&
    web.id === baselineWeb?.id && web.sha === baselineWeb?.sha && web.state === "SUCCESS");
  const clientProgress = (exactClientBaseline || durableProject) && h?.historyCoverage === 'ORDERED_PREFIX' && baselineMatches.length === 1 && sinceBaseline.length === 1 && sinceBaseline[0].id === item?.id && (web?.state === 'SUCCESS' && web.id === baselineWeb?.id && web.sha === baselineWeb?.sha || web?.state === 'DEPLOYING' && web.id === item?.id && web.sha === candidateSha);
  const forwardSuccess = item?.status === 'SUCCESS' && hStart >= start &&
    (forwardHandover || ((durableProject || exactClientBaseline) && web?.state === 'DEPLOYING'));
  const progressing = item && (["WAITING", "NEEDS_APPROVAL", "QUEUED", "INITIALIZING", "BUILDING", "DEPLOYING"].includes(item.status) || forwardSuccess);
  const providerDisposition = item && item.status === "SUCCESS" && web?.state === 'SUCCESS' && item.id === web.id && item.sha === web.sha ? "ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED" as const : item && ["FAILED", "CRASHED"].includes(item.status) ? "PROVIDER_FAILED_LOCAL_RECEIPT_UNVERIFIED" as const : progressing && apiUnchanged && (!['client-production','commercial'].includes(target.id) || clientProgress) ? "IN_PROGRESS_LOCAL_RECEIPT_UNVERIFIED" as const : "UNKNOWN" as const;
  const corroborated=!!((target.id==="development-test" || exactClientBaseline || durableProject) && h?.historyCoverage==="ORDERED_PREFIX" && item && baselineMatches.length===1 && sinceBaseline.length===1 && sinceBaseline[0].id===item.id && apiUnchanged && (providerDisposition==="ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED" || (providerDisposition==="PROVIDER_FAILED_LOCAL_RECEIPT_UNVERIFIED" && web?.id===baselineWeb?.id && web?.sha===baselineWeb?.sha)));
  const after = evidence?.afterRailwayProof as Record<string, any> | undefined, smoke = evidence?.smoke as Record<string, any> | undefined;
  const afterStart=Date.parse(after?.observedAt), afterEnd=Date.parse(after?.expiresAt), smokeAt=Date.parse(smoke?.observedAt), smokeEnd=Date.parse(smoke?.expiresAt);
  const stable = !!(trusted && after && isTrustedBrowserObservation(after,target.id) && after.instanceId===target.id && after.projectId===target.projectId && after.environmentId===target.environmentId && after.source===source && after.provenance==="VERIFIED" && after.authorizedToDeploy===false && start <= afterStart && observed(afterStart, afterEnd) && after.services?.api?.serviceId===target.apiServiceId && after.services?.web?.serviceId===target.webServiceId && after.services.api.id===api.id && after.services.api.sha===api.sha && after.services.api.state==="SUCCESS" && after.services.web.id===web.id && after.services.web.sha===web.sha && after.services.web.state==="SUCCESS");
  const smokeValid = !!(stable && smoke && isTrustedDevtestWebSmoke(smoke) && smoke.targetId===target.id && smoke.source==="FIXED_HTTPS_TLS" && smoke.status==="PUBLIC_WEB_SMOKE_OK" && smoke.authorizedToDeploy===false && Number.isFinite(smokeAt) && Number.isFinite(smokeEnd) && start<=smokeAt && smokeAt<=afterStart && (project || smokeEnd>current && smokeEnd>smokeAt && smokeEnd-smokeAt<=30000));
  const authenticated = evidence?.authenticatedSmoke as Record<string, any> | undefined, authenticatedAt=Date.parse(authenticated?.observedAt), authenticatedEnd=Date.parse(authenticated?.expiresAt);
  const authenticatedSmokeValid=!!(stable && authenticated && isTrustedAuthenticatedWebSmoke(authenticated) && authenticated.targetId===target.id && authenticated.source==="FIXED_HTTPS_APP_SESSION" && authenticated.status==="AUTHENTICATED_SMOKE_OK" && authenticated.authorizedToDeploy===false && Number.isFinite(authenticatedAt) && Number.isFinite(authenticatedEnd) && start<=authenticatedAt && authenticatedAt<=afterStart && (project || authenticatedEnd>current && authenticatedEnd>authenticatedAt && authenticatedEnd-authenticatedAt<=30000) && Number.isFinite(dispatch) && authenticatedAt>=dispatch);
  const deploymentLinkedSmoke = smokeValid && providerDisposition === "ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED" ? "PUBLIC_SHELL_ASSET_MATCH_LOCAL_RECEIPT_UNVERIFIED" as const : "UNKNOWN" as const;
  const health = assessHealthObservation(target.id, "web", healthObservation, now, 60000);
  const scopedHealthVerified = smokeValid && authenticatedSmokeValid && health.status !== "BLOCKED" && providerDisposition === "ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED";
  const report=Object.freeze({ state: "RECONCILIATION_REQUIRED" as const, providerDisposition,
    ...(project ? { awaitingProviderReceipt, publicSmokeVerified: smokeValid,
      providerDeploymentState: progressing && item ? item.status as string : null } : {}), baselineEvidence: corroborated ? "PROVIDER_CORROBORATED" as const : "LOCAL_UNVERIFIED" as const, deploymentLinkedSmoke, web: trusted && web.sha === candidateSha && web.state === "SUCCESS" ? "OBSERVED_MATCH_NOT_POST_VERIFIED" as const : "UNKNOWN" as const, api: trusted && api.id === expectedApiDeploymentId && api.sha === expectedApiSha && api.state === "SUCCESS" ? "MATCHES_DECLARED_BASELINE_UNVERIFIED" as const : "UNKNOWN" as const, health: scopedHealthVerified ? "SCOPED_CHECKS_VERIFIED" as const : health.status, healthReason: scopedHealthVerified ? "PUBLIC_SHELL_ASSET_AND_AUTHENTICATED_SMOKE" : health.reason, smokeTests: "UNKNOWN" as const, authenticatedSmoke: authenticatedSmokeValid ? "VERIFIED" as const : "UNKNOWN" as const, authorizedToDeploy: false as const, retry: "NEVER_AUTOMATIC" as const, rollback: "REQUIRES_SEPARATE_AUTHORIZATION" as const });
  if (trusted && fullSha(candidateSha)) reconciliationSnapshots.set(report,{durableProject,targetId:target.id,candidateSha,apiSha:api.sha,apiId:api.id,webSha:web.sha,webId:web.id,providerId:typeof evidence?.providerDeploymentId==="string"&&uuid.test(evidence.providerDeploymentId)?evidence.providerDeploymentId:null,providerDisposition,corroboratedWebBaseline:corroborated ? {id:baselineWeb!.id as string,sha:baselineWeb!.sha as string} : null,smokeValid:smokeValid && health.status !== "BLOCKED",authenticatedSmokeValid:authenticatedSmokeValid && health.status !== "BLOCKED",stable,validUntil:project ? null : Math.min(end,session.expiresAt,historyValid?hEnd:Infinity,smokeValid?smokeEnd:Infinity,authenticatedSmokeValid?authenticatedEnd:Infinity,stable?afterEnd:Infinity),observedAt:now.toISOString()});
  return report;
}
