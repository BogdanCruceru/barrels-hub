import { APPROVED_READ_ONLY_TARGETS, approvedGitHubRef } from "./approved-read-only-targets";
import { assessBackupRecovery, isKnownDevtestChecksum } from "./backup-recovery-evidence";
import { isTrustedGithubCandidate, isTrustedDevtestWebDiff } from "./github-candidate";
import { isTrustedBrowserObservation, isTrustedBrowserWebHistory } from "./browser-oauth";
import { assessSchemaCompatibilityDeclaration } from "./pre-release-safety";
import { isFullGitSha } from "./github-railway-comparison";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const names = ["candidateSha", "instanceId", "projectId", "environmentId", "observedAt", "kind", "backup", "schemaCompatible"];
// No complete independently verified recovery assessment exists yet. Partial
// provider observations and declarations cannot enter this set.
const verifiedRecovery = new WeakSet<object>();
export const isTrustedDevtestRecovery = (value: unknown) => !!value && typeof value === "object" && verifiedRecovery.has(value);

/** Read-only plan: declarations never become evidence; trusted observations remain partial. */
export function createDevtestRecoveryPlan(candidateSha: unknown, declaration: unknown = null, now = new Date(), localObservation: unknown = null, context: unknown = null) {
  const candidate = isFullGitSha(candidateSha) ? candidateSha : null;
  let invalid = !candidate || !(now instanceof Date) || !Number.isFinite(now.getTime());
  let data: Record<string, unknown> | null = null;
  if (declaration !== null) {
    if (!obj(declaration) || Object.keys(declaration).length !== names.length || !names.every(k => Object.hasOwn(declaration, k))) invalid = true;
    else {
      data = declaration;
      const at = typeof data.observedAt === "string" ? Date.parse(data.observedAt) : NaN;
      if (data.candidateSha !== candidate || data.instanceId !== target.id || data.projectId !== target.projectId || data.environmentId !== target.environmentId || !["MANUAL", "SIMULATED"].includes(String(data.kind)) || !Number.isFinite(at) || new Date(at).toISOString() !== data.observedAt || at > now.getTime()) invalid = true;
    }
  }
  const backup = assessBackupRecovery(target.id, invalid ? null : data?.backup ?? null, { maxBackupAgeMs: null, maxRestoreAgeMs: null }, now);
  const allBlocked = invalid || backup.checks.some(c => ["target", "identity", "input", "policy"].includes(c.id) && c.status === "BLOCKED");
  const artifact = backup.checks.filter(c => c.id.startsWith("artifact:"));
  const blocked = (checks: typeof backup.checks, predicate: (message: string) => boolean = () => true) => checks.some(c => c.status === "BLOCKED" && predicate(c.message));
  const gate = (value: boolean) => allBlocked || value ? "BLOCKED" as const : "UNKNOWN" as const;
  const age = isKnownDevtestChecksum(localObservation) ? now.getTime() - Date.parse(localObservation.observedAt) : NaN;
  const localBackup = isKnownDevtestChecksum(localObservation) && Number.isFinite(age) && age >= 0 && age <= 30000 ? localObservation : null;
  // This profile projects independently authenticated observations; it is not an
  // authority to bypass restore until every Web-only policy condition is proven.
  let webOnlyPolicy: null | { profile: "DEVTEST_WEB_ONLY"; source: "PASS" | "UNKNOWN"; files: "PASS" | "BLOCKED" | "UNKNOWN"; rollback: "PROVIDER_AVAILABLE" | "UNKNOWN"; storage: "EXCLUDED_DEVTEST_ACCEPTED" | "UNKNOWN"; restore: "NOT_TESTED"; schema: "UNKNOWN"; configuration: "UNKNOWN"; postChecks: "UNKNOWN"; verdict: "BLOCKED"; authorizedToDeploy: false } = null;
  if (obj(context)) {
    const g = context.github as Record<string, any> | undefined, r = context.railway as Record<string, any> | undefined, d = context.diff as Record<string, any> | undefined, h = context.history as Record<string, any> | undefined;
    const sessionEnd = typeof context.sessionExpiresAt === "number" ? context.sessionExpiresAt : NaN, current = now.getTime();
    const fresh = (v: Record<string, any> | undefined) => { const start=Date.parse(v?.observedAt), end=Date.parse(v?.expiresAt); return Number.isFinite(start) && Number.isFinite(end) && start <= current && end > current && end > start && end-start <= 30000 && end <= sessionEnd; };
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    const selection = typeof context.selection === "string" ? context.selection : "", ref = approvedGitHubRef(target.id, selection);
    const source = !!(!invalid && context.sessionConnected === true && Number.isSafeInteger(sessionEnd) && sessionEnd > current && ref && g && isTrustedGithubCandidate(g) && g.instanceId === target.id && g.repository === "BogdanCruceru/barrels-hub" && g.ref === ref && g.sha === candidate && g.status === "VERIFIED_SOURCE" && g.approvedForRelease === false && g.authorizedToDeploy === false && fresh(g) && r && isTrustedBrowserObservation(r, target.id) && r.instanceId === target.id && r.projectId === target.projectId && r.environmentId === target.environmentId && r.source === "RAILWAY_OAUTH" && r.provenance === "VERIFIED" && r.authorizedToDeploy === false && r.services?.web?.serviceId === target.webServiceId && r.services?.api?.serviceId === target.apiServiceId && r.services?.web?.state === "SUCCESS" && r.services?.api?.state === "SUCCESS" && uuid.test(r.services?.web?.id ?? "") && uuid.test(r.services?.api?.id ?? "") && r.services.web.id !== r.services.api.id && isFullGitSha(r.services?.web?.sha) && isFullGitSha(r.services?.api?.sha) && fresh(r));
    const diff = !!(source && d && isTrustedDevtestWebDiff(d) && d.targetId === target.id && d.projectId === target.projectId && d.environmentId === target.environmentId && d.webServiceId === target.webServiceId && d.apiServiceId === target.apiServiceId && d.baseSha === r!.services.web.sha && d.candidateSha === candidate && d.ref === ref && d.source === "GITHUB_API" && d.authorizedToDeploy === false && fresh(d));
    const history = !!(source && h && isTrustedBrowserWebHistory(h) && h.targetId === target.id && h.projectId === target.projectId && h.environmentId === target.environmentId && h.serviceId === target.webServiceId && h.source === "RAILWAY_OAUTH" && h.provenance === "VERIFIED" && h.rollback === "PROVIDER_AVAILABILITY_ONLY" && h.authorizedToDeploy === false && h.current?.id === r!.services.web.id && h.current?.sha === r!.services.web.sha && h.current?.canRollback === true && fresh(h));
    webOnlyPolicy = { profile: "DEVTEST_WEB_ONLY", source: source ? "PASS" : "UNKNOWN", files: diff ? d!.status === "WEB_FILES_ONLY" ? "PASS" : "BLOCKED" : "UNKNOWN", rollback: history ? "PROVIDER_AVAILABLE" : "UNKNOWN", storage: source && localBackup?.status === "MATCH" ? "EXCLUDED_DEVTEST_ACCEPTED" : "UNKNOWN", restore: "NOT_TESTED", schema: "UNKNOWN", configuration: "UNKNOWN", postChecks: "UNKNOWN", verdict: "BLOCKED", authorizedToDeploy: false };
  }
  const checks = [
    { id: "backup_coverage", status: gate(blocked(artifact, m => m.includes("missing"))), detail: "Database, files, object storage, Auth and manifest coverage require independent evidence." },
    { id: "backup_integrity", status: gate(localBackup?.status === "MISMATCH" || blocked(artifact, m => m.includes("checksum"))), detail: localBackup?.status === "MATCH" ? "Known local dump bytes match the recorded SHA-256; source identity, freshness and restore remain unverified." : localBackup?.status === "MISMATCH" ? "Known local dump checksum differs from the recorded SHA-256." : "Checksum and manifest declarations do not establish physical integrity or provenance." },
    { id: "object_storage", status: gate(blocked(artifact.filter(c => c.id === "artifact:objectStorage"))), detail: "Current object bytes, identity, coverage and consistency are not independently verified." },
    { id: "restore_test", status: gate(blocked(backup.checks.filter(c => c.id.startsWith("restore")))), detail: "An isolated restore and its scope require separate evidence; backup existence is insufficient." },
    { id: "schema_compatibility", status: gate(assessSchemaCompatibilityDeclaration(data?.schemaCompatible) === "BLOCKED"), detail: "Schema compatibility with this candidate is not independently verified." },
    { id: "web_configuration", status: gate(false), detail: "Effective Web deployment snapshot and candidate build/start configuration are not authenticated by the local collector." },
    { id: "recovery_and_rollback", status: gate(blocked(backup.checks.filter(c => c.id === "recovery-plan" || c.id === "rollback-compatibility"))), detail: "Recovery and rollback compatibility remain unverified; code rollback is not data recovery." },
    { id: "health_verification", status: gate(false), detail: "An authenticated post-deployment Web health verification mechanism is not established." },
  ];
  const evidenceObservedAt = !invalid && typeof data?.observedAt === "string" ? data.observedAt : null;
  const evidenceFreshness = evidenceObservedAt === null ? "UNKNOWN" : now.getTime() - Date.parse(evidenceObservedAt) > 60000 ? "STALE" : "WITHIN_WINDOW_UNVERIFIED";
  return { targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, candidateSha: candidate, observedAt: Number.isFinite(now.getTime()) ? now.toISOString() : null, evidenceObservedAt, evidenceFreshness, localBackup, webOnlyPolicy, provenance: "UNVERIFIED" as const, declarationKind: data?.kind === "MANUAL" || data?.kind === "SIMULATED" ? data.kind : "NONE", checks, verdict: "BLOCKED" as const, authorizedToDeploy: false as const };
}
