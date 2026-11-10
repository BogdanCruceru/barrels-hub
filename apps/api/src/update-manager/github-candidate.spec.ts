import { describe, expect, it } from "vitest";
import { assessGitHubResponses, assessDevtestWebDiff, isTrustedDevtestWebDiff } from "./github-candidate";
const repo = { id: 1332089315, full_name: "BogdanCruceru/barrels-hub", private: true };
const ref = (value = "a".repeat(40)) => ({ ref: "refs/heads/codex/approval-no-self-20261030", object: { type: "commit", sha: value } });
describe("GitHub response validation (untrusted fixtures)", () => {
  it("requires exact private repository and stable commit ref", () => {
    expect(assessGitHubResponses(repo, ref(), ref())).toBe("a".repeat(40));
    expect(assessGitHubResponses({ ...repo, id: 1 }, ref(), ref())).toBeNull();
    expect(assessGitHubResponses({ ...repo, full_name: "other/repo" }, ref(), ref())).toBeNull();
    expect(assessGitHubResponses({ ...repo, private: false }, ref(), ref())).toBeNull();
    expect(assessGitHubResponses(repo, ref(), ref("b".repeat(40)))).toBeNull();
    expect(assessGitHubResponses(repo, { ...ref(), ref: "refs/heads/other" }, ref())).toBeNull();
    expect(assessGitHubResponses(repo, { ...ref(), ref: "refs/heads/feature/task-deadline" }, ref())).toBeNull();
    expect(assessGitHubResponses(repo, { ...ref(), object: { type: "tag", sha: "a".repeat(40) } }, ref())).toBeNull();
    expect(assessGitHubResponses(null, null, null)).toBeNull();
  });
});

describe("GitHub Web-only comparison validation (untrusted fixtures)", () => {
  const base = "b".repeat(40), candidate = "a".repeat(40);
  const compare = () => ({ base_commit: { sha: base }, merge_base_commit: { sha: base }, status: "ahead", total_commits: 1, ahead_by: 1, behind_by: 0, commits: [{ sha: candidate }], files: [{ filename: "apps/web/index.html", status: "modified" }] });
  it("recognizes a bounded Web-only file inventory without treating JSON as trusted", () => {
    const value = compare(); expect(assessDevtestWebDiff(value, base, candidate)).toBe("WEB_FILES_ONLY"); expect(isTrustedDevtestWebDiff(value)).toBe(false);
  });
  it("blocks API, migration and configuration changes", () => {
    for (const filename of ["apps/api/src/main.ts", "apps/web/src/migrations/001.sql", "apps/web/railway.toml", "Dockerfile.web"]) {
      const value = compare(); value.files[0]!.filename = filename; expect(assessDevtestWebDiff(value, base, candidate)).toBe("BLOCKED");
    }
  });
  it("rejects incomplete, divergent, moved and potentially truncated comparisons", () => {
    const renamed = compare(); renamed.files[0]!.status = "renamed";
    const divergent = { ...compare(), status: "diverged" };
    const wrongBase = { ...compare(), merge_base_commit: { sha: "c".repeat(40) } };
    const moved = { ...compare(), commits: [{ sha: "c".repeat(40) }] };
    const truncated = { ...compare(), files: Array.from({ length: 300 }, (_, i) => ({ filename: `apps/web/src/${i}.ts`, status: "modified" })) };
    for (const value of [renamed, divergent, wrongBase, moved, truncated]) expect(assessDevtestWebDiff(value, base, candidate)).toBe("UNKNOWN");
  });
});
