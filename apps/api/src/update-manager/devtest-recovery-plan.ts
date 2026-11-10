import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { assessBackupRecovery, isKnownDevtestChecksum } from "./backup-recovery-evidence";
import { assessSchemaCompatibilityDeclaration } from "./pre-release-safety";
import { isFullGitSha } from "./github-railway-comparison";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const names = ["candidateSha", "instanceId", "projectId", "environmentId", "observedAt", "kind", "backup", "schemaCompatible"];
// No authenticated recovery collector exists yet. Declarations cannot enter this set.
const verifiedRecovery = new WeakSet<object>();
export const isTrustedDevtestRecovery = (value: unknown) => !!value && typeof value === "object" && verifiedRecovery.has(value);

/** Read-only DevTest release-plan projection. Inputs are declarations, never verified evidence. */
export function createDevtestRecoveryPlan(candidateSha: unknown, declaration: unknown = null, now = new Date(), localObservation: unknown = null) {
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
  return { targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, candidateSha: candidate, observedAt: Number.isFinite(now.getTime()) ? now.toISOString() : null, evidenceObservedAt, evidenceFreshness, localBackup, provenance: "UNVERIFIED" as const, declarationKind: data?.kind === "MANUAL" || data?.kind === "SIMULATED" ? data.kind : "NONE", checks, verdict: "BLOCKED" as const, authorizedToDeploy: false as const };
}
