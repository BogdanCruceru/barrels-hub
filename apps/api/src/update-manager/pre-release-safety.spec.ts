import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { assessPreReleaseSafety } from "./pre-release-safety";

const source = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!, target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "client-production")!;
const now = new Date("2026-01-02T12:00:00.000Z"), time = "2026-01-02T11:59:00.000Z";
function observation(t: typeof target, sha = "a".repeat(40)) {
  const deployment = (id: string) => ({ id, sha, state: "SUCCESS", observedAt: time });
  return { instanceId: t.projectId, projectId: t.projectId, environmentId: t.environmentId, expectedServices: { api: t.apiServiceId, web: t.webServiceId }, observedProjectId: t.projectId, observedEnvironmentId: t.environmentId, provider: "RAILWAY", source: "CLAIMED_AUTHENTICATED", observedAt: time, providerStatus: "OK", services: { api: { id: t.apiServiceId, active: deployment("11111111-1111-1111-1111-111111111111"), latest: null }, web: { id: t.webServiceId, active: deployment("22222222-2222-2222-2222-222222222222"), latest: null } } };
}
const check = (r: ReturnType<typeof assessPreReleaseSafety>, id: string) => r.checks.find(c => c.id === id);
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "um-safety-git-"));
  const exe = process.platform === "win32" ? join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe") : "git";
  const git = (...args: string[]) => { const r = spawnSync(exe, ["-c", "user.name=Synthetic", "-c", "user.email=synthetic@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" }, timeout: 10000 }); if (r.status !== 0) throw Error("synthetic Git setup failed"); return r.stdout.trim(); };
  const file = (p: string, v: string) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), v); };
  const commit = () => { git("add", "--all"); git("commit", "--quiet", "--no-gpg-sign", "-m", "synthetic"); return git("rev-parse", "HEAD"); };
  git("init", "--quiet"); file("docs/readme.md", "synthetic"); const from = commit(); file("apps/api/migrations/001.sql", "DROP TABLE synthetic_table;\n"); const to = commit();
  return { root, from, to };
}

describe("Client Production pre-release safety report", () => {
  it("returns every required gate and blocks missing evidence", () => {
    const r = assessPreReleaseSafety({ targetId: target.id }, now);
    expect(r).toMatchObject({ target: "client-production", verdict: "BLOCKED", authorizedToDeploy: false });
    for (const id of ["git_api", "git_web", "source_api", "source_web", "target_api", "target_web", "migration_review", "schema_compatibility", "provider_permissions", "application_permissions", "backup", "recovery", "explicit_approval", "deployment_conditions"]) expect(check(r, id)?.status).toBe("UNKNOWN");
    expect(check(r, "target_registry")?.status).toBe("PASS");
  });
  it("never authenticates claimed provider data, approvals or boolean declarations", () => {
    const r = assessPreReleaseSafety({ targetId: target.id, sourceObservation: observation(source), targetObservation: observation(target), observationMaxAgeMs: 120000, schemaCompatible: true, providerPermissions: true, applicationPermissions: true, approval: { approved: true, targetId: target.id, expiresAt: "2026-01-02T13:00:00.000Z" } }, now);
    for (const id of ["source_api", "source_web", "target_api", "target_web", "schema_compatibility", "provider_permissions", "application_permissions", "explicit_approval"]) expect(check(r, id)?.status).toBe("UNKNOWN");
    expect(r).toMatchObject({ verdict: "BLOCKED", authorizedToDeploy: false });
  });
  it("blocks wrong target, identity, invalid SHA and explicit denials", () => {
    const o = observation(target); o.observedEnvironmentId = source.environmentId;
    const r = assessPreReleaseSafety({ targetId: source.id, targetObservation: o, observationMaxAgeMs: 120000, git: { api: { from: "--help", to: "b".repeat(40) } }, providerPermissions: false, applicationPermissions: false }, now);
    for (const id of ["target_registry", "target_api", "target_web", "git_api", "provider_permissions", "application_permissions"]) expect(check(r, id)?.status).toBe("BLOCKED");
  });
  it("blocks contradictory active deployment identities across API and Web", () => {
    const o = observation(target); o.services.web.active.id = o.services.api.active.id;
    const r = assessPreReleaseSafety({ targetId: target.id, targetObservation: o, observationMaxAgeMs: 120000 }, now);
    expect(check(r, "target_api")?.status).toBe("BLOCKED"); expect(check(r, "target_web")?.status).toBe("BLOCKED");
  });
  it("rejects contradictory active SHAs and expired approvals, and marks stale observations unknown", () => {
    const stale = observation(source); stale.observedAt = "2025-01-01T00:00:00.000Z";
    const r = assessPreReleaseSafety({ targetId: target.id, sourceObservation: stale, observationMaxAgeMs: 1000, git: { api: { from: "b".repeat(40), to: "c".repeat(40) } }, approval: { approved: true, targetId: target.id, expiresAt: "2026-01-02T11:00:00.000Z" } }, now);
    expect(check(r, "source_api")?.status).toBe("BLOCKED"); expect(check(r, "source_web")?.detail).toContain("stale"); expect(check(r, "explicit_approval")?.status).toBe("BLOCKED");
  });
  it("reuses the backup assessor to block mismatches without exposing claims", () => {
    const a = { present: true, expectedSha256: "a".repeat(64), observedSha256: "b".repeat(64) };
    const evidence = { instanceId: target.id, projectId: target.projectId, environmentId: target.environmentId, backupId: "synthetic", capturedAt: time, artifacts: { database: a, files: null, objectStorage: null, auth: null, manifest: null }, restore: null, recoveryPlan: null, rollbackCompatible: null };
    const r = assessPreReleaseSafety({ targetId: target.id, backupEvidence: evidence, backupPolicy: { maxBackupAgeMs: 120000, maxRestoreAgeMs: null } }, now);
    expect(check(r, "backup")?.status).toBe("BLOCKED"); expect(check(r, "recovery")?.status).toBe("UNKNOWN"); expect(JSON.stringify(r)).not.toContain("a".repeat(64));
  });
  it("runs historical Git and flags synthetic destructive migration without granting authority", () => {
    const f = fixture(), pair = { from: f.from, to: f.to };
    const r = assessPreReleaseSafety({ targetId: target.id, git: { api: pair, web: pair } }, now, f.root);
    expect(check(r, "git_api")?.status).toBe("PASS"); expect(check(r, "git_web")?.status).toBe("PASS");
    expect(check(r, "migration_review")?.status).toBe("BLOCKED"); expect(r.historicalGit.api?.provenance).toBe("HISTORICAL / NOT LIVE VERIFIED");
    expect(r).toMatchObject({ verdict: "BLOCKED", authorizedToDeploy: false });
  }, 20000);
  it("rejects injected fields without echoing secret values", () => {
    const r = assessPreReleaseSafety({ targetId: target.id, token: "synthetic-secret" }, now); expect(check(r, "input")?.status).toBe("BLOCKED"); expect(JSON.stringify(r)).not.toContain("synthetic-secret");
  });
});
