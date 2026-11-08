/** Offline composition only: no deployment authority and no authentication from input. */
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { assessBackupRecovery } from "./backup-recovery-evidence";
import { compareHistoricalGit } from "./historical-git-report";
import { assessLiveStatus } from "./live-status-contract";
import { isFullGitSha } from "./github-railway-comparison";

type Status = "PASS" | "BLOCKED" | "UNKNOWN";
type Check = { id: string; status: Status; detail: string };
type GitReport = ReturnType<typeof compareHistoricalGit>;
export type SafetyReport = { target: "client-production"; verdict: "BLOCKED"; authorizedToDeploy: false; checks: Check[]; historicalGit: { api: GitReport | null; web: GitReport | null } };
type O = Record<string, unknown>;
const obj = (v: unknown): v is O => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v: unknown, keys: string[]): v is O => obj(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const tri = (v: unknown) => v === null || typeof v === "boolean";
/** Schema declarations alone never establish compatibility. */
export function assessSchemaCompatibilityDeclaration(value: unknown): "BLOCKED" | "UNKNOWN" {
  return value === false || value !== undefined && !tri(value) ? "BLOCKED" : "UNKNOWN";
}
const iso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;

/** Compares explicit local Git SHAs and untrusted declarations; does not query any provider. */
export function assessPreReleaseSafety(input: unknown, now = new Date(), repository = process.cwd()): SafetyReport {
  const checks: Check[] = [], historicalGit: SafetyReport["historicalGit"] = { api: null, web: null };
  const add = (id: string, status: Status, detail: string) => checks.push({ id, status, detail });
  const source = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!, target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "client-production")!;
  const clockOk = now instanceof Date && Number.isFinite(now.getTime());
  const data = obj(input) ? input : {};
  const allowed = ["targetId", "git", "sourceObservation", "targetObservation", "observationMaxAgeMs", "backupEvidence", "backupPolicy", "schemaCompatible", "providerPermissions", "applicationPermissions", "approval"];
  const invalid = !obj(input) || Object.keys(data).some(k => !allowed.includes(k));
  add("input", invalid || !clockOk ? "BLOCKED" : "PASS", invalid || !clockOk ? "Invalid input or clock." : "Local input envelope accepted; evidence is not authenticated.");
  add("target_registry", data.targetId === target.id ? "PASS" : data.targetId == null ? "UNKNOWN" : "BLOCKED", "Local registry only; actual provider identity remains unverified.");
  const pairs = obj(data.git) ? data.git : {};
  for (const role of ["api", "web"] as const) {
    const pair = pairs[role];
    if (!exact(pair, ["from", "to"]) || !isFullGitSha(pair.from) || !isFullGitSha(pair.to)) { add("git_" + role, pair == null && (data.git == null || obj(data.git)) ? "UNKNOWN" : "BLOCKED", "Two explicit valid local commit SHAs are required."); continue; }
    const report = compareHistoricalGit(pair.from, pair.to, repository); historicalGit[role] = report;
    add("git_" + role, report.reason ? "UNKNOWN" : "PASS", report.reason ? "Local history or diff unavailable." : "Local historical comparison only; not active-provider evidence.");
  }
  const destructive = new Set(["DROP", "DELETE", "CASCADE_DELETE", "ALTER", "CONSTRAINT", "PERMISSION", "DYNAMIC_SQL"]);
  const flagged = Object.values(historicalGit).some(r => r?.riskAnalysis.findings.some(f => f.signals.some(s => destructive.has(s))));
  add("migration_review", flagged ? "BLOCKED" : "UNKNOWN", flagged ? "Potentially sensitive migration or permission operations require review." : "Migration order and live schema compatibility are not established.");
  for (const [side, observed, expected] of [["source", data.sourceObservation, source], ["target", data.targetObservation, target]] as const) {
    if (observed == null || !clockOk || typeof data.observationMaxAgeMs !== "number" || !Number.isSafeInteger(data.observationMaxAgeMs) || data.observationMaxAgeMs <= 0) {
      for (const role of ["api", "web"]) add(side + "_" + role, "UNKNOWN", "Active deployment observation or freshness policy is absent.");
      continue;
    }
    const assessed = assessLiveStatus(observed, now, data.observationMaxAgeMs), snap = assessed.snapshot;
    const activeApi = snap?.services.api?.active?.id, activeWeb = snap?.services.web?.active?.id;
    const wrongIdentity = !!snap && (snap.projectId !== expected.projectId || snap.environmentId !== expected.environmentId || snap.expectedServices.api !== expected.apiServiceId || snap.expectedServices.web !== expected.webServiceId || !!activeApi && activeApi === activeWeb);
    for (const role of ["api", "web"] as const) {
      const pair = pairs[role], expectedSha = exact(pair, ["from", "to"]) ? pair[side === "source" ? "to" : "from"] : null;
      const observedSha = snap?.services[role]?.active?.sha;
      const shaMismatch = isFullGitSha(expectedSha) && typeof observedSha === "string" && observedSha !== expectedSha;
      const blocked = assessed.status === "BLOCKED" || wrongIdentity || shaMismatch;
      const stale = assessed.reasons.includes("OBSERVATION_MISSING_OR_STALE") || assessed.reasons.includes(role + "_active_INCOMPLETE_OR_STALE");
      add(side + "_" + role, blocked ? "BLOCKED" : "UNKNOWN", blocked ? "Observation, identity or declared active SHA contradicts the requested target." : stale ? "Active observation is missing, incomplete or stale." : "Active status and provenance are unverified declarations.");
    }
  }
  const backup = assessBackupRecovery(target.id, data.backupEvidence ?? null, data.backupPolicy ?? { maxBackupAgeMs: null, maxRestoreAgeMs: null }, clockOk ? now : new Date(NaN));
  for (const [id, prefix] of [["backup", /^(?:artifact:|backup|identity|target|input|policy)/], ["recovery", /^(?:restore|recovery-plan|rollback-compatibility)/]] as const) {
    const relevant = backup.checks.filter(c => prefix.test(c.id));
    const stale = relevant.some(c => c.message.includes("future or stale"));
    add(id, relevant.some(c => c.status === "BLOCKED") ? "BLOCKED" : "UNKNOWN", stale ? "Declared evidence is stale or future; inspect the checkpoint independently." : "Backup and restore assertions are unverified; inspect the checkpoint independently.");
  }
  for (const [id, field] of [["schema_compatibility", "schemaCompatible"], ["provider_permissions", "providerPermissions"], ["application_permissions", "applicationPermissions"]] as const) {
    const value = data[field]; add(id, assessSchemaCompatibilityDeclaration(value), "Declaration is not authenticated or sufficient to establish this gate.");
  }
  const approval = data.approval;
  let approvalStatus: Status = "UNKNOWN";
  if (approval != null) {
    if (!exact(approval, ["approved", "targetId", "expiresAt"]) || !tri(approval.approved) || !(approval.targetId === null || typeof approval.targetId === "string") || !(approval.expiresAt === null || iso(approval.expiresAt))) approvalStatus = "BLOCKED";
    else if (approval.approved === false || approval.targetId !== null && approval.targetId !== target.id || typeof approval.expiresAt === "string" && (!clockOk || Date.parse(approval.expiresAt) <= now.getTime())) approvalStatus = "BLOCKED";
  }
  add("explicit_approval", approvalStatus, "No approval-verification mechanism exists; declarations never authorize deployment.");
  add("deployment_conditions", "UNKNOWN", "Auto Deploy, staged changes and concurrent work require fresh target-specific verification.");
  return { target: "client-production", verdict: "BLOCKED", authorizedToDeploy: false, checks, historicalGit };
}
