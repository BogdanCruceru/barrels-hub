import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyHistoricalPath, compareHistoricalGit } from "./historical-git-report";

const executable = process.platform === "win32" ? join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe") : "git";
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "um-git-fixture-"));
  const git = (...args: string[]) => { const r = spawnSync(executable, ["-c", "user.name=Synthetic", "-c", "user.email=synthetic@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" }, timeout: 10000 }); if (r.status !== 0) throw new Error("synthetic Git setup failed"); return r.stdout.trim(); };
  const file = (name: string, value: string) => { mkdirSync(dirname(join(root, name)), { recursive: true }); writeFileSync(join(root, name), value); };
  const commit = (message: string) => { git("add", "--all"); git("commit", "--quiet", "--no-gpg-sign", "-m", message); return git("rev-parse", "HEAD"); };
  git("init", "--quiet"); file("docs/readme.md", "SYNTHETIC"); const base = commit("base");
  file("apps/api/src/auth/session.ts", "SYNTHETIC_SECRET_CONTENT"); file("apps/web/src/view.ts", "SYNTHETIC"); file("apps/api/migrations/001.sql", "SYNTHETIC"); file(".github/workflows/build.yml", "SYNTHETIC"); const next = commit("next");
  git("checkout", "--quiet", "--detach", base); file("docs/other.md", "SYNTHETIC"); const branch = commit("branch");
  const emptyTree = git("hash-object", "-t", "tree", "--stdin", "-w"), unrelated = git("commit-tree", emptyTree, "-m", "unrelated synthetic root");
  return { root, base, next, branch, unrelated };
}

describe("historical local Git report", () => {
  it("compares explicit commit trees, classifies sensitive paths and never grants deployment", () => {
    const f = fixture(), report = compareHistoricalGit(f.base, f.next, f.root);
    expect(report).toMatchObject({ provenance: "HISTORICAL / NOT LIVE VERIFIED", status: "UNKNOWN", ancestry: "FROM_ANCESTOR", authorizedToDeploy: false, reason: null });
    expect(report.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: "apps/api/src/auth/session.ts", categories: expect.arrayContaining(["API", "SECURITY"]), additionalReview: true }),
      expect.objectContaining({ path: "apps/api/migrations/001.sql", categories: expect.arrayContaining(["API", "MIGRATION"]), additionalReview: true }),
      expect.objectContaining({ path: "apps/web/src/view.ts", categories: ["WEB"] }),
      expect.objectContaining({ path: ".github/workflows/build.yml", categories: ["CONFIGURATION"], additionalReview: true }),
    ]));
    expect(JSON.stringify(report)).not.toContain("SYNTHETIC_SECRET_CONTENT");
    expect(compareHistoricalGit(f.next, f.base, f.root).ancestry).toBe("TO_ANCESTOR");
  });
  it("identifies identical commits and divergent branches without inventing order", () => {
    const f = fixture(); expect(compareHistoricalGit(f.base, f.base, f.root)).toMatchObject({ ancestry: "SAME", changes: [] });
    expect(compareHistoricalGit(f.next, f.branch, f.root).ancestry).toBe("DIVERGED");
    expect(compareHistoricalGit(f.base, f.unrelated, f.root).ancestry).toBe("UNRELATED");
  });
  it("fails closed on invalid, absent and inaccessible commits or repositories", () => {
    const f = fixture(); expect(compareHistoricalGit("--help", f.base, f.root)).toMatchObject({ reason: "INVALID_SHA", changes: null, authorizedToDeploy: false });
    expect(compareHistoricalGit("0".repeat(40), f.base, f.root)).toMatchObject({ reason: "COMMIT_UNAVAILABLE", ancestry: "UNKNOWN" });
    expect(compareHistoricalGit(f.base, f.next, join(f.root, "absent"))).toMatchObject({ ancestry: "UNKNOWN", changes: null });
  });
  it("does not infer ancestry from a shallow history or grafted repository", () => {
    const f = fixture(); writeFileSync(join(f.root, ".git", "shallow"), f.base + "\n");
    expect(compareHistoricalGit(f.base, f.next, f.root)).toMatchObject({ reason: "HISTORY_INCOMPLETE", ancestry: "UNKNOWN" });
    const g = fixture(); mkdirSync(join(g.root, ".git", "info"), { recursive: true }); writeFileSync(join(g.root, ".git", "info", "grafts"), "");
    expect(compareHistoricalGit(g.base, g.next, g.root)).toMatchObject({ reason: "HISTORY_INCOMPLETE", ancestry: "UNKNOWN" });
  });
  it("treats path classification as a hint rather than a content safety claim", () => {
    expect(classifyHistoricalPath("docs/architecture.md").categories).toContain("DOCUMENTATION");
    expect(classifyHistoricalPath("apps/api/src/user-permissions.policy.ts")).toMatchObject({ additionalReview: true, categories: expect.arrayContaining(["API", "SECURITY"]) });
    expect(classifyHistoricalPath("unknown-file.txt")).toMatchObject({ additionalReview: true, categories: ["OTHER"] });
  });
});
