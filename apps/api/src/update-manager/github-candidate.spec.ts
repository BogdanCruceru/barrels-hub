import { describe, expect, it } from "vitest";
import { assessGitHubResponses, assessDevtestWebDiff, assessDevtestReadinessMarker, isTrustedDevtestWebDiff } from "./github-candidate";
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
  it("blocks API, database, migration, contract and configuration changes", () => {
    for (const filename of ["apps/api/src/main.ts", "apps/api/src/database/schema.ts", "apps/web/src/migrations/001.sql", "packages/contracts/src/index.ts", "apps/web/railway.toml", "Dockerfile.web"]) {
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
  it("recognizes only the exact reviewed one-line readiness marker for the exact two SHAs", () => {
    const b='f2b73e6992f38c5693dbb401bc4f339f3b630551',c='b11f5ff60486771beafc87734e4f55bef94d020d';
    const value={base_commit:{sha:b},merge_base_commit:{sha:b},status:'ahead',total_commits:1,ahead_by:1,behind_by:0,commits:[{sha:c}],files:[{filename:'apps/web/index.html',status:'modified',additions:1,deletions:0,changes:1,patch:'@@ -3,2 +3,3 @@\n <head>\n+    <meta name="barrelhub-release-probe" content="web-only-candidate-20261110" />\n </head>'}]};
    expect(assessDevtestReadinessMarker(value,b,c)).toBe(true);
    for(const bad of [{...value,files:[{...value.files[0],patch:value.files[0]!.patch+'\n+<script src="x">'}]},{...value,files:[{...value.files[0],deletions:1}]},{...value,files:[{...value.files[0],patch:null}]},{...value,base_commit:{sha:'a'.repeat(40)}}]) expect(assessDevtestReadinessMarker(bad,b,c)).toBe(false);
    expect(assessDevtestReadinessMarker(value,b,'a'.repeat(40))).toBe(false);
  });
});
