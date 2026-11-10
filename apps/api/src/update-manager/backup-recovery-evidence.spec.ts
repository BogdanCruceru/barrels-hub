import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { assessBackupRecovery, checkSuppliedArtifactDigest, inspectLocalBackupBytes, isKnownDevtestChecksum, collectKnownDevtestChecksum } from "./backup-recovery-evidence";

const target = APPROVED_READ_ONLY_TARGETS[0]!;
const now = new Date("2026-01-02T12:00:00.000Z"), policy = { maxBackupAgeMs: 48 * 3600000, maxRestoreAgeMs: 48 * 3600000 };
const digest = "a".repeat(64), other = "b".repeat(64);
const item = () => ({ present: true as boolean | null, expectedSha256: digest as string | null, observedSha256: digest as string | null });
const evidence = () => ({ instanceId: target.id, projectId: target.projectId, environmentId: target.environmentId, backupId: "synthetic-checkpoint", capturedAt: "2026-01-02T10:00:00.000Z", artifacts: { database: item(), files: item(), objectStorage: item(), auth: item(), manifest: item() }, restore: { instanceId: target.id, backupId: "synthetic-checkpoint", manifestSha256: digest as string | null, completedAt: "2026-01-02T11:00:00.000Z", isolated: true as boolean | null, outcome: "SUCCESS", coverage: { database: true as boolean | null, files: true as boolean | null, objectStorage: true as boolean | null, auth: true as boolean | null, vault: true as boolean | null | string } }, recoveryPlan: true as boolean | null, rollbackCompatible: true as boolean | null });
const assess = (v: unknown, p: unknown = policy, time = now) => assessBackupRecovery(target.id, v, p, time);
const check = (r: ReturnType<typeof assess>, id: string) => r.checks.find(c => c.id === id)?.status;

describe("untrusted backup and recovery declarations", () => {
  it("never authorizes deployment or marks claims verified, even when all fields match", () => {
    const r = assess(evidence()); expect(r).toMatchObject({ status: "UNKNOWN", authorizedToDeploy: false, provenance: "UNVERIFIED" });
    expect(r.checks.every(c => c.status === "UNKNOWN" && c.basis === "untrusted-declaration")).toBe(true);
  });
  it("handles absent backup, missing artifacts and mismatched checksums conservatively", () => {
    expect(assess(null)).toMatchObject({ status: "UNKNOWN", authorizedToDeploy: false });
    const e = evidence(); e.artifacts.database.present = false; e.artifacts.objectStorage.observedSha256 = other;
    const r = assess(e); expect(r.status).toBe("BLOCKED"); expect(check(r, "artifact:database")).toBe("BLOCKED"); expect(check(r, "artifact:objectStorage")).toBe("BLOCKED");
    expect(JSON.stringify(r)).not.toContain(digest); expect(JSON.stringify(r)).not.toContain(other);
  });
  it("rejects wrong instance, Railway target and checkpoint or manifest mismatch", () => {
    const e = evidence(); e.instanceId = "wrong-instance"; e.environmentId = "wrong-environment"; e.restore.backupId = "other-backup"; e.restore.manifestSha256 = other;
    const r = assess(e); expect(check(r, "identity")).toBe("BLOCKED"); expect(check(r, "restore-binding")).toBe("BLOCKED");
    expect(JSON.stringify(r)).not.toContain("wrong-instance");
  });
  it("does not confuse backup existence with a successful isolated restore", () => {
    const e = evidence(); const missing = assess({ ...e, restore: null }); expect(check(missing, "restore")).toBe("UNKNOWN");
    e.restore.outcome = "FAILED"; e.restore.isolated = false; e.restore.coverage.vault = false;
    const failed = assess(e); expect(check(failed, "restore")).toBe("BLOCKED"); expect(check(failed, "restore-coverage:vault")).toBe("BLOCKED");
  });
  it("treats missing, stale or future timestamps as unknown and contradictory order as blocked", () => {
    const e = evidence(); e.capturedAt = "2025-01-01T10:00:00.000Z"; e.restore.completedAt = "2026-01-03T10:00:00.000Z";
    const stale = assess(e); expect(stale.checks.find(c => c.id === "backup-freshness")?.message).toContain("stale"); expect(stale.checks.find(c => c.id === "restore-freshness")?.message).toContain("future");
    const order = evidence(); order.restore.completedAt = "2026-01-02T09:00:00.000Z"; expect(check(assess(order), "restore-order")).toBe("BLOCKED");
    expect(check(assess(evidence(), { maxBackupAgeMs: null, maxRestoreAgeMs: null }), "backup-freshness")).toBe("UNKNOWN");
  });
  it("rejects invalid structure, forged provenance, bad clock and unapproved targets", () => {
    const e = evidence(); expect(assess({ ...e, authenticated: true })).toMatchObject({ status: "BLOCKED", provenance: "UNVERIFIED" });
    expect(assess(e, { ...policy, maxBackupAgeMs: -1 }).status).toBe("BLOCKED"); expect(assess(e, policy, new Date("invalid")).status).toBe("BLOCKED");
    expect(assessBackupRecovery("not-approved", e, policy, now)).toMatchObject({ status: "BLOCKED", authorizedToDeploy: false });
  });
  it("keeps declared restore success and Vault not-applicable unverified", () => {
    const e = evidence(); e.restore.coverage.vault = "NOT_APPLICABLE"; e.artifacts.manifest.expectedSha256 = null;
    const r = assess(e); expect(r.status).toBe("UNKNOWN"); expect(check(r, "restore-coverage:vault")).toBe("UNKNOWN"); expect(check(r, "restore-binding")).toBe("UNKNOWN");
  });
  it("hashes synthetic supplied bytes without treating a matching checksum as authenticated", () => {
    const bytes = Buffer.from("synthetic-only"), sum = createHash("sha256").update(bytes).digest("hex");
    expect(checkSuppliedArtifactDigest([bytes.subarray(0, 3), bytes.subarray(3)], sum, 100)).toEqual({ status: "UNKNOWN", authorizedToDeploy: false, reason: "MATCH_UNAUTHENTICATED" });
    expect(checkSuppliedArtifactDigest([bytes], other, 100)).toEqual({ status: "BLOCKED", authorizedToDeploy: false, reason: "CHECKSUM_MISMATCH" });
    expect(checkSuppliedArtifactDigest([bytes], sum, 2).reason).toBe("BYTE_LIMIT_EXCEEDED");
    expect(checkSuppliedArtifactDigest(null, sum, 100).reason).toBe("BYTES_OR_CHECKSUM_MISSING");
    expect(JSON.stringify(checkSuppliedArtifactDigest([bytes], sum, 100))).not.toContain("synthetic-only");
  });
  it("inspects only synthetic local bytes and does not elevate arbitrary file evidence", async () => {
    const dir = mkdtempSync(join(tmpdir(), "um-local-checksum-")), file = join(dir, "fixture.dump"), content = Buffer.from("synthetic-backup-only"), expected = createHash("sha256").update(content).digest("hex");
    try {
      writeFileSync(file, content, { flag: "wx" });
      const match = await inspectLocalBackupBytes(file, expected);
      expect(match).toMatchObject({ status: "MATCH", source: "LOCAL_FILE_BYTES_ONLY", authorizedToDeploy: false });
      expect(isKnownDevtestChecksum(match)).toBe(false);
      expect(JSON.stringify(match)).not.toContain("synthetic-backup-only");
      expect((await inspectLocalBackupBytes(file, "a".repeat(64))).status).toBe("MISMATCH");
      expect((await inspectLocalBackupBytes(join(dir, "missing"), expected)).status).toBe("UNKNOWN");
      expect((await inspectLocalBackupBytes(dir, expected)).status).toBe("UNKNOWN");
      expect((await inspectLocalBackupBytes(file, "invalid")).status).toBe("UNKNOWN");
      mkdirSync(join(dir, "real")); writeFileSync(join(dir, "real", "fixture.dump"), content, { flag: "wx" });
      symlinkSync(join(dir, "real"), join(dir, "redirect"), process.platform === "win32" ? "junction" : "dir");
      expect((await inspectLocalBackupBytes(join(dir, "redirect", "fixture.dump"), expected)).status).toBe("UNKNOWN");
      const disabledInTest = await collectKnownDevtestChecksum();
      expect(disabledInTest).toMatchObject({ status: "UNKNOWN", authorizedToDeploy: false });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
