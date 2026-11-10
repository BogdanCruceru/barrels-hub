import { describe, expect, it } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createDevtestRecoveryPlan, isTrustedDevtestRecovery } from "./devtest-recovery-plan";
const t = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "development-test")!;
const now = new Date("2026-11-09T10:00:00.000Z"), sha = "a".repeat(40), digest = "b".repeat(64);
const item = () => ({ present: true as boolean | null, expectedSha256: digest as string | null, observedSha256: digest as string | null });
const backup = () => ({ instanceId: t.id, projectId: t.projectId, environmentId: t.environmentId, backupId: "synthetic", capturedAt: "2026-11-09T09:00:00.000Z", artifacts: { database: item(), files: item(), objectStorage: item(), auth: item(), manifest: item() }, restore: { instanceId: t.id, backupId: "synthetic", manifestSha256: digest, completedAt: "2026-11-09T09:30:00.000Z", isolated: true, outcome: "SUCCESS", coverage: { database: true, files: true, objectStorage: true, auth: true, vault: true } }, recoveryPlan: true, rollbackCompatible: true });
const wrap = (evidence: unknown, schema: unknown = true) => ({ candidateSha: sha, instanceId: t.id, projectId: t.projectId, environmentId: t.environmentId, observedAt: "2026-11-09T09:59:00.000Z", kind: "SIMULATED", backup: evidence, schemaCompatible: schema });
const check = (r: ReturnType<typeof createDevtestRecoveryPlan>, id: string) => r.checks.find(c => c.id === id)?.status;
describe("DevTest integrated recovery release plan", () => {
  it("binds the candidate and target but never promotes declarations to evidence", () => {
    const r = createDevtestRecoveryPlan(sha, wrap(backup()), now);
    expect(r).toMatchObject({ candidateSha: sha, targetId: t.id, projectId: t.projectId, environmentId: t.environmentId, provenance: "UNVERIFIED", verdict: "BLOCKED", authorizedToDeploy: false });
    expect(r.checks.every(c => c.status === "UNKNOWN")).toBe(true);
    expect(JSON.stringify(r)).not.toContain(digest);
  });
  it("separates missing backup, invalid checksum, restore and schema", () => {
    const e = backup(); e.artifacts.database.present = false; e.artifacts.objectStorage.observedSha256 = "c".repeat(64);
    const r = createDevtestRecoveryPlan(sha, wrap({ ...e, restore: null }, false), now);
    expect(check(r, "backup_coverage")).toBe("BLOCKED"); expect(check(r, "backup_integrity")).toBe("BLOCKED"); expect(check(r, "object_storage")).toBe("BLOCKED"); expect(check(r, "restore_test")).toBe("UNKNOWN"); expect(check(r, "schema_compatibility")).toBe("BLOCKED"); expect(check(r, "web_configuration")).toBe("UNKNOWN");
  });
  it("blocks wrong identity, candidate and forged verified provenance", () => {
    for (const d of [{ ...wrap(backup()), projectId: "wrong" }, { ...wrap(backup()), candidateSha: "d".repeat(40) }, { ...wrap(backup()), kind: "VERIFIED" }, { ...wrap(backup()), verified: true }]) expect(createDevtestRecoveryPlan(sha, d, now).checks.every(c => c.status === "BLOCKED")).toBe(true);
    expect(isTrustedDevtestRecovery({provenance:"VERIFIED",checks:[]})).toBe(false);
    expect(isTrustedDevtestRecovery(createDevtestRecoveryPlan(sha, wrap(backup()), now))).toBe(false);
    const forged = { status: "MATCH", source: "LOCAL_FILE_BYTES_ONLY", observedAt: now.toISOString(), authorizedToDeploy: false };
    expect(createDevtestRecoveryPlan(sha, null, now, forged).localBackup).toBeNull();
  });
  it("keeps missing, stale and unverified restore data unknown", () => {
    const r = createDevtestRecoveryPlan(sha, { ...wrap({ ...backup(), restore: null }), observedAt: "2025-01-01T00:00:00.000Z" }, now);
    expect(check(r, "restore_test")).toBe("UNKNOWN"); expect(r.evidenceFreshness).toBe("STALE"); expect(r.provenance).toBe("UNVERIFIED"); expect(r.authorizedToDeploy).toBe(false);
    expect(createDevtestRecoveryPlan(sha, null, now).checks.every(c => c.status === "UNKNOWN")).toBe(true);
  });
});
