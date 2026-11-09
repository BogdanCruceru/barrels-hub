import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { createReleasePlan, previewWebOnlyRelease } from "./release-plan";

const now = new Date("2026-01-02T12:00:00.000Z");
const plan = (safety: unknown = {}, rollback: unknown = null) => createReleasePlan({ safety, rollback }, now);
const step = (r: ReturnType<typeof plan>, id: string) => r.steps.find(v => v.id === id)!;
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "um-plan-git-"));
  const exe = process.platform === "win32" ? join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe") : "git";
  const git = (...args: string[]) => { const r = spawnSync(exe, ["-c", "user.name=Synthetic", "-c", "user.email=synthetic@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" }, timeout: 10000 }); if (r.status !== 0) throw Error("synthetic Git setup failed"); return r.stdout.trim(); };
  const file = (p: string, v: string) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), v); };
  const commit = () => { git("add", "--all"); git("commit", "--quiet", "--no-gpg-sign", "-m", "synthetic"); return git("rev-parse", "HEAD"); };
  git("init", "--quiet"); file("docs/readme.md", "synthetic"); const from = commit();
  file("apps/api/src/app.ts", "synthetic"); file("apps/web/src/app.ts", "synthetic"); file("apps/api/migrations/001.sql", "DROP TABLE synthetic;\n"); const to = commit();
  return { root, from, to };
}

describe("read-only release plan", () => {
  it("keeps Web-only previews bound to fixed targets, unverified and unauthorized", () => {
    const source = "a".repeat(40), candidate = "b".repeat(40);
    const result = previewWebOnlyRelease("client-production", source, candidate)!;
    expect(result).toMatchObject({ sourcePatchSha: source, targetReleaseSha: candidate, targetCandidateProvenance: "UNKNOWN", patchInTargetCandidate: "UNKNOWN", approval: "UNKNOWN", verdict: "BLOCKED", authorizedToDeploy: false, services: { api: { action: "UNCHANGED" }, web: { action: "PROPOSED_ONLY" } } });
    expect(result.target.id).toBe("client-production");
    expect(result.services.api.id).not.toBe(result.services.web.id);
    expect(result.stops).toContain("APPROVAL_MISSING");
    expect(previewWebOnlyRelease("wrong-target", source, candidate)).toBeNull();
    expect(previewWebOnlyRelease("commercial", source, "invalid")).toBeNull();
    expect(previewWebOnlyRelease("development-test", source, source)?.targetCandidateProvenance).toBe("UNKNOWN");
  });
  it("has ordered gates, dependencies, separate API/Web/migration scopes and no authority", () => {
    const r = plan(); expect(r).toMatchObject({ source: "development-test", target: "client-production", verdict: "BLOCKED", authorizedToDeploy: false });
    expect(r.steps.map(s => s.id)).toEqual(["approved_version", "compatibility", "migration_review", "backup", "restore_test", "approval", "deployment_api", "deployment_web", "post_deployment", "rollback_if_needed"]);
    expect(step(r, "restore_test").dependsOn).toEqual(["backup"]); expect(step(r, "approval").dependsOn).toContain("restore_test");
    expect(step(r, "deployment_api").status).toBe("BLOCKED"); expect(r.components.migrations).toMatchObject({ scope: "UNKNOWN", historicalPaths: null, executionOrder: "UNKNOWN", reversible: "UNKNOWN" });
  });
  it("blocks incompatible schema and propagates the dependency stop", () => {
    const r = plan({ targetId: "client-production", schemaCompatible: false });
    expect(step(r, "compatibility").status).toBe("BLOCKED"); expect(step(r, "backup").status).toBe("BLOCKED");
  });
  it("keeps missing backup and unverified restore unknown, with final verdict blocked", () => {
    const r = plan({ targetId: "client-production", backupEvidence: null });
    expect(step(r, "backup").status).toBe("UNKNOWN"); expect(step(r, "restore_test").status).toBe("UNKNOWN"); expect(r.verdict).toBe("BLOCKED");
  });
  it("never accepts manual approval or available rollback as an authorization", () => {
    const r = plan({ targetId: "client-production", schemaCompatible: true, providerPermissions: true, applicationPermissions: true, approval: { approved: true, targetId: "client-production", expiresAt: "2026-01-02T13:00:00.000Z" } }, { available: true, compatible: true, recoveryPlan: true });
    expect(step(r, "approval").status).toBe("UNKNOWN"); expect(r.authorizedToDeploy).toBe(false); expect(r.verdict).toBe("BLOCKED");
  });
  it("blocks missing rollback and expired or wrongly targeted approval", () => {
    const r = plan({ targetId: "client-production", approval: { approved: true, targetId: "development-test", expiresAt: "2026-01-02T11:00:00.000Z" } }, { available: false, compatible: null, recoveryPlan: null });
    expect(step(r, "approval").status).toBe("BLOCKED"); expect(step(r, "rollback_if_needed").status).toBe("BLOCKED");
  });
  it("does not accept caller-supplied reports as evidence or expose their contents", () => {
    const r = createReleasePlan({ safety: {}, rollback: null, verifiedReport: "synthetic-secret" }, now);
    expect(r.steps.every(s => s.status === "BLOCKED")).toBe(true); expect(JSON.stringify(r)).not.toContain("synthetic-secret");
  });
  it("separates historical API, Web and migration paths without claiming applicability", () => {
    const f = fixture(), pair = { from: f.from, to: f.to };
    const r = createReleasePlan({ safety: { targetId: "client-production", git: { api: pair, web: pair } }, rollback: null }, now, f.root);
    expect(r.components.api.historicalPaths).toContain("apps/api/src/app.ts"); expect(r.components.web.historicalPaths).toContain("apps/web/src/app.ts");
    expect(r.components.migrations.historicalPaths).toContain("apps/api/migrations/001.sql"); expect(r.components.migrations.reversible).toBe("UNKNOWN");
    expect(step(r, "migration_review").status).toBe("BLOCKED"); expect(r.verdict).toBe("BLOCKED");
  }, 20000);
});
