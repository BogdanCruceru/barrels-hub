/** Read-only plan; describing an action never grants authority to execute it. */
import { assessPreReleaseSafety } from "./pre-release-safety";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

type Status = "BLOCKED" | "UNKNOWN";
type Step = { id: string; status: Status; dependsOn: string[]; action: string; stop: string };
type Component = { scope: "UNKNOWN"; historicalPaths: string[] | null; note: string };
export type ReleasePlan = { source: "development-test"; target: "client-production"; verdict: "BLOCKED"; authorizedToDeploy: false; steps: Step[]; components: { api: Component; web: Component; migrations: Component & { executionOrder: "UNKNOWN"; reversible: "UNKNOWN" } }; caveat: string };
type O = Record<string, unknown>;
const obj = (v: unknown): v is O => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v: unknown, keys: string[]): v is O => obj(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const tri = (v: unknown) => v === null || typeof v === "boolean";

/** Planning declarations only: no caller can establish target-specific provenance here. */
export function previewWebOnlyRelease(targetId: string, sourcePatchSha: string, targetReleaseSha: string) {
  const target = APPROVED_READ_ONLY_TARGETS.find(item => item.id === targetId);
  if (!target || !/^[a-f0-9]{40}$/.test(sourcePatchSha) || !/^[a-f0-9]{40}$/.test(targetReleaseSha)) return null;
  return {
    target, sourcePatchSha, targetReleaseSha,
    sourcePatchProvenance: "MANUAL_UNVERIFIED", targetCandidateProvenance: "UNKNOWN",
    patchInTargetCandidate: "UNKNOWN", approval: "UNKNOWN",
    services: { api: { id: target.apiServiceId, action: "UNCHANGED" }, web: { id: target.webServiceId, action: "PROPOSED_ONLY" } },
    stops: ["TARGET_SPECIFIC_CANDIDATE_UNVERIFIED", "PATCH_INCLUSION_UNVERIFIED", "CURRENT_TARGET_UNVERIFIED", "APPROVAL_MISSING", "BACKUP_RESTORE_SCHEMA_WEB_CONFIG_UNVERIFIED"],
    verdict: "BLOCKED", authorizedToDeploy: false,
  } as const;
}

/** Only raw declarations are accepted; a caller-supplied report is never trusted. */
export function createReleasePlan(input: unknown, now = new Date(), repository = process.cwd()): ReleasePlan {
  const validEnvelope = exact(input, ["safety", "rollback"]);
  const data = validEnvelope ? input : { safety: null, rollback: null };
  const safety = assessPreReleaseSafety(data.safety, now, repository);
  const check = (id: string) => safety.checks.find(item => item.id === id)?.status ?? "UNKNOWN";
  const gate = (...ids: string[]): Status => ids.some(id => check(id) === "BLOCKED") ? "BLOCKED" : "UNKNOWN";
  const rollback = data.rollback;
  const rollbackStatus: Status = check("recovery") === "BLOCKED" ? "BLOCKED" : rollback === null ? "UNKNOWN" : !exact(rollback, ["available", "compatible", "recoveryPlan"]) || ![rollback.available, rollback.compatible, rollback.recoveryPlan].every(tri) || [rollback.available, rollback.compatible, rollback.recoveryPlan].includes(false) ? "BLOCKED" : "UNKNOWN";
  const reportApi = safety.historicalGit.api, reportWeb = safety.historicalGit.web;
  const paths = (category: "API" | "WEB" | "MIGRATION"): string[] | null => {
    if (!reportApi?.changes || !reportWeb?.changes) return null;
    const all = [...reportApi.changes, ...reportWeb.changes];
    const selected = all.filter(c => c.categories.includes(category)).map(c => c.path);
    if (category === "MIGRATION") selected.push(...reportApi.riskAnalysis.migrationCandidates.map(c => c.path), ...reportWeb.riskAnalysis.migrationCandidates.map(c => c.path));
    return [...new Set(selected)].sort();
  };
  const component = (category: "API" | "WEB" | "MIGRATION"): Component => ({ scope: "UNKNOWN", historicalPaths: paths(category), note: "Historical path hints only; affected services, compatibility and deployment need separate verification." });
  const step = (id: string, status: Status, dependsOn: string[], action: string, stop: string): Step => ({ id, status: validEnvelope ? status : "BLOCKED", dependsOn, action, stop });
  const steps: Step[] = [
    step("approved_version", gate("input", "target_registry", "git_api", "git_web", "source_api", "source_web", "target_api", "target_web"), [], "Identify the approved candidate and baseline SHAs and verify the target for API and Web.", "STOP on missing, stale, contradictory or unauthenticated identities, version evidence or candidate approval."),
    step("compatibility", gate("schema_compatibility", "migration_review", "provider_permissions", "application_permissions"), ["approved_version"], "Review application, schema, API/Web, security and configuration compatibility.", "STOP on incompatibility, unknown schema, permissions or migration order."),
    step("migration_review", gate("migration_review"), ["compatibility"], "Review migration candidates and ordering; any execution requires separate exact-target authorization.", "STOP on unknown order, destructive risk or missing migration authorization; never assume reversibility."),
    step("backup", gate("backup"), ["compatibility"], "Verify the exact target checkpoint and complete DB, authentication, files and object-storage coverage.", "STOP on missing, stale, mismatched or unauthenticated backup evidence."),
    step("restore_test", gate("recovery"), ["backup"], "Verify an isolated restore for the checkpoint and review Vault, ownership, ACL and recovery limits.", "STOP when restore success, coverage or recovery limits are unverified."),
    step("approval", gate("explicit_approval", "deployment_conditions"), ["migration_review", "restore_test"], "Obtain explicit target-, SHA-, action- and window-specific approval and revalidate all gates.", "STOP when approval or staged, concurrent and Auto Deploy conditions are missing or uncertain."),
    step("deployment_api", "BLOCKED", ["approval"], "If separately authorized and API is affected, deploy the verified API artifact; otherwise explicitly record it as unchanged.", "STOP on an unknown artifact, failed step or uncertain outcome; do not retry automatically."),
    step("deployment_web", "BLOCKED", ["deployment_api"], "If separately authorized and Web is affected, deploy its verified artifact after the API gate; otherwise record it unchanged.", "STOP on API failure, uncertain outcome or unverified artifact; unchanged services require no inferred action."),
    step("post_deployment", "UNKNOWN", ["deployment_web"], "Verify active deployments, versions, readiness, errors and authorized functional checks.", "STOP and preserve evidence on failed, contradictory or uncertain checks."),
    step("rollback_if_needed", rollbackStatus, ["approval"], "After a reviewed failure at any deployment or verification stage, obtain separate authorization for compatible recovery or code rollback.", "STOP on an uncertain outcome or missing rollback artifact, compatibility, recovery evidence or authorization; code rollback is not data recovery."),
  ];
  for (const item of steps) if (item.dependsOn.some(id => steps.find(prior => prior.id === id)?.status === "BLOCKED")) item.status = "BLOCKED";
  return { source: "development-test", target: "client-production", verdict: "BLOCKED", authorizedToDeploy: false, steps, components: { api: component("API"), web: component("WEB"), migrations: { ...component("MIGRATION"), executionOrder: "UNKNOWN", reversible: "UNKNOWN" } }, caveat: "Planning only: Git data are historical and declarations are untrusted; no action is authorized or executed." };
}
